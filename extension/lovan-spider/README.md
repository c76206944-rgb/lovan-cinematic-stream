# LOVAN Spider — Chrome & Brave desktop extension

## Install
1. Download or clone the repository.
2. Open chrome://extensions in Chrome or brave://extensions in Brave.
3. Enable Developer mode.
4. Click Load unpacked.
5. Select the extension/lovan-spider folder containing manifest.json.
6. Pin LOVAN Spider, open an authorised page, click the extension icon, then Scan active tab.
7. Select results and Send selected to Spider.

## Safety and behaviour
- Scans only the active tab after a user click. No always-on content script or crawler.
- Detects direct HTTPS video src/source and plain MP4, MKV, WEBM, MOV links.
- Excludes common HLS/DASH manifests, segmented media, non-HTTPS, credentials and common token/signed query parameters.
- Does not use HEAD/fetch, cookies or credentials to probe size. Size is shown only from page metadata or existing performance resource metadata.
- No DRM, paywall, protected login, access-control or site-rule bypass. Use only media you own or are authorised to use.
- Handoff contains URLs only in the LOVAN page URL fragment. No API tokens or session credentials are included.
- LOVAN still requires signed-in admin access, a catalogue draft, the authorisation checkbox and server-side allow-list validation. Nothing is queued or published automatically. One URL is prefilled at a time.

## Permissions
activeTab: temporary tab access; scripting: inject detector on click; storage: site URL preference; host permission: https://lovan.site/* only.

## Tests
Run: npx vitest run extension/lovan-spider/tests/media-utils.test.js

Desktop Chrome and Brave only. Android, always-on crawling, browser-store publishing and Stage 3 automation are out of scope.
