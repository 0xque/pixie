import { query } from "@/lib/event-support/db";
import { sha } from "@/lib/event-support/crypto";
import { eventSupportEnabled } from "@/lib/event-support/config";

export async function GET(_req: Request, context: { params: Promise<{ team: string; event: string; revision: string }> }) {
  const { team, event, revision } = await context.params;
  if (!eventSupportEnabled() || !/^T[A-Z0-9]{2,31}$/.test(team) ||
    !/^[a-z0-9][a-z0-9-]{0,49}$/.test(event) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(revision)) return new Response(null, { status: 404 });
  try {
    const { rows: [row] } = await query(
      "SELECT title,content,content_hash,url,created_at FROM event_sources WHERE team=$1 AND event=$2 AND revision=$3 AND status='approved'",
      [team, event, revision],
    );
    if (!row || sha(row.content) !== row.content_hash) return new Response(null, { status: 404 });
    return new Response(row.title + "\n" + (row.url ? "Original: " + row.url + "\n" : "") +
      "Captured: " + new Date(Number(row.created_at)).toISOString() + "\n\n" + row.content, {
      headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff", "cache-control": "no-store" },
    });
  } catch {
    console.error("[event support] Source snapshot unavailable");
    return new Response(null, { status: 503 });
  }
}
