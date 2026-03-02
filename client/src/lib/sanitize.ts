import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr',
  'ul', 'ol', 'li',
  'a', 'strong', 'em', 'u', 's', 'mark', 'code', 'pre', 'sup', 'sub',
  'blockquote', 'figure', 'figcaption',
  'img', 'video', 'source', 'iframe',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'colgroup', 'col',
  'div', 'span', 'section', 'article',
  'details', 'summary',
];

const ALLOWED_ATTR = [
  'href', 'target', 'rel', 'title', 'alt',
  'src', 'width', 'height', 'loading', 'decoding',
  'id', 'class', 'style',
  'controls', 'autoplay', 'muted', 'loop', 'poster',
  'type', 'frameborder', 'allowfullscreen', 'allow',
  'colspan', 'rowspan',
  'data-type', 'data-columns', 'data-embed-src', 'data-provider',
];

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: true,
    ADD_TAGS: ['iframe'],
    ADD_ATTR: ['target', 'allowfullscreen', 'frameborder', 'allow'],
    FORBID_TAGS: ['script', 'form', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  });
}
