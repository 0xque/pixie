import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { chromium } from "playwright";
import { CLOUD_EVENT_TYPE_V2BETA } from "@vercel/queue";

const wizard = fileURLToPath(new URL("../", import.meta.url));
const dbUrl = process.env.PIXIE_EVENT_SMOKE_DATABASE_URL;
assert(dbUrl, "Point PIXIE_EVENT_SMOKE_DATABASE_URL at a new, empty local PostgreSQL database.");
assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(dbUrl).hostname), "A loopback database is required.");
const output = process.env.PIXIE_EVENT_SCREENSHOTS ?? "/tmp/pixie-event-screenshots";
const [enabledPort, disabledPort] = [process.env.PIXIE_EVENT_SMOKE_PORT ?? "4901", "4902"];
const recoveryPort = process.env.PIXIE_EVENT_SMOKE_RECOVERY_PORT ?? "4903";
const base = "http://127.0.0.1:" + enabledPort;
const publicUrl = process.env.PIXIE_EVENT_SMOKE_PUBLIC_URL ?? "https://pixie.example";
const recoverySecret = "pixie-local-fixture-recovery-secret";
const signatureSecret = "pocket-arcade-fixture-signing";
const handbook = await readFile(join(wizard, "fixtures/pocket-arcade.md"), "utf8");
const quote1 = "Registration closes on January 12, 2030 at 18:00 UTC. Register before this time to submit an entry.";
const quote2 = quote1.replace("January 12", "January 14");
const question = "When does registration close?";
const prize = "What prize does Pocket Arcade give?";
const handoff = "I couldn't verify an answer in the approved event sources. A helper can pick up this question.";
const clarification = "This is Chat with Pixie. For event support, mention Pixie in the event's designated support channel, where it can check approved sources or hand off to a helper.";
const team = "TPOCKET";
const supportChannel = "CPOCKET";
const casualChannel = "CCASUAL";
const users = [
  { id: "organizer", team, role: "owner", token: "1".repeat(64) },
  { id: "helper", team, role: "helper", token: "2".repeat(64) },
  { id: "member", team, role: "contributor", token: "3".repeat(64) },
  { id: "member", team: "TOTHER", role: "contributor", token: "4".repeat(64) },
  { id: "organizer", team: "TOTHER", role: "owner", token: "5".repeat(64) },
];
const operators = users.map(({ token, ...user }) => ({
  ...user, tokenHash: createHash("sha256").update(token).digest("hex"),
}));
const offlineEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
for (const name of Object.keys(offlineEnv)) {
  if (name.startsWith("PIXIE_EVENT_") || name.startsWith("VERCEL") || name === "DATABASE_URL" || name === "CRON_SECRET") delete offlineEnv[name];
}
const fixtureEnv = {
  ...offlineEnv, PIXIE_EVENT_ENABLED: "1", PIXIE_EVENT_FIXTURES: "1", PIXIE_EVENT_MASTER_KEY: "9".repeat(64),
  PIXIE_EVENT_DATABASE_URL: dbUrl, PIXIE_EVENT_PUBLIC_URL: publicUrl, CRON_SECRET: recoverySecret,
  PIXIE_EVENT_OPERATORS: JSON.stringify(operators),
};
const log = [];
const servers = [];
const checks = [];
const started = performance.now();
const pool = new pg.Pool({ connectionString: dbUrl });
let browser;

function passed(label) {
  checks.push(label);
  console.log("PASS " + label);
}

async function waitFor(read, label, timeout = 6000) {
  const end = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(25);
  } while (performance.now() < end);
  assert.fail("Timed out waiting for " + label);
}

async function start(port, env, capture = []) {
  const child = spawn(process.execPath, [join(wizard, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port], {
    cwd: wizard, env, stdio: ["ignore", "pipe", "pipe"],
  });
  servers.push(child);
  child.stdout.on("data", (line) => capture.push(String(line)));
  child.stderr.on("data", (line) => capture.push(String(line)));
  const url = "http://127.0.0.1:" + port;
  await waitFor(async () => {
    assert.equal(child.exitCode, null, capture.join(""));
    return fetch(url + "/event-support").catch(() => null);
  }, "Next.js production server");
  return url;
}

async function context(options) {
  const result = await browser.newContext({ baseURL: base, reducedMotion: "reduce", ...options });
  result.setDefaultTimeout(8000);
  await result.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  return result;
}

function form(page, name) {
  return page.getByRole("form", { name, exact: true });
}

const navigation = (page) => page.getByRole("navigation", { name: "Event support dashboard" });

async function linksFor(page) {
  return navigation(page).getByRole("link").evaluateAll((links) => links
    .filter((link) => !link.classList.contains("org"))
    .map((link) => [link.textContent.trim(), link.getAttribute("href")]));
}

const overviewHref = "/event-support";
const sections = {
  Overview: overviewHref, Knowledge: overviewHref + "?view=sources", Helpers: overviewHref + "?view=inbox",
  Preview: overviewHref + "?view=preview", Incidents: overviewHref + "?view=incidents",
  Keys: overviewHref + "?view=keys", Settings: overviewHref + "?view=settings",
};

async function currentSection(page, label) {
  await navigation(page).getByRole("link", { name: label, exact: true }).and(navigation(page).locator('[aria-current="page"]')).waitFor();
  assert.equal(await navigation(page).locator('[aria-current="page"]').count(), 1);
}

async function goTo(page, label) {
  const link = navigation(page).getByRole("link", { name: label, exact: true });
  if (await link.getAttribute("aria-current") !== "page") await link.click();
  await currentSection(page, label);
}

async function openDisclosure(page, label) {
  const summary = page.locator("summary").filter({ hasText: label });
  if (!await summary.locator("..").evaluate((details) => details.open)) await summary.click();
}

async function assertNoOverflow(page, width) {
  assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [width, width]);
}

async function submit(page, label, inputs, checks = []) {
  const target = form(page, label);
  for (const [name, value] of Object.entries(inputs)) await target.getByLabel(name, { exact: true }).fill(value);
  for (const name of checks) await target.getByLabel(name, { exact: true }).check();
  await target.getByRole("button", { name: label, exact: true }).click();
  return target;
}

