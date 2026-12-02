// The vocabulary every route module imports: bindings, the app type, and the
// few helpers that would otherwise be rewritten per file.

import { orgId, user, z, type OpenAPIHono, type RequestLike } from "@clawnify/app";
import type { DBEnv } from "@clawnify/db";
import { isDate } from "../shared/dates.js";

export interface Env {
  Bindings: DBEnv & {
    /** Object storage for site photos. Bound when clawnify.json sets app.storage. */
    UPLOADS?: R2Bucket;
  };
}

export type App = OpenAPIHono<Env>;

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export const SITE_STATUSES = ["active", "done"] as const;
export const REPORT_STATUSES = ["draft", "approved"] as const;
export const MEASURES = ["quantity", "percent"] as const;
export const SOURCES = ["whatsapp", "app", "email", "other"] as const;

export const ErrorSchema = z.object({ error: z.string() }).openapi("Error");
export const OkSchema = z.object({ ok: z.boolean() }).openapi("Ok");

export const Day = z.string().refine(isDate, "Use a real date, YYYY-MM-DD").openapi({ example: "2026-12-02" });

export function ok<T extends z.ZodTypeAny>(description: string, schema: T) {
  return { description, content: { "application/json": { schema } } };
}

export function fail(description: string) {
  return { description, content: { "application/json": { schema: ErrorSchema } } };
}

/** The tenant key. Null means the caller has no organisation, which is no access. */
export function org(c: RequestLike): string | null {
  return orgId(c);
}

export const NO_ORG = { error: "No organisation on this request" } as const;

/**
 * An approved report is part of the record and never changes. Every write to a
 * report or to anything inside it answers this instead.
 */
export const LOCKED = {
  error: "This report is approved and cannot change. To correct it, POST /api/reports/{id}/correct and approve the correction.",
} as const;

/** Who did it, for the record: the person's name, else what kind of caller it was. */
export function actor(c: RequestLike): string {
  const u = user(c);
  return (u?.name || u?.email || "").slice(0, 120);
}

/** Free text from a form: trimmed, control characters dropped, length capped. */
export function clean(s: string | undefined | null, max: number): string {
  return (s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

/** Long text keeps its line breaks; other control characters go. */
export function cleanText(s: string | undefined | null, max: number): string {
  return (s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);
}

/** A phone number as digits only, so "+39 347 123 4567" and "393471234567" match. */
export function phoneDigits(s: string | undefined | null): string {
  return (s ?? "").replace(/\D/g, "").replace(/^00/, "").slice(0, 20);
}

/** D1 refuses a statement with more than 100 bound values; chunk id lists under that. */
export const CHUNK = 80;
export function chunks<T>(xs: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

export const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");
