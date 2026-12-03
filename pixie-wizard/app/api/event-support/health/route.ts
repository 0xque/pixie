import { query } from "@/lib/event-support/db";
import { eventSupportEnabled, hostedRuntime } from "@/lib/event-support/config";

export async function GET() {
  if (!eventSupportEnabled()) return new Response(null, { status: 404 });
  try {
    if (hostedRuntime() && !process.env.VERCEL_DEPLOYMENT_ID) throw new Error("Queue deployment is unavailable");
    await query("SELECT wake_published_at FROM event_receipts LIMIT 1");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[event support] Health check failed");
    return Response.json({ ok: false }, { status: 503 });
  }
}
