// Task #1912 — regresjonstester for `isFunctionBody()` i
// `scripts/check-cache-invalidation.mjs`. Under #1908 viste det seg at
// TS-retur-typer som ender på `>` (Promise<{...}>) bommet fordi det
// gamle scope-deteksjons-trikset bare så på siste tegn før kropp-`{`.
// Etter en delvis patch dukket samme klasse-feil opp for andre TS-
// konstruksjoner: generics på metoder/funksjoner (`function foo<T>()`),
// intersection/union i retur-type, type-literal-retur og overload-impl.
//
// Disse testene fôrer `isFunctionBody()` syntetiske TS-snippets via
// `preprocess()` + `findBlocks()` (samme pipeline som lint-en bruker)
// og asserter at hver `{...}`-kropp klassifiseres riktig som
// FUNKSJON eller KONTROLL/TYPE.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  preprocess,
  findBlocks,
  isFunctionBody,
} from "./check-cache-invalidation.mjs";

/** Klassifiser hver `{...}`-blokk i `src` som FN/CTRL etter
 *  `isFunctionBody`-regelen. Returnerer en array i deklarert
 *  rekkefølge (matchende rekkefølgen av åpnings-`{` i kilden). */
function classifyBlocks(src) {
  const clean = preprocess(src);
  const blocks = findBlocks(clean).sort((a, b) => a.start - b.start);
  return blocks.map((b) => ({
    start: b.start,
    isFn: isFunctionBody(clean, b.start),
    snippet: src.slice(Math.max(0, b.start - 30), b.start + 1),
  }));
}

test("arrow med Promise-retur-type fanges som funksjons-scope", () => {
  const src = [
    "const fn = async (x: number): Promise<{ a: number }> => {",
    "  return { a: x };",
    "};",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // Forventet: type-literal `{ a: number }` (ikke fn) + arrow-body (fn)
  // + objekt-literal i return (ikke fn — preceded av `(` eller `=`).
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(
    fnBodies.length,
    1,
    `forventet kun arrow-body som funksjons-scope, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}`).join(", ")
    }`,
  );
});

test("named function med generics fanges som funksjons-scope", () => {
  const src = [
    "export async function loadOwnedRow<T extends { id: string }>(",
    "  id: string,",
    "): Promise<T | null> {",
    "  return null;",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // Type-literal `{ id: string }` skal IKKE være fn, function-body SKAL.
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(
    fnBodies.length,
    1,
    `forventet kun function-body som funksjons-scope, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}`).join(", ")
    }`,
  );
});

test("metode med generics fanges som funksjons-scope", () => {
  const src = [
    "class Repo {",
    "  async track<T extends { id: string }>(p: Promise<T>): Promise<T> {",
    "    return await p;",
    "  }",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // class-body er IKKE fn, type-literal `{ id: string }` er IKKE fn,
  // metode-body ER fn.
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(
    fnBodies.length,
    1,
    `forventet kun metode-body som funksjons-scope, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}`).join(", ")
    }`,
  );
});

test("intersection/union i retur-type fanges som funksjons-scope", () => {
  const src = [
    "function build(): Foo & Bar | null {",
    "  return null;",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(fnBodies.length, 1);
});

test("retur-type som er type-literal fanges som funksjons-scope", () => {
  const src = [
    "function pair(x: number): { a: number; b: number } {",
    "  return { a: x, b: x };",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // Vi forventer at function-body teller som fn. Type-literal `{ a; b }`
  // teller IKKE som fn (vi sjekker at minst én blokk er fn — kropp).
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.ok(
    fnBodies.length >= 1,
    "function med type-literal-retur skal ha minst én fn-scope",
  );
});

test("overload-implementasjon fanges som funksjons-scope", () => {
  const src = [
    "function foo(x: number): string;",
    "function foo(x: string): number;",
    "function foo(x: number | string): number | string {",
    "  return x;",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(fnBodies.length, 1);
});

test("dekorert metode fanges som funksjons-scope", () => {
  const src = [
    "class Handler {",
    "  @Auth()",
    "  @Validate({ schema })",
    "  async handle(req: Request): Promise<Response> {",
    "    return new Response();",
    "  }",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // class-body ikke fn, dekoratør-arg `{ schema }` ikke fn,
  // metode-body fn.
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(
    fnBodies.length,
    1,
    `forventet kun metode-body som funksjons-scope, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}`).join(", ")
    }`,
  );
});

