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

## 3. Select a verified quote with OpenRouter

- OpenRouter is Pixie's answer selector. It receives a bounded current question and approved excerpts from an explicitly enabled public channel. Its only decision is a candidate ID or `no_match`. A fresh question without an eligible key abstains or routes to a helper.
- Wizard offers **Add OpenRouter key**. Contributors explicitly authorize their key for their workspace and choose its scope and request budgets. Wizard returns only a masked fingerprint. Key owners can rotate or revoke their own contribution. Store keys encrypted on the server and isolate each pool by instance and workspace.
- Use only `perplexity/pplx-decider-v1.3:free` on the OpenRouter Decisions API. No paid fallback or key substitution on a rate-limited request. Confirm this exact endpoint enforces data collection denial and ZDR-only (excluding Safety Retention) before enabling live requests. Until then, the live path fails closed and the mock transport exercises the same decision contract.
- Require an allowed ID, sufficient confidence and margin, no conflicting evidence, and an exact string from the current approved revision. Pixie assembles the Slack-safe original text and citation. Reuse an exact previously verified answer only when its workspace, event, question and revision still match and the route remains authorized. Preserve permissions, tickets, incidents, deduplication and helper handoffs. Measure p50 and p95 for cold and warm paths.

## 4. Learn from outcomes without logging everything by default

- Add an opt-in, workspace-scoped evaluation path. By default store only outcome, passage/revision ID, latency and feedback flags where appropriate, no additional raw transcripts. Allow short-retention private review of redacted examples only after the operator opts in with appropriate notice and permissions. Include deletion and export; never train directly on bot responses or import personal data as reusable knowledge.
- Curators label correct passage, wrong passage, no answer, disagreement and stale evidence. Hold out by source family/question cluster. Compare abstention and selector results on the same held-out fixtures for exact quote, answer precision, abstention, coverage and latency. Include adversarial instructions embedded in text as content, redacted fixtures, and test no network in default CI.

## 5. Verify and hand back

- Test the real entry points: fresh install, Wizard connect/rotate/remove (fake credentials), source preview/approval/import/invalidation, mocked Slack events through delivery, no-key handoff, fake-Decider quote, provider unavailable/quota, unknown questions, escaping, and cross-workspace isolation. Run root and Wizard typechecks, formatting, unit/integration suites, support evals, and local Compose smoke where available.
- Share exact test counts, an install guide, known gaps, and scoped PRs. Push approved work to task branches, open PRs without merging, and do not deploy. Actual Slack installation and live provider testing require a willing workspace owner supplying their own credentials separately. Don't call that verified until it is.
