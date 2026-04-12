export {
  WRITING_STYLES,
  IMAGE_STYLES,
  getWritingStyle,
  getImageInstructions,
  getAiMemoryContext,
  getStyleGuide,
} from './client';

export type {
  WritingStyleId,
  ArticleGenerationRequest,
  TokenUsage,
  GeneratedArticle,
  GeneratedArticleWithUsage,
  ArticleCTA,
  TopicProposal,
  ArticleOutline,
  FullArticleGeneration,
  ArticleCompleteResult,
  CopilotRequest,
  CopilotResponse,
  ArticleRefreshResult,
  PerformanceInsight,
  AdAngle,
  GenerateAdAnglesParams,
  AdCopyGenerationParams,
  GeneratedAdVariant,
  TargetingSuggestion,
  AdVariantPerformanceData,
  AdPerformanceAnalysis,
  AdBuilderFormState,
  AdBuilderChatResponse,
  QuickLaunchVariant,
  AdOptimizationReport,
  StudioAngle,
  GenerateStudioAnglesParams,
  StudioPlatformCopy,
  GenerateStudioCopyParams,
} from './client';

export {
  generateArticle,
  generateKeywordSuggestions,
  improveArticle,
  generateArticleCTA,
  generateTopicProposals,
  generateArticleOutline,
} from './article-generation';

export {
  generateFullArticleFromOutline,
  generateArticleComplete,
} from './article-complete';

export {
  copilotChat,
  reviseArticleSection,
  generateArticleRefresh,
  generatePerformanceInsights,
  enhanceWithInternalLinks,
  enhanceWithExternalLinks,
} from './article-tools';

export {
  generateAdAngles,
  generateAdCopy,
  generateTargetingSuggestions,
  chatWithAdBuilder,
  generateQuickLaunchVariants,
  analyzeAdPerformance,
  generateAdOptimization,
  generateStudioAngles,
  generateStudioCopy,
} from './ad-generation';
