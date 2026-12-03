# Pixie Event Support on Vercel

This guide covers the Next.js Event Support dashboard and HTTP Events API in `pixie-wizard`. [The Socket Mode Core has its own deployment guide](deployment.md).

## How it works

```mermaid
flowchart LR
    Member[Member mentions Pixie in the event channel] --> HTTP[Verify the Slack signature and channel binding]
    HTTP --> Queue[(PostgreSQL receipt and job)]
    Queue --> Signal[Vercel Queue wake for the accepted event]
    Signal --> ACK[HTTP 200 after publish confirmed]
    Signal --> Worker[Bounded background worker]
    Worker --> Sources[Current approved source snapshots]
    Sources --> Selector[Free Decider selects a passage ID]
    Selector --> Check{Source and key still current?}
    Check -->|Yes| Quote[Exact quote and snapshot link in Slack]
    Check -->|No or insufficient evidence| Inbox[Handoff in Slack and helper Inbox]
    Organizer[Organizer signs in to Event Support] --> Sources
    Organizer --> Preview[Preview a quote or handoff]
    Contributor[Contributor consents to one event] --> Keys[Encrypted key and daily request limit]
    Keys --> Selector
    Casual[Optional dedicated casual channel] --> Chat[Separate chat key and prompt checks]
```

Decider is simulated in the offline smoke. Live source selection stays closed until the exact free endpoint’s privacy behavior is verified. With live selection closed, questions that need source selection go to the helper flow.

## Vercel project

