// OpenDailyReports: the API.
//
// `createApp` brings the OpenAPI router, the per-request database wiring, and
// the two discovery routes (`/api/openapi.json`, `/llms.txt`) that let the org's
// agent learn this API without anyone writing it down twice.

import { createApp, orgId, widgets } from "@clawnify/app";
import { get, query } from "./db.js";
import type { Env } from "./env.js";
import { registerForemen } from "./routes/foremen.js";
import { registerPhotos } from "./routes/photos.js";
import { registerReports } from "./routes/reports.js";
import { registerSites } from "./routes/sites.js";

const app = createApp<Env>({
  title: "OpenDailyReports",
  version: "1.0.0",
  description:
    "A contractor's daily reports, per site and day: who worked, which machines ran, the weather as observed, what was done and how much of each contract item, with photos. " +
    "A report is a draft until a person approves it; an approved report never changes, and a mistake is fixed by a correction that replaces it in every total. " +
    "Progress per item comes from approved reports only.",
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message || String(err) }, 500);
});

registerReports(app);
registerSites(app);
registerForemen(app);
registerPhotos(app);

widgets(app, async (c) => {
  const o = orgId(c);
  if (!o) return [];
  const today = new Date().toISOString().slice(0, 10);
  const [drafts, missing] = await Promise.all([
    get<{ n: number }>(`SELECT COUNT(*) AS n FROM reports WHERE org_id = ? AND status = 'draft'`, [o]),
    query<{ id: string; name: string }>(
      `SELECT s.id, s.name FROM sites s
        WHERE s.org_id = ? AND s.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.org_id = s.org_id AND r.site_id = s.id AND r.date = ?)
        ORDER BY s.name LIMIT 5`,
      [o, today],
    ),
  ]);
  return [
    { key: "to-approve", kind: "metric", title: "Reports to approve", value: drafts?.n ?? 0, at: "/reports?status=draft", icon: "file-text", color: "amber" },
    {
      key: "no-report-today",
      kind: "list",
      title: "No report yet today",
      at: "/",
      icon: "building-2",
      color: "blue",
      items: missing.map((s) => ({ label: s.name.slice(0, 80), at: `/sites/${s.id}` })),
    },
  ];
});

export default app;
