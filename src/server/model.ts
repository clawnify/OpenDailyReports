// Shapes the API returns, and the reads more than one route needs.

import { z } from "@clawnify/app";
import { get, query } from "./db.js";
import { chunks, marks, MEASURES, REPORT_STATUSES, SITE_STATUSES, SOURCES } from "./env.js";

export const SiteSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    client: z.string(),
    location: z.string(),
    reference: z.string().openapi({ description: "The client's contract or tender reference" }),
    status: z.enum(SITE_STATUSES),
    notes: z.string(),
    created_at: z.string(),
    updated_at: z.string(),
    item_count: z.number(),
    report_count: z.number(),
    last_report_date: z.string().nullable(),
    drafts: z.number().openapi({ description: "Reports waiting for approval" }),
  })
  .openapi("Site");

export const ItemSchema = z
  .object({
    id: z.string(),
    site_id: z.string(),
    code: z.string(),
    description: z.string(),
    measure: z.enum(MEASURES).openapi({ description: "quantity: measured in `unit`. percent: lump-sum work, measured in percent of the item." }),
    unit: z.string(),
    contract_qty: z.number().openapi({ description: "The contract quantity; 100 for a percent item" }),
    position: z.number(),
  })
  .openapi("Item");

export const ForemanSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    phone: z.string().openapi({ description: "Digits only, with country code" }),
    active: z.number(),
    sites: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(SITE_STATUSES) })),
  })
  .openapi("Foreman");

export const CrewSchema = z
  .object({ role: z.string(), company: z.string(), workers: z.number(), hours: z.number().openapi({ description: "Hours each" }) })
  .openapi("CrewLine");

export const EquipmentSchema = z
  .object({ name: z.string(), hours: z.number(), idle_hours: z.number().openapi({ description: "Hours it stood still" }), note: z.string() })
  .openapi("EquipmentLine");

export const QuantitySchema = z
  .object({
    item_id: z.string(),
    code: z.string(),
    description: z.string(),
    measure: z.enum(MEASURES),
    unit: z.string(),
    quantity: z.number(),
    location: z.string(),
    note: z.string(),
  })
  .openapi("QuantityLine");

export const PhotoSchema = z
  .object({
    id: z.string(),
    site_id: z.string().nullable(),
    report_id: z.string().nullable(),
    foreman_id: z.string().nullable(),
    taken_on: z.string(),
    caption: z.string(),
    name: z.string(),
    content_type: z.string(),
    size: z.number(),
    uploaded_by: z.string(),
    created_at: z.string(),
    url: z.string().openapi({ description: "GET it to see the photo; add ?download=1 to save it" }),
  })
  .openapi("Photo");

export const ReportSummarySchema = z
  .object({
    id: z.string(),
    site_id: z.string(),
    site_name: z.string(),
    date: z.string(),
    foreman_id: z.string().nullable(),
    foreman_name: z.string(),
    status: z.enum(REPORT_STATUSES),
    work: z.string(),
    weather: z.string(),
    source: z.enum(SOURCES),
    corrects_id: z.string().nullable(),
    corrected_by: z.string().nullable().openapi({ description: "The approved report that replaces this one, if it was corrected" }),
    approved_by: z.string(),
    approved_at: z.string().nullable(),
    created_by: z.string(),
    created_at: z.string(),
    updated_at: z.string(),
    workers: z.number(),
    photo_count: z.number(),
  })
  .openapi("ReportSummary");

export const ReportSchema = ReportSummarySchema.extend({
  ground: z.string(),
  delays: z.string(),
  instructions: z.string(),
  incidents: z.string(),
  notes: z.string(),
  source_text: z.string().openapi({ description: "What the foreman sent, as written" }),
  crew: z.array(CrewSchema),
  equipment: z.array(EquipmentSchema),
  quantities: z.array(QuantitySchema),
  photos: z.array(PhotoSchema),
}).openapi("Report");

export type Site = z.infer<typeof SiteSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type ReportSummary = z.infer<typeof ReportSummarySchema>;
export type Report = z.infer<typeof ReportSchema>;

export const SITE_SELECT = `
  SELECT s.id, s.name, s.client, s.location, s.reference, s.status, s.notes, s.created_at, s.updated_at,
    (SELECT COUNT(*) FROM items i WHERE i.org_id = s.org_id AND i.site_id = s.id) AS item_count,
    (SELECT COUNT(*) FROM reports r WHERE r.org_id = s.org_id AND r.site_id = s.id) AS report_count,
    (SELECT MAX(date) FROM reports r WHERE r.org_id = s.org_id AND r.site_id = s.id) AS last_report_date,
    (SELECT COUNT(*) FROM reports r WHERE r.org_id = s.org_id AND r.site_id = s.id AND r.status = 'draft') AS drafts
  FROM sites s`;

