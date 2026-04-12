export const convertMarkdownToHtml = (text: string): string => {
  if (!text) return "";
  if (text.trim().startsWith('<')) return text;
  
  let html = text
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>')
    .replace(/^- (.*$)/gim, '<li>$1</li>');
  
  const lines = html.split('\n\n');
  html = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('<h') || trimmed.startsWith('<blockquote') || trimmed.startsWith('<li') || trimmed.startsWith('<ul') || trimmed.startsWith('<ol')) {
      return trimmed;
    }
    return `<p>${trimmed.replace(/\n/g, '<br/>')}</p>`;
  }).join('');
  
  return html;
};

export const generateSlug = (text: string) => {
  return text
    .toLowerCase()
    .replace(/[æ]/g, "ae")
    .replace(/[ø]/g, "o")
    .replace(/[å]/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
};

export const calculateSeoScore = (
  title: string,
  slug: string,
  metaDescription: string,
  featuredImageUrl: string,
  featuredImageAlt: string,
  content: string,
  keywords: string
) => {
  let score = 0;
  const checks: { label: string; passed: boolean; warning?: boolean }[] = [];
  const primaryKeyword = keywords.split(",")[0]?.trim().toLowerCase() || "";

  if (title && title.length >= 10 && title.length <= 70) {
    score += 15;
    checks.push({ label: "Tittel OK (10-70 tegn)", passed: true });
  } else {
    checks.push({ label: "Tittel mangler eller feil lengde", passed: false });
  }

  if (primaryKeyword && title.toLowerCase().includes(primaryKeyword)) {
    score += 10;
    checks.push({ label: "Hovedsøkeord i tittel", passed: true });
  } else if (primaryKeyword) {
    checks.push({ label: "Hovedsøkeord mangler i tittel", passed: false });
  }

  if (slug && slug.length > 3) {
    score += 5;
    checks.push({ label: "URL OK", passed: true });
  } else {
    checks.push({ label: "URL mangler", passed: false });
  }

  if (metaDescription && metaDescription.length >= 120 && metaDescription.length <= 160) {
    score += 15;
    checks.push({ label: "Meta-beskrivelse OK", passed: true });
  } else if (metaDescription && metaDescription.length > 0) {
    score += 7;
    checks.push({ label: "Meta-beskrivelse feil lengde", passed: false, warning: true });
  } else {
    checks.push({ label: "Mangler meta-beskrivelse", passed: false });
  }

  if (featuredImageUrl && featuredImageAlt) {
    score += 10;
    checks.push({ label: "Bilde med alt-tekst", passed: true });
  } else if (featuredImageUrl) {
    score += 5;
    checks.push({ label: "Bilde mangler alt-tekst", passed: false, warning: true });
  } else {
    checks.push({ label: "Mangler hovedbilde", passed: false });
  }

  const textContent = content.replace(/<[^>]*>/g, ' ');
  const words = textContent.split(/\s+/).filter(w => w.length > 0);
  const wordCount = words.length;
  
  if (wordCount >= 800) {
    score += 15;
    checks.push({ label: `Lengde OK (${wordCount} ord)`, passed: true });
  } else if (wordCount >= 400) {
    score += 8;
    checks.push({ label: `Litt kort (${wordCount} ord)`, passed: false, warning: true });
  } else {
    checks.push({ label: `For kort (${wordCount} ord)`, passed: false });
  }

  if (content.includes("<h2")) {
    score += 10;
    checks.push({ label: "Har underoverskrifter (H2)", passed: true });
  } else {
    checks.push({ label: "Mangler H2-overskrifter", passed: false });
  }

  const sentences = textContent.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const avgWordsPerSentence = sentences.length > 0 ? wordCount / sentences.length : 0;
  if (avgWordsPerSentence > 0 && avgWordsPerSentence <= 20) {
    score += 10;
    checks.push({ label: "God lesbarhet", passed: true });
  } else if (avgWordsPerSentence > 20 && avgWordsPerSentence <= 25) {
    score += 5;
    checks.push({ label: "Middels lesbarhet", passed: false, warning: true });
  } else if (avgWordsPerSentence > 25) {
    checks.push({ label: "Lange setninger, vanskelig å lese", passed: false });
  }

  const internalLinks = (content.match(/href=["']\/[^"']+["']/g) || []).length;
  if (internalLinks >= 2) {
    score += 10;
    checks.push({ label: `${internalLinks} interne lenker`, passed: true });
  } else if (internalLinks === 1) {
    score += 5;
    checks.push({ label: "Kun 1 intern lenke", passed: false, warning: true });
  } else {
    checks.push({ label: "Mangler interne lenker", passed: false });
  }

  return { score: Math.min(score, 100), checks };
};

export const countKeywordUsage = (
  keyword: string,
  title: string,
  excerpt: string,
  content: string
) => {
  const textContent = (title + " " + excerpt + " " + content.replace(/<[^>]*>/g, ' ')).toLowerCase();
  const lowerKeyword = keyword.toLowerCase().trim();
  if (!lowerKeyword) return { count: 0, density: 0 };
  const regex = new RegExp(lowerKeyword, "gi");
  const matches = textContent.match(regex);
  const count = matches ? matches.length : 0;
  const wordCount = textContent.split(/\s+/).filter(w => w.length > 0).length;
  const density = wordCount > 0 ? (count / wordCount) * 100 : 0;
  return { count, density };
};
