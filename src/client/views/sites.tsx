import { useEffect, useState, type FormEvent } from "react";
import { Plus, Search } from "lucide-react";
import { api, refresh, say, useData, type Paged, type Site, type SiteDetail } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { navigate, setQuery, useLocation } from "@/lib/router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Picker, Skeleton, ViewBar } from "@/components/shared";

const SHOW = [
  { id: "active", label: "Active sites" },
  { id: "done", label: "Closed sites" },
  { id: "", label: "All sites" },
];

export function Sites() {
  useLocation();
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("status");
  const show = SHOW.find((s) => s.id === (raw === null ? "active" : raw === "all" ? "" : raw)) ?? SHOW[0];
  const q = params.get("q") ?? "";
  const creating = params.get("new") === "1";
  const [typed, setTyped] = useState(q);
  const { data, error } = useData<Paged<Site>>(`/api/sites?limit=200${show.id ? `&status=${show.id}` : ""}${q ? `&search=${encodeURIComponent(q)}` : ""}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Sites" />
      <ViewBar right={<Button onClick={() => setQuery({ new: "1" })}><Plus /> New site</Button>}>
        <Picker
          label="Show"
          value={<span>{show.label}</span>}
          items={SHOW}
          render={(s) => ({ key: s.id || "all", text: s.label, selected: s.id === show.id })}
          onPick={(s) => setQuery({ status: s.id === "active" ? null : s.id || "all" })}
        />
        <form role="search" onSubmit={(e) => { e.preventDefault(); setQuery({ q: typed.trim() || null }); }} className="relative w-48 md:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search sites" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setQuery({ q: typed.trim() || null })} placeholder="Name, client, place, reference" className="pl-8" />
        </form>
        {data && <span className="text-[0.8125rem] text-muted-foreground tabular">{data.total === 1 ? "1 site" : `${data.total} sites`}</span>}
      </ViewBar>

      {error ? (
        <EmptyState title="The sites did not load" body={error} action={<Button variant="outline" onClick={refresh}>Try again</Button>} />
      ) : !data ? (
        <div className="p-6"><Skeleton /></div>
      ) : data.items.length === 0 ? (
        q || show.id !== "active" ? (
          <EmptyState title="No sites match" action={<Button variant="outline" onClick={() => { setTyped(""); setQuery({ q: null, status: null }); }}>Show active sites</Button>} />
        ) : (
          <EmptyState
            title="No sites yet"
            body="Add a site with the items of its contract, so every report records quantities against them."
            action={<Button onClick={() => setQuery({ new: "1" })}><Plus /> New site</Button>}
          />
        )
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Site</TableHead>
                <TableHead>Client</TableHead>
                <TableHead className="hidden lg:table-cell">Reference</TableHead>
                <TableHead>Last report</TableHead>
                <TableHead className="text-right">To approve</TableHead>
                <TableHead className="text-right">Reports</TableHead>
                <TableHead className="pr-6 text-right">Items</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => navigate(`/sites/${s.id}`)}>
                  <TableCell className="pl-6">
                    <a href={`/sites/${s.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) { e.stopPropagation(); return; } e.preventDefault(); }} className="font-medium hover:underline">
                      {s.name}
                    </a>
                    {s.location && <span className="ml-2 text-[0.8125rem] text-muted-foreground">{s.location}</span>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{s.client}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{s.reference}</TableCell>
                  <TableCell className="tabular">{shortDate(s.last_report_date) || <span className="text-faint">None</span>}</TableCell>
                  <TableCell className="text-right tabular">{s.drafts ? <span className="font-medium text-warning">{s.drafts}</span> : ""}</TableCell>
                  <TableCell className="text-right tabular">{s.report_count}</TableCell>
                  <TableCell className="pr-6 text-right tabular">{s.item_count}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <SiteDialog open={creating} onOpenChange={(o) => !o && setQuery({ new: null })} />
    </div>
  );
}

/** Create a site, or change one's details. */
export function SiteDialog({ open, onOpenChange, site }: { open: boolean; onOpenChange: (o: boolean) => void; site?: SiteDetail }) {
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [location, setLocation] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(site?.name ?? "");
    setClient(site?.client ?? "");
    setLocation(site?.location ?? "");
    setReference(site?.reference ?? "");
  }, [open, site]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const body = { name: name.trim(), client: client.trim(), location: location.trim(), reference: reference.trim() };
      if (site) {
        await api("PATCH", `/api/sites/${site.id}`, body);
        say("Saved");
      } else {
        const s = await api<SiteDetail>("POST", "/api/sites", body);
        navigate(`/sites/${s.id}?tab=items`);
        say("Site added. Now add the items of its contract.");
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
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{site ? "Site details" : "New site"}</DialogTitle>
            {!site && <DialogDescription>Then add the items of its contract and the foremen who report for it.</DialogDescription>}
          </DialogHeader>
          <Field label="Name" htmlFor="s-name">
            <Input id="s-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="SP 12 resurfacing, km 10 to 14" />
          </Field>
          <Field label="Client" htmlFor="s-client">
            <Input id="s-client" value={client} onChange={(e) => setClient(e.target.value)} placeholder="Who the work is for" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Location" htmlFor="s-loc">
              <Input id="s-loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Town or road" />
            </Field>
            <Field label="Contract reference" htmlFor="s-ref">
              <Input id="s-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Tender or order number" />
            </Field>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !name.trim()}>{site ? "Save" : "Add site"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
