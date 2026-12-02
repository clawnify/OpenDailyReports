// Foremen: the people who report from site, and which sites they report for.
// Most are not members of the workspace; they write to the agent from their
// phone, and the phone number is how a message finds its person and its site.

import { createRoute, z } from "@clawnify/app";
import { get, query, run } from "../db.js";
import { clean, fail, marks, NO_ORG, now, ok, OkSchema, org, phoneDigits, uid, type App } from "../env.js";
import { foremanSites, ForemanSchema } from "../model.js";

const Body = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().max(40).optional().openapi({ description: "With country code. Spaces and + are fine; digits are kept." }),
  active: z.boolean().optional(),
  site_ids: z.array(z.string()).max(50).optional().openapi({ description: "The sites they report for. Replaces the list when sent." }),
});

const Lookup = z
  .object({
    foreman: ForemanSchema.nullable(),
    site: z.object({ id: z.string(), name: z.string() }).nullable().openapi({
      description: "The one active site this foreman reports for. Null when they report for none or for several: ask them which.",
    }),
  })
  .openapi("ForemanLookup");

async function withSites(o: string, rows: { id: string; name: string; phone: string; active: number }[]) {
  const sites = await foremanSites(o, rows.map((r) => r.id));
  return rows.map((r) => ({
    ...r,
    sites: sites.filter((s) => s.foreman_id === r.id).map(({ id, name, status }) => ({ id, name, status })),
  }));
}

async function setSites(o: string, foremanId: string, siteIds: string[]) {
  const ids = [...new Set(siteIds)];
  const known = ids.length
    ? await query<{ id: string }>(`SELECT id FROM sites WHERE org_id = ? AND id IN (${marks(ids.length)})`, [o, ...ids])
    : [];
  if (known.length !== ids.length) return false;
  await run(`DELETE FROM site_foremen WHERE org_id = ? AND foreman_id = ?`, [o, foremanId]);
  const ts = now();
  for (const s of ids) await run(`INSERT INTO site_foremen (org_id, site_id, foreman_id, created_at) VALUES (?, ?, ?, ?)`, [o, s, foremanId, ts]);
  return true;
}

