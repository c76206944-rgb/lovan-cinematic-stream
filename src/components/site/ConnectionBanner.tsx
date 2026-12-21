import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

type Conn = { effectiveType?: string; saveData?: boolean; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };

export function ConnectionBanner() {
  const [state, setState] = useState<"ok" | "offline" | "slow">("ok");
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: Conn }).connection;
    const check = () => {
      if (!navigator.onLine) setState("offline");
      else if (conn && (conn.saveData || /(^|-)2g$|^3g$/.test(conn.effectiveType ?? ""))) setState("slow");
      else setState("ok");
    };
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    conn?.addEventListener?.("change", check);
    return () => {
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
      conn?.removeEventListener?.("change", check);
    };
  }, []);
  if (state === "ok") return null;
  return (
    <div role="status" aria-live="polite" className="border-b border-border bg-surface px-4 py-2 text-center text-xs text-muted-foreground">
      {state === "offline" ? "You're offline. " : "Slow connection detected — images and video may take longer. "}
      <Link to="/downloads" className="text-primary underline">Watch saved downloads</Link>
    </div>
  );
}