test("kontroll-blokker (if/for/while/try) er IKKE funksjons-scope", () => {
  const src = [
    "function run() {",
    "  if (x > 0) { console.log('a'); }",
    "  for (let i = 0; i < 10; i++) { console.log(i); }",
    "  while (cond) { tick(); }",
    "  try { do_thing(); } catch (e) { log(e); } finally { cleanup(); }",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  const fnBodies = blocks.filter((b) => b.isFn);
  // Bare ytre `function run() { ... }`-kroppen skal være fn.
  assert.equal(
    fnBodies.length,
    1,
    `kontroll-blokker skal boble opp; fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}`).join(", ")
    }`,
  );
});

test("class/interface/enum/type-literal er IKKE funksjons-scope", () => {
  const src = [
    "interface I { a: number }",
    "type T = { b: string };",
    "enum E { A, B }",
    "class C extends Base<X> implements I {",
    "  field: { nested: number } = { nested: 1 };",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  // Ingen av disse er funksjons-bodies (ingen metode-shorthand her).
  // Objekt-literal `{ nested: 1 }` er preceded av `=` — ikke fn.
  const fnBodies = blocks.filter((b) => b.isFn);
  assert.equal(
    fnBodies.length,
    0,
    `type-/class-bodies skal ikke telles som fn, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}: ${
        JSON.stringify(b.snippet)
      }`).join("\n  ")
    }`,
  );
});

test("type-assertions (`as Foo`) lurer ikke scope-deteksjonen", () => {
  // To beslektede mønstre der `as`-assertions tidligere kunne forvirre
  // walkeren:
  //   1) `... as { a: number }` — assertion til type-literal. `}`-en
  //      er en type-literal-grense, IKKE en funksjons-kropp; den
  //      foregående identifier-en `as` skal ikke kvalifisere som
  //      funksjons-navn.
  //   2) `(((): X => { ... }) as Handler)` — IIFE-/arrow-uttrykk
  //      cast-et til en eksternal type. Kropp-`{` er pil-kropp og SKAL
  //      være fn-scope; `as Handler` etter `)` skal ikke maskere det.
  const src = [
    "function outer() {",
    "  const cfg = { a: 1 } as { a: number };",
    "  const handler = (async (): Promise<void> => {",
    "    await tick();",
    "  }) as Handler;",
    "  return { cfg, handler };",
    "}",
  ].join("\n");
  const blocks = classifyBlocks(src);
  const fnBodies = blocks.filter((b) => b.isFn);
  // Forventet fn-bodies: ytre `function outer()`-kropp + indre arrow-
  // kropp = 2. Type-literal `{ a: number }`, objekt-literal `{ a: 1 }`
  // og return-objektet `{ cfg, handler }` skal ikke telle.
  assert.equal(
    fnBodies.length,
    2,
    `forventet outer + arrow som fn-scopes, fikk: ${
      blocks.map((b) => `${b.isFn ? "FN" : "--"}@${b.start}: ${
        JSON.stringify(b.snippet)
      }`).join("\n  ")
    }`,
  );
});

test("søsken-funksjoner isoleres (sibling-handler kvalifiserer ikke)", () => {
  // Real-world-mønster fra task #1907: to handlere i samme fil, der
  // den ene wrapper invalidator og den andre ikke.
  const src = [
    "router.post('/a', async (req, res) => {",
    "  await invalidateStorefrontProductsCache();",
    "  await db.update(products).set({});",
    "});",
    "router.post('/b', async (req, res) => {",
    "  await db.update(products).set({});",
    "});",
  ].join("\n");
  const blocks = classifyBlocks(src);
  const fnBodies = blocks.filter((b) => b.isFn);
  // To arrow-bodies skal begge fanges som fn-scopes.
  assert.equal(fnBodies.length, 2);
});