async function signIn(page, user) {
  await page.goto("/event-support");
  await submit(page, "Sign in", { "Slack workspace ID": user.team, "Operator name": user.id, "Operator access token": user.token });
  await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
}

async function configure(page, fixtureTeam, fixtureChannel, eventName) {
  await goTo(page, "Settings");
  await submit(page, "Connect Slack", { "Slack app ID": fixtureTeam === team ? "APOCKET" : "AOTHER", "Slack bot token": "xoxb-fixture-" + fixtureTeam.toLowerCase(), "Slack signing secret": signatureSecret });
  await page.getByText("Slack bot token verified for this workspace. Test the signing secret with Slack's URL challenge.").waitFor();
  await openDisclosure(page, /^Add event$/);
  await submit(page, "Create event", { "Event slug": "pocket-arcade", "Event name": eventName, "Public support channel ID": fixtureChannel, "Redacted review retention in days (0 disables)": "3" },
    ["Enable support in this public channel"]);
  await page.getByText("Event settings saved.", { exact: true }).waitFor();
  await goTo(page, "Knowledge");
  await page.locator("#sources").getByRole("heading", { name: eventName }).waitFor();
}

async function draft(page, title, content, upload = false) {
  await goTo(page, "Knowledge");
  const add = page.locator("#sources").getByText("Add source revision", { exact: true });
  if (!await add.locator("..").evaluate((details) => details.open)) await add.click();
  const target = form(page, "Save draft source");
  if (upload) {
    await target.getByLabel("Upload text or Markdown").setInputFiles({ name: "pocket-arcade.md", mimeType: "text/markdown", buffer: Buffer.from(content) });
  }
  await submit(page, "Save draft source", { "Source slug": "event-rules", "Source title": title, ...(upload ? {} : { "Source text": content }) });
  const summary = page.locator("#sources summary").filter({ hasText: title });
  await summary.getByText("Draft", { exact: true }).waitFor();
  return summary;
}

async function approve(page, summary) {
  await summary.click();
  const details = summary.locator("..");
  const approve = details.getByRole("form", { name: "Approve public revision" });
  await approve.getByLabel("Publish this reviewed text as a cited source").check();
  await approve.getByRole("button", { name: "Approve public revision" }).click();
  await summary.getByText("Approved", { exact: true }).waitFor();
}

function postEvent(id, text, { channel = supportChannel, type = "event_callback", origin = base } = {}) {
  const stamp = Math.floor(Date.now() / 1000).toString();
  const body = JSON.stringify(type === "url_verification" ? { type, challenge: "pocket-fixture-challenge" } : {
    type, team_id: team, api_app_id: "APOCKET", event_id: id,
    event: { type: "app_mention", user: "UMEMBER", channel, ts: stamp + ".120001", text: "<@UPIXIE> " + text },
  });
  const signature = "v0=" + createHmac("sha256", signatureSecret).update("v0:" + stamp + ":" + body).digest("hex");
  return fetch(origin + "/api/event-support/slack/" + team, {
    method: "POST", body, headers: { "Content-Type": "application/json", "x-slack-request-timestamp": stamp, "x-slack-signature": signature },
  });
}

async function delivered(id, table = "event_jobs") {
  return waitFor(async () => {
    const { rows: [row] } = await pool.query(`SELECT * FROM ${table} WHERE team=$1 AND event_id=$2`, [team, id]);
    return row && ["sent", "handoff", "uncertain"].includes(row.state) && row;
  }, "delivery " + id);
}

function messages() {
  return log.join("").split("\n").filter((line) => line.startsWith("[fixture Slack] "))
    .map((line) => JSON.parse(line.slice("[fixture Slack] ".length)));
}

async function preview(page, text, status) {
  await goTo(page, "Preview");
  const target = await submit(page, "Check question", { "Event support question": text });
  await target.getByText(status, { exact: true }).waitFor();
  return target;
}

async function screenshot(page, name, fullPage) {
  await page.evaluate(() => document.fonts.ready);
  assert(await page.evaluate(() => [...document.fonts].some((font) => font.family === "Inter" && font.status === "loaded")),
    "Pixie body font did not load");
  await page.screenshot({ path: join(output, name + ".png"), fullPage, animations: "disabled" });
}

