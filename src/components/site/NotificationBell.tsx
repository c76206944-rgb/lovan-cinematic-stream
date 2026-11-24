import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/lib/use-account";

type Note = { id: string; title: string; body: string; link_url: string | null; is_read: boolean; created_at: string };

function localUploadNotes(): Note[] {
  try {
    return JSON.parse(localStorage.getItem("lovan-upload-notifications") || "[]") as Note[];
  } catch {
    return [];
  }
}

// Table is added by the user_notifications migration; cast until types regenerate.
const table = () => (supabase as any).from("user_notifications");

export function NotificationBell() {
  const account = useAccount();
  const [notes, setNotes] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [permission, setPermission] = useState<string>(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );

  const load = useCallback(async () => {
    if (!account.userId) return;
    const { data, error } = await table()
      .select("id, title, body, link_url, is_read, created_at")
      .eq("user_id", account.userId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      setLoadError("Notifications could not be loaded. Please try again later.");
      return;
    }
    setLoadError(null);
    const local = typeof window !== "undefined" ? localUploadNotes() : [];
    setNotes([...local, ...((data ?? []) as Note[])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 30));
  }, [account.userId]);

  useEffect(() => {
    if (!account.userId) return;
    void load();
    const onLocalNotification = (event: Event) => {
      const note = (event as CustomEvent<Note>).detail;
      if (note?.id) setNotes((prev) => [note, ...prev.filter((item) => item.id !== note.id)].slice(0, 30));
    };
    window.addEventListener("lovan-upload-notification", onLocalNotification);
    const ch = supabase
      .channel(`notes-${account.userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${account.userId}` }, (payload) => {
        const n = payload.new as Note;
        setNotes((p) => [n, ...p]);
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(n.title, { body: n.body, icon: "/icon-192.png" });
        }
      })
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setLoadError("Live notifications are temporarily disconnected. Reopen this panel to refresh.");
        }
      });
    return () => {
      window.removeEventListener("lovan-upload-notification", onLocalNotification);
      void supabase.removeChannel(ch);
    };
  }, [account.userId, load]);

  if (!account.userId) return null;
  const unread = notes.filter((n) => !n.is_read).length;

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().then(setPermission);
    }
    if (next && unread) {
      await table().update({ is_read: true }).eq("is_read", false);
      const local = localUploadNotes().map((n) => ({ ...n, is_read: true }));
      try { localStorage.setItem("lovan-upload-notifications", JSON.stringify(local)); } catch { /* ignore storage errors */ }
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
          {permission !== "granted" && permission !== "unsupported" ? (
            <button type="button" onClick={() => void Notification.requestPermission().then(setPermission)} className="m-2 block w-[calc(100%-1rem)] rounded-md border border-border px-3 py-2 text-left text-xs text-primary">
              Enable device notifications
            </button>
          ) : null}
          {permission === "denied" ? <p className="px-3 pb-2 text-xs text-muted-foreground">Notifications are blocked in your browser or Android app settings.</p> : null}
          {loadError ? <p className="px-3 py-2 text-xs text-destructive">{loadError}</p> : null}
          {notes.length === 0 && !loadError ? <p className="p-3 text-sm text-muted-foreground">No notifications yet.</p> : notes.map((n) => (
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