export async function loadSite(org: string, id: string): Promise<Site | undefined> {
  return get<Site>(`${SITE_SELECT} WHERE s.org_id = ? AND s.id = ?`, [org, id]);
}

export async function loadItems(org: string, siteId: string): Promise<Item[]> {
  return query<Item>(
    `SELECT id, site_id, code, description, measure, unit, contract_qty, position
       FROM items WHERE org_id = ? AND site_id = ? ORDER BY position, code LIMIT 1000`,
    [org, siteId],
  );
}

/**
 * A report row with what a list needs. `corrected_by` is the approved report
 * that names this one in `corrects_id`: once it exists, this one no longer
 * counts in any total.
 */
function reportSelect(extra = "") {
  return `
  SELECT r.id, r.site_id, s.name AS site_name, r.date, r.foreman_id, COALESCE(f.name, '') AS foreman_name,
    r.status, r.work, r.weather, r.source, r.corrects_id,${extra}
    (SELECT c.id FROM reports c WHERE c.org_id = r.org_id AND c.corrects_id = r.id AND c.status = 'approved' LIMIT 1) AS corrected_by,
    r.approved_by, r.approved_at, r.created_by, r.created_at, r.updated_at,
    (SELECT COALESCE(SUM(workers), 0) FROM report_crew w WHERE w.org_id = r.org_id AND w.report_id = r.id) AS workers,
    (SELECT COUNT(*) FROM photos p WHERE p.org_id = r.org_id AND p.report_id = r.id) AS photo_count
  FROM reports r
  JOIN sites s ON s.org_id = r.org_id AND s.id = r.site_id
  LEFT JOIN foremen f ON f.org_id = r.org_id AND f.id = r.foreman_id`;
}

export const REPORT_SELECT = reportSelect();
const REPORT_DETAIL_SELECT = reportSelect(" r.ground, r.delays, r.instructions, r.incidents, r.notes, r.source_text,");

/** Approved and not replaced by an approved correction: the reports every total counts. */
export const COUNTS = `r.status = 'approved'
  AND NOT EXISTS (SELECT 1 FROM reports c WHERE c.org_id = r.org_id AND c.corrects_id = r.id AND c.status = 'approved')`;

export function photoShape<T extends { id: string; storage_key?: string }>(p: T) {
  const { storage_key: _key, ...rest } = p;
  return { ...rest, url: `/api/photos/${p.id}` };
}

export const PHOTO_COLS = "id, site_id, report_id, foreman_id, taken_on, caption, name, content_type, size, storage_key, uploaded_by, created_at";

export async function loadReport(org: string, id: string): Promise<Report | undefined> {
  const r = await get<ReportSummary & Record<string, unknown>>(
    `${REPORT_DETAIL_SELECT} WHERE r.org_id = ? AND r.id = ?`,
    [org, id],
  );
  if (!r) return undefined;
  const [crew, equipment, quantities, photos] = await Promise.all([
    query(`SELECT role, company, workers, hours FROM report_crew WHERE org_id = ? AND report_id = ? ORDER BY position`, [org, id]),
    query(`SELECT name, hours, idle_hours, note FROM report_equipment WHERE org_id = ? AND report_id = ? ORDER BY position`, [org, id]),
    query(
      `SELECT q.item_id, i.code, i.description, i.measure, i.unit, q.quantity, q.location, q.note
         FROM report_quantities q JOIN items i ON i.org_id = q.org_id AND i.id = q.item_id
        WHERE q.org_id = ? AND q.report_id = ? ORDER BY q.position`,
      [org, id],
    ),
    query<{ id: string; storage_key: string }>(
      `SELECT ${PHOTO_COLS} FROM photos WHERE org_id = ? AND report_id = ? ORDER BY created_at LIMIT 200`,
      [org, id],
    ),
  ]);
  return { ...(r as unknown as Report), crew, equipment, quantities, photos: photos.map(photoShape) } as Report;
}

/** The active sites a foreman reports for. */
export async function foremanSites(org: string, foremanIds: string[]) {
  const out: { foreman_id: string; id: string; name: string; status: string }[] = [];
  for (const ids of chunks(foremanIds)) {
    out.push(
      ...(await query<{ foreman_id: string; id: string; name: string; status: string }>(
        `SELECT sf.foreman_id, s.id, s.name, s.status FROM site_foremen sf
           JOIN sites s ON s.org_id = sf.org_id AND s.id = sf.site_id
          WHERE sf.org_id = ? AND sf.foreman_id IN (${marks(ids.length)})
          ORDER BY s.status, s.name`,
        [org, ...ids],
      )),
    );
  }
  return out;
}
