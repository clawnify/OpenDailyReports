import { act, useData, type Paged, type Photo, type Site } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { PhotoGrid } from "@/components/photos";
import { EmptyState, PageHeader, Picker, Skeleton } from "@/components/shared";

/**
 * Photos that arrived without a site: the sender was on no site or on
 * several, or nobody knew who sent them. Each one gets a site here, and the
 * agent can attach it to that day's report afterwards.
 */
export function Sort() {
  const { data } = useData<Paged<Photo>>("/api/photos?unsorted=1&limit=200");
  const { data: sites } = useData<Paged<Site>>("/api/sites?status=active&limit=200");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="To sort" sub={data ? (data.total === 1 ? "1 photo" : `${data.total} photos`) : undefined} />
      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
        {!data ? (
          <Skeleton />
        ) : data.items.length === 0 ? (
          <EmptyState
            title="Nothing to sort"
            body="Photos land here when the agent cannot tell which site they belong to: the sender reports for no site, or for more than one."
          />
        ) : (
          <PhotoGrid
            photos={data.items}
            empty=""
            place={(p) => (
              <div className="flex items-center gap-2">
                <span className="text-[0.75rem] text-muted-foreground tabular">{shortDate(p.taken_on)}</span>
                <div className="min-w-0 flex-1">
                  <Picker
                    label="Place on a site"
                    value={<span className="truncate">Place on a site</span>}
                    items={sites?.items ?? []}
                    render={(s) => ({ key: s.id, text: s.name, meta: s.client })}
                    onPick={(s) => act("PATCH", `/api/photos/${p.id}`, { site_id: s.id }, `Placed on ${s.name}`)}
                  />
                </div>
              </div>
            )}
          />
        )}
      </div>
    </div>
  );
}
