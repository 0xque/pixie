import { eventSupportEnabled } from "@/lib/event-support/config";
import { queueRequired, receiveWake } from "@/lib/event-support/queue";

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!eventSupportEnabled() || !queueRequired()) return new Response(null, { status: 404 });
  try {
    return await receiveWake(request);
  } catch {
    return new Response(null, { status: 503 });
  }
}
