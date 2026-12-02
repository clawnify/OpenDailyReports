import { useState, type FormEvent } from "react";
import { useChatContext, useHostChanges } from "@clawnify/app/client";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { today } from "../../shared/dates";
import { act, refresh, unitOf, useData, type Measure, type Paged, type Photo, type Progress, type ReportSummary, type SiteDetail } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { navigate, setQuery } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ReportDialog } from "@/components/report-form";
import { PhotoGrid } from "@/components/photos";
import { Count, DateField, EmptyState, Picker, qty, ReportBadge, Skeleton } from "@/components/shared";
import { SiteDialog } from "@/views/sites";

const TABS = ["reports", "progress", "items", "photos"] as const;
type Tab = (typeof TABS)[number];

export function SitePage({ id, tab }: { id: string; tab: string | null }) {
  const { data: s, error } = useData<SiteDetail>(`/api/sites/${id}`);
  const [editing, setEditing] = useState(false);
  useHostChanges(() => refresh());
  useChatContext(s ? { label: "Site", record: { type: "site", id: s.id, label: s.name } } : null);

  if (error) {
    return <EmptyState title="This site is not here" body={error} action={<Button variant="outline" onClick={() => navigate("/sites")}>All sites</Button>} />;
  }
  if (!s) return <div className="p-6"><Skeleton /></div>;
  const current: Tab = (TABS as readonly string[]).includes(tab ?? "") ? (tab as Tab) : "reports";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 md:px-6">
        <Button variant="ghost" size="icon" aria-label="Back to sites" onClick={() => navigate("/sites")}><ArrowLeft /></Button>
        <div className="min-w-0">
          <h1 className="truncate text-[1.375rem] font-semibold tracking-[-0.01em]">{s.name}</h1>
          <p className="truncate text-[0.8125rem] text-muted-foreground">
            {[s.client, s.location, s.reference].filter(Boolean).join(" · ") || "No client or place yet"}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Picker
            label="Site status"
            value={<span>{s.status === "active" ? "Active" : "Closed"}</span>}
            items={[{ id: "active", label: "Active" }, { id: "done", label: "Closed" }]}
            render={(o) => ({ key: o.id, text: o.label, selected: o.id === s.status })}
            onPick={(o) => act("PATCH", `/api/sites/${s.id}`, { status: o.id }, o.id === "done" ? "Site closed" : "Site reopened")}
            align="end"
          />
          <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Details</Button>
          <DeleteSite s={s} />
        </div>
      </header>
      <p className="border-b border-border px-4 py-2 text-[0.8125rem] text-muted-foreground md:px-6">
        Foremen: {s.foremen.length ? s.foremen.map((f) => f.name).join(", ") : "nobody yet. "}
        <a href="/foremen" onClick={(e) => { e.preventDefault(); navigate("/foremen"); }} className="ml-1 underline underline-offset-2">
          {s.foremen.length ? "Change" : "Name who reports for this site"}
        </a>
      </p>

      <Tabs value={current} onValueChange={(v) => setQuery({ tab: v === "reports" ? null : v })} className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center border-b border-border px-4 md:px-6">
          <TabsList>
            <TabsTrigger value="reports">Reports <Count n={s.report_count} /></TabsTrigger>
            <TabsTrigger value="progress">Progress</TabsTrigger>
            <TabsTrigger value="items">Items <Count n={s.item_count} /></TabsTrigger>
            <TabsTrigger value="photos">Photos</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="reports" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          {current === "reports" && <SiteReports s={s} />}
        </TabsContent>
        <TabsContent value="progress" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          {current === "progress" && <SiteProgress s={s} />}
        </TabsContent>
        <TabsContent value="items" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          {current === "items" && <Items s={s} />}
        </TabsContent>
        <TabsContent value="photos" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
          {current === "photos" && <SitePhotos s={s} />}
        </TabsContent>
      </Tabs>
      <SiteDialog open={editing} onOpenChange={setEditing} site={s} />
    </div>
  );
}

