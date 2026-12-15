# Safe ad hosting

Deploy `public/ads-frame.html` on a separate HTTPS origin, for example a second Vercel project. It must be publicly served at `/ads-frame.html`, not rewritten to the main app. No private credentials are needed.

Set `VITE_LOVAN_AD_FRAME_URL` in the main Vercel project's environment to that full URL, then redeploy the main project. The origin must differ from every origin serving the main app. Do not set it to `https://lovan.site/ads-frame.html` for viewers using lovan.site. Until configured, ad scripts are deliberately not executed and diagnostics explain the missing setting.

The iframe grants scripts and its own origin's storage, but not popups, top navigation, forms or downloads. Never add `allow-popups`, `allow-top-navigation` or run the tag directly in LOVAN. Browser privacy settings may still block third-party storage or advertising.

The existing Monetag zone is an In-Page Push format, not a verified banner zone. Script download is logged separately from actual creative delivery: the app cannot confirm impressions. If Monetag does not support this isolated embedding, obtain a compatible display/native zone from the provider rather than weakening the sandbox.

Verification: browse as a non-staff viewer, check diagnostics and real creative rendering, then tap Play and confirm the ad iframe is removed immediately. Seeking, pausing and speed changes must remain ad-free. Placement acquisition stays capped at 15 per visit.