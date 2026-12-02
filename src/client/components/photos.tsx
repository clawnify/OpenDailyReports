import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { act, api, MAX_PHOTO_BYTES, refresh, say, type Photo } from "@/lib/api";
import { fileSize, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Photos of a report, a site, or the To sort pile. Uploads land where the
 * grid is: on the draft report, on the site, or (with neither) in To sort.
 */
export function PhotoGrid({ photos, reportId, siteId, takenOn, locked, keepReported, place, empty }: {
  photos: Photo[];
  reportId?: string;
  siteId?: string;
  takenOn?: string;
  /** On an approved report: nothing is added, moved or deleted. */
  locked?: boolean;
  /** Photos on a report are managed from that report: no delete here. */
  keepReported?: boolean;
  /** A control under each photo, such as "place on a site". */
  place?: (p: Photo) => ReactNode;
  empty?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [over, setOver] = useState(false);

  const upload = async (list: FileList | File[]) => {
    const files = Array.from(list);
    const tooBig = files.filter((f) => f.size > MAX_PHOTO_BYTES);
    const ok = files.filter((f) => f.size <= MAX_PHOTO_BYTES && f.size > 0);
    if (!ok.length && !tooBig.length) return;
    setProgress({ done: 0, of: ok.length });
    let failed = 0;
    for (const [i, f] of ok.entries()) {
      const form = new FormData();
      form.append("file", f);
      if (reportId) form.append("report_id", reportId);
      else if (siteId) form.append("site_id", siteId);
      if (takenOn) form.append("taken_on", takenOn);
      try {
        await api("POST", "/api/photos", form);
      } catch (e) {
        failed++;
        say(`${f.name}: ${(e as Error).message}`, true);
      }
      setProgress({ done: i + 1, of: ok.length });
    }
    setProgress(null);
    refresh();
    if (tooBig.length) say(`${tooBig.map((f) => f.name).join(", ")}: larger than 25 MB, not added`, true);
    else if (!failed) say(ok.length === 1 ? "Photo added" : `${ok.length} photos added`);
  };

  const drop = locked
    ? {}
    : {
        onDragOver: (e: DragEvent) => {
          if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); }
        },
        onDragLeave: (e: DragEvent) => { if (e.currentTarget === e.target) setOver(false); },
        onDrop: (e: DragEvent) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files); },
      };

  return (
    <div {...drop} className={cn("flex flex-col gap-3 rounded-sm", over && "shadow-[inset_0_0_0_2px_var(--ring)]")}>
      {!locked && (
        <div className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept="image/*,video/mp4,application/pdf" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ""; }} />
          <Button variant="outline" onClick={() => input.current?.click()} disabled={progress !== null}>
            <Upload /> Add photos
          </Button>
          <span className="text-[0.8125rem] text-muted-foreground">
            {progress ? `Uploading ${progress.done} of ${progress.of}…` : "Or drop them here, up to 25 MB each."}
          </span>
        </div>
      )}
      {photos.length === 0 ? (
        <p className="text-sm text-faint">{empty ?? "No photos"}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => (
            <PhotoCard key={p.id} p={p} locked={locked || (keepReported && !!p.report_id)} extra={place?.(p)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PhotoCard({ p, locked, extra }: { p: Photo; locked?: boolean; extra?: ReactNode }) {
  const image = p.content_type.startsWith("image/") && p.content_type !== "image/heic";
  return (
    <li className="flex flex-col overflow-hidden rounded-md bg-card shadow-edge">
      <a href={p.url} target="_blank" rel="noreferrer" className="block aspect-[4/3] bg-secondary">
        {image ? (
          <img src={p.url} alt={p.caption || p.name} loading="lazy" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center p-2 text-center text-[0.8125rem] text-muted-foreground">{p.name}</span>
        )}
      </a>
      <div className="flex flex-col gap-1.5 p-2">
        <div className="flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{p.caption || shortDate(p.taken_on)}</span>
          <a href={`${p.url}?download=1`} aria-label={`Download ${p.name}`} title={fileSize(p.size)} className="inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-secondary">
            <Download className="size-4" />
          </a>
          {!locked && (
            <Button variant="ghost" size="icon" aria-label={`Delete ${p.name}`} onClick={() => act("DELETE", `/api/photos/${p.id}`, undefined, "Photo deleted")}>
              <Trash2 />
            </Button>
          )}
        </div>
        {extra}
      </div>
    </li>
  );
}
