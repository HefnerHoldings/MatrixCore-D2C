import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr',
  'ul', 'ol', 'li',
  'a', 'strong', 'em', 'u', 's', 'mark', 'code', 'pre',
  'blockquote', 'figure', 'figcaption',
  'img', 'video', 'source', 'iframe',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'div', 'span', 'section', 'article',
];

const ALLOWED_ATTR = [
  'href', 'target', 'rel', 'title', 'alt',
  'src', 'width', 'height', 'loading', 'decoding',
  'id',
  'controls', 'autoplay', 'muted', 'loop', 'poster',
  'type', 'frameborder', 'allowfullscreen', 'allow',
  'colspan', 'rowspan',
];

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ADD_TAGS: ['iframe'],
    ADD_ATTR: ['target', 'allowfullscreen', 'frameborder', 'allow'],
    FORBID_TAGS: ['script', 'style', 'form', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'class', 'style'],
  });
}