export function registerForemen(app: App) {
  const list = createRoute({
    method: "get",
    path: "/api/foremen",
    tags: ["Foremen"],
    summary: "Every foreman, with the sites they report for",
    responses: { 200: ok("Foremen", z.object({ items: z.array(ForemanSchema) })), 403: fail("No organisation") },
  });

  app.openapi(list, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const rows = await query<{ id: string; name: string; phone: string; active: number }>(
      `SELECT id, name, phone, active FROM foremen WHERE org_id = ? ORDER BY active DESC, name LIMIT 500`,
      [o],
    );
    return c.json({ items: await withSites(o, rows) } as never, 200);
  });

  const lookup = createRoute({
    method: "get",
    path: "/api/foremen/lookup",
    tags: ["Foremen"],
    summary: "Who sent this, and for which site",
    description:
      "Call this with the sender's phone number before filing anything they send. It answers the foreman and, when they report for exactly one active site, that site. " +
      "No foreman: ask the person who they are, or ask the office. No site: ask them which site it is.",
    request: { query: z.object({ phone: z.string().min(4).max(40) }) },
    responses: { 200: ok("The foreman and their site", Lookup), 403: fail("No organisation") },
  });

  app.openapi(lookup, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const digits = phoneDigits(c.req.valid("query").phone);
    // Match on the last nine digits too, so a number saved without its country code still matches.
    const row = await get<{ id: string; name: string; phone: string; active: number }>(
      `SELECT id, name, phone, active FROM foremen
        WHERE org_id = ? AND phone <> '' AND (phone = ? OR substr(phone, -9) = substr(?, -9))
        ORDER BY phone = ? DESC, active DESC LIMIT 1`,
      [o, digits, digits, digits],
    );
    if (!row) return c.json({ foreman: null, site: null } as never, 200);
    const [f] = await withSites(o, [row]);
    const active = f.sites.filter((s) => s.status === "active");
    return c.json({ foreman: f, site: active.length === 1 ? { id: active[0].id, name: active[0].name } : null } as never, 200);
  });

  const create = createRoute({
    method: "post",
    path: "/api/foremen",
    tags: ["Foremen"],
    summary: "Add a foreman",
    request: { body: { content: { "application/json": { schema: Body } } } },
    responses: { 200: ok("The foreman", ForemanSchema), 400: fail("Unknown site"), 403: fail("No organisation") },
  });

  app.openapi(create, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const b = c.req.valid("json");
    const id = uid();
    const ts = now();
    await run(`INSERT INTO foremen (id, org_id, name, phone, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      id, o, clean(b.name, 120), phoneDigits(b.phone), b.active === false ? 0 : 1, ts, ts,
    ]);
    if (b.site_ids && !(await setSites(o, id, b.site_ids))) {
      await run(`DELETE FROM foremen WHERE org_id = ? AND id = ?`, [o, id]);
      return c.json({ error: "One of those sites does not exist" }, 400);
    }
    const [f] = await withSites(o, [{ id, name: clean(b.name, 120), phone: phoneDigits(b.phone), active: b.active === false ? 0 : 1 }]);
    return c.json(f as never, 200);
  });

  const update = createRoute({
    method: "patch",
    path: "/api/foremen/{id}",
    tags: ["Foremen"],
    summary: "Change a foreman, or the sites they report for",
    request: { params: z.object({ id: z.string() }), body: { content: { "application/json": { schema: Body.partial() } } } },
    responses: { 200: ok("The foreman", ForemanSchema), 400: fail("Unknown site"), 403: fail("No organisation"), 404: fail("Not found") },
  });

  app.openapi(update, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const b = c.req.valid("json");
    if (!(await get(`SELECT id FROM foremen WHERE org_id = ? AND id = ?`, [o, id]))) return c.json({ error: "Foreman not found" }, 404);
    if (b.site_ids && !(await setSites(o, id, b.site_ids))) return c.json({ error: "One of those sites does not exist" }, 400);
    const sets: string[] = ["updated_at = ?"];
    const args: unknown[] = [now()];
    if (b.name !== undefined) { sets.push("name = ?"); args.push(clean(b.name, 120)); }
    if (b.phone !== undefined) { sets.push("phone = ?"); args.push(phoneDigits(b.phone)); }
    if (b.active !== undefined) { sets.push("active = ?"); args.push(b.active ? 1 : 0); }
    await run(`UPDATE foremen SET ${sets.join(", ")} WHERE org_id = ? AND id = ?`, [...args, o, id]);
    const row = await get<{ id: string; name: string; phone: string; active: number }>(`SELECT id, name, phone, active FROM foremen WHERE org_id = ? AND id = ?`, [o, id]);
    const [f] = await withSites(o, [row!]);
    return c.json(f as never, 200);
  });

  const remove = createRoute({
    method: "delete",
    path: "/api/foremen/{id}",
    tags: ["Foremen"],
    summary: "Remove a foreman who has filed nothing",
    description: "A foreman named on reports or photos stays on the record: set active to false instead.",
    request: { params: z.object({ id: z.string() }) },
    responses: { 200: ok("Deleted", OkSchema), 403: fail("No organisation"), 404: fail("Not found"), 409: fail("Named on reports") },
  });

  app.openapi(remove, async (c) => {
    const o = org(c);
    if (!o) return c.json(NO_ORG, 403);
    const { id } = c.req.valid("param");
    const used = await get<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM reports WHERE org_id = ? AND foreman_id = ?) + (SELECT COUNT(*) FROM photos WHERE org_id = ? AND foreman_id = ?) AS n`,
      [o, id, o, id],
    );
    if (used?.n) return c.json({ error: "This foreman is named on reports or photos. Set them inactive instead." }, 409);
    const r = await run(`DELETE FROM foremen WHERE org_id = ? AND id = ?`, [o, id]);
    if (!r.changes) return c.json({ error: "Foreman not found" }, 404);
    await run(`DELETE FROM site_foremen WHERE org_id = ? AND foreman_id = ?`, [o, id]);
    return c.json({ ok: true }, 200);
  });
}
