import { drain, retention } from "@/lib/event-support/runtime";
import { drainChat, expireChat } from "@/lib/event-support/chat";
import { safeEqual } from "@/lib/event-support/crypto";
import { eventSupportEnabled } from "@/lib/event-support/config";

export const maxDuration = 30;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!eventSupportEnabled() || secret.length < 32 || !safeEqual(request.headers.get("authorization") ?? "", "Bearer " + secret)) {
    return new Response(null, { status: 401 });
  }
  try {
    await Promise.all([drain(), drainChat(null)]);
    await Promise.all([retention(), expireChat(Date.now())]);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[event support] Scheduled drain failed");
    return Response.json({ ok: false }, { status: 503 });
  }
}
