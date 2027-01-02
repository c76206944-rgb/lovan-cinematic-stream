/** Cacheable published-poster URL; private storage credentials never appear here. */
export function posterUrl(path: string | null | undefined, titleId: string): string {
  if (path && /^https:\/\//i.test(path)) {
    return path.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+)\//i, "$1w500/");
  }
  return `/api/share-poster/${encodeURIComponent(titleId)}`;
}

/** Try the published poster resolver before using generic artwork, without looping. */
export function nextPosterSource(current: string, recovery: string, fallback: string): string {
  return current === recovery || current === fallback ? fallback : recovery;
}

/** Some migrated images have an octet-stream label despite valid image bytes. */
export function posterContentType(bytes: Uint8Array, declared: string): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const text = String.fromCharCode(...bytes);
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "image/webp";
  if (text.startsWith("GIF87a") || text.startsWith("GIF89a")) return "image/gif";
  return /^image\//i.test(declared) ? declared : null;
}