// Task #816 — Fail-soft-tester for `generateNorskCopy`.
//
// Kontrakten vi beskytter:
//   1. Mangler OPENAI_API_KEY            -> fallback (rør aldri OpenAI).
//   2. OpenAI returnerer ikke-JSON tekst -> fallback (JSON.parse kaster).
//   3. OpenAI-kallet kaster              -> fallback (try/catch).
//   4. OpenAI returnerer gyldig JSON     -> bruk AI-tekst, men trunkér
//                                            title til 200 og body til 800.
//
// Vi mocker openai-klienten ved å monkey-patche prototypen til
// `Chat.Completions` (CJS-modul, samme instans uansett om den hentes via
// `import` eller `await import("openai")`). Den ekte klassen er fortsatt
// brukt for konstruktor/transport-laget; bare det avsluttende
// `chat.completions.create`-kallet blir avskåret. Det betyr at testen
// dekker hele kodestien i `generateNorskCopy` uten å treffe nettet.

import { test } from "node:test";
import { strict as assert } from "node:assert";

import { __testing } from "./inbox-signal-generator";
import type { SignalCandidate } from "./inbox-signal-generator";

// Vi patcher samme modul-instans som produksjonskoden treffer via
// `await import("openai")`. Under tsx/ESM blir det `.mjs`-varianten;
// Completions-klassen er der re-eksportert fra completions.mjs.
const completionsMod = (await import(
  "openai/resources/chat/completions/completions.mjs"
)) as { Completions: { prototype: { create: (...a: unknown[]) => unknown } } };
const { Completions } = completionsMod;

const ORIGINAL_CREATE = Completions.prototype.create;
const ORIGINAL_KEY = process.env.OPENAI_API_KEY;

function setMockCreate(fn: (...args: unknown[]) => unknown): void {
  Completions.prototype.create = fn as typeof ORIGINAL_CREATE;
}

function restore(): void {
  Completions.prototype.create = ORIGINAL_CREATE;
  if (ORIGINAL_KEY === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = ORIGINAL_KEY;
}

function makeCandidate(overrides: Partial<SignalCandidate> = {}): SignalCandidate {
  return {
    type: "test_signal",
    contextKey: "test:1",
    severity: "warn",
    copyHints: { example: true },
    context: {},
    fallbackTitle: "FALLBACK_TITLE",
    fallbackBody: "FALLBACK_BODY",
    ...overrides,
  };
}

test("generateNorskCopy: ingen API-key -> fallback (uten å kalle OpenAI)", async (t) => {
  delete process.env.OPENAI_API_KEY;
  let openaiCalled = false;
  setMockCreate(() => {
    openaiCalled = true;
    throw new Error("Skal aldri kalles uten API-key");
  });
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title, "FALLBACK_TITLE");
  assert.equal(copy.body, "FALLBACK_BODY");
  assert.equal(openaiCalled, false, "OpenAI-klienten skal ikke konstrueres uten API-key");
});

test("generateNorskCopy: ugyldig (ikke-JSON) respons -> fallback", async (t) => {
  process.env.OPENAI_API_KEY = "test-key";
  setMockCreate(async () => ({
    choices: [{ message: { content: "dette er ikke JSON i det hele tatt" } }],
  }));
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title, "FALLBACK_TITLE");
  assert.equal(copy.body, "FALLBACK_BODY");
});

test("generateNorskCopy: gyldig JSON med feil felt-typer -> fallback", async (t) => {
  // Hvis modellen returnerer JSON, men title/body ikke er strenger,
  // skal vi heller bruke fallback enn å lagre tull i inbox.
  process.env.OPENAI_API_KEY = "test-key";
  setMockCreate(async () => ({
    choices: [{ message: { content: JSON.stringify({ title: 123, body: null }) } }],
  }));
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title, "FALLBACK_TITLE");
  assert.equal(copy.body, "FALLBACK_BODY");
});

test("generateNorskCopy: kall som kaster -> fallback (try/catch)", async (t) => {
  process.env.OPENAI_API_KEY = "test-key";
  setMockCreate(async () => {
    throw new Error("nettverksfeil mot OpenAI");
  });
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title, "FALLBACK_TITLE");
  assert.equal(copy.body, "FALLBACK_BODY");
});

test("generateNorskCopy: gyldig JSON -> bruker AI-tekst og trunkerer til lengde-grensen", async (t) => {
  process.env.OPENAI_API_KEY = "test-key";
  // Tittel > 200 og body > 800 så vi kan se at trunkeringen biter.
  const longTitle = "T".repeat(500);
  const longBody = "B".repeat(1500);
  setMockCreate(async () => ({
    choices: [
      { message: { content: JSON.stringify({ title: longTitle, body: longBody }) } },
    ],
  }));
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title.length, 200, "title skal trunkeres til 200 tegn");
  assert.equal(copy.body.length, 800, "body skal trunkeres til 800 tegn");
  assert.ok(copy.title.startsWith("TTTTTTTTTT"), "skal beholde AI-prefiks i title");
  assert.ok(copy.body.startsWith("BBBBBBBBBB"), "skal beholde AI-prefiks i body");
  // Fallback-tekst skal ikke lekke gjennom når AI svarer korrekt.
  assert.notEqual(copy.title, "FALLBACK_TITLE");
  assert.notEqual(copy.body, "FALLBACK_BODY");
});

test("generateNorskCopy: korte AI-strenger returneres som de er (ingen trunkering)", async (t) => {
  process.env.OPENAI_API_KEY = "test-key";
  setMockCreate(async () => ({
    choices: [
      {
        message: {
          content: JSON.stringify({
            title: "Kort tittel",
            body: "Kort body på norsk.",
          }),
        },
      },
    ],
  }));
  t.after(restore);

  const copy = await __testing.generateNorskCopy(makeCandidate());

  assert.equal(copy.title, "Kort tittel");
  assert.equal(copy.body, "Kort body på norsk.");
});
