import { canUseSpider, spiderHosts, validateSpiderUrl } from "./spider-policy";

type SpiderContext = { supabase: any; userId: string };

export async function assertSpiderAdmin(context: SpiderContext) {
  const { data, error } = await (context.supabase as any).from("user_roles").select("role").eq("user_id", context.userId);
  if (error) throw new Error("Unable to verify Studio permissions.");
  const roles = (data ?? []).map((row: { role: string }) => row.role);
  if (!canUseSpider(roles)) throw new Error("LOVAN Spider is restricted to super_admin and content_admin.");
  return roles;
}

export function spiderAccessConfig() {
  return {
    configuredHosts: spiderHosts(),
    githubConfigured: Boolean(process.env["SPIDER_GITHUB_TOKEN"]),
    conversionConfigured: Boolean(process.env["B2_KEY_ID"] && process.env["B2_APPLICATION_KEY"] && process.env["B2_BUCKET_NAME"] && process.env["B2_ENDPOINT"] && process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"] && process.env["SPIDER_GITHUB_TOKEN"]),
  };
}

export async function dispatchSpiderJob(jobId: string, titleId: string, preflight = false) {
  const token = process.env["SPIDER_GITHUB_TOKEN"];
  const owner = process.env["SPIDER_GITHUB_OWNER"] || "c76206944-rgb";
  const repo = process.env["SPIDER_GITHUB_REPOSITORY"] || "lovan-cinematic-stream";
  if (!token) throw new Error("Spider GitHub dispatch is not configured yet. Add SPIDER_GITHUB_TOKEN later.");
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/lovan-spider.yml/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main", inputs: { job_id: jobId, title_id: titleId, preflight: String(preflight) } }),
  });
  if (!response.ok) throw new Error(`GitHub Actions dispatch failed (${response.status}). Check Spider GitHub permissions and workflow configuration.`);
}

export function validateSpiderSource(url: string) { return validateSpiderUrl(url); }
