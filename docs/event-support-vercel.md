# Pixie Event Support on Vercel

This guide covers the Next.js Event Support dashboard and HTTP Events API in `pixie-wizard`. [The Socket Mode Core has its own deployment guide](deployment.md).

## How it works

```mermaid
flowchart LR
    Member[Member mentions Pixie in the event channel] --> HTTP[Verify the Slack signature and channel binding]
    HTTP --> Queue[(PostgreSQL receipt and job)]
    Queue --> ACK[HTTP 200]
    ACK --> Worker[Bounded background worker]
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

Use the Next.js preset, the `pixie-wizard` Root Directory and the Node.js runtime. The tested build command is `bun run build`; use `bun install --frozen-lockfile` for reproducible installs. The project uses its checked-in `vercel.json`. Keep the function and the external PostgreSQL database in nearby regions. Vercel’s Next.js integration runs `after()` within the function duration. [Vercel monorepo setup](https://vercel.com/docs/monorepos) · [Vercel background work](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package)

| Server environment variable | Purpose |
| --- | --- |
| `PIXIE_EVENT_ENABLED=1` | Enables the dashboard and event endpoints at runtime. |
| `PIXIE_EVENT_DATABASE_URL` | PostgreSQL connection string for this instance. Use a dedicated database and a certificate-validated connection. |
| `PIXIE_EVENT_PUBLIC_URL` | Public HTTPS application origin used to build citation URLs. |
| `PIXIE_EVENT_MASTER_KEY` | 32 random bytes encoded as 64 hex characters. Protect it alongside database backups. Replacing it invalidates sessions and requires re-encrypting stored credentials and queued text. |
| `PIXIE_EVENT_OPERATORS` | JSON array of objects with `id`, `team`, `role` and `tokenHash`. Roles are `owner`, `helper` and `contributor`. `tokenHash` is the SHA-256 hex digest of that operator’s 64-character random hex token. |
| `PIXIE_EVENT_SOURCE_HOSTS` | Optional comma-separated allowlist for HTTPS imports. Text uploads and curated FAQ work without it. |
| `CRON_SECRET` | A scheduler bearer secret of at least 32 characters. Vercel uses it for its scheduled recovery endpoint. |
| `PIXIE_EVENT_CHAT_LIVE` | Leave unset for event support alone. The optional casual mode requires `1`, explicit workspace consent, a separate public channel and its own free-model credential. |

Keep the original operator tokens in a secure handoff and put only their hashes in the server setting. Removing an operator or changing their token hash revokes that operator’s existing cookie. The fixture flag is honored only outside Vercel.

Run `bun run migrate:event` from `pixie-wizard` with `PIXIE_EVENT_DATABASE_URL` set before enabling a deployment. This applies event migrations 006 and 007 against an empty event database. A successful `GET /api/event-support/health` returns `{"ok":true}` once the event tables are available.

## Organizer and helper setup

1. Sign in at `/event-support` with the Slack team ID, named operator ID and issued token. In **Settings**, save the bot token, app ID and signing secret for an operator-owned Slack app. The bot token is checked against the configured workspace.
2. In Slack, configure HTTP delivery to `/api/event-support/slack/<team-id>` and subscribe to `app_mention` with `app_mentions:read`. The bot also needs `channels:read` to confirm the public channel and `chat:write` to reply in its threads. Invite the bot to that channel and use Slack’s signed URL challenge to check the signing secret. [Slack Events API](https://docs.slack.dev/apis/events-api/) · [Slack app mention](https://docs.slack.dev/reference/events/app_mention/)
3. Create the event in **Settings**. In **Sources**, save a public text, Markdown, FAQ or allowlisted URL snapshot. Review the complete snapshot before approving publication. Approving a revision retires the previous one for that source slug and invalidates its cache entries and old citation URL.
4. **Keys** shows only the signed-in operator’s contribution. An operator can consent to one event, set its maximum daily requests, and revoke or replace the key. Save real credentials only after confirming the provider gate below.
5. Use **Preview** to check verifiable and unsupported questions. Owners and helpers can open **Inbox** to take over a thread, review decisions or export their workspace’s reviews. Contributors see their own key controls and the choices for their workspace.

## Recovery and live gates

Accepted event receipts and jobs are committed together before HTTP 200. The worker checks the configured channel, approved source and key versions before sending. If Slack delivery is ambiguous, the worker marks the job uncertain for human review. Duplicate receipts do not resend it. Queued questions are encrypted, and question text is cleared on completion or expiry. Review examples are opt-in and should be manually redacted.

The checked-in Cron entry calls `GET /api/event-support/drain` daily as a backstop. For a live event, configure an authenticated recovery scheduler to call it before the 15-minute queue lifetime elapses, for example every minute during the event. Vercel Hobby Cron runs at most once daily, so a daily job alone cannot recover within that window. Verify cold-start acknowledgment latency and recovery in the intended hosted region with an approved staging app before relying on it. [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs) · [Slack acknowledgment window](https://docs.slack.dev/apis/events-api/)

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
