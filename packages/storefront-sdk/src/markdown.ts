// Task #1054 — Sikker Markdown-parser for richtext-blokker.
//
// Vi parser et bevisst lite Markdown-subsett til en typet AST. Render-
// laget (storefront-fronten) mapper AST-en til React-elementer; vi
// utsteder ALDRI HTML-strenger og bruker ALDRI dangerouslySetInnerHTML.
// Det gjør XSS umulig "by construction" — selv om en kompromittert
// admin sender `<script>...</script>` ender det som vanlig tekst.
//
// Støttet syntax:
//   #, ##, ###            -> heading (h2/h3/h4 — h1 er sidens tittel)
//   - eller *             -> uordnet liste
//   1.                    -> ordnet liste
//   tom linje             -> avsnitts-skille
//   **bold**              -> fet
//   *italic* / _italic_   -> kursiv
//   `kode`                -> inline-kode
//   [tekst](url)          -> lenke (URL-allowlist, se sanitizeUrl)
//
// Alt annet (rå HTML, attributter, tabeller, bilder, blockquote osv.)
// bevares som ren tekst. Det er ikke en feature-mangel, det er
// sikkerhetspolicy: hvis vi ikke vet hvordan vi skal rendre noe trygt,
// rendrer vi det som tekst.

export type InlineNode =
  | { type: "text"; value: string }
  | { type: "bold"; children: InlineNode[] }
  | { type: "italic"; children: InlineNode[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; children: InlineNode[] };

export type BlockNode =
  | { type: "heading"; level: 2 | 3 | 4; children: InlineNode[] }
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "ul"; items: InlineNode[][] }
  | { type: "ol"; items: InlineNode[][] };

/**
 * Allowlist for lenke-URLer. Returnerer en "trygg" URL eller `null`
 * hvis URL-en skal forkastes (rendres som ren tekst i stedet).
 *
 * Tillatt:
 *   - http(s):// absolutte URLer
 *   - mailto: og tel:
 *   - relative paths (/foo, ./foo, foo, #anchor, ?query)
 *
 * Forkastet (eksplisitt — disse er klassiske XSS-vektorer):
 *   - javascript:
 *   - data:
 *   - vbscript:
 *   - file:
 *   - alle andre ukjente schemes
 */
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

export function sanitizeUrl(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  // Avvis alle ASCII-kontrollkarakterer (\u0000-\u001F + \u007F).
  // Dette stopper klassiske bypass-vektorer som `java\tscript:alert(1)`,
  // `java\nscript:...`, `java\0script:...` osv. — nettlesere stripper
  // disse før protokoll-parsing, så uten denne sjekken ville en string
  // som ikke matcher vår scheme-regex likevel ende som javascript: i
  // <a href>. Vi avviser også protokoll-relative URLer (//evil.com)
  // siden de arver siden's scheme og kan brukes til phishing.
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (trimmed.startsWith("//")) return null;
  // Relative / fragment / query — alltid trygt.
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("?") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../")
  ) {
    return trimmed;
  }
  // Bruk WHATWG URL-parser med en fiktiv base for å avgjøre om dette
  // er en absolutt URL. URL-konstruktøren normaliserer scheme på samme
  // måte som nettleseren ville gjort (lowercases, dropper kontroll-
  // tegn vi allerede har avvist), så vi kan stole på `protocol`-feltet.
  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://example.invalid/");
  } catch {
    return null;
  }
  // Hvis parseren landet på vår fiktive base, var inputen relativ
  // (uten scheme) — typisk "artikler/x". Returner originalen uendret.
  if (parsed.origin === "https://example.invalid" && !/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(trimmed)) {
    return trimmed;
  }
  if (SAFE_PROTOCOLS.has(parsed.protocol)) {
    return trimmed;
  }
  return null;
}

// --- Inline-parser -------------------------------------------------------
//
// Enkel rekursiv parser. Vi går gjennom strengen tegn-for-tegn og
// matcher de enkleste markørene først. Dette er ikke CommonMark — det
// er en streng, lett-leselig delmengde. Edge-cases (uavsluttede
// markører) faller tilbake til ren tekst, ikke kast.

export function parseInline(input: string): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = "";
  const flush = () => {
    if (buf) {
      out.push({ type: "text", value: buf });
      buf = "";
    }
  };
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    // **bold**
    if (ch === "*" && input[i + 1] === "*") {
      const end = input.indexOf("**", i + 2);
      if (end !== -1) {
        flush();
        out.push({ type: "bold", children: parseInline(input.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    // *italic* eller _italic_
    if ((ch === "*" || ch === "_") && input[i + 1] !== ch) {
      const end = input.indexOf(ch, i + 1);
      if (end !== -1 && end > i + 1) {
        flush();
        out.push({ type: "italic", children: parseInline(input.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    // `code`
    if (ch === "`") {
      const end = input.indexOf("`", i + 1);
      if (end !== -1) {
        flush();
        out.push({ type: "code", value: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    // [text](url) — vi støtter balanserte paranteser inni URL-en, slik
    // at f.eks. `[klikk](javascript:alert(1))` parses som lenke med URL
    // `javascript:alert(1)` (som da forkastes av sanitizeUrl) i stedet
    // for som lenke til `javascript:alert(1` + et løst `)` etterpå.
    if (ch === "[") {
      const closeText = input.indexOf("]", i + 1);
      if (closeText !== -1 && input[closeText + 1] === "(") {
        let depth = 1;
        let p = closeText + 2;
        let closeUrl = -1;
        while (p < input.length) {
          const c = input[p];
          if (c === "(") depth++;
          else if (c === ")") {
            depth--;
            if (depth === 0) { closeUrl = p; break; }
          }
          p++;
        }
        if (closeUrl !== -1) {
          const text = input.slice(i + 1, closeText);
          const rawHref = input.slice(closeText + 2, closeUrl);
          const safe = sanitizeUrl(rawHref);
          flush();
          if (safe !== null) {
            out.push({ type: "link", href: safe, children: parseInline(text) });
          } else {
            // URL forkastet — render som ren tekst slik at "[klikk](javascript:...)"
            // ikke blir en klikkbar XSS-felle, men forblir synlig for admin
            // som debugging-hjelp.
            out.push({ type: "text", value: text });
          }
          i = closeUrl + 1;
          continue;
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

// --- Blokk-parser --------------------------------------------------------

export function parseMarkdown(input: string): BlockNode[] {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const blocks: BlockNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Tom linje — bare hopp.
    if (line.trim() === "") {
      i++;
      continue;
    }
    // Heading: 1–3 ledende #-tegn etterfulgt av mellomrom.
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = (headingMatch[1].length + 1) as 2 | 3 | 4; // # -> h2, ## -> h3, ### -> h4
      blocks.push({ type: "heading", level, children: parseInline(headingMatch[2].trim()) });
      i++;
      continue;
    }
    // Uordnet liste: linjer som starter med "- " eller "* ".
    if (/^[-*]\s+/.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(parseInline(lines[i].replace(/^[-*]\s+/, "")));
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }
    // Ordnet liste: "1. ", "2. ", ...
    if (/^\d+\.\s+/.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(parseInline(lines[i].replace(/^\d+\.\s+/, "")));
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }
    // Paragraph: samle linjer til neste tomme linje / blokk-markør.
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^[-*]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push({ type: "paragraph", children: parseInline(paraLines.join(" ")) });
  }
  return blocks;
}
