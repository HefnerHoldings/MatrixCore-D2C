export const ARTICLE_PROSE_CLASSES = `article-body prose prose-stone prose-lg max-w-none
  prose-headings:font-serif prose-headings:text-stone-900 prose-headings:scroll-mt-24 prose-headings:font-normal
  prose-h2:text-2xl prose-h2:mt-12 prose-h2:mb-4 prose-h2:pb-3 prose-h2:border-b prose-h2:border-stone-100
  prose-h3:text-xl prose-h3:mt-8 prose-h3:mb-3
  prose-p:text-stone-700 prose-p:leading-[1.8] prose-p:text-[16.5px]
  prose-a:text-[#B8965A] prose-a:no-underline hover:prose-a:underline prose-a:font-normal
  prose-strong:text-stone-900 prose-strong:font-semibold prose-em:text-stone-600
  prose-blockquote:border-[#B8965A] prose-blockquote:text-stone-600 prose-blockquote:not-italic prose-blockquote:font-serif prose-blockquote:text-xl prose-blockquote:pl-6
  prose-li:text-stone-700 prose-li:text-[16.5px]
  prose-img:w-full
  prose-hr:border-stone-200
  prose-ul:list-disc prose-ol:list-decimal`;

export const ARTICLE_CONTENT_CSS = `
  .article-body table { width: 100%; border-collapse: collapse; margin: 1.5rem 0; }
  .article-body th { background: #fafaf9; font-weight: 600; color: #1C1C1C; font-family: 'Playfair Display', serif; font-size: 0.875rem; padding: 0.75rem 1rem; text-align: left; border: 1px solid #e7e5e4; }
  .article-body td { padding: 0.75rem 1rem; font-size: 0.875rem; color: #44403c; border: 1px solid #e7e5e4; }
  .article-body .column-layout { display: grid; gap: 1.5rem; margin: 2rem 0; }
  .article-body .column-layout-2 { grid-template-columns: 1fr 1fr; }
  .article-body .column-layout-3 { grid-template-columns: 1fr 1fr 1fr; }
  @media (max-width: 768px) {
    .article-body .column-layout-2,
    .article-body .column-layout-3 { grid-template-columns: 1fr; }
  }
  .article-body .embed-wrapper { margin: 1.5rem 0; }
  .article-body .aspect-video { position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden; }
  .article-body .aspect-video iframe { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
`;
