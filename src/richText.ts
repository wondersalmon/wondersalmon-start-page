import { h, type VNodeChild } from 'vue';

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

/** Жирный, курсив и ссылки. Остальное остаётся текстом, HTML не вставляется. */
function renderInline(text: string): VNodeChild[] {
  const nodes: VNodeChild[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, bold, italic, label, address] = match;
    if (match.index > end) nodes.push(text.slice(end, match.index));
    if (bold) nodes.push(h('strong', renderInline(bold)));
    else if (italic) nodes.push(h('em', renderInline(italic)));
    else nodes.push(h('a', { href: address, target: '_blank', rel: 'noopener noreferrer' }, label));
    end = match.index + whole.length;
  }
  if (end < text.length) nodes.push(text.slice(end));
  return nodes;
}

const LINES = [
  { type: 'heading', pattern: /^#{1,6}\s+(.*)$/ },
  { type: 'ul', pattern: /^[-*]\s+(.*)$/ },
  { type: 'ol', pattern: /^\d+[.)]\s+(.*)$/ },
  { type: 'quote', pattern: /^>\s?(.*)$/ },
] as const;

type LineType = (typeof LINES)[number]['type'] | 'paragraph';

function readLine(line: string): { type: LineType; text: string } {
  for (const { type, pattern } of LINES) {
    const match = pattern.exec(line);
    if (match) return { type, text: match[1] ?? '' };
  }
  return { type: 'paragraph', text: line };
}

const joinLines = (lines: readonly string[]): VNodeChild[] =>
  lines.flatMap((line, index) => (index > 0 ? [h('br'), renderInline(line)] : [renderInline(line)]));

function renderGroup(type: LineType, lines: readonly string[]): VNodeChild {
  switch (type) {
    case 'heading':
      return lines.map((line) => h('h3', renderInline(line)));
    case 'ul':
    case 'ol':
      return h(
        type,
        lines.map((line) => h('li', renderInline(line))),
      );
    case 'quote':
      return h('blockquote', joinLines(lines));
    case 'paragraph':
      return h('p', joinLines(lines));
  }
}

/** Рисует упрощённый Markdown: абзацы, подзаголовки, списки, цитаты. */
export function renderRichText(source: string): VNodeChild[] {
  const groups: Array<{ type: LineType; lines: string[] }> = [];
  let isAfterGap = true;
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      isAfterGap = true;
      continue;
    }
    const { type, text } = readLine(line);
    const last = groups.at(-1);
    if (last && !isAfterGap && last.type === type) last.lines.push(text);
    else groups.push({ type, lines: [text] });
    isAfterGap = false;
  }
  return groups.map(({ type, lines }) => renderGroup(type, lines));
}
