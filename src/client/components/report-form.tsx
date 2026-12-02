import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { today } from "../../shared/dates";
import { api, refresh, say, unitOf, useData, type Foreman, type Paged, type Report, type Site, type SiteDetail } from "@/lib/api";
import { navigate } from "@/lib/router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DateField, Field, Picker } from "@/components/shared";

interface Crew { role: string; company: string; workers: string; hours: string }
interface Machine { name: string; hours: string; idle_hours: string; note: string }
interface Qty { item_id: string; quantity: string; location: string; note: string }

const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const str = (n: number) => (n ? String(n) : "");

/**
 * Write a report by hand, or change a draft. The agent usually files the
 * draft from what the foreman sent; this is where the office checks and fixes
 * it before approving.
 */
export function ReportDialog({ open, onOpenChange, report, siteId, date }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The draft to change; without one a new report is filed. */
  report?: Report | null;
  siteId?: string;
  date?: string;
}) {
  const editing = !!report;
  const [site, setSite] = useState<string>("");
  const [day, setDay] = useState(today());
  const [foreman, setForeman] = useState<string | null>(null);
  const [weather, setWeather] = useState("");
  const [work, setWork] = useState("");
  const [crew, setCrew] = useState<Crew[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [qtys, setQtys] = useState<Qty[]>([]);
  const [delays, setDelays] = useState("");
  const [instructions, setInstructions] = useState("");
  const [incidents, setIncidents] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const r = report;
    setSite(r?.site_id ?? siteId ?? "");
    setDay(r?.date ?? date ?? today());
    setForeman(r?.foreman_id ?? null);
    setWeather(r?.weather ?? "");
    setWork(r?.work ?? "");
    setCrew((r?.crew ?? []).map((l) => ({ role: l.role, company: l.company, workers: str(l.workers), hours: str(l.hours) })));
    setMachines((r?.equipment ?? []).map((l) => ({ name: l.name, hours: str(l.hours), idle_hours: str(l.idle_hours), note: l.note })));
    setQtys((r?.quantities ?? []).map((l) => ({ item_id: l.item_id, quantity: String(l.quantity), location: l.location, note: l.note })));
    setDelays(r?.delays ?? "");
    setInstructions(r?.instructions ?? "");
    setIncidents(r?.incidents ?? "");
    setNotes(r?.notes ?? "");
  }, [open, report, siteId, date]);

  const { data: sites } = useData<Paged<Site>>(open && !editing ? "/api/sites?status=active&limit=200" : null);
  const { data: detail } = useData<SiteDetail>(open && site ? `/api/sites/${site}` : null);
  const { data: foremen } = useData<{ items: Foreman[] }>(open ? "/api/foremen" : null);
  const items = detail?.items ?? [];
  const onSite = new Set(detail?.foremen.map((f) => f.id) ?? []);
  const people = (foremen?.items ?? []).filter((f) => f.active || f.id === foreman).sort((a, b) => Number(onSite.has(b.id)) - Number(onSite.has(a.id)));
  const siteName = editing ? report!.site_name : sites?.items.find((s) => s.id === site)?.name;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!site) return say("Pick the site first", true);
    const body = {
      date: day,
      foreman_id: foreman,
      weather,
      work,
      delays,
      instructions,
      incidents,
      notes,
      crew: crew.filter((l) => l.role.trim()).map((l) => ({ role: l.role.trim(), company: l.company.trim(), workers: Math.round(num(l.workers)), hours: num(l.hours) })),
      equipment: machines.filter((l) => l.name.trim()).map((l) => ({ name: l.name.trim(), hours: num(l.hours), idle_hours: num(l.idle_hours), note: l.note.trim() })),
      quantities: qtys.filter((l) => l.item_id && l.quantity.trim()).map((l) => ({ item_id: l.item_id, quantity: num(l.quantity), location: l.location.trim(), note: l.note.trim() })),
    };
    setBusy(true);
    try {
      if (editing) {
        await api("PATCH", `/api/reports/${report!.id}`, body);
        say("Saved");
      } else {
        const r = await api<Report>("POST", "/api/reports", { ...body, site_id: site, source: "app" });
        say("Report filed as a draft");
        navigate(`/reports/${r.id}`);
      }
      refresh();
      onOpenChange(false);
    } catch (err) {
      say((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{editing ? "Change the draft" : "New daily report"}</DialogTitle>
            <DialogDescription>
              {editing ? `${siteName}. Nothing counts until a person approves it.` : "Filed as a draft. Nothing counts until a person approves it."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Site">
              {editing ? (
                <p className="flex h-8 items-center truncate text-sm">{siteName}</p>
              ) : (
                <Picker
                  label="Site"
                  block
                  value={<span className="truncate">{siteName ?? "Pick a site"}</span>}
                  items={sites?.items ?? []}
                  render={(s) => ({ key: s.id, text: s.name, meta: s.client, selected: s.id === site })}
                  onPick={(s) => { setSite(s.id); setQtys([]); }}
                />
              )}
            </Field>
            <Field label="Day" htmlFor="r-day">
              <DateField id="r-day" label="Day" value={day} onChange={setDay} />
            </Field>
            <Field label="Foreman">
              <Picker
                label="Foreman"
                block
                value={<span className="truncate">{people.find((f) => f.id === foreman)?.name ?? "Nobody named"}</span>}
                items={[{ id: "", name: "Nobody named", phone: "", active: 1, sites: [] } as Foreman, ...people]}
                render={(f) => ({ key: f.id || "none", text: f.name, meta: onSite.has(f.id) ? "this site" : undefined, selected: (f.id || null) === foreman })}
                onPick={(f) => setForeman(f.id || null)}
              />
            </Field>
          </div>

          <Field label="Weather" htmlFor="r-weather" hint="As seen on site. Leave it empty rather than guess.">
            <Input id="r-weather" value={weather} onChange={(e) => setWeather(e.target.value)} placeholder="Dry, 6°C, wind from the north" />
          </Field>

          <Field label="Work done" htmlFor="r-work">
            <Textarea id="r-work" rows={4} value={work} onChange={(e) => setWork(e.target.value)} placeholder="What was done today, where" />
          </Field>

          <Lines
            title="Crew"
            heads={["Role", "Company", "People", "Hours each"]}
            add="Add crew"
            rows={crew}
            empty={{ role: "", company: "", workers: "", hours: "" }}
            onChange={setCrew}
            cols="sm:grid-cols-[1fr_1fr_5rem_5rem_auto]"
            render={(l, set) => (
              <>
                <Input aria-label="Role" value={l.role} onChange={(e) => set({ role: e.target.value })} placeholder="Role, e.g. labourer" />
                <Input aria-label="Company" value={l.company} onChange={(e) => set({ company: e.target.value })} placeholder="Our crew" />
                <Input aria-label="Workers" inputMode="numeric" value={l.workers} onChange={(e) => set({ workers: e.target.value })} placeholder="People" />
                <Input aria-label="Hours each" inputMode="decimal" value={l.hours} onChange={(e) => set({ hours: e.target.value })} placeholder="Hours" />
              </>
            )}
          />

          <Lines
            title="Machines"
            heads={["Machine", "Hours", "Idle hours", "Note"]}
            add="Add machine"
            rows={machines}
            empty={{ name: "", hours: "", idle_hours: "", note: "" }}
            onChange={setMachines}
            cols="sm:grid-cols-[1fr_5rem_5rem_1fr_auto]"
            render={(l, set) => (
              <>
                <Input aria-label="Machine" value={l.name} onChange={(e) => set({ name: e.target.value })} placeholder="Machine" />
                <Input aria-label="Hours worked" inputMode="decimal" value={l.hours} onChange={(e) => set({ hours: e.target.value })} placeholder="Hours" />
                <Input aria-label="Hours idle" inputMode="decimal" value={l.idle_hours} onChange={(e) => set({ idle_hours: e.target.value })} placeholder="Idle" />
                <Input aria-label="Note" value={l.note} onChange={(e) => set({ note: e.target.value })} placeholder="Why idle, breakdown" />
              </>
            )}
          />

          <Lines
            title="Quantities"
            heads={["Item", "Quantity", "Where"]}
            add="Add quantity"
            rows={qtys}
            empty={{ item_id: "", quantity: "", location: "", note: "" }}
            onChange={setQtys}
            disabled={!items.length}
            hint={!site ? "Pick the site to record quantities." : !items.length ? "This site has no items yet. Add its bill of quantities on the site's Items tab." : undefined}
            cols="sm:grid-cols-[1.4fr_6rem_1fr_auto]"
            render={(l, set) => {
              const it = items.find((i) => i.id === l.item_id);
              return (
                <>
                  <Picker
                    label="Item"
                    block
                    value={<span className="truncate">{it ? `${it.code ? `${it.code} ` : ""}${it.description}` : "Pick an item"}</span>}
                    items={items}
                    render={(i) => ({ key: i.id, text: `${i.code ? `${i.code} ` : ""}${i.description}`, meta: unitOf(i), selected: i.id === l.item_id })}
                    onPick={(i) => set({ item_id: i.id })}
                  />
                  <div className="relative">
                    <Input aria-label="Quantity" inputMode="decimal" value={l.quantity} onChange={(e) => set({ quantity: e.target.value })} className="pr-9" />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted-foreground">{it ? unitOf(it) : ""}</span>
                  </div>
                  <Input aria-label="Where" value={l.location} onChange={(e) => set({ location: e.target.value })} placeholder="Where, e.g. km 12+300" />
                </>
              );
            }}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delays and stoppages" htmlFor="r-delays">
              <Textarea id="r-delays" rows={3} value={delays} onChange={(e) => setDelays(e.target.value)} placeholder="What stopped the work, how long, why" />
            </Field>
            <Field label="Instructions received" htmlFor="r-instr">
              <Textarea id="r-instr" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Who asked for what, and when" />
            </Field>
            <Field label="Incidents" htmlFor="r-inc">
              <Textarea id="r-inc" rows={3} value={incidents} onChange={(e) => setIncidents(e.target.value)} placeholder="Accidents, near misses, damage" />
            </Field>
            <Field label="Notes" htmlFor="r-notes">
              <Textarea id="r-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Deliveries, visits, anything else" />
            </Field>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={busy || !site}>{editing ? "Save the draft" : "File the draft"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A repeating group of lines: crew, machines, quantities. */
function Lines<T>({ title, add, rows, empty, onChange, render, cols, disabled, hint, heads }: {
  title: string;
  /** Column labels, shown once there is a line. */
  heads: string[];
  add: string;
  rows: T[];
  empty: T;
  onChange: (rows: T[]) => void;
  render: (row: T, set: (patch: Partial<T>) => void) => React.ReactNode;
  cols: string;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-[0.8125rem] font-medium">{title}</legend>
      {rows.length > 0 && (
        <div aria-hidden className={`hidden gap-2 text-[0.75rem] text-muted-foreground sm:grid ${cols}`}>
          {heads.map((h) => <span key={h} className="px-1">{h}</span>)}
          <span className="w-7" />
        </div>
      )}
      {rows.map((row, i) => (
        <div key={i} className={`grid grid-cols-1 gap-2 rounded-sm sm:items-center ${cols}`}>
          {render(row, (patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))))}
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove this line from ${title.toLowerCase()}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onChange([...rows, { ...empty }])}>
          <Plus /> {add}
        </Button>
        {hint && <span className="text-[0.75rem] text-muted-foreground">{hint}</span>}
      </div>
    </fieldset>
  );
}
