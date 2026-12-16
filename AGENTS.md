<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Resolve authentication and staff status once in the root account provider; repeated per-component lookups can stall signed-in viewer pages.
- Share DownloadsView between /downloads and an independent static offline entry; the offline entry must not import account providers, server functions, ads or catalogue loaders, so saved playback never depends on network or authentication.
- Keep TanStack Start's single client entry; emit offline.html from its dynamically imported offline playback chunk with offlineShellPlugin, and explicitly invoke its exported mountOfflineApp function from both callers so production tree-shaking retains the UI.
- Generate /sw.js with vite-plugin-pwa and register only through offline-registration; guard previews/dev/iframes and exclude OAuth navigations, to avoid stale editor caches.
- Download eligibility follows published, non-archived uploaded video availability rather than the legacy offline_allowed flag; retain authenticated acquisition and signed private storage links.
- New video uploads go to Backblaze B2 (`b2/videos/...`) when its secrets exist, else Cloudflare R2 (`r2/videos/...`); `src/lib/r2.server.ts` routes both S3 providers by path prefix and issues short-lived signed links. Why: cheapest private storage with no backend bandwidth cost.
- Keep Kids Mode cookie and signing helpers in kids-lock.server.ts, imported only inside server-function handlers; client-safe RPC modules must not expose server-only imports.
- Never run advertising scripts in the main document; use a separately hosted HTTPS ad frame with sandbox="allow-scripts allow-same-origin", reject same-origin hosting, and disable intrusive MultiTag. Why: cross-origin isolation permits ad storage without granting parent access, popups or navigation.
- Acquire the playback ad guard before asynchronous playback preparation and release on failure, unmount or mounted-player handoff. Why: Play taps must be protected before the player exists.
- Count capped ad-placement requests, not unverified impressions; never claim provider-controlled delivery is measured. Why: Monetag tags expose no verified impression callback here.
- Prefer uploaded-video titles for the home feature; never promote an external identifier as proof of playback availability. Why: metadata-only titles may have no stream.
- Keep external playback sandboxed without popups or top navigation; permit media and interaction-based storage access and offer retry, not viewer server selection. Why: external players need storage but must not redirect LOVAN viewers.
