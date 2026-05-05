const AI_REFERRER_DOMAINS = [
  'chatgpt.com', 'chat.openai.com', 'chat-gpt.org',
  'claude.ai', 'anthropic.com',
  'perplexity.ai',
  'gemini.google.com', 'bard.google.com',
  'copilot.microsoft.com', 'edgeservices.bing.com',
  'meta.ai',
  'you.com',
  'search.brave.com',
  'mistral.ai', 'chat.mistral.ai',
  'deepseek.com',
  'poe.com',
  'huggingface.co',
];

const ORGANIC_SEARCH_DOMAINS = [
  'google.com', 'google.no', 'google.se', 'google.dk', 'google.co.uk',
  'bing.com',
  'yahoo.com',
  'duckduckgo.com',
  'ecosia.org',
  'yandex.com', 'yandex.ru',
  'baidu.com',
  'search.yahoo.com',
];

const SOCIAL_DOMAINS = [
  'facebook.com', 'fb.com', 'm.facebook.com', 'l.facebook.com', 'lm.facebook.com',
  'instagram.com', 'l.instagram.com',
  'twitter.com', 'x.com', 't.co',
  'linkedin.com', 'lnkd.in',
  'tiktok.com',
  'pinterest.com',
  'snapchat.com',
  'reddit.com',
  'youtube.com', 'youtu.be',
  'threads.net',
];

export type TrafficType = 'ai_search' | 'organic' | 'social' | 'paid' | 'direct' | 'referral';

export interface TrafficClassification {
  type: TrafficType;
  platform?: string;
}

export function extractDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname.replace(/^www\./, '');
  } catch {
    return url.toLowerCase().replace(/^www\./, '');
  }
}

function matchesDomainList(domain: string, list: string[]): boolean {
  return list.some(d => domain === d || domain.endsWith('.' + d));
}

export function identifyAIPlatform(domain: string): string | undefined {
  if (domain.includes('chatgpt') || domain.includes('openai')) return 'ChatGPT';
  if (domain.includes('perplexity')) return 'Perplexity';
  if (domain.includes('claude') || domain.includes('anthropic')) return 'Claude';
  if (domain.includes('gemini') || domain.includes('bard')) return 'Gemini';
  if (domain.includes('copilot') || domain.includes('edgeservices')) return 'Copilot';
  if (domain.includes('meta.ai')) return 'Meta AI';
  if (domain.includes('you.com')) return 'You.com';
  if (domain.includes('brave')) return 'Brave Search';
  if (domain.includes('mistral')) return 'Mistral';
  if (domain.includes('deepseek')) return 'DeepSeek';
  if (domain.includes('poe.com')) return 'Poe';
  if (domain.includes('huggingface')) return 'HuggingFace';
  return undefined;
}

export function classifyTraffic(
  referrer: string | null | undefined,
  utmSource?: string | null,
  utmMedium?: string | null,
): TrafficClassification {
  if (utmMedium === 'cpc' || utmMedium === 'ppc' || utmMedium === 'paid' || utmSource === 'google_ads' || utmSource === 'facebook_ads') {
    return { type: 'paid' };
  }

  if (!referrer || referrer.trim() === '') {
    return { type: 'direct' };
  }

  const domain = extractDomain(referrer);

  if (matchesDomainList(domain, AI_REFERRER_DOMAINS)) {
    return { type: 'ai_search', platform: identifyAIPlatform(domain) };
  }

  if (matchesDomainList(domain, ORGANIC_SEARCH_DOMAINS)) {
    return { type: 'organic' };
  }

  if (matchesDomainList(domain, SOCIAL_DOMAINS)) {
    return { type: 'social' };
  }

  return { type: 'referral' };
}

export const AI_REFERRER_REGEX = /^(?:chatgpt\.com|chat\.openai\.com|chat-gpt\.org|claude\.ai|anthropic\.com|perplexity\.ai|gemini\.google\.com|bard\.google\.com|copilot\.microsoft\.com|edgeservices\.bing\.com|meta\.ai|you\.com|search\.brave\.com|mistral\.ai|chat\.mistral\.ai|deepseek\.com|poe\.com|huggingface\.co)$/;
