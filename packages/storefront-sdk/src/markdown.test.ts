// Task #1054 — Tester for Markdown-parseren. Hovedmålet er å verifisere
// at vanlige formaterings-features virker OG at klassiske XSS-vektorer
// rendres som ren tekst (eller forkastes), ikke som aktiv HTML.

import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, sanitizeUrl, type BlockNode } from "./markdown";

describe("sanitizeUrl", () => {
  it("godtar http og https", () => {
    expect(sanitizeUrl("https://example.com/foo")).toBe("https://example.com/foo");
    expect(sanitizeUrl("http://x.no")).toBe("http://x.no");
  });
  it("godtar mailto og tel", () => {
    expect(sanitizeUrl("mailto:hei@example.com")).toBe("mailto:hei@example.com");
    expect(sanitizeUrl("tel:+4712345678")).toBe("tel:+4712345678");
  });
  it("godtar relative og fragment-URLer", () => {
    expect(sanitizeUrl("/bestill")).toBe("/bestill");
    expect(sanitizeUrl("#seksjon")).toBe("#seksjon");
    expect(sanitizeUrl("?utm=x")).toBe("?utm=x");
    expect(sanitizeUrl("om-oss")).toBe("om-oss");
    expect(sanitizeUrl("./neste")).toBe("./neste");
  });
  it("forkaster javascript:, data:, vbscript:, file:", () => {
    expect(sanitizeUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(sanitizeUrl("  javascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeUrl("file:///etc/passwd")).toBeNull();
  });
  it("forkaster tom streng", () => {
    expect(sanitizeUrl("")).toBeNull();
    expect(sanitizeUrl("   ")).toBeNull();
  });
  it("forkaster kontroll-tegn-bypasses (tab/newline/null inni scheme)", () => {
    expect(sanitizeUrl("java\tscript:alert(1)")).toBeNull();
    expect(sanitizeUrl("java\nscript:alert(1)")).toBeNull();
    expect(sanitizeUrl("java\rscript:alert(1)")).toBeNull();
    expect(sanitizeUrl("java\0script:alert(1)")).toBeNull();
    expect(sanitizeUrl("\tjavascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("javascript\u0000:alert(1)")).toBeNull();
  });
  it("forkaster protokoll-relative URLer (//evil.com)", () => {
    expect(sanitizeUrl("//evil.com")).toBeNull();
    expect(sanitizeUrl("//evil.com/path")).toBeNull();
  });
  it("forkaster eksotiske og ukjente schemes", () => {
    expect(sanitizeUrl("ftp://example.com")).toBeNull();
    expect(sanitizeUrl("ssh://example.com")).toBeNull();
    expect(sanitizeUrl("blob:https://x.com/abc")).toBeNull();
  });
});

describe("parseInline", () => {
  it("ren tekst blir én text-node", () => {
    expect(parseInline("hei verden")).toEqual([{ type: "text", value: "hei verden" }]);
  });
  it("**bold** blir en bold-node", () => {
    expect(parseInline("a **b** c")).toEqual([
      { type: "text", value: "a " },
      { type: "bold", children: [{ type: "text", value: "b" }] },
      { type: "text", value: " c" },
    ]);
  });
  it("*italic* og _italic_ blir italic-noder", () => {
    expect(parseInline("*x*")).toEqual([
      { type: "italic", children: [{ type: "text", value: "x" }] },
    ]);
    expect(parseInline("_y_")).toEqual([
      { type: "italic", children: [{ type: "text", value: "y" }] },
    ]);
  });
  it("`code` blir code-node", () => {
    expect(parseInline("se `npm i`")).toEqual([
      { type: "text", value: "se " },
      { type: "code", value: "npm i" },
    ]);
  });
  it("[tekst](url) blir link-node når URL er trygg", () => {
    expect(parseInline("[klikk](https://x.no)")).toEqual([
      { type: "link", href: "https://x.no", children: [{ type: "text", value: "klikk" }] },
    ]);
  });
  it("javascript:-lenker degraderes til ren tekst", () => {
    const result = parseInline("[klikk](javascript:alert(1))");
    expect(result).toEqual([{ type: "text", value: "klikk" }]);
  });
  it("rå HTML beholdes som tekst (ingen tag-parsing)", () => {
    const result = parseInline("<script>alert(1)</script>");
    expect(result).toEqual([{ type: "text", value: "<script>alert(1)</script>" }]);
  });
  it("img onerror beholdes som tekst", () => {
    const result = parseInline('<img src=x onerror="alert(1)">');
    expect(result).toEqual([{ type: "text", value: '<img src=x onerror="alert(1)">' }]);
  });
  it("uavsluttet ** faller tilbake til tekst", () => {
    expect(parseInline("**uavsluttet")).toEqual([{ type: "text", value: "**uavsluttet" }]);
  });
});

describe("parseMarkdown", () => {
  it("paragraph", () => {
    const out = parseMarkdown("hei");
    expect(out).toEqual<BlockNode[]>([
      { type: "paragraph", children: [{ type: "text", value: "hei" }] },
    ]);
  });
  it("# / ## / ### blir h2/h3/h4", () => {
    expect(parseMarkdown("# stor")).toEqual<BlockNode[]>([
      { type: "heading", level: 2, children: [{ type: "text", value: "stor" }] },
    ]);
    expect(parseMarkdown("## mellom")).toEqual<BlockNode[]>([
      { type: "heading", level: 3, children: [{ type: "text", value: "mellom" }] },
    ]);
    expect(parseMarkdown("### liten")).toEqual<BlockNode[]>([
      { type: "heading", level: 4, children: [{ type: "text", value: "liten" }] },
    ]);
  });
  it("uordnet liste", () => {
    const out = parseMarkdown("- a\n- b\n- c");
    expect(out).toEqual<BlockNode[]>([
      {
        type: "ul",
        items: [
          [{ type: "text", value: "a" }],
          [{ type: "text", value: "b" }],
          [{ type: "text", value: "c" }],
        ],
      },
    ]);
  });
  it("ordnet liste", () => {
    const out = parseMarkdown("1. en\n2. to");
    expect(out).toEqual<BlockNode[]>([
      {
        type: "ol",
        items: [
          [{ type: "text", value: "en" }],
          [{ type: "text", value: "to" }],
        ],
      },
    ]);
  });
  it("blanke linjer skiller paragrafer", () => {
    const out = parseMarkdown("en\n\nto");
    expect(out).toEqual<BlockNode[]>([
      { type: "paragraph", children: [{ type: "text", value: "en" }] },
      { type: "paragraph", children: [{ type: "text", value: "to" }] },
    ]);
  });
  it("kombinasjon av heading, liste og paragraph", () => {
    const out = parseMarkdown("# Tittel\n\nIntro **fet**.\n\n- punkt 1\n- punkt 2");
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({
      type: "heading",
      level: 2,
      children: [{ type: "text", value: "Tittel" }],
    });
    expect(out[1].type).toBe("paragraph");
    expect(out[2]).toEqual({
      type: "ul",
      items: [
        [{ type: "text", value: "punkt 1" }],
        [{ type: "text", value: "punkt 2" }],
      ],
    });
  });
  it("XSS: <script>-blokk i markdown blir ren tekst", () => {
    const out = parseMarkdown("<script>alert(1)</script>");
    expect(out).toEqual<BlockNode[]>([
      {
        type: "paragraph",
        children: [{ type: "text", value: "<script>alert(1)</script>" }],
      },
    ]);
  });
  it("XSS: javascript:-lenke i listepunkt degraderes", () => {
    const out = parseMarkdown("- [klikk](javascript:alert(1))");
    expect(out).toEqual<BlockNode[]>([
      { type: "ul", items: [[{ type: "text", value: "klikk" }]] },
    ]);
  });
  it("CRLF-linjeskift håndteres", () => {
    const out = parseMarkdown("a\r\n\r\nb");
    expect(out).toHaveLength(2);
  });
});
