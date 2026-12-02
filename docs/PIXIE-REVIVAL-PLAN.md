# Pixie revival plan

Pixie is a self-hosted event support bot. WhatsApp Business Cloud API is the first live channel target. Slack remains a separate compatibility mode. The operator supplies their own Meta app and business phone number. Development and CI use synthetic credentials, WhatsApp webhooks and receipts, and fake transports.

## 1. Clean installation and channel setup

- Start Core and the operator-only Wizard from pinned dependencies and a new database. Provide migrations, health checks, a sample event, and a fixture smoke through both services.
- Let operators configure an owned WhatsApp Business Account, phone-number ID, webhook verify token, app secret, and access token. Encrypt credentials server-side and return masked fingerprints. Separate owner, helper, and contributor permissions.
- Verify webhook challenges and signatures, map the signed WABA and phone-number IDs to the configured tenant, and deduplicate incoming messages and delivery receipts. Queue before acknowledging. Respect conversation windows, recipient consent and approved templates. Provide pause controls and a human inbox.

## 2. Approve event sources

- Accept operator-selected public URLs, uploaded text/Markdown, and curated FAQ. Bound imports to approved HTTPS hosts, restrict redirects and network addresses, and capture citation URL, title, fetch or upload time, and content hash.
- Preview and explicitly approve each revision before use. Scope every revision to the workspace and event. Replacing, withdrawing or deleting a source invalidates the relevant quote cache.
- Use approved current sources only. Preserve contiguous text, heading and conditions. Keep private conversations out of the reference corpus.

## 3. Select and deliver exact quotes

- Use deterministic commands and retrieval. OpenRouter's free Perplexity Decider selects an allowed passage ID or abstains. Pixie verifies the probabilities, lead, conflicts, revision and exact text before assembling the quote and citation. Use fixed clarification and handoff messages. Event support has no legacy generative intent, drafting, chat, follow-up or summarization stages.
- Wizard offers **Add OpenRouter key**. Owners of individual keys choose a scope and strict budget and may rotate or revoke keys. Encrypt keys server-side. Scope the pool to the instance and workspace. Rate limits stop the request. A warm cache can serve an exact, authorized quote while the revision and authorization are current.
- Require evidence that the exact Decisions route enforces data collection denial and ZDR-only (excluding Safety Retention). Use fixture transport while that remains unconfirmed. Keep paid models and key substitution out of the request path.

## 4. Evaluate and review

- Record outcome, latency and passage/revision IDs by default. Keep message content needed for handoff in a separate short-retention, encrypted inbox. Allow operator-consented redacted review with export and deletion. Treat bot replies as outcomes only.
- Hold out exact, paraphrase, conflict, unsupported, stale, prompt-injection, tenant boundary and rate-limit fixtures. Measure precision, coverage, and p50/p95. Keep provider and delivery measurements separate from the cached path.

## 5. Verify and publish

- Verify pinned installs and migrations, Core/Wizard suites, typechecks, formatting, production build, and a clean fixture smoke from operator login through source approval, cited answer, abstention, handoff and receipts.
- Document supported HTTPS hosting, access and rollout checks. Publish a scoped branch and draft PR. Live Meta onboarding, delivery and OpenRouter inference require willing operators and a separate verification run.
