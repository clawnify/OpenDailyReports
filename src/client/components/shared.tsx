import { useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast, type ReportSummary } from "@/lib/api";
import { longDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

type Tone = "draft" | "approved" | "corrected" | "correction";

const TONE: Record<Tone, string> = {
  draft: "bg-warning-tint text-warning",
  approved: "bg-success-tint text-success",
  corrected: "bg-cat-neutral-tint text-cat-neutral-text",
  correction: "bg-info-tint text-info",
};

const TONE_LABEL: Record<Tone, string> = {
  draft: "To approve",
  approved: "Approved",
  corrected: "Corrected",
  correction: "Correction",
};

/**
 * A report's state in one word. An approved report replaced by an approved
 * correction reads "Corrected"; a correction still in draft reads "Correction".
 */
export function reportTone(r: Pick<ReportSummary, "status" | "corrected_by" | "corrects_id">): Tone {
  if (r.status === "approved") return r.corrected_by ? "corrected" : "approved";
  return r.corrects_id ? "correction" : "draft";
}

export function ReportBadge({ r, className }: { r: Pick<ReportSummary, "status" | "corrected_by" | "corrects_id">; className?: string }) {
  const t = reportTone(r);
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[0.8125rem] font-medium", TONE[t], className)}>
      {TONE_LABEL[t]}
    </span>
  );
}

export function Count({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-xs bg-secondary px-1.5 text-[0.75rem] text-muted-foreground tabular">{n}</span>;
}

/** A labelled control inside a dialog. */
export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[0.8125rem] font-medium">{label}</label>
      {children}
      {hint && <p className="text-[0.75rem] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** A number as people read it: no trailing zeros, grouped thousands. */
export function qty(n: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(n);
}

/** Page toolbar row: heading-1 left, view state and the one action right. */
export function PageHeader({ title, sub, children, left }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; left?: ReactNode }) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2 md:px-6">
      {left}
      <h1 className="min-w-0 truncate text-[1.375rem] font-semibold tracking-[-0.01em]">{title}</h1>
      {sub && <span className="text-[0.8125rem] text-muted-foreground">{sub}</span>}
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </header>
  );
}

/** Second toolbar row: the state of the view on the left, settings and the action on the right. */
export function ViewBar({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2 md:px-6">
      {children}
      <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-12 text-center">
      <p className="text-[0.9375rem] font-semibold">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-busy="true" className={cn("h-48 animate-pulse rounded-md bg-secondary motion-reduce:animate-none", className)} />;
}

export function Toast() {
  const t = toast.use();
  if (!t) return null;
  return (
    <div
      role="status"
      className={cn(
        "fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-50 -translate-x-1/2 rounded-sm px-3.5 py-2 text-sm shadow-float",
        t.err ? "bg-destructive-tint text-destructive" : "bg-primary text-primary-foreground",
      )}
    >
      {t.text}
    </div>
  );
}

/** A white card: sentence-case title row, then its content. */
export function Panel({ title, meta, action, children, className, bodyClassName }: {
  title: ReactNode; meta?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-md bg-card shadow-edge", className)}>
      <div className="flex items-center gap-2 px-4 pb-2 pt-3">
        <h2 className="text-[1.0625rem] font-semibold">{title}</h2>
        {meta != null && <span className="text-[0.8125rem] text-muted-foreground tabular">{meta}</span>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      <div className={cn("px-4 pb-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A view select: names its current value, opens the house combobox. */
export function Picker<T>({ value, items, label, render, onPick, align = "start", block }: {
  value: ReactNode; items: T[]; label: string;
  /** Fill the width, text at the start: a picker inside a form. */
  block?: boolean;
  render: (item: T) => { key: string; text: ReactNode; meta?: ReactNode; selected?: boolean };
  onPick: (item: T) => void; align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" aria-label={label} className={cn(block && "h-8 w-full min-w-0 justify-between px-3 font-normal")}>
          {block ? <span className="min-w-0 truncate text-left">{value}</span> : value}
          <ChevronDown className="text-muted-foreground" strokeWidth={1.5} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-56 p-0">
        <Command>
          {items.length > 10 && <CommandInput placeholder="Search" />}
          <CommandList>
            <CommandGroup>
              {items.map((it) => {
                const r = render(it);
                return (
                  <CommandItem
                    key={r.key}
                    value={r.key}
                    aria-selected={r.selected}
                    className={cn(r.selected && "bg-secondary font-medium")}
                    onSelect={() => {
                      onPick(it);
                      setOpen(false);
                    }}
                  >
                    <span className="flex-1">{r.text}</span>
                    {r.meta && <span className="text-xs text-muted-foreground">{r.meta}</span>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** A date inside a form: the input shape with a calendar behind it. */
export function DateField({ id, value, onChange, label, min }: { id?: string; value: string; onChange: (d: string) => void; label: string; min?: string }) {
  const [open, setOpen] = useState(false);
  const selected = value ? new Date(`${value}T12:00:00`) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-label={`${label}: ${value ? longDate(value) : "not set"}`}
          className="flex h-8 w-full items-center gap-2 rounded-sm bg-card px-3 text-left text-sm shadow-edge focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--ring),0_0_0_3px_var(--ring-halo)]"
        >
          <CalendarDays className="size-4 text-muted-foreground" />
          <span className={cn("flex-1 truncate", !value && "text-faint")}>{value ? longDate(value) : "Pick a date"}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          disabled={min ? { before: new Date(`${min}T12:00:00`) } : undefined}
          onSelect={(d) => {
            if (!d) return;
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, "0");
            const day = String(d.getDate()).padStart(2, "0");
            onChange(`${y}-${m}-${day}`);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
