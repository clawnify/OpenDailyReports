import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const r = await fetch(path, {
    method,
    headers: body && !isForm ? { "Content-Type": "application/json" } : {},
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const text = await r.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`The server answered ${r.status}`);
  }
  if (!r.ok) throw new Error(errorText(data) || "That did not work");
  return data as T;
}

/** The API's own message, or the first validation issue in plain words. */
function errorText(data: unknown): string {
  const d = data as { error?: unknown; issues?: { message?: string }[] };
  if (typeof d?.error === "string") return d.error;
  const issue = (d?.error as { issues?: { message?: string }[] })?.issues?.[0] ?? d?.issues?.[0];
  return issue?.message ?? "";
}

// ── A tiny store: one value, many subscribers ─────────────────────

function store<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      subs.forEach((f) => f());
    },
    use(): T {
      return useSyncExternalStore(
        (f) => {
          subs.add(f);
          return () => subs.delete(f);
        },
        () => value,
      );
    },
  };
}

/** Bumped after every write (ours, or the dashboard chat's), so open screens re-read. */
export const version = store(0);
export const refresh = () => version.set(version.get() + 1);

export const toast = store<{ text: string; err?: boolean } | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, err = false) {
  toast.set({ text, err });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(null), 3200);
}

/** A write from the UI: on success refresh every open screen; on failure say why. */
export async function act<T = unknown>(method: string, path: string, body?: unknown, done?: string): Promise<T | undefined> {
  try {
    const res = await api<T>(method, path, body);
    refresh();
    if (done) say(done);
    return res;
  } catch (e) {
    say((e as Error).message, true);
    return undefined;
  }
}

export function useData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const v = version.use();
  const load = useCallback(() => {
    if (!path) return;
    api<T>("GET", path)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [path]);
  useEffect(load, [load, v]);
  return { data, error };
}

// ── Shapes from the API ────────────────────────────────────────────

export type SiteStatus = "active" | "done";
export type ReportStatus = "draft" | "approved";
export type Measure = "quantity" | "percent";

export interface Site {
  id: string;
  name: string;
  client: string;
  location: string;
  reference: string;
  status: SiteStatus;
  notes: string;
  created_at: string;
  updated_at: string;
  item_count: number;
  report_count: number;
  last_report_date: string | null;
  drafts: number;
}

export interface Item {
  id: string;
  site_id: string;
  code: string;
  description: string;
  measure: Measure;
  unit: string;
  contract_qty: number;
  position: number;
}

export interface SiteDetail extends Site {
  items: Item[];
  foremen: { id: string; name: string; phone: string }[];
}

export interface Foreman {
  id: string;
  name: string;
  phone: string;
  active: number;
  sites: { id: string; name: string; status: SiteStatus }[];
}

export interface CrewLine { role: string; company: string; workers: number; hours: number }
export interface EquipmentLine { name: string; hours: number; idle_hours: number; note: string }
export interface QuantityLine {
  item_id: string;
  code: string;
  description: string;
  measure: Measure;
  unit: string;
  quantity: number;
  location: string;
  note: string;
}

export interface Photo {
  id: string;
  site_id: string | null;
  report_id: string | null;
  foreman_id: string | null;
  taken_on: string;
  caption: string;
  name: string;
  content_type: string;
  size: number;
  uploaded_by: string;
  created_at: string;
  url: string;
}

export interface ReportSummary {
  id: string;
  site_id: string;
  site_name: string;
  date: string;
  foreman_id: string | null;
  foreman_name: string;
  status: ReportStatus;
  work: string;
  weather: string;
  source: string;
  corrects_id: string | null;
  corrected_by: string | null;
  approved_by: string;
  approved_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  workers: number;
  photo_count: number;
}

export interface Report extends ReportSummary {
  ground: string;
  delays: string;
  instructions: string;
  incidents: string;
  notes: string;
  source_text: string;
  crew: CrewLine[];
  equipment: EquipmentLine[];
  quantities: QuantityLine[];
  photos: Photo[];
}

export interface ProgressItem extends Item {
  done_to_date: number;
  done_in_period: number;
  percent: number | null;
  pending: number;
}

export interface Progress {
  site: Site;
  from: string | null;
  to: string;
  items: ProgressItem[];
  reports_in_period: number;
  days_reported: number;
}

export interface Day {
  date: string;
  sites: { id: string; name: string; client: string; reports: ReportSummary[] }[];
  missing: number;
  to_approve: number;
  to_sort: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/** Per photo, as the API enforces it. */
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

/** The unit an item is measured in, as a person writes it. */
export const unitOf = (it: { measure: Measure; unit: string }) => (it.measure === "percent" ? "%" : it.unit);
