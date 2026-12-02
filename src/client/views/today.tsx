import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { addDays, today } from "../../shared/dates";
import { refresh, useData, type Day } from "@/lib/api";
import { longDate } from "@/lib/format";
import { navigate, setQuery, useLocation } from "@/lib/router";
import { Button } from "@/components/ui/button";
import { ReportDialog } from "@/components/report-form";
import { DateField, EmptyState, PageHeader, ReportBadge, Skeleton, ViewBar } from "@/components/shared";

/**
 * The office's morning: every active site on one day, with its reports or the
 * fact that none came in. The gap is the point of the screen.
 */
export function Today() {
  useLocation();
  const params = new URLSearchParams(window.location.search);
  const date = params.get("date") || today();
  const { data, error } = useData<Day>(`/api/day?date=${date}`);
  const [newFor, setNewFor] = useState<string | null>(null);
  const isToday = date === today();
  const go = (d: string) => setQuery({ date: d === today() ? null : d });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={isToday ? "Today" : longDate(date)} sub={isToday ? longDate(date) : undefined} />
      <ViewBar
        right={
          <Button onClick={() => setNewFor("")}>
            <Plus /> New report
          </Button>
        }
      >
        <Button variant="ghost" size="icon" aria-label="The day before" onClick={() => go(addDays(date, -1))}><ChevronLeft /></Button>
        <div className="w-48"><DateField label="Day" value={date} onChange={go} /></div>
        <Button variant="ghost" size="icon" aria-label="The day after" onClick={() => go(addDays(date, 1))}><ChevronRight /></Button>
        {!isToday && <Button variant="outline" onClick={() => go(today())}>Today</Button>}
        {data && (
          <span className="text-[0.8125rem] text-muted-foreground tabular">
            {data.sites.length - data.missing} of {data.sites.length} sites reported
          </span>
        )}
      </ViewBar>

      {error ? (
        <EmptyState title="The day did not load" body={error} action={<Button variant="outline" onClick={refresh}>Try again</Button>} />
      ) : !data ? (
        <div className="p-6"><Skeleton /></div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
          {(data.to_approve > 0 || data.to_sort > 0) && (
            <div className="mb-4 flex flex-wrap gap-2">
              {data.to_approve > 0 && (
                <Button variant="outline" onClick={() => navigate("/reports?status=draft")}>
                  {data.to_approve === 1 ? "1 report to approve" : `${data.to_approve} reports to approve`}
                </Button>
              )}
              {data.to_sort > 0 && (
                <Button variant="outline" onClick={() => navigate("/sort")}>
                  {data.to_sort === 1 ? "1 photo to sort" : `${data.to_sort} photos to sort`}
                </Button>
              )}
            </div>
          )}

          {data.sites.length === 0 ? (
            <EmptyState
              title="No active sites"
              body="Add a site with its bill of quantities, then name the foremen who report for it."
              action={<Button onClick={() => navigate("/sites?new=1")}><Plus /> New site</Button>}
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {data.sites.map((s) => (
                <li key={s.id} className="rounded-md bg-card shadow-edge">
                  <div className="flex items-center gap-3 px-4 pb-2 pt-3">
                    <a
                      href={`/sites/${s.id}`}
                      onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate(`/sites/${s.id}`); }}
                      className="min-w-0 truncate text-[1.0625rem] font-semibold hover:underline"
                    >
                      {s.name}
                    </a>
                    {s.client && <span className="truncate text-[0.8125rem] text-muted-foreground">{s.client}</span>}
                    <Button variant="ghost" className="ml-auto" onClick={() => setNewFor(s.id)}>
                      <Plus /> Report
                    </Button>
                  </div>
                  {s.reports.length === 0 ? (
                    <p className="px-4 pb-3 text-sm text-warning">No report yet</p>
                  ) : (
                    <ul className="flex flex-col pb-1.5">
                      {s.reports.map((r) => (
                        <li key={r.id}>
                          <button
                            type="button"
                            onClick={() => navigate(`/reports/${r.id}`)}
                            className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-secondary"
                          >
                            <ReportBadge r={r} />
                            <span className="w-32 shrink-0 truncate font-medium">{r.foreman_name || "No foreman named"}</span>
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.work || "No work described"}</span>
                            <span className="hidden shrink-0 text-[0.8125rem] text-muted-foreground tabular sm:inline">
                              {r.workers ? `${r.workers} on site` : ""}{r.photo_count ? ` · ${r.photo_count} photos` : ""}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ReportDialog open={newFor !== null} onOpenChange={(o) => !o && setNewFor(null)} siteId={newFor || undefined} date={date} />
    </div>
  );
}
