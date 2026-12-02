import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const sha = (value: string) => createHash("sha256").update(value).digest("hex");
export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function master() {
  const key = process.env.PIXIE_EVENT_MASTER_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error("Event support requires a 32-byte hex master key");
  return Buffer.from(key, "hex");
}

export function protect(value: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master(), iv);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

export function unprotect(value: string, context: string) {
  const bytes = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", master(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString("utf8");
}

export const fingerprint = (value: string) => "•••• " + digest("fingerprint", value).slice(0, 10);
export const digest = (purpose: string, value: string) =>
  createHmac("sha256", master()).update(purpose).update("\0").update(value).digest("hex");
