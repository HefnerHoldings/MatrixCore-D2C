// Task #394 — Live-injeksjon av sporings-snippets på frontend.
// Henter aktive snippets fra public-endepunkt og setter dem inn i DOM
// på riktig lokasjon (head_start, head_end, body_start, body_end).
// Innholdet er admin-laget og ansees som "trusted" — vi parser HTML
// og rekonstruerer <script>-tagger så de faktisk kjøres.

export type InjectedSnippet = {
  id: string;
  name: string;
  provider: string;
  location: "head_start" | "head_end" | "body_start" | "body_end";
  payload: string;
};

const INJECTED_ATTR = "data-snippet-id";

function parseAndAppend(container: HTMLElement, html: string, where: "start" | "end"): void {
  // Bruk en template for å parse HTML uten å trigge umiddelbar evaluering
  // (script-tagger fra innerHTML kjører ikke automatisk i moderne nettlesere).
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const nodes: Node[] = [];
  tpl.content.childNodes.forEach((n) => nodes.push(n));

  const insert = (node: Node) => {
    if (node.nodeType === 1 && (node as Element).tagName === "SCRIPT") {
      const orig = node as HTMLScriptElement;
      const fresh = document.createElement("script");
      for (const attr of Array.from(orig.attributes)) fresh.setAttribute(attr.name, attr.value);
      fresh.text = orig.textContent ?? "";
      if (where === "start" && container.firstChild) container.insertBefore(fresh, container.firstChild);
      else container.appendChild(fresh);
    } else {
      if (where === "start" && container.firstChild) container.insertBefore(node, container.firstChild);
      else container.appendChild(node);
    }
  };

  if (where === "start") {
    // Reverser så vi får rett rekkefølge etter prepend.
    for (const n of nodes.reverse()) insert(n);
  } else {
    for (const n of nodes) insert(n);
  }
}

export function injectSnippet(snippet: InjectedSnippet): void {
  // Unngå dobbel-injeksjon (ved HMR / re-mount).
  if (document.querySelector(`[${INJECTED_ATTR}="${CSS.escape(snippet.id)}"]`)) return;
  const wrapper = document.createElement("div");
  wrapper.style.display = "none";
  wrapper.setAttribute(INJECTED_ATTR, snippet.id);
  wrapper.setAttribute("data-snippet-name", snippet.name);
  wrapper.setAttribute("data-snippet-provider", snippet.provider);

  const head = document.head;
  const body = document.body;
  switch (snippet.location) {
    case "head_start":
      head.insertBefore(wrapper, head.firstChild);
      break;
    case "head_end":
      head.appendChild(wrapper);
      break;
    case "body_start":
      body.insertBefore(wrapper, body.firstChild);
      break;
    case "body_end":
    default:
      body.appendChild(wrapper);
      break;
  }
  parseAndAppend(wrapper, snippet.payload, "end");
}

export async function fetchAndInjectSnippets(host: string = window.location.host): Promise<void> {
  try {
    const res = await fetch(`/api/snippets/active?host=${encodeURIComponent(host)}`, {
      credentials: "same-origin",
    });
    if (!res.ok) return;
    const data = (await res.json()) as { snippets?: InjectedSnippet[] };
    if (!data.snippets) return;
    for (const s of data.snippets) {
      try {
        injectSnippet(s);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn("[snippet-injector] failed", s.name, err);
      }
    }
  } catch {
    // stille — sporing skal aldri krasje siden.
  }
}
