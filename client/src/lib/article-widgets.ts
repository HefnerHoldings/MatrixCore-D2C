function extractAttr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}=["']([^"']*)["']`));
  return m ? m[1] : "";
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
        <p style="font-size: 0.6875rem; color: ${isPrimary ? '#a8a29e' : '#78716c'}; margin: 0.75rem 0 0 0;">Over 50 000 nordmenn har valgt Royal Tan</p>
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

  return result;
}
