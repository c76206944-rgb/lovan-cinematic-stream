import { z } from "zod";

export const SpiderJobInput = z.object({
  titleId: z.string().uuid(),
  sourceUrl: z.string().url().max(2048),
  convert: z.boolean().default(true),
  publish: z.boolean().default(false),
  telegram: z.boolean().default(false),
  authorised: z.literal(true),
}).strict();
export type SpiderJobInput = z.infer<typeof SpiderJobInput>;

export function spiderHosts(): string[] {
  const configured = (process.env["SPIDER_ALLOWED_HOSTS"] ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const endpoint = (process.env["B2_ENDPOINT"] ?? "").replace(/^https?:\/\//, "").split("/")[0]?.toLowerCase();
  return [...new Set([...configured, ...(endpoint ? [endpoint] : [])])];
}

export function validateSpiderUrl(raw: string, hosts = spiderHosts()): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") throw new Error("Only authorised HTTPS media URLs are accepted.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hosts.includes(host)) throw new Error("This media host is not allow-listed for LOVAN Spider.");
  if (url.pathname.length > 1500) throw new Error("Invalid media URL.");
  return url;
}

export function canUseSpider(roles: string[]): boolean {
  return roles.includes("super_admin") || roles.includes("content_admin");
}

export function spiderWatchLink(titleId: string): string {
  return `https://lovan.site/title/${encodeURIComponent(titleId)}`;
}
