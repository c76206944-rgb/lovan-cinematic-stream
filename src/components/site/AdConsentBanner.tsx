import { useEffect, useState } from "react";
import { setConsent } from "@/lib/ads";

/**
 * Opens only when the visitor selects Privacy choices in the footer.
 * Analytics is optional; advertising continues to be handled separately.
 */
export function AdConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const open = () => setVisible(true);
    window.addEventListener("lovan:open-consent-settings", open);
    return () => window.removeEventListener("lovan:open-consent-settings", open);
  }, []);

  if (!visible) return null;

  const chooseAnalytics = (analytics: boolean) => {
    setConsent({ ads: true, analytics, push: false });
    setVisible(false);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-3 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setVisible(false);
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lovan-privacy-title"
        className="w-full max-w-lg rounded-xl border border-border bg-background p-5 shadow-2xl"
      >
        <h2 id="lovan-privacy-title" className="text-base font-semibold text-foreground">
          Analytics preferences
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Google Analytics helps LOVAN understand visits and improve the service.
          You can allow or keep optional analytics off. Advertising is managed
          separately and continues to support the free service.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => chooseAnalytics(true)}
            className="min-h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:brightness-105"
          >
            Allow analytics
          </button>
          <button
            type="button"
            onClick={() => chooseAnalytics(false)}
            className="min-h-10 rounded-md border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Keep analytics off
          </button>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="min-h-10 rounded-md border border-border px-4 text-xs font-semibold text-muted-foreground hover:bg-muted"
          >
            Close
          </button>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Read our <a href="/privacy" className="underline underline-offset-2">Privacy</a> and{" "}
          <a href="/cookie-policy" className="underline underline-offset-2">Cookie Policy</a>.
        </p>
      </section>
    </div>
  );
}
