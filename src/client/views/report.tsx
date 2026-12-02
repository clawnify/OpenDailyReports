import { useState } from "react";
import { useChatContext, useHostChanges } from "@clawnify/app/client";
import { ArrowLeft, Check, Lock, Pencil, Trash2 } from "lucide-react";
import { act, api, refresh, say, unitOf, useData, type Report } from "@/lib/api";
import { longDate, when } from "@/lib/format";
import { navigate } from "@/lib/router";
import { Button } from "@/components/ui/button";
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
import { EmptyState, Panel, qty, ReportBadge, Skeleton } from "@/components/shared";

const SOURCE: Record<string, string> = { whatsapp: "WhatsApp", email: "Email", app: "Written in the app", other: "" };

export function ReportPage({ id }: { id: string }) {
  const { data: r, error } = useData<Report>(`/api/reports/${id}`);
  const [editing, setEditing] = useState(false);
  useHostChanges(() => refresh());
  useChatContext(r ? { label: "Daily report", record: { type: "report", id: r.id, label: `${r.site_name}, ${r.date}` } } : null);

  if (error) {
    return <EmptyState title="This report is not here" body={error} action={<Button variant="outline" onClick={() => navigate("/reports")}>All reports</Button>} />;
  }
  if (!r) return <div className="p-6"><Skeleton /></div>;

  const draft = r.status === "draft";
  const correct = async () => {
    try {
      const c = await api<Report>("POST", `/api/reports/${r.id}/correct`);
      refresh();
      navigate(`/reports/${c.id}`);
      say("Correction started as a draft. Change it, then approve it.");
    } catch (e) {
      say((e as Error).message, true);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 md:px-6">
        <Button variant="ghost" size="icon" aria-label={`Back to ${r.site_name}`} onClick={() => navigate(`/sites/${r.site_id}`)}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-[1.375rem] font-semibold tracking-[-0.01em]">{r.site_name}</h1>
          <p className="text-[0.8125rem] text-muted-foreground">
            {longDate(r.date)} · {r.foreman_name || "no foreman named"}
          </p>
        </div>
        <ReportBadge r={r} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {draft ? (
            <>
              <DeleteDraft r={r} />
              <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Change</Button>
              <Approve r={r} />
            </>
          ) : !r.corrected_by ? (
            <Button variant="outline" onClick={correct}><Pencil /> Correct</Button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-4">
          <Banner r={r} />

          <Panel title="Work done">
            <Text value={r.work} empty="No work described" />
            <dl className="mt-3 flex flex-col gap-1 text-sm">
              <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Weather</dt><dd>{r.weather || <span className="text-faint">Not reported</span>}</dd></div>
              {r.ground && <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Ground</dt><dd>{r.ground}</dd></div>}
            </dl>
          </Panel>

          <Panel title="Quantities" meta={r.quantities.length || undefined}>
            {r.quantities.length === 0 ? (
              <p className="text-sm text-faint">No quantities recorded</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-0">Item</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead>Where</TableHead>
                    <TableHead className="hidden pr-0 md:table-cell">Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.quantities.map((q, i) => (
                    <TableRow key={i}>
                      <TableCell className="pl-0">
                        {q.code && <span className="mr-2 text-muted-foreground tabular">{q.code}</span>}
                        {q.description}
                      </TableCell>
                      <TableCell className="text-right tabular">{qty(q.quantity)} {unitOf(q)}</TableCell>
                      <TableCell className="text-muted-foreground">{q.location}</TableCell>
                      <TableCell className="hidden pr-0 text-muted-foreground md:table-cell">{q.note}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>

          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="Crew" meta={r.workers ? `${r.workers} people` : undefined}>
              {r.crew.length === 0 ? (
                <p className="text-sm text-faint">No crew recorded</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {r.crew.map((c, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="w-8 shrink-0 text-right tabular">{c.workers}</span>
                      <span className="min-w-0 flex-1">{c.role}{c.company && <span className="text-muted-foreground"> · {c.company}</span>}</span>
                      {c.hours > 0 && <span className="text-muted-foreground tabular">{qty(c.hours)} h each</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Machines" meta={r.equipment.length || undefined}>
              {r.equipment.length === 0 ? (
                <p className="text-sm text-faint">No machines recorded</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {r.equipment.map((m, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="min-w-0 flex-1">{m.name}{m.note && <span className="text-muted-foreground"> · {m.note}</span>}</span>
                      <span className="text-muted-foreground tabular">
                        {qty(m.hours)} h{m.idle_hours > 0 ? `, ${qty(m.idle_hours)} h idle` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {(r.delays || r.instructions || r.incidents || r.notes) && (
            <div className="grid gap-4 md:grid-cols-2">
              {r.delays && <Panel title="Delays and stoppages"><Text value={r.delays} /></Panel>}
              {r.instructions && <Panel title="Instructions received"><Text value={r.instructions} /></Panel>}
              {r.incidents && <Panel title="Incidents"><Text value={r.incidents} /></Panel>}
              {r.notes && <Panel title="Notes"><Text value={r.notes} /></Panel>}
            </div>
          )}

          <Panel title="Photos" meta={r.photos.length || undefined}>
            <PhotoGrid photos={r.photos} reportId={draft ? r.id : undefined} siteId={r.site_id} takenOn={r.date} locked={!draft} />
          </Panel>

          {r.source_text && (
            <Panel title="What the foreman sent" meta={SOURCE[r.source] ?? r.source}>
              <Text value={r.source_text} className="text-muted-foreground" />
            </Panel>
          )}

          <p className="text-[0.75rem] text-muted-foreground">
            Filed {when(r.created_at)}{r.created_by ? ` by ${r.created_by}` : ""}
            {r.approved_at && <> · approved {when(r.approved_at)}{r.approved_by ? ` by ${r.approved_by}` : ""}</>}
          </p>
        </div>
      </div>
      {draft && <ReportDialog open={editing} onOpenChange={setEditing} report={r} />}
    </div>
  );
}

function Text({ value, empty, className }: { value: string; empty?: string; className?: string }) {
  if (!value) return <p className="text-sm text-faint">{empty}</p>;
  return <p className={`whitespace-pre-wrap text-sm ${className ?? ""}`}>{value}</p>;
}

/** Why this report counts or does not: approved and locked, replaced, or a correction of another. */
function Banner({ r }: { r: Report }) {
  const link = (id: string, text: string) => (
    <a href={`/reports/${id}`} onClick={(e) => { e.preventDefault(); navigate(`/reports/${id}`); }} className="font-medium underline underline-offset-2">
      {text}
    </a>
  );
  if (r.status === "approved" && r.corrected_by) {
    return (
      <p className="rounded-md bg-cat-neutral-tint px-4 py-3 text-sm text-cat-neutral-text">
        A correction replaced this report, so it no longer counts in any total. {link(r.corrected_by, "Open the correction")}
      </p>
    );
  }
  if (r.status === "approved") {
    return (
      <p className="flex items-center gap-2 rounded-md bg-success-tint px-4 py-3 text-sm text-success">
        <Lock className="size-4 shrink-0" /> Approved and part of the record. It does not change; to fix a mistake, correct it.
      </p>
    );
  }
  if (r.corrects_id) {
    return (
      <p className="rounded-md bg-info-tint px-4 py-3 text-sm text-info">
        This corrects an approved report. Once approved, it replaces that one in every total. {link(r.corrects_id, "Open the original")}
      </p>
    );
  }
  return null;
}

function Approve({ r }: { r: Report }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button><Check /> Approve</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Approve this report?</AlertDialogTitle>
          <AlertDialogDescription>
            {r.site_name}, {longDate(r.date)}. Once approved it is part of the record and its quantities count towards progress. It cannot change afterwards; a mistake is fixed with a correction.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => act("POST", `/api/reports/${r.id}/approve`, undefined, "Approved")}>Approve</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteDraft({ r }: { r: Report }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Delete this draft"><Trash2 /></Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
          <AlertDialogDescription>Its photos stay on the site. Only drafts can be deleted.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={async () => {
              const ok = await act("DELETE", `/api/reports/${r.id}`, undefined, "Draft deleted");
              if (ok) navigate(`/sites/${r.site_id}`);
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
