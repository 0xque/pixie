import { createHmac } from "node:crypto";
import { safeEqual } from "./crypto";
import { readBounded, slackText } from "./engine";

export type SlackEvent = { id: string; channel: string; thread: string; question: string };
export type SlackInstallation = { team: string; app_id: string; bot_user: string; slack_version: string; slack_secret: string; slack_token: string };
const slackId = (prefix: string, value: unknown): value is string => typeof value === "string" && new RegExp("^" + prefix + "[A-Z0-9]{2,31}$").test(value);

export function slackSignature(secret: string, timestamp: string, bytes: Buffer) {
  return "v0=" + createHmac("sha256", secret).update("v0:" + timestamp + ":").update(bytes).digest("hex");
}

export async function acceptSlack(
  request: Request,
  install: SlackInstallation | null,
  enqueue: (event: SlackEvent) => Promise<boolean>,
  now = Date.now(),
) {
  const stamp = request.headers.get("x-slack-request-timestamp") ?? "";
  const signature = request.headers.get("x-slack-signature") ?? "";
  if (!install || !/^\d{10}$/.test(stamp) || Math.abs(now / 1000 - Number(stamp)) > 300 || !/^v0=[a-f0-9]{64}$/.test(signature)) {
    return { response: new Response(null, { status: 401 }), queued: false };
  }
  let bytes: Buffer;
  try { bytes = await readBounded(request.body, 65536); }
  catch { return { response: new Response(null, { status: 413 }), queued: false }; }
  if (!safeEqual(signature, slackSignature(install.slack_secret, stamp, bytes))) {
    return { response: new Response(null, { status: 401 }), queued: false };
  }
  let body;
  try { body = JSON.parse(bytes.toString("utf8")); }
  catch { return { response: new Response(null, { status: 400 }), queued: false }; }
  if (body?.type === "url_verification" && typeof body.challenge === "string" && body.challenge.length <= 256) {
    return { response: new Response(body.challenge, { headers: { "content-type": "text/plain; charset=utf-8" } }), queued: false };
  }
  const event = body?.event;
  const thread = event?.thread_ts ?? event?.ts;
  if (body?.type !== "event_callback" || body.team_id !== install.team || body.api_app_id !== install.app_id ||
    body.is_ext_shared_channel === true || (event?.team && event.team !== install.team) ||
    event?.type !== "app_mention" || event.subtype || event.bot_id || event.user === install.bot_user ||
    !slackId("U", event.user) || !slackId("C", event.channel) ||
    typeof body.event_id !== "string" || !/^Ev[A-Za-z0-9]{3,80}$/.test(body.event_id) ||
    typeof thread !== "string" || !/^\d{10}\.\d{6}$/.test(thread) || typeof event.text !== "string") {
    return { response: new Response(null, { status: 200 }), queued: false };
  }
  const question = event.text.replace(new RegExp("^<@" + install.bot_user + ">\\s*"), "").trim().slice(0, 701);
  const queued = await enqueue({ id: body.event_id, channel: event.channel, thread, question });
  return { response: new Response(null, { status: 200 }), queued };
}

export type SlackClient = {
  authenticate: (token: string, team: string) => Promise<string>;
  isPublic: (token: string, channel: string) => Promise<boolean>;
  send: (token: string, channel: string, thread: string, text: string, citation?: string) => Promise<string>;
};

export function slackClient(request: typeof fetch = fetch): SlackClient {
  async function call(method: string, token: string, body: object) {
    const response = await request("https://slack.com/api/" + method, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Slack request failed");
    const result = JSON.parse((await readBounded(response.body, 65536)).toString("utf8"));
    if (result?.ok !== true) throw new Error("Slack request failed");
    return result;
  }

  return {
    async authenticate(token, team) {
      const response = await call("auth.test", token, {});
      if (response.team_id !== team || !slackId("U", response.user_id) || !response.bot_id) throw new Error("The bot token does not belong to this workspace");
      return response.user_id;
    },
    async isPublic(token, channel) {
      const response = await call("conversations.info", token, { channel });
      const info = response.channel;
      return info?.id === channel && info.is_channel === true && info.is_private === false &&
        info.is_archived === false && info.is_ext_shared !== true && info.is_pending_ext_shared !== true && info.is_shared !== true;
    },
    async send(token, channel, thread, text, citation) {
      const quote = slackText(text);
      const response = await call("chat.postMessage", token, {
        channel, thread_ts: thread, text: quote + (citation ? "\nSource: " + slackText(citation) : ""),
        link_names: false, unfurl_links: false, unfurl_media: false,
        blocks: [
          { type: "section", text: { type: "plain_text", text, emoji: false } },
          ...(citation ? [{ type: "section", text: { type: "mrkdwn", text: "<" + citation + "|Source>" } }] : []),
        ],
      });
      if (typeof response.ts !== "string") throw new Error("Slack did not confirm delivery");
      return response.ts;
    },
  };
}

export const fixtureMode = () => process.env.PIXIE_EVENT_FIXTURES === "1" && !process.env.VERCEL;
export const slackTransport = (): SlackClient => fixtureMode() ? {
  async authenticate(token) {
    if (!token.startsWith("xoxb-fixture-")) throw new Error("Fixture bot token required");
    return "UPIXIE";
  },
  async isPublic(_token, channel) { return /^C[A-Z0-9]+$/.test(channel) && channel !== "CPRIVATE"; },
  async send(_token, _channel, _thread, text, citation) {
    console.info("[fixture Slack]", JSON.stringify({ text, citation }));
    return (Date.now() / 1000).toFixed(6);
  },
} : slackClient();
