// Sites, their bill of quantities, who reports for them, and their progress.

import { createRoute, PageQuery, pageParams, pagedResponse, z } from "@clawnify/app";
import { get, query, run } from "../db.js";
import { clean, cleanText, Day, fail, MEASURES, NO_ORG, now, ok, OkSchema, org, SITE_STATUSES, uid, type App } from "../env.js";
import { COUNTS, ItemSchema, loadItems, loadSite, SITE_SELECT, SiteSchema } from "../model.js";

const MAX_ITEMS = 500;

const NewItem = z
  .object({
    code: z.string().max(40).optional(),
    description: z.string().min(1).max(300),
    measure: z.enum(MEASURES).optional().openapi({ description: "Default quantity. Use percent for lump-sum work." }),
    unit: z.string().max(20).optional().openapi({ example: "m²" }),
    contract_qty: z.number().min(0).max(1e12).optional().openapi({ description: "Ignored for a percent item, which is always 100" }),
  })
  .openapi("NewItem");

const CreateBody = z.object({
  name: z.string().min(1).max(160),
  client: z.string().max(160).optional(),
  location: z.string().max(240).optional(),
  reference: z.string().max(120).optional(),
  status: z.enum(SITE_STATUSES).optional(),
  notes: z.string().max(20_000).optional(),
  items: z.array(NewItem).max(MAX_ITEMS).optional().openapi({ description: "The bill of quantities, in order. Optional: items can be added later." }),
});

const UpdateBody = z.object({
  name: z.string().min(1).max(160).optional(),
  client: z.string().max(160).optional(),
  location: z.string().max(240).optional(),
  reference: z.string().max(120).optional(),
  status: z.enum(SITE_STATUSES).optional(),
  notes: z.string().max(20_000).optional(),
});

const SiteDetail = SiteSchema.extend({
  items: z.array(ItemSchema),
  foremen: z.array(z.object({ id: z.string(), name: z.string(), phone: z.string() })),
}).openapi("SiteDetail");

const ProgressItem = ItemSchema.extend({
  done_to_date: z.number().openapi({ description: "Sum of approved quantities up to `to`" }),
  done_in_period: z.number().openapi({ description: "Sum of approved quantities from `from` to `to`" }),
  percent: z.number().nullable().openapi({ description: "done_to_date over contract_qty, in percent; null without a contract quantity" }),
  pending: z.number().openapi({ description: "Quantities in draft reports up to `to`, not counted yet" }),
}).openapi("ProgressItem");

const Progress = z
  .object({
    site: SiteSchema,
    from: z.string().nullable(),
    to: z.string(),
    items: z.array(ProgressItem),
    reports_in_period: z.number(),
    days_reported: z.number().openapi({ description: "Distinct days with an approved report in the period" }),
  })
  .openapi("Progress");

const Params = z.object({ id: z.string() });

async function detail(o: string, id: string) {
  const s = await loadSite(o, id);
  if (!s) return undefined;
  const [items, foremen] = await Promise.all([
    loadItems(o, id),
    query<{ id: string; name: string; phone: string }>(
      `SELECT f.id, f.name, f.phone FROM site_foremen sf JOIN foremen f ON f.org_id = sf.org_id AND f.id = sf.foreman_id
        WHERE sf.org_id = ? AND sf.site_id = ? ORDER BY f.name`,
      [o, id],
    ),
  ]);
  return { ...s, items, foremen };
}

