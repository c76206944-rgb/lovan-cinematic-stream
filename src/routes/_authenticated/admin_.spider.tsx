import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AdminTabs, StaffGate } from "@/components/site/AdminTabs";
import { useAccount } from "@/lib/use-account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bot, Monitor, Smartphone, Play, Pause, Square, Hand, Wifi, WifiOff, ShieldCheck, Download, Info } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin_/spider")({
  head: () => ({
    meta: [
      { title: "Spider Bot | LOVAN Studio" },
      { name: "description", content: "Private browser automation control room for LOVAN administrators." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SpiderPage,
});

function SpiderPage() {
  const account = useAccount();
  const [task, setTask] = useState("");
  const [workerAddress] = useState(import.meta.env.VITE_LOVAN_SPIDER_VIEW_URL ?? "");
  const workerReady = useMemo(() => {
    if (!workerAddress) return false;
    try {
      const url = new URL(workerAddress);
      return url.protocol === "https:" || url.hostname === "localhost";
    } catch {
      return false;
    }
  }, [workerAddress]);

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
      <AdminTabs />
      <StaffGate ready={account.ready} staff={account.staff} email={account.email}>
        <div className="mt-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Bot className="h-6 w-6 text-primary" />
              <h1 className="font-display text-2xl font-semibold text-foreground">LOVAN Spider</h1>
              <Badge variant="outline">Private admin tool</Badge>
            </div>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Watch and control an authorized browser worker from your phone or computer. The worker runs separately from this website.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground">
            <WifiOff className="h-4 w-4" /> {workerReady ? "Worker viewer configured — connection not verified" : "Worker not connected"}
          </div>
        </div>

        <Alert className="mt-6">
          <Info className="h-4 w-4" />
          <AlertTitle>External worker required</AlertTitle>
          <AlertDescription>
            This dashboard does not pretend to download files. A persistent Playwright browser worker and secure live-view service must be deployed and authenticated before Start, Pause, or Take Control can run real tasks.
          </AlertDescription>
        </Alert>

        <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Monitor className="h-4 w-4" /> Live browser
              </div>
              <Badge variant="secondary">Waiting for worker</Badge>
            </div>
            <div className="aspect-video min-h-[230px] bg-zinc-950">
              {workerReady ? (
                <iframe
                  title="LOVAN Spider live browser"
                  src={workerAddress}
                  className="h-full min-h-[230px] w-full border-0"
                  allow="clipboard-read; clipboard-write; fullscreen"
                  allowFullScreen
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-full min-h-[230px] flex-col items-center justify-center gap-3 px-6 text-center text-zinc-300">
                  <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-4">
                    <Bot className="h-10 w-10 text-orange-400" />
                  </div>
                  <p className="font-medium">Spider browser will appear here</p>
                  <p className="max-w-md text-xs text-zinc-400">
                    Configure VITE_LOVAN_SPIDER_VIEW_URL with the HTTPS live-view address after deploying the worker. This placeholder is not a live session.
                  </p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border p-4">
              <Button disabled><Play className="mr-2 h-4 w-4" /> Start Spider</Button>
              <Button variant="outline" disabled><Hand className="mr-2 h-4 w-4" /> Take Control</Button>
              <Button variant="outline" disabled><Pause className="mr-2 h-4 w-4" /> Pause</Button>
              <Button variant="outline" disabled><Square className="mr-2 h-4 w-4" /> Stop</Button>
            </div>
          </section>

          <aside className="space-y-5">
            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="font-semibold text-foreground">Give Spider a task</h2>
              <p className="mt-1 text-xs text-muted-foreground">Describe a search on a source where you have permission to download the video.</p>
              <label htmlFor="spider-task" className="mt-4 block text-xs font-medium text-muted-foreground">Task description</label>
              <Input id="spider-task" className="mt-2" value={task} onChange={(event) => setTask(event.target.value)} placeholder="e.g. Find my licensed episode..." />
              <Button className="mt-3 w-full" disabled={!workerReady || !task.trim()}>
                <Play className="mr-2 h-4 w-4" /> Queue task
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">Task execution activates only after secure worker API integration.</p>
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="font-semibold text-foreground">Connection checklist</h2>
              <div className="mt-4 space-y-3 text-sm">
                <StatusRow label="Admin account" value={account.staff ? "Verified" : "Checking"} ok={account.staff} />
                <StatusRow label="Live-view URL" value={workerReady ? "Configured" : "Not configured"} ok={workerReady} />
                <StatusRow label="Worker heartbeat" value="Not connected" />
                <StatusRow label="Download queue" value="Not connected" />
                <StatusRow label="B2 upload adapter" value="Not connected" />
              </div>
            </section>
          </aside>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 font-medium text-foreground"><Smartphone className="h-4 w-4" /> Phone + PC</div>
            <p className="mt-2 text-sm text-muted-foreground">Responsive controls support Android, iPhone, laptop and desktop browsers. The worker keeps running on its own server when you switch apps.</p>
          </section>
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-2 font-medium text-foreground"><ShieldCheck className="h-4 w-4" /> Safety and access</div>
            <p className="mt-2 text-sm text-muted-foreground">Admin-only page. Worker must enforce its own authenticated sessions and allowed-source rules. No DRM, paywall, CAPTCHA, or access-control bypass.</p>
          </section>
        </div>
      </StaffGate>
    </main>
  );
}

function StatusRow({ label, value, ok = false }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={ok ? "text-emerald-600" : "text-muted-foreground"}>{value}</span>
    </div>
  );
}
