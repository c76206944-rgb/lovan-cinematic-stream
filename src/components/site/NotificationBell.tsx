import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/lib/use-account";

type Note = { id: string; title: string; body: string; link_url: string | null; is_read: boolean; created_at: string };

// Table is added by the user_notifications migration; cast until types regenerate.
const table = () => (supabase as any).from("user_notifications");

export function NotificationBell() {
  const account = useAccount();
  const [notes, setNotes] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!account.userId) return;
    const { data } = await table().select("id, title, body, link_url, is_read, created_at").order("created_at", { ascending: false }).limit(20);
    setNotes((data ?? []) as Note[]);
  }, [account.userId]);

  useEffect(() => {
    if (!account.userId) return;
    void load();
    const ch = supabase
      .channel(`notes-${account.userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${account.userId}` }, (payload) => {
        const n = payload.new as Note;
        setNotes((p) => [n, ...p]);
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(n.title, { body: n.body, icon: "/icon-192.png" });
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [account.userId, load]);

  if (!account.userId) return null;
  const unread = notes.filter((n) => !n.is_read).length;

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission();
    }
    if (next && unread) {
      await table().update({ is_read: true }).eq("is_read", false);
      setNotes((p) => p.map((n) => ({ ...n, is_read: true })));
    }
  };

  return (
    <div className="relative">
      <button type="button" aria-label="Notifications" onClick={() => void toggle()}
        className="relative rounded-md border border-border p-2 text-muted-foreground transition-colors hover:text-foreground">
        <Bell className="size-4" strokeWidth={1.5} />
        {unread ? <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground">{unread}</span> : null}
      </button>
      {open ? (
        <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-md border border-border bg-background p-2 shadow-lg">
          {notes.length === 0 ? <p className="p-3 text-sm text-muted-foreground">No notifications yet.</p> : notes.map((n) => (
            <a key={n.id} href={n.link_url ?? "#"} className="block rounded p-3 hover:bg-surface">
              <p className="text-sm text-foreground">{n.title}</p>
              <p className="text-xs text-muted-foreground">{n.body}</p>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
