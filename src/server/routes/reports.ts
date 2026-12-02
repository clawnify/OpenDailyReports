// Daily reports: one site, one day, one foreman. A draft until a person
// approves it; then part of the record, never changed. A mistake in an
// approved report is fixed by a correction: a new report that names the one it
// corrects and, once approved, replaces it in every total.

import { createRoute, PageQuery, pageParams, pagedResponse, z } from "@clawnify/app";
import { get, query, run } from "../db.js";
import { actor, clean, cleanText, Day, fail, LOCKED, marks, NO_ORG, now, ok, OkSchema, org, REPORT_STATUSES, SOURCES, uid, type App } from "../env.js";
import { loadReport, loadSite, REPORT_SELECT, ReportSchema, ReportSummarySchema } from "../model.js";

const MAX_LINES = 100;

const Crew = z.object({
  role: z.string().min(1).max(80).openapi({ example: "Machine operator" }),
  company: z.string().max(120).optional().openapi({ description: "A subcontractor's name; empty for our own crew" }),
  workers: z.number().int().min(0).max(1000),
  hours: z.number().min(0).max(24).optional().openapi({ description: "Hours each" }),
});

const Equipment = z.object({
  name: z.string().min(1).max(120).openapi({ example: "Recycler WR 250 #7" }),
  hours: z.number().min(0).max(24).optional(),
  idle_hours: z.number().min(0).max(24).optional().openapi({ description: "Hours it stood still (breakdown, waiting)" }),
  note: z.string().max(500).optional(),
});

const Quantity = z.object({
  item_id: z.string().openapi({ description: "An item of this site's bill of quantities (GET /api/sites/{id})" }),
  quantity: z.number().min(-1e9).max(1e9).openapi({ description: "In the item's unit, or in percent for a percent item" }),
  location: z.string().max(200).optional().openapi({ example: "km 12+300 to 12+650, northbound lane" }),
  note: z.string().max(500).optional(),
});

const Fields = {
  foreman_id: z.string().nullable().optional(),
  work: z.string().max(20_000).optional().openapi({ description: "What was done, in plain words" }),
  weather: z.string().max(300).optional().openapi({ description: "As observed on site. Never from a forecast." }),
  ground: z.string().max(2000).optional(),
  delays: z.string().max(5000).optional().openapi({ description: "What stopped or slowed the work, how long, and who or what caused it" }),
  instructions: z.string().max(5000).optional().openapi({ description: "Instructions received on site: who, when, what was said" }),
  incidents: z.string().max(5000).optional(),
  notes: z.string().max(20_000).optional(),
  source: z.enum(SOURCES).optional(),
  source_text: z.string().max(20_000).optional().openapi({ description: "What the foreman sent, as written. Keep it whole." }),
  crew: z.array(Crew).max(MAX_LINES).optional().openapi({ description: "Replaces the crew lines when sent" }),
  equipment: z.array(Equipment).max(MAX_LINES).optional().openapi({ description: "Replaces the equipment lines when sent" }),
  quantities: z.array(Quantity).max(MAX_LINES).optional().openapi({ description: "Replaces the quantity lines when sent" }),
};

const CreateBody = z.object({ site_id: z.string(), date: Day, ...Fields });
const UpdateBody = z.object({ date: Day.optional(), ...Fields });

const DaySite = z
  .object({
    id: z.string(),
    name: z.string(),
    client: z.string(),
    reports: z.array(ReportSummarySchema),
  })
  .openapi("DaySite");

const DayView = z
  .object({
    date: z.string(),
    sites: z.array(DaySite).openapi({ description: "Every active site, with that day's reports. A site with none has not reported." }),
    missing: z.number().openapi({ description: "Active sites with no report that day" }),
    to_approve: z.number().openapi({ description: "Draft reports, any day" }),
    to_sort: z.number().openapi({ description: "Photos that belong to no site yet" }),
  })
  .openapi("Day");

const Params = z.object({ id: z.string() });

type Body = z.infer<typeof UpdateBody>;

async function draftOf(o: string, id: string) {
  return get<{ id: string; site_id: string; status: string; corrects_id: string | null }>(
    `SELECT id, site_id, status, corrects_id FROM reports WHERE org_id = ? AND id = ?`,
    [o, id],
  );
}

/** Every quantity must name an item of the report's own site. */
async function checkItems(o: string, siteId: string, b: Body): Promise<string | null> {
  const ids = [...new Set((b.quantities ?? []).map((q) => q.item_id))];
  if (!ids.length) return null;
  const found = await query<{ id: string }>(`SELECT id FROM items WHERE org_id = ? AND site_id = ? AND id IN (${marks(ids.length)})`, [o, siteId, ...ids]);
  return found.length === ids.length ? null : "A quantity names an item that is not in this site's bill of quantities. GET /api/sites/{id} lists them.";
}

