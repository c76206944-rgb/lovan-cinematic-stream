import { AwsClient } from "aws4fetch";

// Videos in private object storage are saved in the catalogue as "<provider>/<object key>":
// "r2/..." for Cloudflare R2 and "b2/..." for Backblaze B2. Both speak the S3 protocol.
export const R2_PREFIX = "r2/";
export const B2_PREFIX = "b2/";
const PREFIX_RE = /^(r2|b2)\//;

export function isR2Path(path: string | null | undefined): path is string {
  return typeof path === "string" && PREFIX_RE.test(path);
}

/** Kept for callers: returns the full prefixed path, which every helper below understands. */
export function r2Key(path: string) {
  return path;
}

function b2Env() {
  const keyId = process.env["B2_KEY_ID"];
  const appKey = process.env["B2_APPLICATION_KEY"];
  const bucket = process.env["B2_BUCKET_NAME"] || process.env["B2_BUCKET"];
  const endpoint = (process.env["B2_ENDPOINT"] ?? "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return keyId && appKey && bucket && endpoint ? { keyId, appKey, bucket, endpoint } : null;
}

export function b2Configured() {
  return Boolean(b2Env());
}

export function r2Configured() {
  return Boolean(
    process.env["CLOUDFLARE_ACCOUNT_ID"] &&
      process.env["CLOUDFLARE_R2_BUCKET"] &&
      process.env["CLOUDFLARE_R2_ACCESS_KEY_ID"] &&
      process.env["CLOUDFLARE_R2_SECRET_ACCESS_KEY"],
  ) || b2Configured();
}

/** Where new uploads go: Backblaze when set up, otherwise Cloudflare. */
export function uploadPrefix(): "b2" | "r2" {
  return b2Configured() ? "b2" : "r2";
}

function resolve(path: string) {
  const provider = path.startsWith(B2_PREFIX) ? "b2" : "r2";
  const key = path.replace(PREFIX_RE, "");
  if (provider === "b2") {
    const env = b2Env();
    if (!env) throw new Error("Backblaze video storage is not set up.");
    const region = /^s3\.([^.]+)\./.exec(env.endpoint)?.[1] ?? "us-east-005";
    const client = new AwsClient({ accessKeyId: env.keyId, secretAccessKey: env.appKey, service: "s3", region });
    return { client, key, base: `https://${env.endpoint}/${env.bucket}` };
  }
  const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"];
  const bucket = process.env["CLOUDFLARE_R2_BUCKET"];
  const accessKeyId = process.env["CLOUDFLARE_R2_ACCESS_KEY_ID"];
  const secretAccessKey = process.env["CLOUDFLARE_R2_SECRET_ACCESS_KEY"];
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("Cloudflare video storage is not set up.");
  }
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" });
  return { client, key, base: `https://${accountId}.r2.cloudflarestorage.com/${bucket}` };
}

function objectUrl(base: string, key: string, query: Record<string, string> = {}) {
  const url = new URL(`${base}/${key.split("/").map(encodeURIComponent).join("/")}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url;
}

/** Private, time-limited link. Files stay private in the bucket. */
export async function presign(method: "GET" | "PUT" | "DELETE", path: string, seconds: number, query: Record<string, string> = {}) {
  const { client, key, base } = resolve(path);
  const url = objectUrl(base, key, query);
  url.searchParams.set("X-Amz-Expires", String(seconds));
  const signed = await client.sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

async function call(method: string, path: string, query: Record<string, string> = {}, body?: BodyInit, headers?: Record<string, string>) {
  const { client, key, base } = resolve(path);
  const res = await client.fetch(objectUrl(base, key, query).toString(), { method, body: body ?? null, headers: headers ?? {} });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Video storage error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return res;
}

export async function r2Put(path: string, body: ArrayBuffer, contentType: string) {
  const res = await call("PUT", path, {}, body, { "content-type": contentType });
  if (!res.ok) throw new Error(`Poster storage error ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export async function r2Head(path: string) {
  const res = await call("HEAD", path);
  if (res.status === 404) return null;
  return { size: Number(res.headers.get("content-length") ?? 0), mimetype: res.headers.get("content-type") ?? "" };
}

export async function r2Delete(path: string) {
  await call("DELETE", path);
}

export async function r2StartMultipart(path: string, contentType: string) {
  const res = await call("POST", path, { uploads: "" }, undefined, { "content-type": contentType });
  const text = await res.text();
  if (!res.ok) throw new Error(`Video storage error ${res.status}: ${text.slice(0, 300)}`);
  const id = /<UploadId>([^<]+)<\/UploadId>/.exec(text)?.[1];
  if (!id) throw new Error("Video storage did not start the upload.");
  return id;
}

export async function r2CompleteMultipart(path: string, uploadId: string, parts: { partNumber: number; etag: string }[]) {
  const xml =
    "<CompleteMultipartUpload>" +
    parts
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag.replace(/[<>&]/g, "")}</ETag></Part>`)
      .join("") +
    "</CompleteMultipartUpload>";
  const res = await call("POST", path, { uploadId }, xml);
  const text = await res.text();
  if (!res.ok || /<Error>/.test(text)) throw new Error(`Could not finish the upload: ${text.slice(0, 300)}`);
}

export async function r2AbortMultipart(path: string, uploadId: string) {
  await call("DELETE", path, { uploadId }).catch(() => undefined);
}
