// Site photos. A photo arrives from a foreman (through the agent) or from the
// office, is placed on a site and usually on a report, and from the moment its
// report is approved it is part of the record: it cannot move or go.

import { createRoute, PageQuery, pageParams, pagedResponse, z } from "@clawnify/app";
import { get, query, run } from "../db.js";
import { actor, clean, fail, LOCKED, NO_ORG, now, ok, OkSchema, org, phoneDigits, uid, type App } from "../env.js";
import { PHOTO_COLS, photoShape, PhotoSchema } from "../model.js";
import { isDate } from "../../shared/dates.js";

/** Per photo. A phone photo is a few MB; a short video fits too. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/**
 * Types a browser may show in place. Everything else is sent as a download:
 * an uploaded HTML or SVG file shown inline would run its scripts on this
 * app's own origin, where the signed-in person's session lives.
 */
const INLINE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/heic", "video/mp4", "application/pdf"]);

interface PhotoRow {
  id: string;
  site_id: string | null;
  report_id: string | null;
  foreman_id: string | null;
  taken_on: string;
  caption: string;
  name: string;
  content_type: string;
  size: number;
  storage_key: string;
  uploaded_by: string;
  created_at: string;
}

const Upload = PhotoSchema.extend({
  placed: z.enum(["report", "site", "unsorted"]).openapi({
    description: "Where it landed. `unsorted`: no site was given and the sender's phone did not name exactly one active site, so it waits in To sort.",
  }),
}).openapi("PhotoUpload");

function fileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  return clean(base, 200) || "photo";
}

function disposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

async function reportStatus(o: string, id: string) {
  return get<{ site_id: string; status: string; date: string }>(`SELECT site_id, status, date FROM reports WHERE org_id = ? AND id = ?`, [o, id]);
}