async function checkForeman(o: string, b: Body): Promise<string | null> {
  if (!b.foreman_id) return null;
  return (await get(`SELECT id FROM foremen WHERE org_id = ? AND id = ?`, [o, b.foreman_id])) ? null : "That foreman does not exist";
}

async function writeLines(o: string, reportId: string, b: Body) {
  if (b.crew) {
    await run(`DELETE FROM report_crew WHERE org_id = ? AND report_id = ?`, [o, reportId]);
    for (const [i, l] of b.crew.entries()) {
      await run(`INSERT INTO report_crew (id, org_id, report_id, role, company, workers, hours, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        uid(), o, reportId, clean(l.role, 80), clean(l.company, 120), l.workers, l.hours ?? 0, i,
      ]);
    }
  }
  if (b.equipment) {
    await run(`DELETE FROM report_equipment WHERE org_id = ? AND report_id = ?`, [o, reportId]);
    for (const [i, l] of b.equipment.entries()) {
      await run(`INSERT INTO report_equipment (id, org_id, report_id, name, hours, idle_hours, note, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        uid(), o, reportId, clean(l.name, 120), l.hours ?? 0, l.idle_hours ?? 0, clean(l.note, 500), i,
      ]);
    }
  }
  if (b.quantities) {
    await run(`DELETE FROM report_quantities WHERE org_id = ? AND report_id = ?`, [o, reportId]);
    for (const [i, l] of b.quantities.entries()) {
      await run(`INSERT INTO report_quantities (id, org_id, report_id, item_id, quantity, location, note, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        uid(), o, reportId, l.item_id, l.quantity, clean(l.location, 200), clean(l.note, 500), i,
      ]);
    }
  }
}

const TEXT: [keyof Body, number][] = [
  ["work", 20_000], ["ground", 2000], ["delays", 5000], ["instructions", 5000], ["incidents", 5000], ["notes", 20_000], ["source_text", 20_000],
];

export function registerReports(app: App) {
  const day = createRoute({
    method: "get",
    path: "/api/day",
    tags: ["Reports"],
    summary: "One day across every active site: who reported, who did not",
    description: "The office's morning view, and the agent's: which active sites have no report for the day, which reports wait for approval, and how many photos wait to be placed.",
    request: { query: z.object({ date: Day.optional().openapi({ description: "Default: today (UTC)" }) }) },
    responses: { 200: ok("The day", DayView), 403: fail("No organisation") },
  });

  app.openapi(day, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const date = c.req.valid("query").date ?? new Date().toISOString().slice(0, 10);
    const [sites, reports, drafts, unsorted] = await Promise.all([
      query<{ id: string; name: string; client: string }>(`SELECT id, name, client FROM sites WHERE org_id = ? AND status = 'active' ORDER BY name LIMIT 500`, [o]),
      query<z.infer<typeof ReportSummarySchema>>(`${REPORT_SELECT} WHERE r.org_id = ? AND r.date = ? ORDER BY r.created_at LIMIT 2000`, [o, date]),
      get<{ n: number }>(`SELECT COUNT(*) AS n FROM reports WHERE org_id = ? AND status = 'draft'`, [o]),
      get<{ n: number }>(`SELECT COUNT(*) AS n FROM photos WHERE org_id = ? AND site_id IS NULL`, [o]),
    ]);
    const out = sites.map((s) => ({ ...s, reports: reports.filter((r) => r.site_id === s.id) }));
    return c.json(
      { date, sites: out, missing: out.filter((s) => !s.reports.length).length, to_approve: drafts?.n ?? 0, to_sort: unsorted?.n ?? 0 } as never,
      200,
    );
  });

  const list = createRoute({
    method: "get",
    path: "/api/reports",
    tags: ["Reports"],
    summary: "Reports, newest day first",
    request: {
      query: PageQuery.extend({
        site_id: z.string().optional(),
        status: z.enum(REPORT_STATUSES).optional(),
        from: Day.optional(),
        to: Day.optional(),
        foreman_id: z.string().optional(),
      }),
    },
    responses: { 200: pagedResponse("items", ReportSummarySchema), 403: fail("No organisation") },
  });

  app.openapi(list, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const q = c.req.valid("query");
    const { page, limit, offset, search } = pageParams(q);
    const where = ["r.org_id = ?"];
    const args: unknown[] = [o];
    if (q.site_id) { where.push("r.site_id = ?"); args.push(q.site_id); }
    if (q.status) { where.push("r.status = ?"); args.push(q.status); }
    if (q.from) { where.push("r.date >= ?"); args.push(q.from); }
    if (q.to) { where.push("r.date <= ?"); args.push(q.to); }
    if (q.foreman_id) { where.push("r.foreman_id = ?"); args.push(q.foreman_id); }
    if (search) {
      where.push("(r.work LIKE ? OR r.delays LIKE ? OR r.notes LIKE ? OR r.source_text LIKE ?)");
      args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    const clause = where.join(" AND ");
    const total = (await get<{ n: number }>(`SELECT COUNT(*) AS n FROM reports r WHERE ${clause}`, args))?.n ?? 0;
    const items = await query(`${REPORT_SELECT} WHERE ${clause} ORDER BY r.date DESC, s.name, r.created_at LIMIT ? OFFSET ?`, [...args, limit, offset]);
    return c.json({ items, total, page, limit } as never, 200);
  });

  const create = createRoute({
    method: "post",
    path: "/api/reports",
    tags: ["Reports"],
    summary: "File a draft report for a site and day",
    description:
      "Always a draft: a person approves it. Two foremen on one site file two reports; reports are never merged. " +
      "Keep what the foreman sent in `source_text`, whole.",
    request: { body: { content: { "application/json": { schema: CreateBody } } } },
    responses: { 200: ok("The report", ReportSchema), 400: fail("Unknown item or foreman"), 403: fail("No organisation"), 404: fail("Site not found") },
  });

  app.openapi(create, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const b = c.req.valid("json");
    if (!(await loadSite(o, b.site_id))) return c.json({ error: "Site not found" }, 404);
    const bad = (await checkItems(o, b.site_id, b)) ?? (await checkForeman(o, b));
    if (bad) return c.json({ error: bad }, 400);
    const id = uid();
    const ts = now();
    await run(
      `INSERT INTO reports (id, org_id, site_id, date, foreman_id, status, work, weather, ground, delays, instructions, incidents, notes,
                            source, source_text, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, o, b.site_id, b.date, b.foreman_id ?? null, cleanText(b.work, 20_000), clean(b.weather, 300), cleanText(b.ground, 2000),
        cleanText(b.delays, 5000), cleanText(b.instructions, 5000), cleanText(b.incidents, 5000), cleanText(b.notes, 20_000),
        b.source ?? "app", cleanText(b.source_text, 20_000), actor(c), ts, ts,
      ],
    );
    await writeLines(o, id, b);
    return c.json((await loadReport(o, id)) as never, 200);
  });

  const read = createRoute({
    method: "get",
    path: "/api/reports/{id}",
    tags: ["Reports"],
    summary: "One report with its crew, machines, quantities and photos",
    request: { params: Params },
    responses: { 200: ok("The report", ReportSchema), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(read, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const r = await loadReport(o, c.req.valid("param").id);
    if (!r) return c.json({ error: "Report not found" }, 404);
    return c.json(r as never, 200);
  });

  const update = createRoute({
    method: "patch",
    path: "/api/reports/{id}",
    tags: ["Reports"],
    summary: "Change a draft report",
    description: "Only drafts change. Text fields change when sent; `crew`, `equipment` and `quantities` replace their whole list when sent. An approved report answers 409.",
    request: { params: Params, body: { content: { "application/json": { schema: UpdateBody } } } },
    responses: {
      200: ok("The report", ReportSchema),
      400: fail("Unknown item or foreman"),
      403: fail("No organisation"),
      404: fail("Not found"),
      409: fail("The report is approved"),
    },
  });

  app.openapi(update, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    const r = await draftOf(o, id);
    if (!r) return c.json({ error: "Report not found" }, 404);
    if (r.status !== "draft") return c.json(LOCKED, 409);
    const bad = (await checkItems(o, r.site_id, b)) ?? (await checkForeman(o, b));
    if (bad) return c.json({ error: bad }, 400);
    const sets: string[] = ["updated_at = ?"];
    const args: unknown[] = [now()];
    if (b.date !== undefined) { sets.push("date = ?"); args.push(b.date); }
    if (b.foreman_id !== undefined) { sets.push("foreman_id = ?"); args.push(b.foreman_id); }
    if (b.weather !== undefined) { sets.push("weather = ?"); args.push(clean(b.weather, 300)); }
    if (b.source !== undefined) { sets.push("source = ?"); args.push(b.source); }
    for (const [k, max] of TEXT) {
      if (b[k] !== undefined) { sets.push(`${k} = ?`); args.push(cleanText(b[k] as string, max)); }
    }
    // The status in the WHERE: an approval landing between the read and this write wins.
    const w = await run(`UPDATE reports SET ${sets.join(", ")} WHERE org_id = ? AND id = ? AND status = 'draft'`, [...args, o, id]);
    if (!w.changes) return c.json(LOCKED, 409);
    await writeLines(o, id, b);
    return c.json((await loadReport(o, id)) as never, 200);
  });

  const approve = createRoute({
    method: "post",
    path: "/api/reports/{id}/approve",
    tags: ["Reports"],
    summary: "Approve a draft: it becomes part of the record",
    description:
      "A person's decision: an agent asks before calling this. After approval nothing in the report changes again. " +
      "Approving a correction replaces the report it corrects in every total.",
    request: { params: Params },
    responses: { 200: ok("The approved report", ReportSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("Already approved, or the corrected report already has an approved correction") },
  });

  app.openapi(approve, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const r = await draftOf(o, id);
    if (!r) return c.json({ error: "Report not found" }, 404);
    if (r.status !== "draft") return c.json({ error: "This report is already approved" }, 409);
    if (r.corrects_id) {
      const other = await get<{ id: string }>(
        `SELECT id FROM reports WHERE org_id = ? AND corrects_id = ? AND status = 'approved' AND id <> ? LIMIT 1`,
        [o, r.corrects_id, id],
      );
      if (other) return c.json({ error: `The report this corrects was already corrected by ${other.id}. Correct that one instead.` }, 409);
    }
    const ts = now();
    const w = await run(`UPDATE reports SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE org_id = ? AND id = ? AND status = 'draft'`, [
      actor(c), ts, ts, o, id,
    ]);
    if (!w.changes) return c.json({ error: "This report is already approved" }, 409);
    return c.json((await loadReport(o, id)) as never, 200);
  });

  const correct = createRoute({
    method: "post",
    path: "/api/reports/{id}/correct",
    tags: ["Reports"],
    summary: "Start a correction of an approved report",
    description:
      "Creates a draft that copies the approved report (text, crew, machines, quantities) and names it in `corrects_id`. Change the draft, then approve it: " +
      "from then on it counts and the original does not, while the original stays readable with a link to its correction. " +
      "If a draft correction already exists, it is returned instead of a second one. Photos stay on the original.",
    request: { params: Params },
    responses: { 200: ok("The draft correction", ReportSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("Only an approved report is corrected") },
  });

  app.openapi(correct, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const orig = await loadReport(o, id);
    if (!orig) return c.json({ error: "Report not found" }, 404);
    if (orig.status !== "approved") return c.json({ error: "This report is still a draft: change it directly." }, 409);
    if (orig.corrected_by) return c.json({ error: `This report was already corrected by ${orig.corrected_by}. Correct that one instead.` }, 409);
    const open = await get<{ id: string }>(`SELECT id FROM reports WHERE org_id = ? AND corrects_id = ? AND status = 'draft' LIMIT 1`, [o, id]);
    if (open) return c.json((await loadReport(o, open.id)) as never, 200);
    const nid = uid();
    const ts = now();
    await run(
      `INSERT INTO reports (id, org_id, site_id, date, foreman_id, status, work, weather, ground, delays, instructions, incidents, notes,
                            source, source_text, corrects_id, created_by, created_at, updated_at)
       SELECT ?, org_id, site_id, date, foreman_id, 'draft', work, weather, ground, delays, instructions, incidents, notes,
              source, source_text, id, ?, ?, ?
         FROM reports WHERE org_id = ? AND id = ?`,
      [nid, actor(c), ts, ts, o, id],
    );
    await writeLines(o, nid, {
      crew: orig.crew.map((l) => ({ role: l.role, company: l.company, workers: l.workers, hours: l.hours })),
      equipment: orig.equipment.map((l) => ({ name: l.name, hours: l.hours, idle_hours: l.idle_hours, note: l.note })),
      quantities: orig.quantities.map((l) => ({ item_id: l.item_id, quantity: l.quantity, location: l.location, note: l.note })),
    });
    return c.json((await loadReport(o, nid)) as never, 200);
  });

  const remove = createRoute({
    method: "delete",
    path: "/api/reports/{id}",
    tags: ["Reports"],
    summary: "Delete a draft report",
    description: "Approved reports are never deleted. The draft's photos stay on the site, unattached.",
    request: { params: Params },
    responses: { 200: ok("Deleted", OkSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("The report is approved") },
  });

  app.openapi(remove, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const r = await draftOf(o, id);
    if (!r) return c.json({ error: "Report not found" }, 404);
    if (r.status !== "draft") return c.json({ error: "Approved reports are part of the record and are never deleted. Correct it instead." }, 409);
    const w = await run(`DELETE FROM reports WHERE org_id = ? AND id = ? AND status = 'draft'`, [o, id]);
    if (!w.changes) return c.json(LOCKED, 409);
    for (const t of ["report_crew", "report_equipment", "report_quantities"]) await run(`DELETE FROM ${t} WHERE org_id = ? AND report_id = ?`, [o, id]);
    await run(`UPDATE photos SET report_id = NULL WHERE org_id = ? AND report_id = ?`, [o, id]);
    return c.json({ ok: true }, 200);
  });
}

