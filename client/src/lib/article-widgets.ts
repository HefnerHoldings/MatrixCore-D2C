function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function extractAttr(tag: string, name: string): string {
  const dqMatch = tag.match(new RegExp(`${name}="([^"]*)"`));
  if (dqMatch) return decodeEntities(dqMatch[1]);
  const sqMatch = tag.match(new RegExp(`${name}='([^']*)'`));
  if (sqMatch) return decodeEntities(sqMatch[1]);
  return "";
}

function replaceWidgetByDataType(html: string, dataType: string, replacer: (fullMatch: string) => string): string {
  const pattern = new RegExp(`<div\\s[^>]*data-type=["']${dataType}["'][^>]*>`, "gi");
  let result = html;
  let match;
  while ((match = pattern.exec(result)) !== null) {
    const startIdx = match.index;
    let depth = 1;
    let pos = startIdx + match[0].length;
    while (pos < result.length && depth > 0) {
      if (result.substring(pos).match(/^<div[\s>\/]/i)) {
        depth++;
        pos += 4;
      } else if (result.substring(pos, pos + 6).toLowerCase() === "</div>") {
        depth--;
        if (depth === 0) {
          pos += 6;
          break;
        }
        pos += 6;
      } else {
        pos++;
      }
    }
    const fullMatch = result.substring(startIdx, pos);
    const replacement = replacer(fullMatch);
    result = result.substring(0, startIdx) + replacement + result.substring(pos);
    pattern.lastIndex = startIdx + replacement.length;
  }
  return result;
}

