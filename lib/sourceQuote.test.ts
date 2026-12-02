import { describe, expect, test } from "bun:test";
import { approvedIntake, canSend, DECIDER_MODEL, pickPassage } from "./sourceQuote";

const handbook = { source: "Public Handbook", text: "Applications close on December 14 at noon." };
const faq = { source: "Public FAQ", text: "The orientation call starts on December 2." };
const chosen = (choice: string, probabilities: Record<string, number>) =>
  new Response(JSON.stringify({ answers: { passage: { type: "choice", choice, probabilities } } }));
const confident = { p1: 0.95, p2: 0.02, no_match: 0.03 };
const noFetch = async () => {
  throw new Error("The provider must not be called");
};
describe("source quote decider", () => {
  test("sends only candidate text and the question; answer bytes come from the candidate", async () => {
    let called = false;
    const request = async (url: string | URL | Request, init?: RequestInit) => {
      called = true;
      expect(url).toBe("https://openrouter.ai/api/alpha/decisions");
      expect(init?.redirect).toBe("error");
      const payload = JSON.parse(String(init?.body));
      expect(payload.model).toBe(DECIDER_MODEL);
      expect(payload.provider).toEqual({ zdr: true, data_collection: "deny", allow_fallbacks: false });
      expect(payload.state).toEqual({
        question: "When do applications close?",
        passages: [
          { id: "p1", text: handbook.text },
          { id: "p2", text: faq.text },
        ],
      });
      return chosen("p1", confident);
    };
    expect(await pickPassage("When do applications close?", [handbook, faq], { key: "test", request })).toBe(handbook);
    expect(called).toBe(true);
  });

  test("rejects no match, unknown candidate, weak confidence, inconsistent scores, and missing scores", async () => {
    for (const [id, scores] of [
      ["no_match", confident],
      ["not_sent", confident],
      ["p1", { p1: 0.65, p2: 0.3, no_match: 0.05 }],
      ["p1", { p1: 0.95, p2: 0.94, no_match: 0.01 }],
      ["p1", { p1: 0.95, no_match: 0.05 }],
    ] as const) {
      expect(
        await pickPassage("What is the deadline?", [handbook, faq], {
          key: "test",
          request: async () => chosen(id, scores),
        }),
      ).toBeNull();
    }
  });

  test("declines on quota, timeout or invalid response; no generated fallback", async () => {
    for (const request of [
      async () => new Response("", { status: 429 }),
      async () => new Response("not-json"),
      noFetch,
    ]) {
      expect(await pickPassage("When is the deadline?", [handbook], { key: "test", request })).toBeNull();
    }
  });

  test("does not send credential-shaped text, contact data, Slack mentions, or oversized input", async () => {
    for (const text of [
      "token=abc",
      "Contact me at a@example.com",
      "<@U123>",
      "https://example.com/private",
      "a".repeat(701),
    ]) {
      expect(canSend(text, 700)).toBe(false);
      let called = false;
      expect(
        await pickPassage(text, [handbook], {
          key: "test",
          request: async () => {
            called = true;
            return chosen("p1", { p1: 1, no_match: 0 });
          },
        }),
      ).toBeNull();
      expect(called).toBe(false);
    }
    expect(await pickPassage("What is the deadline?", [handbook], { request: noFetch })).toBeNull();
  });

  test("requires exact workspace-channel pairs, rejecting DMs and other workspaces", () => {
    const before = process.env.PIXIE_SOURCE_QUOTE_PUBLIC_INTAKE;
    try {
      process.env.PIXIE_SOURCE_QUOTE_PUBLIC_INTAKE = "T110:C230";
      expect(approvedIntake("T110", "C230")).toBe(true);
      expect(approvedIntake("T111", "C230")).toBe(false);
      expect(approvedIntake("T110", "D230")).toBe(false);
      expect(approvedIntake(null, "C230")).toBe(false);
    } finally {
      if (before === undefined) delete process.env.PIXIE_SOURCE_QUOTE_PUBLIC_INTAKE;
      else process.env.PIXIE_SOURCE_QUOTE_PUBLIC_INTAKE = before;
    }
  });
});
