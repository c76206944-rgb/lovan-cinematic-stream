import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { SpiderJobInput, validateSpiderUrl } from "./spider-policy";
import { assertSpiderAdmin, dispatchSpiderJob, spiderAccessConfig } from "./spider.server";

export const getSpiderAccess = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertSpiderAdmin(context);
  return spiderAccessConfig();
});

export const getSpiderJobs = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await assertSpiderAdmin(context);
  const { data, error } = await (context.supabase as any).from("spider_jobs").select("id,title_id,source_url,source_path,status,progress,total_bytes,processed_bytes,output_path,original_path,error_message,convert,publish_after_check,telegram_after_publish,created_at,updated_at").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load Spider queue.");
  return data ?? [];
});

async function assertTitle(context: any, titleId: string) {
  const { data: title, error } = await context.supabase.from("catalog_titles").select("id,published,archived").eq("id", titleId).maybeSingle();
  if (error || !title || title.archived) throw new Error("Select an existing, non-archived catalogue title first.");
}

async function insertJob(context: any, values: Record<string, unknown>, titleId: string) {
  const { data: job, error } = await context.supabase.from("spider_jobs").insert({
    title_id: titleId, status: "queued", progress: 0, ...values,
    authorised_by: context.userId, authorised_at: new Date().toISOString(),
  }).select("id,title_id,status").single();
  if (error || !job) throw new Error("Could not queue Spider job. Check the Spider database migration.");
  try { await dispatchSpiderJob(job.id, job.title_id); }
  catch (error) {
    await context.supabase.from("spider_jobs").update({ status: "queued", error_message: error instanceof Error ? error.message : "Dispatch not configured" }).eq("id", job.id);
  }
  return job;
}

export const queueSpiderJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => SpiderJobInput.parse(input)).handler(async ({ data, context }) => {
  await assertSpiderAdmin(context);
  validateSpiderUrl(data.sourceUrl);
  await assertTitle(context, data.titleId);
  return insertJob(context, { source_url: data.sourceUrl, source_path: null, convert: data.convert, publish_after_check: data.publish, telegram_after_publish: data.telegram }, data.titleId);
});

export const queueSpiderUploadJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({
  titleId: z.string().uuid(),
  sourcePath: z.string().regex(/^b2\/videos\/spider-inbox\/[A-Za-z0-9._-]{1,180}$/),
  convert: z.boolean().default(true),
  publish: z.boolean().default(false),
  telegram: z.boolean().default(false),
  authorised: z.literal(true),
}).strict().parse(input)).handler(async ({ data, context }) => {
  await assertSpiderAdmin(context);
  await assertTitle(context, data.titleId);
  return insertJob(context, { source_url: null, source_path: data.sourcePath, convert: data.convert, publish_after_check: data.publish, telegram_after_publish: data.telegram }, data.titleId);
});

export const retrySpiderJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input)).handler(async ({ data, context }) => {
  await assertSpiderAdmin(context);
  const { data: job, error } = await (context.supabase as any).from("spider_jobs").select("id,title_id,status").eq("id", data.jobId).single();
  if (error || !job || !["failed", "queued", "cancelled"].includes(job.status)) throw new Error("Only failed or queued jobs can be retried.");
  await (context.supabase as any).from("spider_jobs").update({ status: "queued", progress: 0, error_message: null }).eq("id", job.id);
  await dispatchSpiderJob(job.id, job.title_id);
  return { ok: true };
});

export const cancelSpiderJob = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input)).handler(async ({ data, context }) => {
  await assertSpiderAdmin(context);
  const { error } = await (context.supabase as any).from("spider_jobs").update({ status: "cancelled" }).eq("id", data.jobId).in("status", ["queued", "running", "uploading", "converting"]);
  if (error) throw new Error("Could not cancel Spider job.");
  return { ok: true };
});

export const publishSpiderResult = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ jobId: z.string().uuid(), telegram: z.boolean().default(false) }).parse(input)).handler(async ({ data, context }) => {
  await assertSpiderAdmin(context);
  const { data: job, error } = await (context.supabase as any).from("spider_jobs").select("title_id,status,output_path,checks_passed").eq("id", data.jobId).single();
  if (error || !job || job.status !== "done" || !job.output_path || !job.checks_passed) throw new Error("Only a completed, verified MP4 can be published.");
  const { error: updateError } = await (context.supabase as any).from("catalog_titles").update({ video_path: job.output_path, published: true, stream_status: "self_hosted" }).eq("id", job.title_id);
  if (updateError) throw new Error("MP4 verified, but catalogue publishing failed.");
  await (context.supabase as any).from("spider_jobs").update({ status: "published" }).eq("id", data.jobId);
  if (data.telegram) {
    const { postTitleToTelegram } = await import("./telegram.server");
    await postTitleToTelegram(context.supabase, job.title_id);
  }
  return { ok: true, watchUrl: `https://lovan.site/title/${job.title_id}` };
});
