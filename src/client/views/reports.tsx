import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { refresh, useData, type Paged, type ReportSummary, type Site } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { navigate, setQuery, useLocation } from "@/lib/router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportDialog } from "@/components/report-form";
import { EmptyState, PageHeader, Picker, ReportBadge, Skeleton, ViewBar } from "@/components/shared";

const SHOW = [
  { id: "", label: "All reports" },
  { id: "draft", label: "To approve" },
  { id: "approved", label: "Approved" },
];

const LIMIT = 50;

export function Reports() {
  useLocation();
  const params = new URLSearchParams(window.location.search);
  const show = SHOW.find((s) => s.id === (params.get("status") ?? "")) ?? SHOW[0];
  const site = params.get("site") ?? "";
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [typed, setTyped] = useState(q);
  const [creating, setCreating] = useState(false);
  const { data: sites } = useData<Paged<Site>>("/api/sites?limit=200");
  const { data, error } = useData<Paged<ReportSummary>>(
    `/api/reports?limit=${LIMIT}&page=${page}${show.id ? `&status=${show.id}` : ""}${site ? `&site_id=${site}` : ""}${q ? `&search=${encodeURIComponent(q)}` : ""}`,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;
  const siteName = sites?.items.find((s) => s.id === site)?.name;
  const filtered = !!(q || show.id || site);
  const allSites = [{ id: "", name: "All sites" } as Site, ...(sites?.items ?? [])];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Reports" />
      <ViewBar right={<Button onClick={() => setCreating(true)}><Plus /> New report</Button>}>
        <Picker
          label="Status"
          value={<span>{show.label}</span>}
          items={SHOW}
          render={(s) => ({ key: s.id || "all", text: s.label, selected: s.id === show.id })}
          onPick={(s) => setQuery({ status: s.id || null, page: null })}
        />
        <Picker
          label="Site"
          value={<span className="max-w-48 truncate">{siteName ?? "All sites"}</span>}
          items={allSites}
          render={(s) => ({ key: s.id || "all", text: s.name, selected: s.id === site })}
          onPick={(s) => setQuery({ site: s.id || null, page: null })}
        />
        <form role="search" onSubmit={(e) => { e.preventDefault(); setQuery({ q: typed.trim() || null, page: null }); }} className="relative w-48 md:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search reports"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => setQuery({ q: typed.trim() || null, page: null })}
            placeholder="Work, delays, notes"
            className="pl-8"
          />
        </form>
        {data && <span className="text-[0.8125rem] text-muted-foreground tabular">{data.total === 1 ? "1 report" : `${data.total} reports`}</span>}
      </ViewBar>

      {error ? (
        <EmptyState title="The reports did not load" body={error} action={<Button variant="outline" onClick={refresh}>Try again</Button>} />
      ) : !data ? (
        <div className="p-6"><Skeleton /></div>
      ) : data.items.length === 0 ? (
        filtered ? (
          <EmptyState
            title={show.id === "draft" && !q && !site ? "Nothing to approve" : "No reports match"}
            body={show.id === "draft" && !q && !site ? "Every report is approved." : undefined}
            action={<Button variant="outline" onClick={() => { setTyped(""); setQuery({ q: null, status: null, site: null, page: null }); }}>Show all reports</Button>}
          />
        ) : (
          <EmptyState
            title="No reports yet"
            body="Foremen send their day to the agent, which files it here as a draft for you to approve. You can also write one yourself."
            action={<Button onClick={() => setCreating(true)}><Plus /> New report</Button>}
          />
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Day</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>Foreman</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="hidden lg:table-cell">Work</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="pr-6 text-right">Photos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((r) => (
                <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/reports/${r.id}`)}>
                  <TableCell className="pl-6 tabular">
                    <a href={`/reports/${r.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) { e.stopPropagation(); return; } e.preventDefault(); }} className="font-medium hover:underline">
                      {shortDate(r.date)}
                    </a>
                  </TableCell>
                  <TableCell className="max-w-56 truncate">{r.site_name}</TableCell>
                  <TableCell className="text-muted-foreground">{r.foreman_name}</TableCell>
                  <TableCell><ReportBadge r={r} /></TableCell>
                  <TableCell className="hidden max-w-md truncate text-muted-foreground lg:table-cell">{r.work}</TableCell>
                  <TableCell className="text-right tabular">{r.workers || ""}</TableCell>
                  <TableCell className="pr-6 text-right tabular">{r.photo_count || ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 px-6 py-3 text-[0.8125rem] text-muted-foreground">
              <span className="tabular">Page {page} of {pages}</span>
              <Button variant="ghost" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => setQuery({ page: page - 1 > 1 ? String(page - 1) : null })}><ChevronLeft /></Button>
              <Button variant="ghost" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => setQuery({ page: String(page + 1) })}><ChevronRight /></Button>
            </div>
          )}
        </div>
      )}
      <ReportDialog open={creating} onOpenChange={setCreating} siteId={site || undefined} />
    </div>
  );
}
