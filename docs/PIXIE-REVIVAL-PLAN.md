# Pixie revival plan

Goal: an independent, self-hosted Slack support bot that answers common event questions by quoting a verified source. A new operator supplies their own Slack app credentials and optionally their own OpenRouter key. Development, CI, and demo run with no real tokens. No Hack Club workspace access, real installs, live posting, existing credentials, infrastructure changes, or deployment from this task.

## 1. Make a clean install work

- Audit main, the eight open revival PRs, Docker Compose, Core, Wizard, and test fixtures. Identify dependencies and overlapping changes before porting anything. Do not merge old PRs or deploy.
- Make one fresh-install path work with a minimal sample event and fake Slack transport. Repair startup, tenant onboarding, health/readiness, database migrations, and core/wizard integration. Remove mandatory Hack Club/Railway assumptions only where verified. Document restart, backup, upgrade, and secret rotation.
- In the operator wizard, ask for an operator-owned Slack workspace/app and only the credentials their transport needs: bot token and Socket Mode app token, or a signing secret for HTTP events; optional OAuth only if an installation path needs it. Document least-privilege scopes. Mask, store server-side only, redact logs and browser responses, and keep workspace secrets separate. Support rotate/remove. Never request keys in chat or sample fixtures.

## 2. Build the event knowledge flow

- Start with operator-selected public URLs, local Markdown/text and reviewed FAQs. Give the operator a source list, preview and explicit approve button before anything can answer. Keep a first-run fixture with a genuine unknown question.
- Restrict web imports to approved public hosts and paths. Respect site rules and rate limits; never use private Slack history or crawl a workspace. Bound requests, content and redirects, and prevent internal-address fetches at each hop. Do not run active security probes. Preserve source URL, heading, retrieval time, content hash and revisions per workspace/event; invalidate caches when a source is changed, retired, unpublished or deleted.
- Preserve contiguous paragraphs or sections including relevant qualifiers, don't stitch separated lines into a quote or discard adjacent conditions. Add a way to deactivate stale policies. Use the current event only; no cross-tenant fallback, hidden sources or previous questions as authority.

## 3. Return the quote, not generated prose

- Make no-key mode useful: exact reviewed FAQ match or deterministic local retrieval with a validated acceptance rule; only auto-send when the full passage is clearly supported. Conflicting, sensitive, ambiguous, stale and out-of-scope questions abstain or hand off. No generative fallback for this mode.
- In Wizard, expose an optional **Add OpenRouter key** action with clear disclosure of what is sent, masked server-side storage, per-workspace toggle, test, replace and remove. Only send the current allowed question plus a bounded list of approved public excerpts from explicitly opted-in channels, never logs, previous messages, IDs or private content. No provider calls by default.
- Use free Perplexity Decider on the OpenRouter Decisions API as an optional passage-ID selector. Verify the current contract and free endpoint; require a no-match option, validate allowed IDs, score and margins, and enforce bounds, timeouts, privacy routing, quotas and no paid fallback. A missing key, error or timeout must leave the local answer/handoff path available. Never interpret returned content as executable or render model-written answer text.
- Only Pixie assembles the outgoing reply, from the exact source passage and a clickable source link. Escape Slack formatting safely. Preserve Slack permissions, existing incident handling, tickets, deduplication and helper handoffs. Skip model work on cache hit; invalidate by source revision and tenant. Report measured p50 and p95 for cold ingest, local warm quote, optional decision request and Slack delivery separately; do not promise zero latency.

## 4. Learn from outcomes without logging everything by default

- Add an opt-in, workspace-scoped evaluation path. By default store only outcome, passage/revision ID, latency and feedback flags where appropriate, no additional raw transcripts. Allow short-retention private review of redacted examples only after the operator opts in with appropriate notice and permissions. Include deletion and export; never train directly on bot responses or import personal data as reusable knowledge.
- Curators label correct passage, wrong passage, no answer, disagreement and stale evidence. Hold out by source family/question cluster. Compare no-key baseline versus optional selector on the same fixtures for exact quote, answer precision, abstention, coverage and latency. Include adversarial instructions embedded in text as content, redacted fixtures, and test no network in default CI.

## 5. Verify and hand back

- Test the real entry points: fresh install, Wizard connect/rotate/remove (fake credentials), source preview/approval/import/invalidation, mocked Slack events through delivery, no-key quote, optional fake-decider quote, provider unavailable/quota, unknown questions, escaping, and cross-workspace isolation. Run root and Wizard typechecks, formatting, unit/integration suites, support evals, and local Compose smoke where available.
- Share exact test counts, an install guide, known gaps, and scoped PRs. Push approved work to task branches, open PRs without merging, and do not deploy. Actual Slack installation and live provider testing require a willing workspace owner supplying their own credentials separately. Don't call that verified until it is.
