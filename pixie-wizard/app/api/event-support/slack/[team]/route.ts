import { after } from "next/server";
import { protect } from "@/lib/event-support/crypto";
import { enqueue, installation } from "@/lib/event-support/db";
import { drain } from "@/lib/event-support/runtime";
import { acceptSlack, fixtureMode } from "@/lib/event-support/slack";
import { drainChat, enqueueChat } from "@/lib/event-support/chat";

export const maxDuration = 30;

export async function POST(request: Request, context: { params: Promise<{ team: string }> }) {
  const { team } = await context.params;
  if (process.env.PIXIE_EVENT_ENABLED !== "1" || !/^T[A-Z0-9]{2,31}$/.test(team)) return new Response(null, { status: 404 });
  try {
    const config = await installation(team);
    const { response, queued } = await acceptSlack(request, config, async (event) => {
      if (!config) return false;
      return await enqueue(config, event, protect(event.question, team + ":question:" + event.id)) ||
        await enqueueChat(config, event);
    });
    const deferFixtureDrain = fixtureMode() && process.env.PIXIE_EVENT_FIXTURE_DEFER_DRAIN === "1";
    if (queued && !deferFixtureDrain) after(async () => {
      try { await Promise.all([drain(team), drainChat(team)]); }
      catch { console.error("[event support] Background drain failed"); }
    });
    return response;
  } catch {
    console.error("[event support] Slack receipt unavailable");
    return new Response(null, { status: 503 });
  }
}
