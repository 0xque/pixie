import { query } from "@/lib/event-support/db";

export async function GET() {
  if (process.env.PIXIE_EVENT_ENABLED !== "1") return new Response(null, { status: 404 });
  try {
    await query("SELECT 1 FROM event_workspaces LIMIT 1");
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[event support] Health check failed");
    return Response.json({ ok: false }, { status: 503 });
  }
}
