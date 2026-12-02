import { AppNav, useChatCommands, useHostChanges, useHostNavigate } from "@clawnify/app/client";
import { refresh } from "@/lib/api";
import { navigate, useLocation } from "@/lib/router";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toast } from "@/components/shared";
import { Today } from "@/views/today";
import { Reports } from "@/views/reports";
import { ReportPage } from "@/views/report";
import { Sites } from "@/views/sites";
import { SitePage } from "@/views/site";
import { Sort } from "@/views/sort";
import { Foremen } from "@/views/foremen";

export function App() {
  const loc = useLocation();
  const [path, search] = loc.split("?");
  const [view = "", id] = path.replace(/^\/+|\/+$/g, "").split("/");
  const tab = new URLSearchParams(search ?? "").get("tab");

  // The dashboard chat opens pages through our router, and after it writes
  // through the API every open screen re-reads.
  useHostNavigate((to) => navigate(to));
  useHostChanges(() => refresh());
  useChatCommands([
    {
      id: "who-missing",
      label: "Who has not reported",
      prompt: "Which active sites have no daily report for today? For each, name the foremen who report for it, and draft a short reminder I can send them. Send nothing yet.",
    },
    {
      id: "review-drafts",
      label: "Check the drafts",
      prompt: "Go through the draft reports waiting for approval. For each one, list what looks missing or odd (no crew, no weather, quantities far from the usual, a delay without a cause) compared with what the foreman sent. Approve nothing.",
    },
    {
      id: "week-summary",
      label: "Summarise this week",
      prompt: "Summarise this week's approved reports for this site: work done, quantities per item, delays and their causes, instructions received. Write it so I can send it to the client: ",
    },
    {
      id: "delays",
      label: "Delays and their causes",
      prompt: "List every delay or stoppage recorded on this site, with the day, how long, the cause, and who or what caused it. Keep the wording from the reports: ",
    },
  ]);

  const active = view === "reports" ? "reports" : view === "sites" ? "sites" : view === "sort" ? "sort" : view === "foremen" ? "foremen" : "today";

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground md:flex-row">
        <div className="relative flex shrink-0">
          <AppNav
            title="Daily reports"
            icon="clipboard-list"
            active={active}
            groups={[
              {
                items: [
                  { id: "today", label: "Today", href: "/", home: true },
                  { id: "reports", label: "Reports", href: "/reports", icon: "file-text", color: "amber" },
                  { id: "sites", label: "Sites", href: "/sites", icon: "building-2", color: "blue" },
                  { id: "sort", label: "To sort", href: "/sort", icon: "camera", color: "violet" },
                  { id: "foremen", label: "Foremen", href: "/foremen", icon: "users", color: "green" },
                ],
              },
            ]}
            onNavigate={(item) => navigate(item.href ?? "/")}
          />
        </div>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
          {view === "reports" && id ? (
            <ReportPage key={id} id={id} />
          ) : view === "reports" ? (
            <Reports />
          ) : view === "sites" && id ? (
            <SitePage key={id} id={id} tab={tab} />
          ) : view === "sites" ? (
            <Sites />
          ) : view === "sort" ? (
            <Sort />
          ) : view === "foremen" ? (
            <Foremen />
          ) : (
            <Today />
          )}
        </main>
        <Toast />
      </div>
    </TooltipProvider>
  );
}
