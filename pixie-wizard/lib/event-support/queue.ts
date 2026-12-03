import { QueueClient } from "@vercel/queue";
import { digest, safeEqual } from "./crypto";
import { hostedRuntime, localFixtures } from "./config";
import { hasPendingJob } from "./db";
import { drain } from "./runtime";
import { drainChat } from "./chat";

const TOPIC = "pixie-event-wake";
const localBroker = () => localFixtures() ? process.env.PIXIE_EVENT_FIXTURE_QUEUE_URL : undefined;
export const queueRequired = () => hostedRuntime() || process.env.PIXIE_EVENT_QUEUE_REQUIRED === "1" || Boolean(localBroker());

let client: QueueClient | undefined;
function queueClient() {
  if (client) return client;
  const address = localBroker();
  if (!address) {
    if (!hostedRuntime() || !process.env.VERCEL_DEPLOYMENT_ID) throw new Error("Event queue requires a Vercel deployment");
    return client = new QueueClient();
  }
  const url = new URL(address);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.username || url.password ||
    url.pathname !== "/" || url.search || url.hash) throw new Error("Fixture queue must use a loopback broker");
  return client = new QueueClient({
    region: "iad1", resolveBaseUrl: () => url, deploymentId: "dpl_pixie_fixture", token: "pixie-loopback-queue",
  });
}

const proof = (team: string, eventId: string) => digest("queue-wake", JSON.stringify([team, eventId]));

export async function publishWake(team: string, eventId: string, remainingMs: number) {
  if (remainingMs <= 0) throw new Error("Event queue publish deadline passed");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      queueClient().send(TOPIC, { team, eventId, proof: proof(team, eventId) }, {
        idempotencyKey: team + ":" + eventId,
        retentionSeconds: 3600,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Event queue publish deadline passed")), remainingMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let callback: ReturnType<QueueClient["handleCallback"]> | undefined;
export function receiveWake(request: Request) {
  callback ??= queueClient().handleCallback(async (message, metadata) => {
    if (metadata.topicName !== TOPIC || !message || typeof message !== "object") return;
    const { team, eventId, proof: signature } = message as Record<string, unknown>;
    if (typeof team !== "string" || !/^T[A-Z0-9]{2,31}$/.test(team) ||
      typeof eventId !== "string" || !/^Ev[A-Za-z0-9]{3,80}$/.test(eventId) ||
      typeof signature !== "string" || !/^[a-f0-9]{64}$/.test(signature) ||
      !safeEqual(signature, proof(team, eventId))) return;

    await Promise.all([drain(team, eventId), drainChat(team, eventId)]);
    // A concurrent worker or an unexpired crash lease still owns this job.
    if (await hasPendingJob(team, eventId)) throw new Error("Event work is still in progress");
  }, { visibilityTimeoutSeconds: 40 });
  return callback(request);
}
