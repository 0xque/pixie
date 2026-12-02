# Pixie revival plan

Pixie is a self-hostable Slack event-support bot. Vercel is the first hosting target. Operators bring their own Slack apps. Development and CI use fake credentials and transports. The Slack Socket Mode Core remains available as a separate compatibility path.

See the [Vercel Event Support runbook](event-support-vercel.md) for setup and the offline acceptance test.

## 1. Install and connect

- Use the Wizard's Next.js Node runtime for the Slack Events API, with external PostgreSQL for durable state and the queue. Verify Slack signatures against the original bytes and reject stale requests. Acknowledge only after enqueue; lease and bound work after the response. Run a recovery drain on a scheduler.
- Let an operator configure and test their own Slack bot token and signing secret in Wizard. Encrypt credentials server-side, surface fingerprints only, and support rotation and removal. Authorize named admins, helpers and contributors by workspace.
- Verify reproducible builds, migrations, HTTP health and fixture smoke. Socket Mode and Core's SQLite remain outside the Vercel path.

## 2. Curate an event

- Configure an event and explicitly authorized public Slack intake. Review bounded imports from public HTTPS sources, uploaded Markdown/text, or curated FAQ. Approve individual immutable revisions scoped to workspace and event. Replacing or withdrawing a source invalidates quotes.
- Keep the citation, heading, import time and content hash. Keep Slack conversation content out of the source corpus.

## 3. Select and deliver an exact quote

- Use local deterministic intake, commands and retrieval, then the free OpenRouter Decider to select a passage ID or abstain. Check confidence, margin, conflicts and current exact source bytes. Render the original quote, citation, or fixed handoff. Keep generative classification, answers, follow-ups and summaries out of this path.
- Wizard offers **Add OpenRouter key**. Contributors control their own key, approved event scope, rotation, revocation and request budget. Pools stop at each self-hosted instance and workspace. Rate limiting stops the request and pauses new selection for the workspace. Reuse exact verified quotes only while the question, source revision and authority are current.
- Use only Perplexity Decider V1.3 free on the Decisions API. Require route-specific confirmation of data collection denial and ZDR-only before live inference. Keep live inference disabled while this is unconfirmed.

## 4. Evaluate and review

- Store outcome, latency, and passage/revision IDs by default. Offer operator-consented, reviewed redacted examples with short retention, export and deletion. Treat answers as evaluated outcomes rather than knowledge.
- Hold out exact, paraphrase, unsupported, conflict, stale, injected instructions, rate limits and cross-workspace cases. Measure precision, coverage and p50/p95 separately for warm/cold paths. Route questions without verified answers to helpers.

## 5. Verify and publish

- Run Core and Wizard installs, tests, formatting, typechecking, production build, migrations and a fixture-only setup-to-answer smoke. Document Vercel configuration and the optional separate Core path. Submit a scoped draft PR. A willing operator must provide their own credentials for future live Slack and OpenRouter checks.