async function verifyRecovery(helper, expectedQuote) {
  const origin = await start(recoveryPort, { ...fixtureEnv, PIXIE_EVENT_FIXTURE_DEFER_DRAIN: "1" }, log);
  const path = "/api/event-support/drain";
  const job = async (id) => (await pool.query("SELECT * FROM event_jobs WHERE team=$1 AND event_id=$2", [team, id])).rows[0];
  const queue = async (id, text = question) => {
    assert.equal((await postEvent(id, text, { origin })).status, 200);
    const record = await job(id);
    assert.equal(record.state, "queued");
    assert(record.question && record.question !== text);
  };
  const recover = async () => {
    const response = await fetch(origin + path, { headers: { Authorization: "Bearer " + recoverySecret } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  };

  const firstId = "EvRecoveryFirst";
  const beforeFirst = messages().length;
  const paraphrase = "When is registration due?";
  await queue(firstId, paraphrase);
  await queue(firstId, paraphrase);
  assert.equal((await fetch(origin + path)).status, 401);
  assert.equal((await job(firstId)).state, "queued");
  assert.equal(messages().length, beforeFirst);
  const receipts = await pool.query("SELECT 1 FROM event_receipts WHERE team=$1 AND event_id=$2", [team, firstId]);
  assert.equal(receipts.rowCount, 1);
  await recover();
  const sent = await job(firstId);
  const sourcePath = `/api/event-support/source/${team}/pocket-arcade/${expectedQuote.revision}`;
  assert.equal(sent.state, "sent");
  assert.equal(sent.outcome, "quote");
  assert.equal(sent.revision, expectedQuote.revision);
  assert.equal(sent.passage, expectedQuote.passage);
  assert.equal(sent.question, null);
  assert(sent.slack_ts);
  assert.deepEqual(messages().slice(beforeFirst), [{ text: quote2, citation: publicUrl + sourcePath }]);
  const snapshot = await fetch(origin + sourcePath);
  assert.equal(snapshot.status, 200);
  assert((await snapshot.text()).includes(quote2));
  assert.equal((await postEvent(firstId, paraphrase, { origin })).status, 200);
  await recover();
  assert.equal((await job(firstId)).slack_ts, sent.slack_ts);
  assert.equal(messages().length, beforeFirst + 1);
  passed("A signed event with immediate drain skipped is recovered once with the exact quote and active citation, despite duplicate deliveries");

  const sendingId = "EvRecoverySending";
  await queue(sendingId);
  await recover();
  const deliveredBeforeCrash = await job(sendingId);
  assert.equal(deliveredBeforeCrash.state, "sent");
  assert(deliveredBeforeCrash.slack_ts);
  const beforeExpired = messages().length;

  const processingId = "EvRecoveryProcessing";
  await queue(processingId, prize);
  const expired = Date.now() - 1000;
  // Model the database left by crashes before selection and after Slack accepted a send.
  await pool.query("UPDATE event_jobs SET state='processing',lease_until=$3 WHERE team=$1 AND event_id=$2", [team, processingId, expired]);
  await pool.query("UPDATE event_jobs SET state='sending',lease_until=$3,slack_ts=NULL,delivery_ms=NULL WHERE team=$1 AND event_id=$2", [team, sendingId, expired]);
  await recover();
  const processing = await job(processingId);
  assert.equal(processing.state, "handoff");
  assert.equal(processing.outcome, "worker_interrupted");
  assert.equal(processing.question, null);
  await helper.reload();
  await goTo(helper, "Helpers");
  const inbox = helper.locator("#inbox summary").filter({ hasText: "worker interrupted" });
  await inbox.filter({ hasText: "Needs a helper" }).waitFor();
  passed("An expired processing lease clears queued text and appears as a helper handoff");

  const sending = await job(sendingId);
  assert.equal(sending.state, "uncertain");
  assert.equal(sending.outcome, "worker_interrupted");
  assert.equal(sending.slack_ts, null);
  assert.equal(sending.passage, deliveredBeforeCrash.passage);
  await inbox.filter({ hasText: "Delivery uncertain" }).waitFor();
  assert.equal((await postEvent(sendingId, question, { origin })).status, 200);
  await recover();
  assert.equal((await job(sendingId)).state, "uncertain");
  assert.equal(messages().length, beforeExpired);
  passed("An expired send intent appears as uncertain and neither scheduler recovery nor Slack duplication resends it");

  const ids = ["EvRecoveryBoundOne", "EvRecoveryBoundTwo", "EvRecoveryBoundThree"];
  for (const id of ids) await queue(id);
  const beforeBatch = messages().length;
  await recover();
  const states = await Promise.all(ids.map(async (id) => (await job(id)).state));
  assert.deepEqual(states.sort(), ["queued", "sent", "sent"]);
  assert.equal(messages().length, beforeBatch + 2);
  await recover();
  const finished = await Promise.all(ids.map(job));
  assert(finished.every((row) => row.state === "sent" && row.question === null));
  assert.deepEqual(messages().slice(beforeBatch), Array.from({ length: 3 }, () => ({ text: quote2, citation: publicUrl + sourcePath })));
  passed("One scheduled drain claims only two of three support jobs; the next drain clears the remaining job");
}

async function verifyBroker(expectedQuote) {
  const topic = "pixie-event-wake";
  const topicPath = "/api/v3/topic/" + topic;
  const attempts = [];
  const messagesByKey = new Map();
  const acknowledgments = [];
  const finishFirst = Promise.withResolvers();
  const broker = createServer(async (request, response) => {
    if (request.headers.authorization !== "Bearer pixie-loopback-queue" ||
      request.headers["vqs-deployment-id"] !== "dpl_pixie_fixture") {
      response.writeHead(401).end();
      return;
    }
    if (request.method === "POST" && request.url === topicPath) {
      let body = "";
      for await (const chunk of request) body += chunk;
      const key = request.headers["vqs-idempotency-key"];
      const message = JSON.parse(body);
      const first = attempts.length === 0;
      const result = messagesByKey.get(key) ?? { message, messageId: "fixture-" + (messagesByKey.size + 1) };
      messagesByKey.set(key, result);
      attempts.push({ key, message, retention: request.headers["vqs-retention-seconds"] });
      if (first) {
        // Model a SendMessage that was stored but whose response failed.
        await finishFirst.promise;
        response.writeHead(503).end();
        return;
      }
      response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ messageId: result.messageId }));
      return;
    }
    if (request.url?.startsWith(topicPath + "/consumer/fixture/lease/") && ["DELETE", "PATCH"].includes(request.method)) {
      if (request.method === "DELETE") acknowledgments.push(request.url.split("/").at(-1));
      response.writeHead(204).end();
      return;
    }
    response.writeHead(404).end();
  });
  broker.listen(0, "127.0.0.1");
  await once(broker, "listening");
  const brokerUrl = "http://127.0.0.1:" + broker.address().port;
  const queuedJob = async (id) => (await pool.query(
    "SELECT j.state,j.question,j.slack_ts,r.wake_published_at FROM event_jobs j JOIN event_receipts r USING(team,event_id) WHERE j.team=$1 AND j.event_id=$2", [team, id],
  )).rows[0];

  try {
    const origin = await start("4904", { ...fixtureEnv, PIXIE_EVENT_FIXTURE_QUEUE_URL: brokerUrl }, log);
    const bid = "EvBrokerQuote";
    const sentBefore = messages().length;
    let acknowledged = false;
    const first = postEvent(bid, question, { origin }).then((response) => (acknowledged = true, response));
    await waitFor(() => attempts.length === 1, "broker to receive first wake");
    assert.equal(acknowledged, false);
    const durable = await queuedJob(bid);
    assert.equal(durable.state, "queued");
    assert(durable.question && durable.question !== question);
    assert.equal(durable.wake_published_at, null);
    assert.deepEqual(Object.keys(attempts[0].message).sort(), ["eventId", "proof", "team"]);
    assert.equal(attempts[0].retention, "3600");
    finishFirst.resolve();
    assert.equal((await first).status, 503);
    assert.equal(messages().length, sentBefore);
    const retryStarted = performance.now();
    assert.equal((await postEvent(bid, question, { origin })).status, 200);
    const brokerAckMs = Math.round(performance.now() - retryStarted);
    assert(brokerAckMs < 3000, "Broker-confirmed fixture acknowledgment exceeded three seconds");
    assert.deepEqual(attempts.map((attempt) => attempt.key), [team + ":" + bid, team + ":" + bid]);
    assert.equal(messagesByKey.size, 1);
    assert((await queuedJob(bid)).wake_published_at);
    assert.equal((await postEvent(bid, question, { origin })).status, 200);
    assert.equal(attempts.length, 2);
    passed("Signed Slack ACK waits for the database and broker; an ambiguous publish returns 503 and a Slack retry republishes with the same key");
    console.log(`Broker-confirmed loopback ACK ${brokerAckMs} ms`);

    const callbackPath = origin + "/api/event-support/queue";
    const callback = (id, lease, override) => {
      const stored = messagesByKey.get(team + ":" + id);
      return fetch(callbackPath, {
        method: "POST",
        headers: {
          "content-type": "application/json", "ce-type": CLOUD_EVENT_TYPE_V2BETA, "ce-vqsqueuename": topic,
          "ce-vqsconsumergroup": "fixture", "ce-vqsmessageid": stored.messageId, "ce-vqsreceipthandle": lease,
          "ce-vqsregion": "iad1", "ce-vqsvisibilitydeadline": new Date(Date.now() + 40000).toISOString(),
        },
        body: JSON.stringify(override ?? stored.message),
      });
    };
    const prizeId = "EvBrokerPrize";
    assert.equal((await postEvent(prizeId, prize, { origin })).status, 200);
    assert.equal((await callback(bid, "wrong-proof", { team, eventId: bid, proof: "0".repeat(64) })).status, 200);
    assert.equal((await queuedJob(bid)).state, "queued");
    assert.equal(messages().length, sentBefore);
    await pool.query("UPDATE event_jobs SET state='processing',lease_until=$3 WHERE team=$1 AND event_id=$2", [team, bid, Date.now() + 30000]);
    assert.equal((await callback(bid, "active-lease")).status, 500);
    assert(!acknowledgments.includes("active-lease"));
    await pool.query("UPDATE event_jobs SET state='queued',lease_until=NULL WHERE team=$1 AND event_id=$2", [team, bid]);
    assert.equal((await callback(bid, "quote")).status, 200);
    assert(acknowledgments.includes("quote"));
    const sent = await delivered(bid);
    assert.equal(sent.revision, expectedQuote.revision);
    assert.equal(sent.passage, expectedQuote.passage);
    assert.equal((await queuedJob(prizeId)).state, "queued");
    assert.equal((await callback(bid, "quote-replay")).status, 200);
    assert.equal((await queuedJob(bid)).slack_ts, sent.slack_ts);
    const source = publicUrl + `/api/event-support/source/${team}/pocket-arcade/${expectedQuote.revision}`;
    assert.deepEqual(messages().slice(sentBefore), [{ text: quote2, citation: source }]);
    assert.equal((await callback(prizeId, "prize")).status, 200);
    assert.equal((await delivered(prizeId)).state, "handoff");
    assert.deepEqual(messages().slice(sentBefore), [{ text: quote2, citation: source }, { text: handoff }]);
    const chatId = "EvBrokerChat";
    assert.equal((await postEvent(chatId, "chat: " + prize, { origin, channel: casualChannel })).status, 200);
    assert.equal((await callback(chatId, "chat")).status, 200);
    assert.equal((await delivered(chatId, "event_chat_jobs")).outcome, "support_clarification");
    passed("Queue SDK callbacks validate the wake, retry a live lease, target the one event, and deliver one quote, a prize handoff and separate casual routing");

    const hosted = await start("4905", {
      ...fixtureEnv, VERCEL: "1", VERCEL_ENV: "preview", PIXIE_EVENT_PREVIEW_FIXTURES: "1",
      PIXIE_EVENT_FIXTURE_QUEUE_URL: brokerUrl,
    }, log);
    assert.match(await (await fetch(hosted + "/event-support")).text(), /Operator sign-in/);
    assert.equal((await fetch(hosted + "/api/event-support/health")).status, 503);
    const beforeHosted = attempts.length;
    assert.equal((await postEvent("EvBrokerNoDeployment", question, { origin: hosted })).status, 503);
    assert.equal((await queuedJob("EvBrokerNoDeployment")).state, "queued");
    assert.equal(attempts.length, beforeHosted);
    const closed = await start("4906", {
      ...fixtureEnv, VERCEL: "1", VERCEL_ENV: "production", PIXIE_EVENT_PREVIEW_FIXTURES: "1",
    }, log);
    assert.equal((await fetch(closed + "/event-support")).status, 404);
    assert.equal((await postEvent("EvBrokerClosed", question, { origin: closed })).status, 404);
    assert.equal(await queuedJob("EvBrokerClosed"), undefined);
    passed("Hosted preview fails closed without deployment identity, ignores the local broker, and refuses preview fixtures on production");
  } finally {
    finishFirst.resolve();
    broker.close();
    await once(broker, "close");
  }
}