Use the Next.js preset, the `pixie-wizard` Root Directory and Node.js 22 or 24. Build with `bun run build` and install with `bun install --frozen-lockfile`. Keep the function and external PostgreSQL database in nearby regions and leave Next.js output tracing root detection enabled. The checked-in `vercel.json` registers the private `queue/v2beta` callback for the `pixie-event-wake` topic. The Queue SDK uses Vercel OIDC and the deployment ID to scope publishes and callbacks. [Vercel monorepo setup](https://vercel.com/docs/monorepos) · [Vercel Queues quickstart](https://vercel.com/docs/queues/quickstart)

| Server environment variable | Purpose |
| --- | --- |
| `PIXIE_EVENT_ENABLED=1` | Enables the dashboard and event endpoints at runtime. |
| `PIXIE_EVENT_QUEUE_REQUIRED=1` | Explicitly requires a queue wake before Slack acknowledgment. Detected Vercel runtimes always require it. |
| `PIXIE_EVENT_PREVIEW_FIXTURES=1` | Enable fake Slack, Decider, and casual chat on a protected Vercel Preview. A Preview needs this opt-in to enable Event Support. Setting it in Production closes the feature. |
| `PIXIE_EVENT_DATABASE_URL` | PostgreSQL connection string for this instance. Use a dedicated database and a certificate-validated connection. |
| `PIXIE_EVENT_PUBLIC_URL` | Public HTTPS application origin used to build citation URLs. |
| `PIXIE_EVENT_MASTER_KEY` | 32 random bytes encoded as 64 hex characters. Protect it alongside database backups. Replacing it invalidates sessions and requires re-encrypting stored credentials and queued text. |
| `PIXIE_EVENT_OPERATORS` | JSON array of objects with `id`, `team`, `role` and `tokenHash`. Roles are `owner`, `helper` and `contributor`. `tokenHash` is the SHA-256 hex digest of that operator’s 64-character random hex token. |
| `PIXIE_EVENT_SOURCE_HOSTS` | Optional comma-separated allowlist for HTTPS imports. Text uploads and curated FAQ work without it. |
| `CRON_SECRET` | A scheduler bearer secret of at least 32 characters. Vercel uses it for its scheduled recovery endpoint. |
| `PIXIE_EVENT_CHAT_LIVE` | Leave unset for event support alone. The optional casual mode requires `1`, explicit workspace consent, a separate public channel and its own free-model credential. |

Keep the original operator tokens in a secure handoff and put only their hashes in the server setting. Removing an operator or changing their token hash revokes that operator’s existing cookie. The local `PIXIE_EVENT_FIXTURES` flag is honored only outside Vercel.

Run `bun run migrate:event` from `pixie-wizard` with `PIXIE_EVENT_DATABASE_URL` set before enabling a deployment. A new event database applies migrations 006, 007 and 008. An existing event database on 007 applies only 008, adding a nullable publish-confirmation timestamp to receipts. A successful `GET /api/event-support/health` returns `{"ok":true}` after the migration and checks deployment identity on Vercel.

## Protected Hobby preview

1. Scope the settings to the preview branch. Use Vercel Authentication with Deployment Protection on the Preview URLs. Enable access to System Environment Variables and leave Vercel OIDC enabled. Pixie needs runtime `VERCEL`, `VERCEL_ENV`, and `VERCEL_DEPLOYMENT_ID`. [Deployment Protection](https://vercel.com/docs/deployment-protection) · [System environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)
2. Set `PIXIE_EVENT_ENABLED=1`, `PIXIE_EVENT_PREVIEW_FIXTURES=1`, and `PIXIE_EVENT_QUEUE_REQUIRED=1` for that Preview. Set its isolated `PIXIE_EVENT_DATABASE_URL`, preview HTTPS origin as `PIXIE_EVENT_PUBLIC_URL`, a distinct `PIXIE_EVENT_MASTER_KEY`, and hashed fictional operator accounts in `PIXIE_EVENT_OPERATORS`. Run the migration against that database. Leave `PIXIE_EVENT_CHAT_LIVE` and `PIXIE_EVENT_SOURCE_HOSTS` unset. Fixture mode can still exercise casual chat with a fake key and accepts only text, Markdown, and FAQ for sources.
3. Open the protected Preview and verify health and organizer sign-in. Configure fictional workspace `TPOCKET`, app `APOCKET`, support channel `CPOCKET`, an `xoxb-fixture-` token, and a synthetic signing secret. Create Pocket Arcade, approve the text from `pixie-wizard/fixtures/pocket-arcade.md`, then consent to a `sk-or-fixture-` key for that event. The fake bot user is `UPIXIE`.
4. From an authorized fixture runner, POST a signed `app_mention` to `/api/event-support/slack/TPOCKET` through the protected Preview. A privately configured `x-vercel-protection-bypass` header can authenticate scripted calls while browser users use Vercel Authentication. Keep the bypass in a secret store and leave the queue callback private. Verify a signed challenge, one rule quote with the active citation, a replay with the same event ID, and a prize handoff in the **Helpers** inbox. Vercel Queue observability shows callback attempts, while the fake Slack transport records the synthetic delivery text and citation in the Preview logs. [Protection bypass for automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
5. Measure both cold and warm signed HTTP acknowledgments against Slack’s three-second window. Check the actual Queue operation and Functions usage in Vercel. Hobby includes the first 1,000,000 Queue API operations and meters invoked functions separately. Publishing with an idempotency key counts as two publish units. Allowance exhaustion, OIDC, and trigger availability are hosted checks. [Vercel Queue pricing and limits](https://vercel.com/docs/queues/pricing) · [Slack acknowledgment window](https://docs.slack.dev/apis/events-api/)

After configuring the fictional workspace, load `PIXIE_PREVIEW_ORIGIN`, `PIXIE_FIXTURE_SIGNING_SECRET`, and, for scripted access, `VERCEL_AUTOMATION_BYPASS_SECRET` into the authorized runner. This sends a synthetic registration question, its exact replay, and an unknown-prize question to the protected Vercel Preview.

```sh
node --input-type=module <<'JS'
import { createHmac } from "node:crypto";
const preview = new URL(process.env.PIXIE_PREVIEW_ORIGIN);
if (preview.protocol !== "https:" || !preview.hostname.endsWith(".vercel.app") ||
    preview.username || preview.password || preview.port) throw new Error("Use the protected Vercel Preview origin");
const secret = process.env.PIXIE_FIXTURE_SIGNING_SECRET;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!secret || !bypass) throw new Error("Load the fixture signing secret and authorized protection bypass");
const endpoint = new URL("/api/event-support/slack/TPOCKET", preview);
const stamp = Math.floor(Date.now() / 1000).toString();
const fixture = (suffix, text) => JSON.stringify({
  type: "event_callback", team_id: "TPOCKET", api_app_id: "APOCKET",
  event_id: "EvPocket" + Date.now() + suffix,
  event: { type: "app_mention", user: "UMEMBER", channel: "CPOCKET", ts: stamp + "." + suffix, text: "<@UPIXIE> " + text },
});
const quote = fixture("100001", "When does registration close?");
const prize = fixture("100002", "What prize does Pocket Arcade give?");
for (const body of [quote, quote, prize]) {
  const started = performance.now();
  const signature = "v0=" + createHmac("sha256", secret).update("v0:" + stamp + ":" + body).digest("hex");
  const response = await fetch(endpoint, {
    method: "POST", redirect: "error", body, headers: {
      "content-type": "application/json", "x-vercel-protection-bypass": bypass,
      "x-slack-request-timestamp": stamp, "x-slack-signature": signature,
    },
  });
  const elapsed = Math.round(performance.now() - started);
  console.log(JSON.parse(body).event_id, response.status, elapsed + " ms");
  if (response.status !== 200 || elapsed >= 3000) process.exitCode = 1;
}
JS
```

## Organizer and helper setup

1. Sign in at `/event-support` with the Slack team ID, named operator ID and issued token. In **Settings**, save the bot token, app ID and signing secret for an operator-owned Slack app. The bot token is checked against the configured workspace.
2. In Slack, configure HTTP delivery to `/api/event-support/slack/<team-id>` and subscribe to `app_mention` with `app_mentions:read`. The bot also needs `channels:read` to confirm the public channel and `chat:write` to reply in its threads. Invite the bot to that channel and use Slack’s signed URL challenge to check the signing secret. [Slack Events API](https://docs.slack.dev/apis/events-api/) · [Slack app mention](https://docs.slack.dev/reference/events/app_mention/)
3. Create the event in **Settings**. In **Knowledge**, save a public text, Markdown, FAQ or allowlisted URL snapshot. Review the complete snapshot before approving publication. Approving a revision retires the previous one for that source slug and invalidates its cache entries and old citation URL.
4. **Keys** shows only the signed-in operator’s contribution. An operator can consent to one event, set its maximum daily requests, and revoke or replace the key. Save real credentials only after confirming the provider gate below.
5. Use **Preview** to check verifiable and unsupported questions. **Helpers** opens the handoff inbox for owners and helpers, where they can take over a thread, review decisions or export their workspace’s reviews. Contributors see only their own key controls and the event choices for their workspace.

## Recovery and live gates

Accepted event receipts and jobs are committed together. On Vercel, Pixie returns HTTP 200 only after confirming that the broker durably accepted a wake for pending work. The wake carries only the workspace ID, event ID and an integrity tag. If publish confirmation is missing, Pixie returns HTTP 503 and the next signed Slack retry can publish the same idempotency key. A failure before broker acceptance that Slack never retries leaves a PostgreSQL job for manual recovery.

The private callback scopes its claim to that receipt and checks the configured channel, approved source and key versions before sending. A live lease keeps the broker message retryable. An expired processing lease creates a helper handoff. An expired send intent becomes uncertain for human review, preventing an automatic resend after an ambiguous external delivery. Queue wakes retry with a ten-second trigger delay and expire after one hour. Questions older than 15 minutes go to helper review. The daily legacy Cron supports retention and manual recovery via the authenticated `GET /api/event-support/drain`. The Preview timing path is the per-event queue. [Vercel Queue delivery and rollouts](https://vercel.com/docs/queues/concepts)

The only modeled support target is `perplexity/pplx-decider-v1.3:free`. The request asks for zero data retention, denied data collection and no provider fallback. The published free endpoint shows zero pricing but does not confirm it enforces those controls for Decisions on that exact route. Keep live selection closed until endpoint behavior is confirmed under a separate authorized test. Pixie accepts only validated passage IDs and a zero-cost response from the expected model. It never forwards selector-authored prose or falls back to a paid model or another key within a request. [Decisions API](https://openrouter.ai/docs/guides/features/decisions) · [Decider free endpoint metadata](https://openrouter.ai/api/v1/models/perplexity/pplx-decider-v1.3:free/endpoints)

Optional casual chat has a separate channel and credential, accepts bounded conversational requests, and directs event questions to the support channel. The operator must allow it explicitly. Leave live chat off until its own transport is separately verified.

## Repeat the offline acceptance test

From the repository root, install both packages with `bun install --frozen-lockfile`. Build Wizard with the event variables unset. Configure a new empty local PostgreSQL database for each run, then run:

```sh
(cd pixie-wizard && bun install --frozen-lockfile && bun run build)
PIXIE_EVENT_SMOKE_DATABASE_URL=postgresql://user:password@127.0.0.1/pixie_smoke \
CHROMIUM_PATH=/usr/bin/chromium \
PIXIE_EVENT_SCREENSHOTS=/tmp/pixie-event-screenshots \
  node pixie-wizard/scripts/smoke-event-support.mjs
```

Use a local Chromium executable or install the Playwright-pinned browser through the repository package. The smoke starts local servers from the same production build. It checks the runtime flag, applies the event migrations, signs in through the browser, and verifies signed HTTP requests against real PostgreSQL and fake outbound transport. It leaves fictional data in the dedicated database and writes four PNGs. It uses only fixed synthetic credentials and blocks external browser requests.

The recovery server sets `PIXIE_EVENT_FIXTURE_DEFER_DRAIN=1` to simulate a missed immediate worker invocation. The switch is honored only in local fixture mode. The smoke calls the authenticated recovery route and verifies one quoted delivery despite duplicate Slack receipts, helper handoff for expired processing, no resend after an expired send intent, and a two-job claim limit with three queued support events. These checks exercise the local recovery route. Staging verifies the hosted schedule and cold-start timing.

The broker smoke routes the real Queue SDK through a loopback fixture broker. It checks PostgreSQL and publish ordering, an ambiguous broker response and retry, signed callback proof, a live lease retry, duplicate callback suppression, event scoping, preview-only guards and local override refusal on Vercel. This exercises the route code and SDK wire path locally. Verify Vercel OIDC, deployment protection, native callback delivery, and timing on the protected deployment.
