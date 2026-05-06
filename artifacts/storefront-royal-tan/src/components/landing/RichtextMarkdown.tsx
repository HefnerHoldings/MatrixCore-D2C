// Task #1054 — Render et trygt Markdown-AST som React-elementer.
//
// Vi bruker AST fra `@matrixcore/storefront-sdk` (parseMarkdown). Det
// finnes ingen `dangerouslySetInnerHTML` her — alle barn-noder rendres
// via JSX, så React escaper tekst automatisk. Det er XSS-sikret "by
// construction": en kompromittert admin kan ikke smugle inn aktiv HTML
// uansett hvor kreativ inputen er, fordi vi aldri går via en HTML-string.
//
// Lenker passerer URL-allowlist (sanitizeUrl) i parseren før de havner
// her. Vi setter likevel `rel="noopener noreferrer"` og `target="_blank"`
// for absolutte http(s)-URLer slik at landingsside-lenker ut ikke kan
// reverse-tabnabbe oss.

import { Link } from "wouter";
import {
  parseMarkdown,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
} from "@matrixcore/storefront-sdk";

interface MarkdownContentProps {
  source: string;
  testIdPrefix: string;
}

export function MarkdownContent({ source, testIdPrefix }: MarkdownContentProps) {
  const blocks = parseMarkdown(source);
  return (
    <>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} testId={`${testIdPrefix}-${i}`} />
      ))}
    </>
  );
}

function BlockView({ block, testId }: { block: MarkdownBlockNode; testId: string }) {
  switch (block.type) {
    case "heading": {
      const inline = <Inline nodes={block.children} />;
      if (block.level === 2) return <h2 data-testid={testId}>{inline}</h2>;
      if (block.level === 3) return <h3 data-testid={testId}>{inline}</h3>;
      return <h4 data-testid={testId}>{inline}</h4>;
    }
    case "paragraph":
      return (
        <p data-testid={testId}>
          <Inline nodes={block.children} />
        </p>
      );
    case "ul":
      return (
        <ul data-testid={testId}>
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline nodes={item} />
            </li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol data-testid={testId}>
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline nodes={item} />
            </li>
          ))}
        </ol>
      );
  }
}

function Inline({ nodes }: { nodes: MarkdownInlineNode[] }) {
  return (
    <>
      {nodes.map((node, i) => (
        <InlineNodeView key={i} node={node} />
      ))}
    </>
  );
}

function InlineNodeView({ node }: { node: MarkdownInlineNode }) {
  switch (node.type) {
    case "text":
      return <>{node.value}</>;
    case "bold":
      return (
        <strong>
          <Inline nodes={node.children} />
        </strong>
      );
    case "italic":
      return (
        <em>
          <Inline nodes={node.children} />
        </em>
      );
    case "code":
      return <code>{node.value}</code>;
    case "link": {
      // Relative paths går via wouter sin <Link>, så SPA-navigasjon
      // virker. Absolutte URLer (http/https/mailto/tel) går via vanlig
      // <a> med trygge rel-flagg.
      const isAbsolute = /^(https?:|mailto:|tel:)/i.test(node.href);
      if (isAbsolute) {
        const isHttp = /^https?:/i.test(node.href);
        return (
          <a
            href={node.href}
            {...(isHttp ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            <Inline nodes={node.children} />
          </a>
        );
      }
      return (
        <Link href={node.href}>
          <Inline nodes={node.children} />
        </Link>
      );
    }
  }
}