function SiteReports({ s }: { s: SiteDetail }) {
  const [creating, setCreating] = useState(false);
  const { data } = useData<Paged<ReportSummary>>(`/api/reports?site_id=${s.id}&limit=100`);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-center gap-3 px-4 py-3 md:px-6">
        <Button onClick={() => setCreating(true)}><Plus /> New report</Button>
        {data && data.total > data.items.length && (
          <a href={`/reports?site=${s.id}`} onClick={(e) => { e.preventDefault(); navigate(`/reports?site=${s.id}`); }} className="text-[0.8125rem] text-muted-foreground underline underline-offset-2">
            All {data.total} reports
          </a>
        )}
      </div>
      {!data ? (
        <div className="px-6"><Skeleton /></div>
      ) : data.items.length === 0 ? (
        <EmptyState title="No reports for this site yet" body="When a foreman who reports for this site writes to the agent, the draft appears here." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Day</TableHead>
              <TableHead>Foreman</TableHead>
              <TableHead>State</TableHead>
              <TableHead className="hidden md:table-cell">Work</TableHead>
              <TableHead className="pr-6 text-right">People</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => navigate(`/reports/${r.id}`)}>
                <TableCell className="pl-6 font-medium tabular">{shortDate(r.date)}</TableCell>
                <TableCell className="text-muted-foreground">{r.foreman_name}</TableCell>
                <TableCell><ReportBadge r={r} /></TableCell>
                <TableCell className="hidden max-w-md truncate text-muted-foreground md:table-cell">{r.work}</TableCell>
                <TableCell className="pr-6 text-right tabular">{r.workers || ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ReportDialog open={creating} onOpenChange={setCreating} siteId={s.id} />
    </div>
  );
}

/** Progress per item from approved reports, to date and in a period: the basis of a progress claim. */
function SiteProgress({ s }: { s: SiteDetail }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(today());
  const { data } = useData<Progress>(`/api/sites/${s.id}/progress?to=${to}${from ? `&from=${from}` : ""}`);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 md:px-6">
        <span className="text-[0.8125rem] text-muted-foreground">Period from</span>
        <div className="w-44"><DateField label="From" value={from} onChange={setFrom} /></div>
        <span className="text-[0.8125rem] text-muted-foreground">to</span>
        <div className="w-44"><DateField label="To" value={to} onChange={setTo} /></div>
        {from && <Button variant="ghost" onClick={() => setFrom("")}>Since the start</Button>}
        {data && (
          <span className="ml-auto text-[0.8125rem] text-muted-foreground tabular">
            {data.days_reported === 1 ? "1 day reported" : `${data.days_reported} days reported`}
          </span>
        )}
      </div>
      {!data ? (
        <div className="px-6"><Skeleton /></div>
      ) : data.items.length === 0 ? (
        <EmptyState title="No items to measure" body="Add the items of this site's contract on the Items tab; progress is counted against them." />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Item</TableHead>
                <TableHead className="text-right">Contract</TableHead>
                {from && <TableHead className="text-right">In the period</TableHead>}
                <TableHead className="text-right">To date</TableHead>
                <TableHead className="w-48">Done</TableHead>
                <TableHead className="pr-6 text-right">In drafts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((it) => (
                <TableRow key={it.id}>
                  <TableCell className="pl-6">
                    {it.code && <span className="mr-2 text-muted-foreground tabular">{it.code}</span>}
                    {it.description}
                  </TableCell>
                  <TableCell className="text-right tabular">{it.contract_qty ? `${qty(it.contract_qty)} ${unitOf(it)}` : ""}</TableCell>
                  {from && <TableCell className="text-right tabular">{qty(it.done_in_period)} {unitOf(it)}</TableCell>}
                  <TableCell className="text-right tabular">{qty(it.done_to_date)} {unitOf(it)}</TableCell>
                  <TableCell>
                    {it.percent !== null && (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                          <div className={cn("h-full rounded-full", it.percent > 100 ? "bg-warning" : "bg-accent-brand")} style={{ width: `${Math.min(100, it.percent)}%` }} />
                        </div>
                        <span className={cn("w-12 text-right text-[0.8125rem] tabular", it.percent > 100 && "text-warning")}>{qty(it.percent)}%</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="pr-6 text-right text-muted-foreground tabular">{it.pending ? `${qty(it.pending)} ${unitOf(it)}` : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="px-6 py-3 text-[0.75rem] text-muted-foreground">
            Only approved reports count. A report replaced by an approved correction counts no more. Quantities in drafts are shown apart until someone approves them.
          </p>
        </>
      )}
    </div>
  );
}

const MEASURES: { id: Measure; label: string }[] = [
  { id: "quantity", label: "Measured" },
  { id: "percent", label: "Lump sum, in %" },
];

/** The site's bill of quantities: what reports record quantities against. */
function Items({ s }: { s: SiteDetail }) {
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [measure, setMeasure] = useState<Measure>("quantity");
  const [unit, setUnit] = useState("");
  const [contract, setContract] = useState("");

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    const ok = await act("POST", `/api/sites/${s.id}/items`, {
      items: [{ code: code.trim(), description: description.trim(), measure, unit: unit.trim(), contract_qty: Number(contract.replace(",", ".")) || 0 }],
    });
    if (ok) { setCode(""); setDescription(""); setUnit(""); setContract(""); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <form onSubmit={add} className="grid grid-cols-1 gap-2 border-b border-border px-4 py-3 sm:grid-cols-[6rem_1fr_auto_5rem_7rem_auto] sm:items-center md:px-6">
        <Input aria-label="Code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" />
        <Input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description, e.g. Asphalt binder course 7 cm" />
        <Picker
          label="How it is measured"
          block
          value={<span>{MEASURES.find((m) => m.id === measure)!.label}</span>}
          items={MEASURES}
          render={(m) => ({ key: m.id, text: m.label, selected: m.id === measure })}
          onPick={(m) => setMeasure(m.id)}
        />
        <Input aria-label="Unit" value={measure === "percent" ? "%" : unit} disabled={measure === "percent"} onChange={(e) => setUnit(e.target.value)} placeholder="Unit" />
        <Input aria-label="Contract quantity" inputMode="decimal" value={measure === "percent" ? "100" : contract} disabled={measure === "percent"} onChange={(e) => setContract(e.target.value)} placeholder="Contract qty" />
        <Button type="submit" disabled={!description.trim()}><Plus /> Add</Button>
      </form>
      {s.items.length === 0 ? (
        <EmptyState
          title="No items yet"
          body="Add the items of the contract, one per line of its bill of quantities. Or send the bill to the agent and ask it to add them."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Code</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead className="text-right">Contract</TableHead>
              <TableHead className="w-12 pr-6" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.items.map((it) => (
              <TableRow key={it.id}>
                <TableCell className="pl-6 text-muted-foreground tabular">{it.code}</TableCell>
                <TableCell>{it.description}{it.measure === "percent" && <span className="ml-2 text-[0.8125rem] text-muted-foreground">lump sum</span>}</TableCell>
                <TableCell>{unitOf(it)}</TableCell>
                <TableCell className="text-right tabular">{it.contract_qty ? qty(it.contract_qty) : ""}</TableCell>
                <TableCell className="pr-6">
                  <Button variant="ghost" size="icon" aria-label={`Delete ${it.description}`} onClick={() => act("DELETE", `/api/items/${it.id}`, undefined, "Item deleted")}>
                    <Trash2 />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function SitePhotos({ s }: { s: SiteDetail }) {
  const { data } = useData<Paged<Photo>>(`/api/photos?site_id=${s.id}&limit=200`);
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
      {!data ? <Skeleton /> : (
        <PhotoGrid
          photos={data.items}
          siteId={s.id}
          keepReported
          empty="No photos for this site yet. Photos foremen send to the agent land here, on their report."
        />
      )}
      {data && data.total > data.items.length && (
        <p className="mt-4 text-[0.8125rem] text-muted-foreground">Showing the newest {data.items.length} of {data.total} photos.</p>
      )}
    </div>
  );
}

function DeleteSite({ s }: { s: SiteDetail }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Delete ${s.name}`}><Trash2 /></Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {s.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its items, draft reports and photos go with it. A site with approved reports cannot be deleted, because they are part of the record: close it instead.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={async () => {
              const ok = await act("DELETE", `/api/sites/${s.id}`, undefined, "Site deleted");
              if (ok) navigate("/sites");
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
