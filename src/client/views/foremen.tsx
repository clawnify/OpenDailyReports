import { useEffect, useState, type FormEvent } from "react";
import { Check, Plus } from "lucide-react";
import { api, refresh, say, useData, type Foreman, type Paged, type Site } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Skeleton, ViewBar } from "@/components/shared";

/** As stored, with its plus: grouping digits would mean guessing each country's format. */
function phone(d: string) {
  return d ? `+${d}` : "";
}

/**
 * The people who report from site. Their phone number is how the agent knows
 * who wrote and, when they report for exactly one active site, which site.
 */
export function Foremen() {
  const { data, error } = useData<{ items: Foreman[] }>("/api/foremen");
  const [open, setOpen] = useState<Foreman | null | undefined>(undefined);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Foremen" />
      <ViewBar right={<Button onClick={() => setOpen(null)}><Plus /> Add foreman</Button>}>
        <span className="text-[0.8125rem] text-muted-foreground">
          Messages from these numbers are filed on their site. Someone on two active sites is asked which one.
        </span>
      </ViewBar>
      {error ? (
        <EmptyState title="The foremen did not load" body={error} action={<Button variant="outline" onClick={refresh}>Try again</Button>} />
      ) : !data ? (
        <div className="p-6"><Skeleton /></div>
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No foremen yet"
          body="Add the people who report from site, with the phone number they write from, and the sites they report for."
          action={<Button onClick={() => setOpen(null)}><Plus /> Add foreman</Button>}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Name</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="pr-6">Reports for</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((f) => {
                const active = f.sites.filter((s) => s.status === "active");
                return (
                  <TableRow key={f.id} className={cn("cursor-pointer", !f.active && "text-muted-foreground")} onClick={() => setOpen(f)}>
                    <TableCell className="pl-6 font-medium">{f.name}{!f.active && <span className="ml-2 text-[0.8125rem] font-normal">no longer reporting</span>}</TableCell>
                    <TableCell className="tabular">{phone(f.phone) || <span className="text-faint">No number</span>}</TableCell>
                    <TableCell className="pr-6">
                      {active.length === 0 ? (
                        <span className="text-faint">No active site</span>
                      ) : (
                        <span className={cn(active.length > 1 && "text-warning")}>
                          {active.map((s) => s.name).join(", ")}
                          {active.length > 1 && <span className="ml-2 text-[0.8125rem]">asked each time</span>}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <ForemanDialog foreman={open} onClose={() => setOpen(undefined)} />
    </div>
  );
}

function ForemanDialog({ foreman, onClose }: { foreman: Foreman | null | undefined; onClose: () => void }) {
  const open = foreman !== undefined;
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [active, setActive] = useState(true);
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { data: sites } = useData<Paged<Site>>(open ? "/api/sites?status=active&limit=200" : null);

  useEffect(() => {
    if (!open) return;
    setName(foreman?.name ?? "");
    setNumber(foreman?.phone ? `+${foreman.phone}` : "");
    setActive(foreman ? !!foreman.active : true);
    setSiteIds(foreman?.sites.map((s) => s.id) ?? []);
  }, [open, foreman]);

  // Closed sites they reported for stay in the list, so saving does not drop them.
  const closed = foreman?.sites.filter((s) => s.status !== "active") ?? [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const body = { name: name.trim(), phone: number, active, site_ids: siteIds };
      if (foreman) await api("PATCH", `/api/foremen/${foreman.id}`, body);
      else await api("POST", "/api/foremen", body);
      say(foreman ? "Saved" : "Foreman added");
      refresh();
      onClose();
    } catch (err) {
      say((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => setSiteIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{foreman ? foreman.name : "Add a foreman"}</DialogTitle>
            <DialogDescription>They don't need an account: they write to the agent from their phone.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="f-name">
            <Input id="f-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone" htmlFor="f-phone" hint="The number they write from, with the country code.">
            <Input id="f-phone" inputMode="tel" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="+39 347 123 4567" />
          </Field>
          <Field label="Reports for">
            {!sites ? (
              <Skeleton className="h-16" />
            ) : sites.items.length === 0 ? (
              <p className="text-sm text-faint">No active sites yet.</p>
            ) : (
              <ul className="flex max-h-56 flex-col overflow-y-auto rounded-sm shadow-edge">
                {sites.items.map((s) => {
                  const on = siteIds.includes(s.id);
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggle(s.id)}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-secondary"
                      >
                        <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-xs shadow-edge", on && "bg-primary text-primary-foreground")}>
                          {on && <Check className="size-3" strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        {s.client && <span className="truncate text-[0.75rem] text-muted-foreground">{s.client}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {closed.length > 0 && <p className="text-[0.75rem] text-muted-foreground">Also on closed sites: {closed.map((s) => s.name).join(", ")}</p>}
          </Field>
          {foreman && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Still reporting
            </label>
          )}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !name.trim()}>{foreman ? "Save" : "Add foreman"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
