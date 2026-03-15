interface ScoreDetail {
  name: string;
  score: number;
  maxScore: number;
  status: 'good' | 'warning' | 'bad';
  suggestion?: string;
}

interface ScoringResult {
  score: number;
  details: ScoreDetail[];
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(w => w.length > 0).length;
}

function extractHeadings(html: string): { level: number; text: string }[] {
  const matches = Array.from(html.matchAll(/<h([2-6])[^>]*>(.*?)<\/h\1>/gi));
  return matches.map(m => ({ level: parseInt(m[1]), text: stripHtml(m[2]) }));
}

function extractLinks(html: string): { href: string; text: string; isInternal: boolean }[] {
  const matches = Array.from(html.matchAll(/<a[^>]*href=["']([^"']*)["'][^>]*>(.*?)<\/a>/gi));
  return matches.map(m => ({
    href: m[1],
    text: stripHtml(m[2]),
    isInternal: m[1].startsWith('/') || m[1].includes('betakaroten.plus'),
  }));
}

function extractImages(html: string): { src: string; alt: string }[] {
  const matches = Array.from(html.matchAll(/<img[^>]*src=["']([^"']*)["'][^>]*>/gi));
  return matches.map(m => {
    const altMatch = m[0].match(/alt=["']([^"']*)/i);
    return { src: m[1], alt: altMatch ? altMatch[1] : '' };
  });
}

export function calculateSEOScore(
  content: string,
  title: string,
  metaTitle?: string | null,
  metaDescription?: string | null,
  keywords?: string | null,
  featuredImageUrl?: string | null,
  featuredImageAlt?: string | null,
  faqSchema?: unknown,
  shortAnswer?: string | null,
  definitions?: unknown,
  howToSteps?: unknown,
  citations?: unknown,
): ScoringResult {
  const details: ScoreDetail[] = [];
  const plainText = stripHtml(content);
  const wordCount = countWords(plainText);
  const headings = extractHeadings(content);
  const links = extractLinks(content);
  const images = extractImages(content);
  const internalLinks = links.filter(l => l.isInternal);
  const externalLinks = links.filter(l => !l.isInternal);
  const keywordList = keywords ? keywords.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : [];
  const titleLower = (title || '').toLowerCase();
  const contentLower = plainText.toLowerCase();

  // 1. Title Tag (15 points)
  let titleScore = 0;
  let titleSuggestion: string | undefined;
  const mt = metaTitle || title;
  if (mt) {
    const mtLen = mt.length;
    if (mtLen >= 30 && mtLen <= 60) titleScore += 5;
    else if (mtLen > 0) { titleScore += 2; titleSuggestion = `Tittelen er ${mtLen} tegn. Optimaliser til 30-60 tegn.`; }

    if (keywordList.length > 0 && keywordList.some(kw => mt.toLowerCase().includes(kw))) titleScore += 5;
    else if (keywordList.length > 0) titleSuggestion = (titleSuggestion ? titleSuggestion + ' ' : '') + 'Inkluder hovednøkkelordet i tittelen.';

    if (mt.match(/[0-9]/) || mt.match(/\?/) || mt.match(/:/)) titleScore += 3;
    else titleScore += 1;

    if (mt.match(/\|/) || mt.match(/–/) || mt.match(/-/)) titleScore += 2;
    else titleScore += 1;
  } else {
    titleSuggestion = 'Legg til en meta-tittel for bedre SEO.';
  }
  details.push({ name: 'Tittel', score: Math.min(titleScore, 15), maxScore: 15, status: titleScore >= 12 ? 'good' : titleScore >= 7 ? 'warning' : 'bad', suggestion: titleSuggestion });

  // 2. Meta Description (8 points)
  let metaScore = 0;
  let metaSuggestion: string | undefined;
  if (metaDescription) {
    const mdLen = metaDescription.length;
    if (mdLen >= 120 && mdLen <= 160) metaScore += 4;
    else if (mdLen > 0) { metaScore += 2; metaSuggestion = `Meta-beskrivelsen er ${mdLen} tegn. Optimaliser til 120-160 tegn.`; }

    if (keywordList.length > 0 && keywordList.some(kw => metaDescription.toLowerCase().includes(kw))) metaScore += 2;

    if (metaDescription.match(/[!?]/)) metaScore += 1;
    metaScore += 1;
  } else {
    metaSuggestion = 'Legg til en meta-beskrivelse for bedre klikkrate.';
  }
  details.push({ name: 'Meta-beskrivelse', score: Math.min(metaScore, 8), maxScore: 8, status: metaScore >= 6 ? 'good' : metaScore >= 4 ? 'warning' : 'bad', suggestion: metaSuggestion });

  // 3. Heading Structure (10 points)
  let headingScore = 0;
  let headingSuggestion: string | undefined;
  const h2s = headings.filter(h => h.level === 2);
  const h3s = headings.filter(h => h.level === 3);
  if (h2s.length >= 3) headingScore += 4;
  else if (h2s.length >= 1) { headingScore += 2; headingSuggestion = `Bruk minst 3 H2-overskrifter (har ${h2s.length}).`; }
  else headingSuggestion = 'Legg til H2-overskrifter for bedre struktur.';

  if (h3s.length >= 2) headingScore += 3;
  else if (h3s.length >= 1) headingScore += 1;

  if (keywordList.length > 0 && h2s.some(h => keywordList.some(kw => h.text.toLowerCase().includes(kw)))) headingScore += 2;

  const hasQuestionH2 = h2s.some(h => h.text.includes('?'));
  if (hasQuestionH2) headingScore += 1;

  details.push({ name: 'Overskriftsstruktur', score: Math.min(headingScore, 10), maxScore: 10, status: headingScore >= 8 ? 'good' : headingScore >= 5 ? 'warning' : 'bad', suggestion: headingSuggestion });

  // 4. Keywords (10 points)
  let kwScore = 0;
  let kwSuggestion: string | undefined;
  if (keywordList.length > 0) {
    const primaryKw = keywordList[0];
    const kwCount = (contentLower.match(new RegExp(primaryKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    const density = wordCount > 0 ? (kwCount / wordCount) * 100 : 0;

    if (density >= 0.5 && density <= 2.5) kwScore += 5;
    else if (density > 0 && density < 0.5) { kwScore += 2; kwSuggestion = `Nøkkelordtetthet er ${density.toFixed(1)}%. Mål for 0.5-2.5%.`; }
    else if (density > 2.5) { kwScore += 2; kwSuggestion = `Nøkkelordtetthet er ${density.toFixed(1)}% — for høy. Mål for 0.5-2.5%.`; }

    if (titleLower.includes(primaryKw)) kwScore += 2;
    if (contentLower.indexOf(primaryKw) < 200) kwScore += 2;
    else kwSuggestion = (kwSuggestion ? kwSuggestion + ' ' : '') + 'Bruk hovednøkkelordet tidlig i teksten.';

    if (keywordList.length >= 3 && keywordList.slice(1).some(kw => contentLower.includes(kw))) kwScore += 1;
  } else {
    kwSuggestion = 'Definer nøkkelord for artikkelen.';
  }
  details.push({ name: 'Nøkkelord', score: Math.min(kwScore, 10), maxScore: 10, status: kwScore >= 8 ? 'good' : kwScore >= 4 ? 'warning' : 'bad', suggestion: kwSuggestion });

  // 5. Internal Links (8 points)
  let ilScore = 0;
  let ilSuggestion: string | undefined;
  if (internalLinks.length >= 5) ilScore += 5;
  else if (internalLinks.length >= 3) ilScore += 3;
  else if (internalLinks.length >= 1) { ilScore += 1; ilSuggestion = `Bare ${internalLinks.length} internlenker. Mål for 3-7 stykker.`; }
  else ilSuggestion = 'Legg til internlenker til relaterte artikler.';

  const uniqueAnchors = new Set(internalLinks.map(l => l.text.toLowerCase()));
  if (uniqueAnchors.size >= Math.min(internalLinks.length, 3)) ilScore += 2;

  if (internalLinks.some(l => l.text.length > 3)) ilScore += 1;

  details.push({ name: 'Internlenker', score: Math.min(ilScore, 8), maxScore: 8, status: ilScore >= 6 ? 'good' : ilScore >= 3 ? 'warning' : 'bad', suggestion: ilSuggestion });

  // 6. External Links (8 points)
  let elScore = 0;
  let elSuggestion: string | undefined;
  if (externalLinks.length >= 3) elScore += 4;
  else if (externalLinks.length >= 2) elScore += 3;
  else if (externalLinks.length >= 1) { elScore += 1; elSuggestion = `Bare ${externalLinks.length} eksternlenke. Mål for 2-3 til autoritative kilder.`; }
  else elSuggestion = 'Legg til eksternlenker til troverdige kilder (FHI, EFSA, Store medisinske leksikon) for E-E-A-T.';

  const authoritativeDomains = ['.no', 'helsedirektoratet', 'fhi.no', 'efsa', 'pubmed', 'who.int', 'mattilsynet', 'sml.snl.no'];
  const authoritativeLinks = externalLinks.filter(l => authoritativeDomains.some(d => l.href.includes(d)));
  if (authoritativeLinks.length >= 2) elScore += 3;
  else if (authoritativeLinks.length >= 1) elScore += 2;
  else if (externalLinks.length > 0) elScore += 1;

  if (externalLinks.some(l => l.href.includes('target="_blank"') || l.text.length > 3)) elScore += 1;

  details.push({ name: 'Eksternlenker', score: Math.min(elScore, 8), maxScore: 8, status: elScore >= 6 ? 'good' : elScore >= 3 ? 'warning' : 'bad', suggestion: elSuggestion });

  // 7. Images (5 points)
  let imgScore = 0;
  let imgSuggestion: string | undefined;
  const allImages = featuredImageUrl ? [{ src: featuredImageUrl, alt: featuredImageAlt || '' }, ...images] : images;
  if (allImages.length >= 2) imgScore += 2;
  else if (allImages.length >= 1) imgScore += 1;
  else imgSuggestion = 'Legg til bilder for visuell appell.';

  const imagesWithAlt = allImages.filter(i => i.alt && i.alt.length > 5);
  if (imagesWithAlt.length === allImages.length && allImages.length > 0) imgScore += 2;
  else if (imagesWithAlt.length > 0) { imgScore += 1; imgSuggestion = (imgSuggestion ? imgSuggestion + ' ' : '') + 'Legg til beskrivende alt-tekst på alle bilder.'; }

  if (featuredImageUrl) imgScore += 1;

  details.push({ name: 'Bilder', score: Math.min(imgScore, 5), maxScore: 5, status: imgScore >= 4 ? 'good' : imgScore >= 2 ? 'warning' : 'bad', suggestion: imgSuggestion });

  // 8. Structured Data (7 points)
  let sdScore = 0;
  let sdSuggestion: string | undefined;
  const hasFaq = Array.isArray(faqSchema) && faqSchema.length > 0;
  const hasDefinitions = Array.isArray(definitions) && definitions.length > 0;
  const hasHowTo = Array.isArray(howToSteps) && howToSteps.length > 0;

  if (hasFaq) sdScore += 3;
  else sdSuggestion = 'Legg til FAQ-seksjon for FAQPage schema.';

  if (hasDefinitions) sdScore += 2;
  if (hasHowTo) sdScore += 2;
  else if (!hasFaq) sdSuggestion = (sdSuggestion ? sdSuggestion + ' ' : '') + 'Legg til trinnvise instruksjoner eller definisjoner.';

  details.push({ name: 'Strukturerte data', score: Math.min(sdScore, 7), maxScore: 7, status: sdScore >= 5 ? 'good' : sdScore >= 3 ? 'warning' : 'bad', suggestion: sdSuggestion });

  // 9. Topical Depth (22 points)
  let tdScore = 0;
  let tdSuggestion: string | undefined;
  if (wordCount >= 1800) tdScore += 8;
  else if (wordCount >= 1000) tdScore += 6;
  else if (wordCount >= 500) { tdScore += 4; tdSuggestion = `Artikkelen er ${wordCount} ord — kort format er OK, men sørg for tematisk dybde.`; }
  else { tdScore += 2; tdSuggestion = `Artikkelen er bare ${wordCount} ord. Mål for 500+ for bedre rangering.`; }

  if (h2s.length >= 5) tdScore += 5;
  else if (h2s.length >= 3) tdScore += 3;

  const hasList = content.includes('<ul') || content.includes('<ol');
  const hasTable = content.includes('<table');
  const hasBlockquote = content.includes('<blockquote');
  if (hasList) tdScore += 2;
  if (hasTable) tdScore += 2;
  if (hasBlockquote) tdScore += 1;

  const uniqueTopicWords = new Set(contentLower.split(/\s+/).filter(w => w.length > 6));
  if (uniqueTopicWords.size >= 100) tdScore += 2;
  else if (uniqueTopicWords.size >= 50) tdScore += 1;

  if (shortAnswer) tdScore += 1;

  details.push({ name: 'Tematisk dybde', score: Math.min(tdScore, 22), maxScore: 22, status: tdScore >= 17 ? 'good' : tdScore >= 10 ? 'warning' : 'bad', suggestion: tdSuggestion });

  // 10. E-E-A-T signals (7 points)
  let eeatScore = 0;
  let eeatSuggestion: string | undefined;
  const hasCitations = Array.isArray(citations) && citations.length > 0;
  if (hasCitations) eeatScore += 3;
  else { eeatScore += 0; eeatSuggestion = 'Legg til kildehenvisninger for troverdighet.'; }

  if (externalLinks.some(l => l.href.includes('.no') || l.href.includes('pubmed') || l.href.includes('efsa') || l.href.includes('who.int'))) eeatScore += 2;

  if (content.includes('data-widget="callout"') || content.includes('class="callout"')) eeatScore += 1;

  if (metaDescription && metaDescription.length >= 100) eeatScore += 1;

  details.push({ name: 'E-E-A-T', score: Math.min(eeatScore, 7), maxScore: 7, status: eeatScore >= 5 ? 'good' : eeatScore >= 3 ? 'warning' : 'bad', suggestion: eeatSuggestion });

  const totalScore = details.reduce((sum, d) => sum + d.score, 0);
  return { score: Math.min(totalScore, 100), details };
}

// Norwegian LIX readability score
export function calculateLIXScore(content: string): { score: number; grade: string; suggestion?: string } {
  const plainText = stripHtml(content);
  const sentences = plainText.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const words = plainText.split(/\s+/).filter(w => w.length > 0);
  const longWords = words.filter(w => w.replace(/[^a-zA-ZæøåÆØÅ]/g, '').length > 6);

  if (words.length === 0 || sentences.length === 0) {
    return { score: 0, grade: 'Utilstrekkelig tekst' };
  }

  const lix = (words.length / sentences.length) + ((longWords.length * 100) / words.length);
  const rounded = Math.round(lix);

  let grade: string;
  let suggestion: string | undefined;
  if (rounded <= 24) { grade = 'Svært lettlest (barnetekst)'; suggestion = 'Teksten er svært enkel. Vurder mer faglig dybde.'; }
  else if (rounded <= 34) { grade = 'Lettlest (blogg, ideal)'; }
  else if (rounded <= 44) { grade = 'Middels (aviser, magasiner)'; }
  else if (rounded <= 54) { grade = 'Vanskelig (fagtekst)'; suggestion = 'Teksten kan være vanskelig for mange lesere. Kor ned setningene og bruk enklere ord.'; }
  else { grade = 'Svært vanskelig (akademisk)'; suggestion = 'LIX er for høy for blogginnhold. Bruk kortere setninger og færre lange ord.'; }

  return { score: rounded, grade, suggestion };
}

// LLM/GEO Optimization Score
export function calculateLLMScore(
  content: string,
  shortAnswer?: string | null,
  definitions?: unknown,
  citations?: unknown,
  faqSchema?: unknown,
): ScoringResult {
  const details: ScoreDetail[] = [];
  const plainText = stripHtml(content);
  const wordCount = countWords(plainText);

  // 1. Short Answer / Direct Answer (25 points)
  let saScore = 0;
  let saSuggestion: string | undefined;
  if (shortAnswer) {
    const saWordCount = countWords(shortAnswer);
    if (saWordCount >= 30 && saWordCount <= 80) saScore += 15;
    else if (saWordCount > 0) { saScore += 8; saSuggestion = `Kort svar er ${saWordCount} ord. Mål for 30-80 ord.`; }

    if (shortAnswer.match(/\d/)) saScore += 5;
    saScore += 5;
  } else {
    saSuggestion = 'Legg til et kort, direkte svar (30-80 ord) i starten av artikkelen. Dette øker sjansen for at AI-søkemotorer siterer innholdet ditt.';
  }
  details.push({ name: 'Kort svar (Short Answer)', score: Math.min(saScore, 25), maxScore: 25, status: saScore >= 20 ? 'good' : saScore >= 10 ? 'warning' : 'bad', suggestion: saSuggestion });

  // 2. Fact Density (20 points)
  let fdScore = 0;
  let fdSuggestion: string | undefined;
  const numberMatches = plainText.match(/\d+([,.]\d+)?(%|mg|µg|mcg|g|ml|dager|uker|måneder|timer|kr|NOK)?/g) || [];
  const factDensity = wordCount > 0 ? (numberMatches.length / wordCount) * 100 : 0;

  if (factDensity >= 1.5) fdScore += 12;
  else if (factDensity >= 0.8) fdScore += 8;
  else if (factDensity >= 0.3) { fdScore += 4; fdSuggestion = 'Legg til flere konkrete tall, mengder og prosentandeler for høyere AI-synlighet.'; }
  else { fdScore += 1; fdSuggestion = 'Svært lav faktatetthet. AI-søkemotorer foretrekker innhold med konkrete data og tall.'; }

  const hasBoldFacts = (content.match(/<strong>/gi) || []).length;
  if (hasBoldFacts >= 3) fdScore += 4;
  else if (hasBoldFacts >= 1) fdScore += 2;

  const hasLists = (content.match(/<li>/gi) || []).length;
  if (hasLists >= 5) fdScore += 4;
  else if (hasLists >= 2) fdScore += 2;

  details.push({ name: 'Faktatetthet', score: Math.min(fdScore, 20), maxScore: 20, status: fdScore >= 15 ? 'good' : fdScore >= 8 ? 'warning' : 'bad', suggestion: fdSuggestion });

  // 3. Definitions (15 points)
  let defScore = 0;
  let defSuggestion: string | undefined;
  const defs = Array.isArray(definitions) ? definitions : [];
  if (defs.length >= 3) defScore += 10;
  else if (defs.length >= 1) { defScore += 5; defSuggestion = `Bare ${defs.length} definisjoner. Legg til 3+ for bedre AI-synlighet.`; }
  else defSuggestion = 'Legg til definisjoner av nøkkelbegreper (f.eks. «Hva er betakaroten?»). AI-søkemotorer elsker klare definisjoner.';

  const hasDefinitionPatterns = plainText.match(/(er et|er en|defineres som|betyr at|kalles|refererer til)/gi) || [];
  if (hasDefinitionPatterns.length >= 3) defScore += 5;
  else if (hasDefinitionPatterns.length >= 1) defScore += 2;

  details.push({ name: 'Definisjoner', score: Math.min(defScore, 15), maxScore: 15, status: defScore >= 12 ? 'good' : defScore >= 6 ? 'warning' : 'bad', suggestion: defSuggestion });

  // 4. Citations / Sources (15 points)
  let citScore = 0;
  let citSuggestion: string | undefined;
  const cits = Array.isArray(citations) ? citations : [];
  if (cits.length >= 5) citScore += 10;
  else if (cits.length >= 2) { citScore += 6; citSuggestion = `${cits.length} kildehenvisninger. Mål for 5+ for optimal troverdighet.`; }
  else if (cits.length >= 1) { citScore += 3; citSuggestion = 'Legg til flere kildehenvisninger for troverdighet.'; }
  else citSuggestion = 'Ingen kildehenvisninger. Legg til referanser til studier, myndigheter eller eksperter.';

  const hasStudyMentions = plainText.match(/(studie|forskning|undersøkelse|ifølge|viser at|publisert i|journal|PubMed)/gi) || [];
  if (hasStudyMentions.length >= 2) citScore += 5;
  else if (hasStudyMentions.length >= 1) citScore += 2;

  details.push({ name: 'Kildehenvisninger', score: Math.min(citScore, 15), maxScore: 15, status: citScore >= 12 ? 'good' : citScore >= 6 ? 'warning' : 'bad', suggestion: citSuggestion });

  // 5. Modular Structure (10 points)
  let msScore = 0;
  let msSuggestion: string | undefined;
  const headings = extractHeadings(content);
  const h2s = headings.filter(h => h.level === 2);

  if (h2s.length >= 5) msScore += 4;
  else if (h2s.length >= 3) msScore += 2;
  else msSuggestion = 'Bruk flere H2-overskrifter for modulær struktur. AI kan lettere trekke ut spesifikke seksjoner.';

  const hasToc = content.includes('data-widget="toc"') || content.includes('table-of-contents');
  if (hasToc) msScore += 2;

  const questionH2s = h2s.filter(h => h.text.includes('?'));
  if (questionH2s.length >= 2) msScore += 2;
  else if (questionH2s.length >= 1) msScore += 1;

  const avgSectionLength = wordCount / Math.max(h2s.length, 1);
  if (avgSectionLength >= 100 && avgSectionLength <= 400) msScore += 2;
  else if (avgSectionLength > 400) msSuggestion = (msSuggestion ? msSuggestion + ' ' : '') + 'Seksjonene er for lange. Del dem opp for bedre AI-lesbarhet.';

  details.push({ name: 'Modulær struktur', score: Math.min(msScore, 10), maxScore: 10, status: msScore >= 8 ? 'good' : msScore >= 4 ? 'warning' : 'bad', suggestion: msSuggestion });

  // 6. FAQ Section (10 points)
  let faqScore = 0;
  let faqSuggestion: string | undefined;
  const faqs = Array.isArray(faqSchema) ? faqSchema : [];
  if (faqs.length >= 5) faqScore += 7;
  else if (faqs.length >= 3) faqScore += 5;
  else if (faqs.length >= 1) { faqScore += 2; faqSuggestion = `Bare ${faqs.length} FAQ-spørsmål. Mål for 3-5 for FAQPage-schema.`; }
  else faqSuggestion = 'Legg til en FAQ-seksjon med 3-5 vanlige spørsmål. Dette gir FAQPage structured data og øker AI-synlighet.';

  if (faqs.length > 0 && faqs.every((f: any) => f.answer && f.answer.length >= 40)) faqScore += 3;
  else if (faqs.length > 0) faqScore += 1;

  details.push({ name: 'FAQ-seksjon', score: Math.min(faqScore, 10), maxScore: 10, status: faqScore >= 8 ? 'good' : faqScore >= 4 ? 'warning' : 'bad', suggestion: faqSuggestion });

  // 7. Tables & Structured Data Elements (10 points — increased for GEO)
  let tblScore = 0;
  let tblSuggestion: string | undefined;
  const tableCount = (content.match(/<table/gi) || []).length;
  if (tableCount >= 2) tblScore += 4;
  else if (tableCount >= 1) tblScore += 2;
  else tblSuggestion = 'Legg til en sammenligningstabell med proprietære data. AI-søkemotorer trekker ut tabelldata effektivt.';

  const hasProprietaryData = content.includes('data-source="royal-tan"') || content.includes('data-widget="stats"') || content.includes('data-widget="pros-cons"');
  if (hasProprietaryData) tblScore += 2;

  const hasAccordion = content.includes('data-widget="accordion"');
  if (hasAccordion) tblScore += 1;

  const hasCallout = content.includes('data-widget="callout"');
  if (hasCallout) tblScore += 1;

  const hasChecklist = content.includes('data-widget="checklist"');
  if (hasChecklist) tblScore += 1;

  const hasCalculator = content.includes('data-widget="calculator"') || content.includes('data-widget="comparison"');
  if (hasCalculator) tblScore += 1;

  details.push({ name: 'Tabeller og widgets', score: Math.min(tblScore, 10), maxScore: 10, status: tblScore >= 7 ? 'good' : tblScore >= 3 ? 'warning' : 'bad', suggestion: tblSuggestion });

  // 8. Expert Authority Signals (5 points — new GEO criterion)
  let expertScore = 0;
  let expertSuggestion: string | undefined;
  const expertPatterns = plainText.match(/(ekspert|lege|ernæringsfysiolog|dermatolog|dr\.|professor|spesialist|forsker|klinisk|vitenskapelig)/gi) || [];
  if (expertPatterns.length >= 3) expertScore += 3;
  else if (expertPatterns.length >= 1) expertScore += 1;
  else expertSuggestion = 'Referer til eksperter eller fagpersoner for økt E-E-A-T og AI-troverdighet.';

  const hasSchema = content.includes('itemtype="https://schema.org') || content.includes('data-schema=');
  if (hasSchema) expertScore += 1;

  const hasAuthorInfo = content.includes('data-widget="author"') || content.includes('class="author-bio"') || plainText.match(/(skrevet av|forfatter|medisinsk gjennomgått)/gi);
  if (hasAuthorInfo) expertScore += 1;

  details.push({ name: 'Ekspertautoritet', score: Math.min(expertScore, 5), maxScore: 5, status: expertScore >= 4 ? 'good' : expertScore >= 2 ? 'warning' : 'bad', suggestion: expertSuggestion });

  const totalScore = details.reduce((sum, d) => sum + d.score, 0);
  return { score: Math.min(totalScore, 100), details };
}

export function calculateConversionScore(content: string): { score: number; details: ScoreDetail[] } {
  const details: ScoreDetail[] = [];
  const plainText = stripHtml(content);
  const plainLower = plainText.toLowerCase();

  let comparisonScore = 0;
  const hasTable = content.includes('<table');
  const hasComparisonWords = plainLower.match(/(sammenlign|versus|vs\.?|alternativ|konkurrent|forskjell)/gi) || [];
  if (hasTable && hasComparisonWords.length >= 1) comparisonScore = 15;
  else if (hasTable) comparisonScore = 10;
  else if (hasComparisonWords.length >= 2) comparisonScore = 5;
  details.push({ name: 'Sammenligningstabell', score: comparisonScore, maxScore: 15, status: comparisonScore >= 12 ? 'good' : comparisonScore >= 5 ? 'warning' : 'bad', suggestion: comparisonScore < 10 ? 'Legg til en sammenligningstabell for bedre konvertering.' : undefined });

  let pricingScore = 0;
  const pricingMatches = plainLower.match(/(179|299|rabatt|tilbud|pris|kr\s*\d|,-|velkomst|første måned)/gi) || [];
  if (pricingMatches.length >= 3) pricingScore = 10;
  else if (pricingMatches.length >= 1) pricingScore = 5;
  details.push({ name: 'Pris/rabatt-nevnelser', score: pricingScore, maxScore: 10, status: pricingScore >= 8 ? 'good' : pricingScore >= 5 ? 'warning' : 'bad', suggestion: pricingScore < 5 ? 'Nevn pris og rabatt for å drive handling.' : undefined });

  let socialProofScore = 0;
  const socialProofMatches = plainLower.match(/(50\s*000|tusenvis|fornøyde|kunder|anmeldelse|stjerne|anbefal|erfaring|resultat)/gi) || [];
  if (socialProofMatches.length >= 3) socialProofScore = 15;
  else if (socialProofMatches.length >= 1) socialProofScore = 8;
  details.push({ name: 'Sosialt bevis', score: socialProofScore, maxScore: 15, status: socialProofScore >= 12 ? 'good' : socialProofScore >= 5 ? 'warning' : 'bad', suggestion: socialProofScore < 8 ? 'Legg til kundeanmeldelser, tall eller suksesshistorier.' : undefined });

  let ctaScore = 0;
  const ctaMatches = content.match(/(data-widget="cta"|class="cta"|bestill|prøv nå|start i dag|kjøp|abonner)/gi) || [];
  if (ctaMatches.length >= 4) ctaScore = 10;
  else if (ctaMatches.length >= 2) ctaScore = 7;
  else if (ctaMatches.length >= 1) ctaScore = 3;
  details.push({ name: 'CTA-er (2+)', score: ctaScore, maxScore: 10, status: ctaScore >= 8 ? 'good' : ctaScore >= 3 ? 'warning' : 'bad', suggestion: ctaScore < 7 ? 'Legg til flere oppfordringer til handling (CTAs).' : undefined });

  let faqScore = 0;
  const hasFaqSection = content.includes('data-widget="accordion"') || content.includes('data-widget="faq"') || (plainLower.match(/\?\s*<\/h/gi) || []).length >= 2;
  if (hasFaqSection) faqScore = 10;
  details.push({ name: 'FAQ-seksjon', score: faqScore, maxScore: 10, status: faqScore >= 8 ? 'good' : 'bad', suggestion: faqScore < 5 ? 'Legg til FAQ for FAQPage-schema og synlighet.' : undefined });

  let urgencyScore = 0;
  const urgencyMatches = plainLower.match(/(begrenset|nå|i dag|siste sjanse|gjelder nye|tidsbegrenset|sesong|sommer|vinter|forbered)/gi) || [];
  if (urgencyMatches.length >= 2) urgencyScore = 10;
  else if (urgencyMatches.length >= 1) urgencyScore = 5;
  details.push({ name: 'Urgency-elementer', score: urgencyScore, maxScore: 10, status: urgencyScore >= 8 ? 'good' : urgencyScore >= 5 ? 'warning' : 'bad', suggestion: urgencyScore < 5 ? 'Legg til tidspress eller sesong-relevans.' : undefined });

  let benefitScore = 0;
  const benefitPatterns = plainLower.match(/(fordel|virkning|effekt|resultat|bedre|naturlig|inneholder|virkestoff|ingredient|betakaroten|vitamin|sink|kolagen)/gi) || [];
  if (benefitPatterns.length >= 5) benefitScore = 15;
  else if (benefitPatterns.length >= 3) benefitScore = 10;
  else if (benefitPatterns.length >= 1) benefitScore = 5;
  details.push({ name: 'Fordelsliste', score: benefitScore, maxScore: 15, status: benefitScore >= 12 ? 'good' : benefitScore >= 5 ? 'warning' : 'bad', suggestion: benefitScore < 10 ? 'List konkrete fordeler og virkestoffer.' : undefined });

  let trustScore = 0;
  const trustMatches = plainLower.match(/(garanti|returrett|trygg|sikker|fri frakt|angrefrist|fornøyd|kvalitet|godkjent|testet)/gi) || [];
  if (trustMatches.length >= 3) trustScore = 15;
  else if (trustMatches.length >= 1) trustScore = 8;
  details.push({ name: 'Tillitssignaler', score: trustScore, maxScore: 15, status: trustScore >= 12 ? 'good' : trustScore >= 5 ? 'warning' : 'bad', suggestion: trustScore < 8 ? 'Nevn garanti, returrett eller kvalitetssikring.' : undefined });

  const totalScore = details.reduce((sum, d) => sum + d.score, 0);
  return { score: Math.min(totalScore, 100), details };
}

function detectArticleType(content: string): 'value' | 'conversion' | 'mixed' {
  const plainLower = stripHtml(content).toLowerCase();
  const productMentions = (plainLower.match(/(royal tan|betakaroten\.plus|bestill|kjøp|abonner|179|299|rabatt|tilbud)/gi) || []).length;
  const wordCount = countWords(stripHtml(content));
  const density = wordCount > 0 ? (productMentions / wordCount) * 100 : 0;

  if (density >= 0.8) return 'conversion';
  if (density <= 0.2) return 'value';
  return 'mixed';
}

export function scoreArticle(article: {
  content: string;
  title: string;
  metaTitle?: string | null;
  metaDescription?: string | null;
  keywords?: string | null;
  featuredImageUrl?: string | null;
  featuredImageAlt?: string | null;
  faqSchema?: unknown;
  shortAnswer?: string | null;
  definitions?: unknown;
  howToSteps?: unknown;
  citations?: unknown;
  articleTemplate?: string | null;
}) {
  const seo = calculateSEOScore(
    article.content, article.title, article.metaTitle, article.metaDescription,
    article.keywords, article.featuredImageUrl, article.featuredImageAlt,
    article.faqSchema, article.shortAnswer, article.definitions, article.howToSteps, article.citations,
  );

  const lix = calculateLIXScore(article.content);

  const llm = calculateLLMScore(
    article.content, article.shortAnswer, article.definitions, article.citations, article.faqSchema,
  );

  const articleType = detectArticleType(article.content);
  const template = article.articleTemplate || null;

  const isCommercial = template === 'conversion_landing' || template === 'commercial_comparison' || template === 'problem_solution' || articleType === 'conversion';

  const result: Record<string, any> = {
    seoScore: seo.score,
    seoDetails: seo.details,
    readabilityScore: lix.score,
    readabilityGrade: lix.grade,
    readabilitySuggestion: lix.suggestion,
    llmScore: llm.score,
    llmDetails: llm.details,
    articleType,
  };

  if (isCommercial) {
    const conversion = calculateConversionScore(article.content);
    result.conversionScore = conversion.score;
    result.conversionDetails = conversion.details;
  }

  return result;
}
