import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';

/** Telegram's formatting tags, and the element that shows each. Everything else keeps only its text. */
const TAGS: Record<string, string> = {
  b: 'b',
  strong: 'strong',
  i: 'i',
  em: 'em',
  u: 'u',
  ins: 'u',
  s: 's',
  strike: 's',
  del: 's',
  code: 'code',
  pre: 'pre',
  blockquote: 'blockquote',
  p: 'p',
  br: 'br',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  'tg-spoiler': 'mark',
};
const DROPPED = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'object', 'title']);
const LINK_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tg:']);

function safeLink(href: string | null): string | undefined {
  try {
    const url = new URL(href ?? '');
    return LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function toReact(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const name = node.localName;
  if (DROPPED.has(name)) return null;
  const children = [...node.childNodes].map(toReact);
  const href = name === 'a' ? safeLink(node.getAttribute('href')) : undefined;
  if (href) {
    return (
      <a key={key} href={href} target="_blank" rel="noreferrer nofollow">
        {children}
      </a>
    );
  }
  // `hasOwn`, because a tag may have the name of something every object inherits.
  const Tag = (Object.hasOwn(TAGS, name) ? TAGS[name] : Fragment) as 'span';
  return name === 'br' ? <br key={key} /> : <Tag key={key}>{children}</Tag>;
}

/**
 * Shows translated HTML. The translator passes unknown tags through, so nothing here goes to innerHTML: the
 * text is parsed in an inert document, and only known tags and link targets are built again.
 */
export function RichText({ html }: { html: string }) {
  const content = useMemo(
    () => [...new DOMParser().parseFromString(html, 'text/html').body.childNodes].map(toReact),
    [html],
  );
  return <>{content}</>;
}
