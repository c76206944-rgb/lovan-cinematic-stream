import { useState } from "react";
import { useInstallPrompt } from "@/hooks/use-install-prompt";

export function InstallButton() {
  const { canInstall, ios, install } = useInstallPrompt();
  const [help, setHelp] = useState(false);
  if (!canInstall) return null;
  return (
    <>
      <button
        type="button"
        onClick={async () => { if (ios || !(await install())) setHelp(true); }}
        className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
      >
        Install
      </button>
      {help ? (
        <div role="dialog" aria-label="Install LOVAN" className="fixed inset-0 z-50 flex items-end justify-center bg-background/80 p-4 sm:items-center" onClick={() => setHelp(false)}>
          <div className="w-full max-w-sm rounded-lg border border-border bg-card p-5 text-card-foreground" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg">Install LOVAN</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              <li>Tap the browser menu or the Share button.</li>
              <li>Choose "Add to Home Screen" or "Install app".</li>
              <li>Open LOVAN from your home screen icon.</li>
            </ol>
            <button type="button" onClick={() => setHelp(false)} className="mt-5 w-full rounded-md border border-border py-2 text-sm">Close</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