async function insertItem(o: string, siteId: string, it: z.infer<typeof NewItem>, position: number) {
  const ts = now();
  const measure = it.measure ?? "quantity";
  const id = uid();
  await run(
    `INSERT INTO items (id, org_id, site_id, code, description, measure, unit, contract_qty, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, o, siteId, clean(it.code, 40), clean(it.description, 300), measure,
      measure === "percent" ? "" : clean(it.unit, 20), measure === "percent" ? 100 : (it.contract_qty ?? 0), position, ts, ts,
    ],
  );
  return id;
}

export function registerSites(app: App) {
  const list = createRoute({
    method: "get",
    path: "/api/sites",
    tags: ["Sites"],
    summary: "Sites, one page at a time",
    description: "Active first, then by name.",
    request: { query: PageQuery.extend({ status: z.enum(SITE_STATUSES).optional() }) },
    responses: { 200: pagedResponse("items", SiteSchema), 403: fail("No organisation") },
  });

  app.openapi(list, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const q = c.req.valid("query");
    const { page, limit, offset, search } = pageParams(q);
    const where = ["s.org_id = ?"];
    const args: unknown[] = [o];
    if (q.status) {
      where.push("s.status = ?");
      args.push(q.status);
    }
    if (search) {
      where.push("(s.name LIKE ? OR s.client LIKE ? OR s.location LIKE ? OR s.reference LIKE ?)");
      args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    const clause = where.join(" AND ");
    const total = (await get<{ n: number }>(`SELECT COUNT(*) AS n FROM sites s WHERE ${clause}`, args))?.n ?? 0;
    const items = await query(`${SITE_SELECT} WHERE ${clause} ORDER BY s.status = 'done', s.name LIMIT ? OFFSET ?`, [...args, limit, offset]);
    return c.json({ items, total, page, limit } as never, 200);
  });

  const create = createRoute({
    method: "post",
    path: "/api/sites",
    tags: ["Sites"],
    summary: "Create a site, optionally with its bill of quantities",
    request: { body: { content: { "application/json": { schema: CreateBody } } } },
    responses: { 200: ok("The new site", SiteDetail), 403: fail("No organisation") },
  });

  app.openapi(create, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const b = c.req.valid("json");
    const id = uid();
    const ts = now();
    await run(
      `INSERT INTO sites (id, org_id, name, client, location, reference, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, o, clean(b.name, 160), clean(b.client, 160), clean(b.location, 240), clean(b.reference, 120), b.status ?? "active", cleanText(b.notes, 20_000), ts, ts],
    );
    for (const [i, it] of (b.items ?? []).entries()) await insertItem(o, id, it, i);
    return c.json((await detail(o, id)) as never, 200);
  });

  const read = createRoute({
    method: "get",
    path: "/api/sites/{id}",
    tags: ["Sites"],
    summary: "One site with its bill of quantities and its foremen",
    request: { params: Params },
    responses: { 200: ok("The site", SiteDetail), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(read, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const d = await detail(o, c.req.valid("param").id);
    if (!d) return c.json({ error: "Site not found" }, 404);
    return c.json(d as never, 200);
  });

  const update = createRoute({
    method: "patch",
    path: "/api/sites/{id}",
    tags: ["Sites"],
    summary: "Change a site's details, or close it",
    description: "Partial: only the fields sent change. A closed site (`done`) keeps its reports.",
    request: { params: Params, body: { content: { "application/json": { schema: UpdateBody } } } },
    responses: { 200: ok("The site", SiteDetail), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(update, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    const sets: string[] = [];
    const args: unknown[] = [];
    if (b.name !== undefined) { sets.push("name = ?"); args.push(clean(b.name, 160)); }
    if (b.client !== undefined) { sets.push("client = ?"); args.push(clean(b.client, 160)); }
    if (b.location !== undefined) { sets.push("location = ?"); args.push(clean(b.location, 240)); }
    if (b.reference !== undefined) { sets.push("reference = ?"); args.push(clean(b.reference, 120)); }
    if (b.status !== undefined) { sets.push("status = ?"); args.push(b.status); }
    if (b.notes !== undefined) { sets.push("notes = ?"); args.push(cleanText(b.notes, 20_000)); }
    sets.push("updated_at = ?");
    args.push(now());
    const r = await run(`UPDATE sites SET ${sets.join(", ")} WHERE org_id = ? AND id = ?`, [...args, o, id]);
    if (!r.changes) return c.json({ error: "Site not found" }, 404);
    return c.json((await detail(o, id)) as never, 200);
  });

  const remove = createRoute({
    method: "delete",
    path: "/api/sites/{id}",
    tags: ["Sites"],
    summary: "Delete a site that has no approved reports",
    description: "A site with approved reports is part of the record: close it (status done) instead. Draft reports, items and photos go with the site.",
    request: { params: Params },
    responses: { 200: ok("Deleted", OkSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("The site has approved reports") },
  });

  app.openapi(remove, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    if (!(await loadSite(o, id))) return c.json({ error: "Site not found" }, 404);
    const approved = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM reports WHERE org_id = ? AND site_id = ? AND status = 'approved'`, [o, id]);
    if (approved?.n) return c.json({ error: `This site has ${approved.n} approved reports and they are part of the record. Close the site instead (status done).` }, 409);
    const bucket = c.env.UPLOADS;
    for (;;) {
      const batch = await query<{ id: string; storage_key: string }>(`SELECT id, storage_key FROM photos WHERE org_id = ? AND site_id = ? LIMIT 80`, [o, id]);
      if (!batch.length) break;
      if (bucket) await bucket.delete(batch.map((p) => p.storage_key));
      for (const p of batch) await run(`DELETE FROM photos WHERE org_id = ? AND id = ?`, [o, p.id]);
    }
    for (const t of ["report_crew", "report_equipment", "report_quantities"]) {
      await run(`DELETE FROM ${t} WHERE org_id = ? AND report_id IN (SELECT id FROM reports WHERE org_id = ? AND site_id = ?)`, [o, o, id]);
    }
    await run(`DELETE FROM reports WHERE org_id = ? AND site_id = ?`, [o, id]);
    await run(`DELETE FROM items WHERE org_id = ? AND site_id = ?`, [o, id]);
    await run(`DELETE FROM site_foremen WHERE org_id = ? AND site_id = ?`, [o, id]);
    await run(`DELETE FROM sites WHERE org_id = ? AND id = ?`, [o, id]);
    return c.json({ ok: true }, 200);
  });

  // ── Bill of quantities ────────────────────────────────────────────

  const addItem = createRoute({
    method: "post",
    path: "/api/sites/{id}/items",
    tags: ["Items"],
    summary: "Add items to a site's bill of quantities",
    request: { params: Params, body: { content: { "application/json": { schema: z.object({ items: z.array(NewItem).min(1).max(MAX_ITEMS) }) } } } },
    responses: { 200: ok("The site's items", z.object({ items: z.array(ItemSchema) })), 403: fail("No organisation"), 404: fail("Site not found") },
  });

  app.openapi(addItem, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    if (!(await loadSite(o, id))) return c.json({ error: "Site not found" }, 404);
    const last = await get<{ p: number | null }>(`SELECT MAX(position) AS p FROM items WHERE org_id = ? AND site_id = ?`, [o, id]);
    let pos = (last?.p ?? -1) + 1;
    for (const it of c.req.valid("json").items) await insertItem(o, id, it, pos++);
    return c.json({ items: await loadItems(o, id) } as never, 200);
  });

  const editItem = createRoute({
    method: "patch",
    path: "/api/items/{id}",
    tags: ["Items"],
    summary: "Change an item",
    description: "Changing the unit or measure of an item that already has quantities would change what those quantities mean, so it is refused; the description, code and contract quantity can change.",
    request: { params: Params, body: { content: { "application/json": { schema: NewItem.partial() } } } },
    responses: { 200: ok("The item", ItemSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("The item has quantities") },
  });

  app.openapi(editItem, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    const it = await get<{ measure: string; unit: string }>(`SELECT measure, unit FROM items WHERE org_id = ? AND id = ?`, [o, id]);
    if (!it) return c.json({ error: "Item not found" }, 404);
    const changesMeaning = (b.measure !== undefined && b.measure !== it.measure) || (b.unit !== undefined && clean(b.unit, 20) !== it.unit);
    if (changesMeaning) {
      const used = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM report_quantities WHERE org_id = ? AND item_id = ?`, [o, id]);
      if (used?.n) return c.json({ error: "This item already has quantities in reports, so its unit and measure cannot change. Add a new item instead." }, 409);
    }
    const sets: string[] = [];
    const args: unknown[] = [];
    if (b.code !== undefined) { sets.push("code = ?"); args.push(clean(b.code, 40)); }
    if (b.description !== undefined) { sets.push("description = ?"); args.push(clean(b.description, 300)); }
    if (b.measure !== undefined) { sets.push("measure = ?"); args.push(b.measure); }
    const measure = b.measure ?? it.measure;
    if (measure === "percent") { sets.push("unit = ''", "contract_qty = 100"); }
    else {
      if (b.unit !== undefined) { sets.push("unit = ?"); args.push(clean(b.unit, 20)); }
      if (b.contract_qty !== undefined) { sets.push("contract_qty = ?"); args.push(b.contract_qty); }
    }
    sets.push("updated_at = ?");
    args.push(now());
    await run(`UPDATE items SET ${sets.join(", ")} WHERE org_id = ? AND id = ?`, [...args, o, id]);
    return c.json((await get(`SELECT id, site_id, code, description, measure, unit, contract_qty, position FROM items WHERE org_id = ? AND id = ?`, [o, id])) as never, 200);
  });

  const removeItem = createRoute({
    method: "delete",
    path: "/api/items/{id}",
    tags: ["Items"],
    summary: "Delete an item that no report uses",
    request: { params: Params },
    responses: { 200: ok("Deleted", OkSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("The item has quantities") },
  });

  app.openapi(removeItem, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const used = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM report_quantities WHERE org_id = ? AND item_id = ?`, [o, id]);
    if (used?.n) return c.json({ error: "Reports record quantities against this item, so it cannot be deleted." }, 409);
    const r = await run(`DELETE FROM items WHERE org_id = ? AND id = ?`, [o, id]);
    if (!r.changes) return c.json({ error: "Item not found" }, 404);
    return c.json({ ok: true }, 200);
  });

  // ── Progress ──────────────────────────────────────────────────────

  const progress = createRoute({
    method: "get",
    path: "/api/sites/{id}/progress",
    tags: ["Sites"],
    summary: "Progress per item, from approved reports",
    description:
      "For each item of the bill of quantities: the approved quantity up to `to`, the quantity in the period `from`..`to`, and the percent of the contract quantity. " +
      "Only approved reports count, and a report replaced by an approved correction counts no more. Quantities still in drafts are shown apart as `pending`. " +
      "This is the basis of a progress report (SAL) for the client.",
    request: { params: Params, query: z.object({ from: Day.optional(), to: Day.optional() }) },
    responses: { 200: ok("Progress", Progress), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(progress, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const q = c.req.valid("query");
    const site = await loadSite(o, id);
    if (!site) return c.json({ error: "Site not found" }, 404);
    const to = q.to ?? new Date().toISOString().slice(0, 10);
    const from = q.from ?? null;
    const items = await loadItems(o, id);
    const sums = await query<{ item_id: string; to_date: number; in_period: number }>(
      `SELECT q.item_id, SUM(q.quantity) AS to_date,
              SUM(CASE WHEN ? IS NULL OR r.date >= ? THEN q.quantity ELSE 0 END) AS in_period
         FROM report_quantities q JOIN reports r ON r.org_id = q.org_id AND r.id = q.report_id
        WHERE q.org_id = ? AND r.site_id = ? AND r.date <= ? AND ${COUNTS}
        GROUP BY q.item_id`,
      [from, from, o, id, to],
    );
    const pending = await query<{ item_id: string; n: number }>(
      `SELECT q.item_id, SUM(q.quantity) AS n
         FROM report_quantities q JOIN reports r ON r.org_id = q.org_id AND r.id = q.report_id
        WHERE q.org_id = ? AND r.site_id = ? AND r.date <= ? AND r.status = 'draft'
        GROUP BY q.item_id`,
      [o, id, to],
    );
    const days = await get<{ reports: number; days: number }>(
      `SELECT COUNT(*) AS reports, COUNT(DISTINCT r.date) AS days FROM reports r
        WHERE r.org_id = ? AND r.site_id = ? AND r.date <= ? AND (? IS NULL OR r.date >= ?) AND ${COUNTS}`,
      [o, id, to, from, from],
    );
    const byItem = new Map(sums.map((s) => [s.item_id, s]));
    const pend = new Map(pending.map((p) => [p.item_id, p.n]));
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return c.json(
      {
        site,
        from,
        to,
        items: items.map((it) => {
          const s = byItem.get(it.id);
          const done = round(s?.to_date ?? 0);
          return {
            ...it,
            done_to_date: done,
            done_in_period: round(s?.in_period ?? 0),
            percent: it.contract_qty > 0 ? Math.round((done / it.contract_qty) * 1000) / 10 : null,
            pending: round(pend.get(it.id) ?? 0),
          };
        }),
        reports_in_period: days?.reports ?? 0,
        days_reported: days?.days ?? 0,
      } as never,
      200,
    );
  });
}