export function registerPhotos(app: App) {
  const list = createRoute({
    method: "get",
    path: "/api/photos",
    tags: ["Photos"],
    summary: "Photos, newest first",
    description: "Filter by site, report or day. `unsorted=1` lists the photos that belong to no site yet.",
    request: {
      query: PageQuery.extend({
        site_id: z.string().optional(),
        report_id: z.string().optional(),
        date: z.string().optional(),
        unsorted: z.string().optional(),
        loose: z.string().optional().openapi({ description: "1: only photos on a site but on no report" }),
      }),
    },
    responses: { 200: pagedResponse("items", PhotoSchema), 403: fail("No organisation") },
  });

  app.openapi(list, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const q = c.req.valid("query");
    const { page, limit, offset } = pageParams(q, { defaultLimit: 60 });
    const where = ["org_id = ?"];
    const args: unknown[] = [o];
    if (q.unsorted === "1") where.push("site_id IS NULL");
    if (q.loose === "1") where.push("site_id IS NOT NULL AND report_id IS NULL");
    if (q.site_id) { where.push("site_id = ?"); args.push(q.site_id); }
    if (q.report_id) { where.push("report_id = ?"); args.push(q.report_id); }
    if (q.date && isDate(q.date)) { where.push("taken_on = ?"); args.push(q.date); }
    const clause = where.join(" AND ");
    const total = (await get<{ n: number }>(`SELECT COUNT(*) AS n FROM photos WHERE ${clause}`, args))?.n ?? 0;
    const rows = await query<PhotoRow>(`SELECT ${PHOTO_COLS} FROM photos WHERE ${clause} ORDER BY taken_on DESC, created_at DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
    return c.json({ items: rows.map(photoShape), total, page, limit } as never, 200);
  });

  const upload = createRoute({
    method: "post",
    path: "/api/photos",
    tags: ["Photos"],
    summary: "Add a photo from site",
    description:
      `multipart/form-data: \`file\` (at most ${MAX_FILE_BYTES / 1024 / 1024} MB) and optional fields \`report_id\`, \`site_id\`, \`phone\` (the sender's), \`taken_on\` (YYYY-MM-DD), \`caption\`. ` +
      "With `report_id` the photo goes on that draft report. Without it, `site_id` places it on a site; without that, a `phone` that belongs to a foreman with exactly one active site places it there. " +
      "Otherwise it waits in To sort. Never guess a site: ask the sender.",
    request: {
      body: {
        content: {
          "multipart/form-data": {
            schema: z.object({
              file: z.any().openapi({ type: "string", format: "binary" }),
              report_id: z.string().optional(),
              site_id: z.string().optional(),
              phone: z.string().optional(),
              taken_on: z.string().optional(),
              caption: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: ok("The stored photo and where it landed", Upload),
      400: fail("No file, too large, or a bad field"),
      403: fail("No organisation"),
      404: fail("Report or site not found"),
      409: fail("The report is approved"),
      503: fail("File storage is not set up for this app"),
    },
  });

  app.openapi(upload, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const bucket = c.env.UPLOADS;
    if (!bucket) return c.json({ error: "File storage is not set up for this app" }, 503);
    const declared = Number(c.req.header("content-length") || 0);
    if (declared > MAX_FILE_BYTES + 64 * 1024) return c.json({ error: "That file is larger than 25 MB" }, 400);
    const form = c.req.valid("form") as Record<string, unknown>;
    const file = form.file;
    if (!(file instanceof File)) return c.json({ error: "Send the photo in a field named `file`" }, 400);
    if (file.size === 0) return c.json({ error: "That file is empty" }, 400);
    if (file.size > MAX_FILE_BYTES) return c.json({ error: "That file is larger than 25 MB" }, 400);
    const takenRaw = str(form.taken_on);
    if (takenRaw && !isDate(takenRaw)) return c.json({ error: "taken_on must be a real date, YYYY-MM-DD" }, 400);

    let reportId = str(form.report_id) || null;
    let siteId = str(form.site_id) || null;
    let foremanId: string | null = null;
    let taken = takenRaw || null;
    let placed: "report" | "site" | "unsorted" = "unsorted";

    if (reportId) {
      const r = await reportStatus(o, reportId);
      if (!r) return c.json({ error: "Report not found" }, 404);
      if (r.status !== "draft") return c.json(LOCKED, 409);
      siteId = r.site_id;
      taken = taken ?? r.date;
      placed = "report";
    } else if (siteId) {
      if (!(await get(`SELECT id FROM sites WHERE org_id = ? AND id = ?`, [o, siteId]))) return c.json({ error: "Site not found" }, 404);
      placed = "site";
    }
    const phone = phoneDigits(str(form.phone));
    if (phone.length >= 6) {
      const f = await get<{ id: string }>(
        `SELECT id FROM foremen WHERE org_id = ? AND phone <> '' AND (phone = ? OR substr(phone, -9) = substr(?, -9)) ORDER BY phone = ? DESC LIMIT 1`,
        [o, phone, phone, phone],
      );
      foremanId = f?.id ?? null;
      if (f && !siteId) {
        const sites = await query<{ id: string }>(
          `SELECT s.id FROM site_foremen sf JOIN sites s ON s.org_id = sf.org_id AND s.id = sf.site_id
            WHERE sf.org_id = ? AND sf.foreman_id = ? AND s.status = 'active' LIMIT 2`,
          [o, f.id],
        );
        if (sites.length === 1) {
          siteId = sites[0].id;
          placed = "site";
        }
      }
    }

    const id = uid();
    const key = `${o}/photos/${id}`;
    const type = (file.type || "application/octet-stream").slice(0, 120);
    await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: type } });
    const row: PhotoRow = {
      id,
      site_id: siteId,
      report_id: reportId,
      foreman_id: foremanId,
      taken_on: taken ?? new Date().toISOString().slice(0, 10),
      caption: clean(str(form.caption), 500),
      name: fileName(file.name),
      content_type: type,
      size: file.size,
      storage_key: key,
      uploaded_by: actor(c),
      created_at: now(),
    };
    await run(
      `INSERT INTO photos (${PHOTO_COLS}, org_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.site_id, row.report_id, row.foreman_id, row.taken_on, row.caption, row.name, row.content_type, row.size, row.storage_key, row.uploaded_by, row.created_at, o],
    );
    return c.json({ ...photoShape(row), placed } as never, 200);
  });

  const place = createRoute({
    method: "patch",
    path: "/api/photos/{id}",
    tags: ["Photos"],
    summary: "Place a photo on a site or a draft report, or change its caption or day",
    description: "A photo on an approved report is part of the record and does not move (409). `report_id: null` takes it off its draft report; `site_id: null` sends it back to To sort.",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              site_id: z.string().nullable().optional(),
              report_id: z.string().nullable().optional(),
              caption: z.string().max(500).optional(),
              taken_on: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: { 200: ok("The photo", PhotoSchema), 400: fail("Bad date"), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("On an approved report") },
  });

  app.openapi(place, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    const p = await get<PhotoRow>(`SELECT ${PHOTO_COLS} FROM photos WHERE org_id = ? AND id = ?`, [o, id]);
    if (!p) return c.json({ error: "Photo not found" }, 404);
    if (p.report_id && (await reportStatus(o, p.report_id))?.status === "approved") return c.json(LOCKED, 409);
    if (b.taken_on !== undefined && !isDate(b.taken_on)) return c.json({ error: "taken_on must be a real date, YYYY-MM-DD" }, 400);
    let siteId = b.site_id !== undefined ? b.site_id : p.site_id;
    let reportId = b.report_id !== undefined ? b.report_id : p.report_id;
    if (reportId) {
      const r = await reportStatus(o, reportId);
      if (!r) return c.json({ error: "Report not found" }, 404);
      if (r.status !== "draft") return c.json(LOCKED, 409);
      siteId = r.site_id;
    } else if (siteId && !(await get(`SELECT id FROM sites WHERE org_id = ? AND id = ?`, [o, siteId]))) {
      return c.json({ error: "Site not found" }, 404);
    }
    if (!siteId) reportId = null;
    await run(`UPDATE photos SET site_id = ?, report_id = ?, caption = ?, taken_on = ? WHERE org_id = ? AND id = ?`, [
      siteId, reportId, b.caption !== undefined ? clean(b.caption, 500) : p.caption, b.taken_on ?? p.taken_on, o, id,
    ]);
    const row = await get<PhotoRow>(`SELECT ${PHOTO_COLS} FROM photos WHERE org_id = ? AND id = ?`, [o, id]);
    return c.json(photoShape(row!) as never, 200);
  });

  const read = createRoute({
    method: "get",
    path: "/api/photos/{id}",
    tags: ["Photos"],
    summary: "See a photo",
    description: "Images open in place; anything else downloads. Add ?download=1 to always download.",
    request: { params: z.object({ id: z.string() }), query: z.object({ download: z.string().optional() }) },
    responses: {
      200: { description: "The file's bytes", content: { "application/octet-stream": { schema: z.any().openapi({ type: "string", format: "binary" }) } } },
      403: fail("No organisation"),
      404: fail("Not found"),
    },
  });

  app.openapi(read, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const bucket = c.env.UPLOADS;
    const p = await get<PhotoRow>(`SELECT ${PHOTO_COLS} FROM photos WHERE org_id = ? AND id = ?`, [o, c.req.valid("param").id]);
    if (!p || !bucket) return c.json({ error: "Photo not found" }, 404);
    const obj = await bucket.get(p.storage_key);
    if (!obj) return c.json({ error: "Photo not found" }, 404);
    const inline = INLINE.has(p.content_type) && !c.req.valid("query").download;
    return new Response(obj.body, {
      headers: {
        "Content-Type": inline ? p.content_type : "application/octet-stream",
        "Content-Disposition": disposition(inline ? "inline" : "attachment", p.name),
        "Content-Length": String(obj.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    }) as never;
  });

  const remove = createRoute({
    method: "delete",
    path: "/api/photos/{id}",
    tags: ["Photos"],
    summary: "Delete a photo that is not on an approved report",
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: ok("Deleted", OkSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("On an approved report") },
  });

  app.openapi(remove, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const p = await get<PhotoRow>(`SELECT ${PHOTO_COLS} FROM photos WHERE org_id = ? AND id = ?`, [o, c.req.valid("param").id]);
    if (!p) return c.json({ error: "Photo not found" }, 404);
    if (p.report_id && (await reportStatus(o, p.report_id))?.status === "approved") return c.json(LOCKED, 409);
    await c.env.UPLOADS?.delete(p.storage_key);
    await run(`DELETE FROM photos WHERE org_id = ? AND id = ?`, [o, p.id]);
    return c.json({ ok: true }, 200);
  });
}