export function processWidgets(html: string): string {
  let result = html;

  result = result.replace(
    /<div\s[^>]*data-widget=["']cta["'][^>]*>\s*<\/div>/gi,
    (fullMatch) => {
      const title = extractAttr(fullMatch, "data-title");
      const description = extractAttr(fullMatch, "data-description");
      const buttonText = extractAttr(fullMatch, "data-button-text") || "Bestill nå";
      const buttonUrl = extractAttr(fullMatch, "data-button-url") || "/bestill";
      const style = extractAttr(fullMatch, "data-style") || "primary";
      const isPrimary = style === "primary";

      return `<div class="not-prose cta-widget cta-widget-${style}" style="margin: 2.5rem 0; padding: 2rem; background: ${isPrimary ? 'linear-gradient(135deg, #FAF8F5 0%, #F5F0E8 100%)' : '#1C1C1C'}; border-left: 3px solid #D4AF37;">
        <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
          <p style="font-size: 1.125rem; font-weight: 600; font-family: 'Playfair Display', serif; color: ${isPrimary ? '#1C1C1C' : '#fff'}; margin: 0;">${title}</p>
        </div>
        <p style="font-size: 0.9375rem; color: ${isPrimary ? '#57534e' : '#a8a29e'}; margin: 0 0 1.25rem 0; line-height: 1.6;">${description}</p>
        <a href="${buttonUrl}" style="display: inline-block; padding: 0.625rem 1.5rem; background: #D4AF37; color: #1C1C1C; font-weight: 600; font-size: 0.875rem; text-decoration: none; letter-spacing: 0.025em;">${buttonText}</a>
        <p style="font-size: 0.6875rem; color: ${isPrimary ? '#a8a29e' : '#78716c'}; margin: 0.75rem 0 0 0;">Over 50 000 nordmenn har valgt Ditt Produkt</p>
      </div>`;
    }
  );

  result = result.replace(
    /<div\s[^>]*data-widget=["']callout["'][^>]*>([\s\S]*?)<\/div>/gi,
    (fullMatch, content) => {
      const type = extractAttr(fullMatch, "data-type") || "info";
      const title = extractAttr(fullMatch, "data-title");
      const colors: Record<string, { bg: string; border: string; icon: string }> = {
        info: { bg: "#FAF8F5", border: "#B8965A", icon: "\uD83D\uDCA1" },
        success: { bg: "#F5F0E8", border: "#B8965A", icon: "\u2705" },
        warning: { bg: "#FFF9E6", border: "#D4AF37", icon: "\u26A0\uFE0F" },
        error: { bg: "#FAF5F5", border: "#B8965A", icon: "\u274C" },
      };
      const c = colors[type] || colors.info;
      return `<div class="not-prose" style="margin: 1.5rem 0; padding: 1.25rem 1.5rem; background: ${c.bg}; border-left: 3px solid ${c.border};">
        <p style="font-weight: 600; font-size: 0.9375rem; color: #1C1C1C; margin: 0 0 0.5rem 0;">${c.icon} ${title}</p>
        <div style="font-size: 0.875rem; color: #44403c; line-height: 1.7;">${content}</div>
      </div>`;
    }
  );

  result = replaceWidgetByDataType(result, "testimonial-widget", (fullMatch) => {
    const quote = extractAttr(fullMatch, "data-quote");
    const name = extractAttr(fullMatch, "data-name");
    const role = extractAttr(fullMatch, "data-role");
    const imageUrl = extractAttr(fullMatch, "data-image-url");
    const style = extractAttr(fullMatch, "data-style") || "light";
    const isLight = style === "light";
    const imageHtml = imageUrl
      ? `<img src="${imageUrl}" alt="${name}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover;" />`
      : "";

    return `<div class="not-prose" style="padding: 1.5rem; border-radius: 0.75rem; margin: 1.5rem 0; border-left: 3px solid #D4AF37; background: ${isLight ? "#FAF8F5" : "#1C1C1C"}; color: ${isLight ? "#1c1917" : "#fff"};">
      <p style="font-style: italic; font-family: 'Playfair Display', serif; font-size: 1.125rem; line-height: 1.7; margin: 0 0 1rem 0; color: ${isLight ? "#1c1917" : "#fff"};">\u201C${quote}\u201D</p>
      <div style="display: flex; align-items: center; gap: 0.75rem; padding-top: 0.75rem; border-top: 1px solid ${isLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.1)"};">
        ${imageHtml}
        <div>
          <strong style="font-size: 0.875rem; color: ${isLight ? "#1c1917" : "#fff"};">${name}</strong>
          ${role ? `<span style="display: block; font-size: 0.75rem; color: ${isLight ? "#78716c" : "#a8a29e"};">${role}</span>` : ""}
        </div>
      </div>
    </div>`;
  });

  result = replaceWidgetByDataType(result, "pros-cons-widget", (fullMatch) => {
    const prosTitle = extractAttr(fullMatch, "data-pros-title") || "Fordeler";
    const consTitle = extractAttr(fullMatch, "data-cons-title") || "Ulemper";
    let pros: string[] = [];
    let cons: string[] = [];
    try {
      const prosData = extractAttr(fullMatch, "data-pros");
      const consData = extractAttr(fullMatch, "data-cons");
      if (prosData) pros = JSON.parse(prosData);
      if (consData) cons = JSON.parse(consData);
    } catch {}

    return `<div class="not-prose" style="display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid #e7e5e4; border-radius: 0.75rem; overflow: hidden; margin: 1.5rem 0;">
      <div style="padding: 1.25rem; border-right: 1px solid #e7e5e4; background: #f0fdf4;">
        <h4 style="font-weight: 600; color: #16a34a; margin: 0 0 0.75rem 0; font-size: 0.9375rem;">\u2713 ${prosTitle}</h4>
        <ul style="list-style: none; padding: 0; margin: 0;">
          ${pros.map((p: string) => `<li style="display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem; color: #1c1917;"><span style="color: #16a34a; font-weight: bold; flex-shrink: 0;">\u2713</span><span>${p}</span></li>`).join("")}
        </ul>
      </div>
      <div style="padding: 1.25rem; background: #fef2f2;">
        <h4 style="font-weight: 600; color: #dc2626; margin: 0 0 0.75rem 0; font-size: 0.9375rem;">\u2717 ${consTitle}</h4>
        <ul style="list-style: none; padding: 0; margin: 0;">
          ${cons.map((c: string) => `<li style="display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem; color: #1c1917;"><span style="color: #dc2626; font-weight: bold; flex-shrink: 0;">\u2717</span><span>${c}</span></li>`).join("")}
        </ul>
      </div>
    </div>`;
  });

  result = replaceWidgetByDataType(result, "checklist-widget", (fullMatch) => {
    const title = extractAttr(fullMatch, "data-title");
    let items: { text: string; checked: boolean }[] = [];
    try {
      const data = extractAttr(fullMatch, "data-items");
      if (data) items = JSON.parse(data);
    } catch {}

    return `<div class="not-prose checklist-interactive" style="border: 1px solid #e7e5e4; border-radius: 0.75rem; padding: 1.25rem; margin: 1.5rem 0; background: #FAF8F5;">
      ${title ? `<h4 style="font-weight: 600; margin: 0 0 0.75rem 0; font-size: 0.9375rem; color: #1c1917; display: flex; align-items: center; gap: 0.5rem;"><span style="color: #D4AF37;">\u2611</span> ${title}</h4>` : ""}
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${items.map((item, i) => `
          <li style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem;">
            <input type="checkbox" ${item.checked ? "checked" : ""} data-testid="public-checkbox-${i}" style="width: 1rem; height: 1rem; accent-color: #D4AF37; cursor: pointer;" />
            <span>${item.text}</span>
          </li>
        `).join("")}
      </ul>
    </div>`;
  });

  result = replaceWidgetByDataType(result, "stats-widget", (fullMatch) => {
    const style = extractAttr(fullMatch, "data-style") || "light";
    const isLight = style === "light";
    let items: { value: string; label: string }[] = [];
    try {
      const data = extractAttr(fullMatch, "data-items");
      if (data) items = JSON.parse(data);
    } catch {}

    return `<div class="not-prose" style="display: flex; gap: 1rem; padding: 1.5rem; border-radius: 0.75rem; margin: 1.5rem 0; background: ${isLight ? "#FAF8F5" : "#1C1C1C"}; border-left: 3px solid #D4AF37;">
      ${items.map((item) => `
        <div style="text-align: center; flex: 1;">
          <div style="font-size: 1.75rem; font-weight: 700; font-family: 'Playfair Display', serif; color: #D4AF37; margin-bottom: 0.25rem;">${item.value}</div>
          <div style="font-size: 0.75rem; color: ${isLight ? "#57534e" : "#a8a29e"};">${item.label}</div>
        </div>
      `).join("")}
    </div>`;
  });

  return result;
}