try {
  const existing = await pool.query("SELECT count(*)::int AS total FROM pg_tables WHERE schemaname='public'");
  assert.equal(existing.rows[0].total, 0, "Use a dedicated empty database. The smoke leaves its fictional records in place.");
  execFileSync(process.execPath, [join(wizard, "scripts/migrate.mjs"), "--event"], { cwd: wizard, env: fixtureEnv, stdio: "inherit" });
  console.log((await pool.query("SHOW server_version")).rows[0].server_version);
  await mkdir(output, { recursive: true });

  const disabledBase = await start(disabledPort, offlineEnv, log);
  assert.equal((await fetch(disabledBase + "/event-support")).status, 404);
  assert.equal((await fetch(disabledBase + "/api/event-support/health")).status, 404);
  await start(enabledPort, fixtureEnv, log);
  assert.match(await (await fetch(base + "/event-support")).text(), /Operator sign-in/);
  const health = await fetch(base + "/api/event-support/health");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  assert.equal((await fetch(base + "/api/event-support/drain")).status, 401);
  const cron = await fetch(base + "/api/event-support/drain", { headers: { Authorization: "Bearer " + recoverySecret } });
  assert.equal(cron.status, 200);
  passed("Production build respects the startup flag, migrated Postgres, and authenticated recovery route");

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
  const desktop = await context({ viewport: { width: 1440, height: 1000 } });
  const organizer = await desktop.newPage();
  const pageErrors = [];
  organizer.on("pageerror", (error) => pageErrors.push(String(error)));
  await organizer.goto("/event-support");
  assert.equal((await desktop.request.get("/api/event-support/reviews")).status(), 403);
  await screenshot(organizer, "01-sign-in", false);
  await submit(organizer, "Sign in", { "Slack workspace ID": team, "Operator name": "organizer", "Operator access token": "0".repeat(64) });
  await organizer.getByRole("alert").getByText("Sign-in failed.").waitFor();
  await signIn(organizer, users[0]);
  await organizer.locator(".event-view-meta").getByText("Organizer", { exact: true }).waitFor();
  await currentSection(organizer, "Overview");
  await organizer.getByRole("heading", { name: "Connect your Slack app" }).waitFor();
  await organizer.getByText("No event activity yet", { exact: true }).waitFor();
  await organizer.getByText("After Slack setup", { exact: true }).waitFor();
  await organizer.getByText("After event setup", { exact: true }).waitFor();
  assert.equal((await pool.query("SELECT 1 FROM event_workspaces WHERE team=$1", [team])).rowCount, 0);
  await screenshot(organizer, "02-first-run", false);
  const helper = await (await context({ viewport: { width: 1440, height: 1000 } })).newPage();
  await signIn(helper, users[1]);
  await helper.getByRole("heading", { name: "Waiting for an event" }).waitFor();
  await goTo(helper, "Preview");
  await helper.getByText("No events to preview", { exact: true }).waitFor();
  await goTo(helper, "Incidents");
  await helper.getByText("No events for incident notices", { exact: true }).waitFor();
  const emptyMember = await (await context()).newPage();
  await signIn(emptyMember, users[3]);
  await emptyMember.getByRole("heading", { name: "Waiting for an event" }).waitFor();
  await goTo(emptyMember, "Keys");
  await emptyMember.getByText("No events available for contributions", { exact: true }).waitFor();
  assert.equal(await emptyMember.getByRole("form", { name: "Add OpenRouter key" }).count(), 0);
  await organizer.getByRole("link", { name: "Connect Slack", exact: true }).click();
  await currentSection(organizer, "Settings");
  const legacy = await organizer.request.get("/overview", { maxRedirects: 0 });
  assert.equal(legacy.status(), 307);
  assert.equal(new URL(legacy.headers().location, base).pathname, "/");
  await configure(organizer, team, supportChannel, "Pocket Arcade");
  const challenge = await postEvent("", "", { type: "url_verification" });
  assert.equal(challenge.status, 200);
  assert.equal(await challenge.text(), "pocket-fixture-challenge");
  passed("Sign-in success and error, empty organizer/helper/contributor states, and first event setup with signed Slack URL challenge");

  const source1 = await draft(organizer, "Pocket Arcade handbook", handbook, true);
  const unapproved = await preview(organizer, question, "Would hand off");
  assert.equal(await unapproved.getByRole("link", { name: "Source snapshot" }).count(), 0);
  await goTo(organizer, "Knowledge");
  await approve(organizer, source1);
  const noKey = await preview(organizer, question, "Would hand off");
  await noKey.getByText(/no key/).waitFor();
  const key = "sk-or-fixture-pocket-member";
  const member = await (await context()).newPage();
  await signIn(member, users[2]);
  assert.deepEqual(await linksFor(member), [["Overview", sections.Overview], ["Keys", sections.Keys]]);
  await member.getByRole("heading", { name: "Contribute a free key" }).waitFor();
  await member.goto(sections.Settings);
  await member.getByRole("status").getByText("This section isn’t available to your role.").waitFor();
  assert.equal(await member.locator("#sources, #inbox, #preview, #settings, #incidents").count(), 0);
  await goTo(member, "Keys");
  assert.equal((await member.request.get("/api/event-support/reviews")).status(), 403);
  await submit(member, "Add OpenRouter key", { "OpenRouter key": key });
  await member.getByRole("alert").getByText("Set a daily budget and authorize the chosen event").waitFor();
  await submit(member, "Add OpenRouter key", { "OpenRouter key": key }, ["Allow this event to use my key for public source selection"]);
  await member.getByRole("button", { name: "Revoke my key" }).waitFor();
  assert(!((await member.content()).includes(key)));
  await goTo(organizer, "Keys");
  assert.equal(await organizer.getByRole("button", { name: "Rotate OpenRouter key or update scope" }).count(), 0);
  passed("Draft approval and member-only, explicitly consented, event-scoped key contribution");

  const lock = await pool.connect();
  let acked = false;
  let pending;
  let firstAckMs;
  try {
    await lock.query("BEGIN");
    await lock.query("LOCK TABLE event_jobs IN ACCESS EXCLUSIVE MODE");
    const startedAck = performance.now();
    pending = postEvent("EvQuoteFirst", question).then((response) => {
      acked = true;
      firstAckMs = Math.round(performance.now() - startedAck);
      return response;
    });
    await waitFor(async () => (await pool.query(
      "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%INSERT INTO event_jobs%'",
    )).rowCount > 0, "enqueue waiting for PostgreSQL commit", 1000);
    assert.equal(acked, false, "Slack was acknowledged before durable enqueue could complete");
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  assert.equal((await pending).status, 200);
  assert(firstAckMs < 3000, "Fake Slack acknowledgment exceeded three seconds");
  const accepted = await pool.query("SELECT event_id FROM event_receipts WHERE team=$1 AND event_id=$2", [team, "EvQuoteFirst"]);
  assert.equal(accepted.rowCount, 1);
  const first = await delivered("EvQuoteFirst");
  assert.equal(first.outcome, "quote");
  assert.equal(first.question, null);
  assert(first.revision && first.passage);
  const sourcePath = `/api/event-support/source/${team}/pocket-arcade/${first.revision}`;
  assert(messages().some((item) => item.text === quote1 && item.citation === publicUrl + sourcePath));
  const snapshot = await fetch(base + sourcePath);
  assert.equal(snapshot.status, 200);
  assert((await snapshot.text()).includes(quote1));
  passed("Signed Slack event waits on the durable receipt, then delivers the verbatim quote and active citation");

  const [dup1, dup2] = await Promise.all([postEvent("EvQuoteFirst", question), postEvent("EvQuoteFirst", question)]);
  assert.equal(dup1.status, 200);
  assert.equal(dup2.status, 200);
  assert.equal((await pool.query("SELECT 1 FROM event_jobs WHERE team=$1 AND event_id=$2", [team, "EvQuoteFirst"])).rowCount, 1);
  assert.equal(messages().filter((item) => item.text === quote1).length, 1);
  assert.equal((await postEvent("EvPrizeUnknown", prize)).status, 200);
  const unknown = await delivered("EvPrizeUnknown");
  assert.equal(unknown.state, "handoff");
  assert(["unsupported", "no_match"].includes(unknown.outcome));
  assert.equal(unknown.revision, null);
  assert(messages().some((item) => item.text === handoff && !item.citation));
  passed("Duplicate Slack receipts send once and an unknown prize reaches the helper inbox without a citation");

  const before = await preview(organizer, question, "Verified source quote");
  await before.getByText(/cached quote/).waitFor();
  const source2 = await draft(organizer, "Pocket Arcade handbook · revision 2", handbook.replace(quote1, quote2));
  await approve(organizer, source2);
  await goTo(organizer, "Preview");
  assert.equal(await organizer.getByText(quote1, { exact: true }).filter({ visible: true }).count(), 0);
  assert.equal((await fetch(base + sourcePath)).status, 404);
  assert.equal((await pool.query("SELECT 1 FROM event_quote_cache WHERE revision=$1", [first.revision])).rowCount, 0);
  assert.equal((await postEvent("EvQuoteCurrent", question)).status, 200);
  const current = await delivered("EvQuoteCurrent");
  assert.equal(current.outcome, "quote");
  assert.notEqual(current.revision, first.revision);
  assert(messages().some((item) => item.text === quote2 && item.citation.endsWith(current.revision)));
  const crossTenantCitation = await fetch(base + `/api/event-support/source/TOTHER/pocket-arcade/${current.revision}`);
  assert.equal(crossTenantCitation.status, 404);
  passed("Approving a replacement resets Preview, invalidates the cached quote and old citation, and sends the new rule");

  await goTo(helper, "Overview");
  await helper.getByRole("heading", { name: "Review the latest handoffs" }).waitFor();
  assert.deepEqual(await linksFor(helper), ["Overview", "Helpers", "Preview", "Incidents", "Keys"].map((label) => [label, sections[label]]));
  await helper.getByRole("link", { name: "Open Helper inbox", exact: true }).click();
  await currentSection(helper, "Helpers");
  await helper.getByRole("heading", { name: "Helper inbox", exact: true }).waitFor();
  assert.equal(await helper.locator("#sources, #settings, #preview").count(), 0);
  const helperJob = helper.locator("#inbox summary").filter({ hasText: "Needs a helper" });
  await helperJob.click();
  const review = helperJob.locator("..").getByRole("form", { name: "Save review" });
  await review.getByLabel("Review label").selectOption("unsupported");
  await review.getByRole("button", { name: "Save review" }).click();
  await helperJob.locator("..").getByText("Review updated.").waitFor();
  const exported = await helper.request.get("/api/event-support/reviews");
  assert.equal(exported.status(), 200);
  assert((await exported.json()).some((row) => row.event_id === "EvPrizeUnknown" && row.label === "unsupported"));
  const otherOwner = await (await context()).newPage();
  await signIn(otherOwner, users[4]);
  await configure(otherOwner, "TOTHER", "COTHER", "Mini Lanterns");
  assert.equal(await otherOwner.getByText("Pocket Arcade", { exact: true }).count(), 0);
  assert.deepEqual(await (await otherOwner.request.get("/api/event-support/reviews")).json(), []);
  const otherMember = await (await context()).newPage();
  await signIn(otherMember, users[3]);
  await goTo(otherMember, "Keys");
  assert.deepEqual(await otherMember.locator("#keys select option").allTextContents(), ["Mini Lanterns"]);
  assert.equal(await otherMember.getByRole("button", { name: "Revoke my key" }).count(), 0);
  const oldVersion = (await pool.query("SELECT version FROM event_keys WHERE team=$1 AND owner=$2", [team, users[2].id])).rows[0].version;
  await submit(member, "Rotate OpenRouter key or update scope", { "OpenRouter key": "sk-or-fixture-pocket-rotated", "Maximum requests per UTC day": "12" }, ["Allow this event to use my key for public source selection"]);
  await member.getByText(/12 requests per UTC day/).waitFor();
  const rotated = (await pool.query("SELECT version,daily_budget FROM event_keys WHERE team=$1 AND owner=$2", [team, users[2].id])).rows[0];
  assert.notEqual(rotated.version, oldVersion);
  assert.equal(rotated.daily_budget, 12);
  await submit(member, "Revoke my key", {});
  await member.getByRole("button", { name: "Add OpenRouter key" }).waitFor();
  const afterRevoke = await preview(organizer, question, "Would hand off");
  await afterRevoke.getByText(/no key/).waitFor();
  await submit(member, "Add OpenRouter key", { "OpenRouter key": "sk-or-fixture-pocket-restored" }, ["Allow this event to use my key for public source selection"]);
  await member.getByRole("button", { name: "Revoke my key" }).waitFor();
  passed("Helper review, unrelated workspace isolation, and revoking/replacing a key");

  await goTo(helper, "Incidents");
  await openDisclosure(helper, /^Write a notice$/);
  await submit(helper, "Set incident notice", { "Public incident notice": " " });
  await helper.getByRole("alert").getByText("Enter a public incident notice").waitFor();
  const publicNotice = "Pocket Arcade judging will resume at 19:00 UTC.";
  await submit(helper, "Set incident notice", { "Public incident notice": publicNotice });
  await helper.getByText("Notice active", { exact: true }).waitFor();
  assert.equal(await helper.locator("blockquote").textContent(), publicNotice);
  await submit(helper, "Clear incident", {});
  await helper.getByText("No active incident", { exact: true }).waitFor();
  passed("Helper publishes and clears a public notice and sees server validation on an empty notice");

  await goTo(organizer, "Settings");
  await openDisclosure(organizer, /^Set up casual chat$/);
  const inactiveChatKey = "chat-fixture-pocket-casual";
  await submit(organizer, "Enable fixture chat", { "Public casual channel ID": supportChannel, "Separate fixture chat key": inactiveChatKey }, ["Authorize this channel and separate chat provider"]);
  await organizer.getByText("Use a separate public casual channel").waitFor();
  await submit(organizer, "Enable fixture chat", { "Public casual channel ID": casualChannel, "Separate fixture chat key": inactiveChatKey }, ["Authorize this channel and separate chat provider"]);
  await organizer.getByText(/Enabled in CCASUAL/).waitFor();
  assert.equal((await postEvent("EvChatPenguin", "chat: tell me a joke about penguins", { channel: casualChannel })).status, 200);
  assert.equal((await delivered("EvChatPenguin", "event_chat_jobs")).outcome, "chat");
  assert(messages().some((item) => item.text.startsWith("Chat with Pixie\nA tiny penguin") && !item.citation));
  assert.equal((await postEvent("EvChatRules", "chat: " + prize, { channel: casualChannel })).status, 200);
  assert.equal((await delivered("EvChatRules", "event_chat_jobs")).outcome, "support_clarification");
  assert(messages().some((item) => item.text === clarification && !item.citation));
  assert.equal((await pool.query("SELECT 1 FROM event_jobs WHERE event_id IN ('EvChatPenguin','EvChatRules')")).rowCount, 0);
  passed("Separate casual channel generates fixture chat and redirects the rule question without inventing a prize");

  await goTo(organizer, "Overview");
  assert.deepEqual(await linksFor(organizer), Object.entries(sections));
  await organizer.getByRole("heading", { name: "Review the latest handoffs" }).waitFor();
  const renderedOverview = await (await organizer.request.get(overviewHref)).text();
  assert.match(renderedOverview, /data-collapsed="false" aria-label="Event support dashboard"/);
  assert.match(renderedOverview, /item--active[^>]+aria-current="page"/);
  const rail = organizer.locator(".event-orchard-sidebar nav");
  const fold = rail.getByRole("button", { name: "Collapse sidebar" });
  const railWidth = (await organizer.locator(".event-shell > aside").boundingBox()).width;
  await organizer.keyboard.press("Tab");
  await fold.focus();
  assert(await fold.evaluate((element) => element === document.activeElement && getComputedStyle(element).outlineStyle === "solid"));
  await organizer.keyboard.press("Enter");
  await rail.getByRole("button", { name: "Expand sidebar" }).waitFor();
  assert.equal(await rail.getAttribute("data-collapsed"), "true");
  assert((await organizer.locator(".event-shell > aside").boundingBox()).width < railWidth / 2);
  await organizer.setViewportSize({ width: 900, height: 750 });
  assert.equal(await rail.isVisible(), false);
  await currentSection(organizer, "Overview");
  await organizer.setViewportSize({ width: 1440, height: 1000 });
  assert(await rail.isVisible());
  assert.equal(await rail.getAttribute("data-collapsed"), "true");
  await organizer.keyboard.press("Control+Backslash");
  await fold.waitFor();
  assert.equal((await organizer.locator(".event-shell > aside").boundingBox()).width, railWidth);
  assert.equal(await fold.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
  await screenshot(organizer, "03-workspace-overview", false);

  await organizer.reload();
  await currentSection(organizer, "Overview");
  await organizer.keyboard.press("Tab");
  const skip = organizer.getByRole("link", { name: "Skip to content" });
  assert(await skip.evaluate((el) => el === document.activeElement));
  await organizer.keyboard.press("Enter");
  assert.equal(await organizer.evaluate(() => document.activeElement.id), "event-content");
  const sourcesLink = navigation(organizer).getByRole("link", { name: "Knowledge", exact: true });
  await sourcesLink.focus();
  assert(await sourcesLink.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle === "solid"));
  await organizer.keyboard.press("Enter");
  await currentSection(organizer, "Knowledge");
  assert.equal(new URL(organizer.url()).searchParams.get("view"), "sources");
  await organizer.waitForFunction(() => document.activeElement?.id === "event-view-title");
  assert.equal(await organizer.locator("#inbox, #preview, #keys, #incidents, #settings").count(), 0);
  const approvedSummary = organizer.locator("#sources summary").filter({ hasText: "revision 2" });
  await approvedSummary.focus();
  await organizer.keyboard.press("Enter");
  assert(await approvedSummary.locator("..").evaluate((el) => el.open));
  await organizer.keyboard.press("Enter");
  assert.equal(await approvedSummary.locator("..").evaluate((el) => el.open), false);
  assert.deepEqual(await sourcesLink.evaluate((el) => [
    matchMedia("(prefers-reduced-motion: reduce)").matches, getComputedStyle(el).transitionDuration,
  ]), [true, "0s"]);
  assert(await organizer.locator(".event-shell aside").evaluate((el) =>
    getComputedStyle(el).position === "fixed" && el.getBoundingClientRect().top === 0));
  await organizer.evaluate(() => window.scrollTo(0, 0));
  await screenshot(organizer, "04-knowledge", false);

  await goTo(organizer, "Settings");
  await organizer.waitForFunction(() => document.activeElement?.id === "event-view-title");
  assert.equal(await organizer.getByRole("button", { name: "Rotate Slack credentials" }).isVisible(), false);
  await screenshot(organizer, "05-settings", false);
  await organizer.goBack();
  await currentSection(organizer, "Knowledge");
  await organizer.reload();
  await currentSection(organizer, "Knowledge");
  await organizer.goto("/event-support#preview");
  await currentSection(organizer, "Preview");
  assert.equal(new URL(organizer.url()).searchParams.get("view"), "preview");
  const nextQuote = await preview(organizer, question, "Verified source quote");
  assert.equal(await nextQuote.locator("blockquote").textContent(), quote2);
  const citation = await nextQuote.getByRole("link", { name: "Source snapshot" }).getAttribute("href");
  assert.equal(citation, publicUrl + `/api/event-support/source/${team}/pocket-arcade/${current.revision}`);
  const latency = organizer.getByRole("table", { name: "Decision latency by outcome" });
  assert.deepEqual(await latency.getByRole("columnheader").allTextContents(), ["Outcome", "Count", "p50", "p95"]);
  assert.equal(await latency.getByRole("row", { name: /^Source quote/ }).getByRole("cell").first().textContent(), "2");
  await preview(organizer, prize, "Would hand off");
  await goTo(organizer, "Helpers");
  const reviewedHandoff = organizer.locator("#inbox summary").filter({ hasText: "Needs a helper" });
  await reviewedHandoff.click();
  await reviewedHandoff.locator("..").getByText(/Fixture Slack thread/).waitFor();
  const optionalExample = reviewedHandoff.locator("..").getByText("Add redacted example", { exact: true });
  const exampleField = reviewedHandoff.locator("..").getByLabel("Optional redacted example", { exact: true });
  assert.equal(await exampleField.isVisible(), false);
  await optionalExample.focus();
  await organizer.keyboard.press("Enter");
  assert.equal(await exampleField.isVisible(), true);
  await organizer.keyboard.press("Enter");
  assert.equal(await exampleField.isVisible(), false);
  const history = organizer.locator("#inbox .event-history");
  assert.equal(await history.evaluate((el) => el.open), false);
  await history.locator("summary").first().click();
  assert.equal(await history.getByText("Sent", { exact: true }).filter({ visible: true }).count(), 2);
  passed("Server-rendered Orchard rail hydrates, collapses by keyboard, survives resize, and keeps focused views, history, bookmarks and reduced motion");

  const mobile = await (await context({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  await mobile.goto(overviewHref);
  await assertNoOverflow(mobile, 390);
  await signIn(mobile, users[0]);
  assert.deepEqual(await linksFor(mobile), Object.entries(sections));
  assert.equal(await mobile.locator(".event-shell aside").isVisible(), false);
  for (const width of [390, 320]) {
    await mobile.setViewportSize({ width, height: width === 390 ? 844 : 750 });
    for (const label of Object.keys(sections)) {
      await navigation(mobile).getByRole("link", { name: label, exact: true }).tap();
      await currentSection(mobile, label);
      await assertNoOverflow(mobile, width);
    }
  }
  await mobile.setViewportSize({ width: 390, height: 844 });
  const mobileQuote = await preview(mobile, question, "Verified source quote");
  assert.equal(await mobileQuote.locator("blockquote").textContent(), quote2);
  await mobile.setViewportSize({ width: 320, height: 750 });
  await navigation(mobile).getByRole("link", { name: "Helpers", exact: true }).tap();
  await currentSection(mobile, "Helpers");
  await mobile.waitForFunction(() => document.activeElement?.id === "event-view-title");
  const mobileHandoff = mobile.locator("#inbox summary").filter({ hasText: "Needs a helper" });
  await mobileHandoff.tap();
  await mobileHandoff.locator("..").getByText(/Fixture Slack thread/).waitFor();
  await assertNoOverflow(mobile, 320);
  await mobile.evaluate(() => window.scrollTo(0, 0));
  await screenshot(mobile, "06-helpers-mobile", true);
  await mobile.getByRole("button", { name: "Sign out" }).tap();
  await mobile.getByRole("heading", { name: "Operator sign-in" }).waitFor();
  await assertNoOverflow(mobile, 320);
  await organizer.locator(".event-orchard-sidebar").getByRole("button", { name: "Sign out" }).click();
  await organizer.getByRole("heading", { name: "Operator sign-in" }).waitFor();
  assert.deepEqual(pageErrors, []);
  passed("All seven mobile views fit 390px and 320px, with Preview, Helpers, sign-out and reduced-motion navigation exercised");
  await verifyRecovery(helper, current);
  await verifyBroker(current);

  const unavailableDatabase = new URL(dbUrl);
  unavailableDatabase.port = "1";
  const unavailable = await start("4910", { ...fixtureEnv, PIXIE_EVENT_DATABASE_URL: unavailableDatabase.href }, []);
  const unavailablePage = await (await browser.newContext({ baseURL: unavailable, reducedMotion: "reduce" })).newPage();
  await unavailablePage.route("**/*", (route) => new URL(route.request().url()).origin === unavailable ? route.continue() : route.abort());
  await unavailablePage.goto("/event-support");
  await submit(unavailablePage, "Sign in", { "Slack workspace ID": team, "Operator name": "organizer", "Operator access token": users[0].token });
  await unavailablePage.getByRole("heading", { name: "Event Support unavailable" }).waitFor();
  await unavailablePage.getByRole("button", { name: "Try again" }).click();
  await unavailablePage.getByRole("heading", { name: "The workspace couldn’t load" }).waitFor();
  assert.equal(await unavailablePage.getByText(/ECONNREFUSED|PostgreSQL/).count(), 0);
  passed("A signed-in workspace outage offers retry and keeps database diagnostics out of the UI");
  console.log(`${checks.length}/${checks.length} production smoke scenarios passed in ${Math.round(performance.now() - started)} ms (first signed event ACK ${firstAckMs} ms)`);
} catch (error) {
  console.error(log.join(""));
  throw error;
} finally {
  await browser?.close();
  for (const child of servers) child.kill("SIGTERM");
  await pool.end();
}
