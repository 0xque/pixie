import { after } from "next/server";
import { protect } from "@/lib/event-support/crypto";
import { enqueue, hasUnsignaledJob, installation, markWakePublished } from "@/lib/event-support/db";
import { drain } from "@/lib/event-support/runtime";
import { acceptSlack } from "@/lib/event-support/slack";
import { drainChat, enqueueChat } from "@/lib/event-support/chat";
import { eventSupportEnabled, localFixtures } from "@/lib/event-support/config";
import { publishWake, queueRequired } from "@/lib/event-support/queue";

export const maxDuration = 30;

export async function POST(request: Request, context: { params: Promise<{ team: string }> }) {
  const started = performance.now();
  const { team } = await context.params;
  if (!eventSupportEnabled() || !/^T[A-Z0-9]{2,31}$/.test(team)) return new Response(null, { status: 404 });
  const wakeRequired = queueRequired();
  try {
    const config = await installation(team);
    const { response, queued } = await acceptSlack(request, config, async (event) => {
      if (!config) return false;
      const inserted = await enqueue(config, event, protect(event.question, team + ":question:" + event.id)) ||
        await enqueueChat(config, event);
      if (wakeRequired && (inserted || await hasUnsignaledJob(team, event.id))) {
        // If a publish or its local confirmation fails, Slack can retry this same wake.
        await publishWake(team, event.id, Math.min(1500, 2400 - (performance.now() - started)));
        await markWakePublished(team, event.id);
      }
      return inserted;
    });
    const deferFixtureDrain = localFixtures() && process.env.PIXIE_EVENT_FIXTURE_DEFER_DRAIN === "1";
    if (queued && !wakeRequired && !deferFixtureDrain) after(async () => {
      try { await Promise.all([drain(team), drainChat(team)]); }
      catch { console.error("[event support] Background drain failed"); }
    });
    return response;
  } catch {
    console.error("[event support] Slack receipt unavailable");
    return new Response(null, { status: 503 });
  }
}
