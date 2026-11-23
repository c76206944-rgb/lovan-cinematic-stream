import { useEffect, useState } from "react";
import { getConsent, onAdStateChange, setConsent } from "@/lib/ads";

/** Lightweight consent control for optional analytics and advertising. */
export function AdConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sync = () => setVisible(getConsent() === null);
    const open = () => setVisible(true);
    sync();
    const unsubscribe = onAdStateChange(sync);
    window.addEventListener("lovan:open-consent-settings", open);
    return () => {
      unsubscribe();
      window.removeEventListener("lovan:open-consent-settings", open);
    };
  }, []);

  if (!visible) return null;

  const choose = (ads: boolean, analytics: boolean) => {
    setConsent({ ads, analytics, push: false });
    setVisible(false);
  };

  return (
    <aside
      aria-label="Privacy choices"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[80] mx-auto max-w-2xl rounded-xl border border-border bg-background/95 p-4 shadow-2xl backdrop-blur-xl sm:bottom-5 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Your privacy choices</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            LOVAN uses essential storage to work. Optional analytics help us improve the service, and advertising helps keep it free. Choose what you allow. You can change this later in Privacy choices.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => choose(true, true)}
          className="min-h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:brightness-105"
        >
          Allow all
        </button>
        <button
          type="button"
          onClick={() => choose(true, false)}
          className="min-h-10 rounded-md border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
        >
          Ads only
        </button>
        <button
          type="button"
          onClick={() => choose(false, false)}
          className="min-h-10 rounded-md border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
        >
          Reject optional
        </button>
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Read our <a href="/privacy" className="underline underline-offset-2">Privacy</a> and <a href="/cookie-policy" className="underline underline-offset-2">Cookie Policy</a>.
      </p>
    </aside>
  );
}
