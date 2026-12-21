// AI assistants and AI search engines, as GA4 names where a visit came from: the site (chatgpt.com, doubao.com) or a
// utm_source the assistant adds to its links (openai, perplexity). A term matches only as a whole name, so `you.com`
// does not match gh-bs.alayou.com, which production tagged You.com before 2026-12-18. Brave Search and Kagi are left
// out: most of their visits are ordinary search results (AI traffic in AI Search, decided 2026-12-18).
const AI_PROVIDER_TERMS: readonly (readonly [
  name: string,
  terms: readonly string[],
])[] = [
  ['ChatGPT', ['chatgpt', 'openai']],
  ['Perplexity', ['perplexity']],
  ['Claude', ['claude', 'anthropic']],
  ['Gemini', ['gemini', 'bard\\.google']],
  ['Microsoft Copilot', ['copilot', 'bing\\.com/chat']],
  ['DeepSeek', ['deepseek']],
  ['Doubao', ['doubao']],
  ['Qwen', ['qwen', 'qianwen', 'tongyi']],
  ['Kimi', ['kimi', 'moonshot']],
  ['Yuanbao', ['yuanbao']],
  ['ERNIE', ['yiyan']],
  ['Metaso', ['metaso']],
  ['Zhipu Qingyan', ['chatglm']],
  ['Grok', ['grok', 'x\\.ai']],
  ['Mistral', ['mistral']],
  ['Poe', ['poe\\.com']],
  ['You.com', ['you\\.com']],
  ['Phind', ['phind']],
];

// A term stands alone when nothing of a host name (a letter, a digit or a hyphen) touches it on either side; a dot, a
// slash or a space may.
const aiProviders: readonly (readonly [string, RegExp])[] =
  AI_PROVIDER_TERMS.map(
    ([name, terms]) =>
      [
        name,
        new RegExp(`(?<![a-z0-9-])(?:${terms.join('|')})(?![a-z0-9-])`, 'i'),
      ] as const,
  );

/** The AI a source and medium name (`chatgpt.com ai-assistant`), or null. */
function aiProviderOf(text: string): string | null {
  return aiProviders.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

/**
 * The AI a GA4 session came from: a known one by its source or medium, or, for a source GA4 itself files under the AI
 * Assistant channel (medium `ai-assistant`), that source as GA4 names it.
 */
function providerOf(source: string, medium: string): string | null {
  return (
    aiProviderOf(`${source} ${medium}`) ??
    (medium === 'ai-assistant' && source ? source : null)
  );
}

// GA4's filters use RE2, which has no lookbehind: this keeps every row whose source or medium mentions a term, and
// `providerOf` decides which of them are an AI's.
const MENTIONS = AI_PROVIDER_TERMS.flatMap(([, terms]) => terms).join('|');
const AI_ROWS_FILTER = {
  orGroup: {
    expressions: [
      {
        filter: {
          fieldName: 'sessionSource',
          stringFilter: {
            matchType: 'PARTIAL_REGEXP',
            value: MENTIONS,
            caseSensitive: false,
          },
        },
      },
      {
        filter: {
          fieldName: 'sessionMedium',
          stringFilter: {
            matchType: 'PARTIAL_REGEXP',
            value: `${MENTIONS}|ai-assistant`,
            caseSensitive: false,
          },
        },
      },
    ],
  },
};

export { AI_ROWS_FILTER, aiProviderOf, aiProviders, providerOf };
