import { actor } from "@/lib/event-support/auth";
import { query } from "@/lib/event-support/db";
import { unprotect } from "@/lib/event-support/crypto";
import { eventSupportEnabled } from "@/lib/event-support/config";

export async function GET() {
  const operator = eventSupportEnabled() ? await actor() : null;
  if (!operator || operator.role === "contributor") return new Response(null, { status: 403 });
  try {
    const { rows } = await query(`SELECT j.event,j.event_id,j.outcome,j.revision,j.passage,r.label,r.example,r.expires_at
      FROM event_reviews r JOIN event_jobs j USING(team,event_id) WHERE r.team=$1 AND r.expires_at>$2 ORDER BY r.expires_at LIMIT 10000`,
      [operator.team, Date.now()]);
    return Response.json(rows.map((row) => ({ ...row, example: row.example ? unprotect(row.example, operator.team + ":review:" + row.event_id) : null })),
      { headers: { "cache-control": "no-store", "content-disposition": "attachment; filename=pixie-reviews.json" } });
  } catch {
    console.error("[event support] Review export failed");
    return Response.json({ error: "Review export failed" }, { status: 503 });
  }
}
