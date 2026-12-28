import type {MarkdownIt} from 'markdown-it';
import type {Node} from '@gravity-ui/markdown-editor/pm/model';
import type {Extension, Parser} from '@gravity-ui/markdown-editor/wysiwyg/core';
import type {EditorView} from '@gravity-ui/markdown-editor/pm/view';

export type SourceBlock = {line: number; end: number; element: HTMLElement};

const mappedTokens = new Set([
  'heading_open', 'paragraph_open', 'list_item_open', 'tr_open', 'fence', 'code_block',
]);

// Markdown-it maps are zero-based, with an exclusive end. In tight lists the
// paragraph is hidden in HTML, so use the list item as its rendered anchor.
export function previewSourceLines(md: MarkdownIt) {
  md.core.ruler.push('preview-source-lines', ({tokens}) => {
    for (const [index, token] of tokens.entries()) {
      if (!token.map || token.hidden || !mappedTokens.has(token.type)) continue;
      // The first paragraph describes the item itself, without its nested
      // list or the blank separator after the last item.
      const paragraph = token.type === 'list_item_open' ? tokens[index + 1] : undefined;
      const end = paragraph?.type === 'paragraph_open' ? paragraph.map?.[1] : undefined;
      token.attrSet('data-line', String(token.map[0]));
      token.attrSet('data-source-end', String(end ?? token.map[1]));
      // Gravity's split-view sync reads .line[data-line] in the preview.
      token.attrJoin('class', 'line');
    }
  });
}

const lineMap = Symbol('viewport-lines');

// Only annotate a private parse for navigation. Live node attributes can be
// stale after edits, and adding line numbers to them would affect undo/diffs.
export const ViewportSourceLines: Extension = (builder) => {
  builder.configureMd((md) => {
    md.core.ruler.push('viewport-source-lines', ({tokens, env}) => {
      const ends = env?.[lineMap] as Map<number, number> | undefined;
      if (!ends) return;
      for (const token of tokens) {
        if (!token.map || !mappedTokens.has(token.type)) continue;
        const [start, end] = token.map;
        token.attrSet('data-line', String(start));
        ends.set(start, end);
      }
    });
    return md;
  });
};

export function visualBlocks(view: EditorView, parser: Parser, markup: string): SourceBlock[] {
  const ends = new Map<number, number>();
  let parsed: Node;
  try {
    parsed = parser.parse(markup, {[lineMap]: ends});
  } catch {
    // Incomplete markup must never prevent a mode change.
    return [];
  }
  const blocks: SourceBlock[] = [];
  // Pair blocks by type and occurrence, not by their text alone. Positions
  // can differ after serialization (in particular for empty paragraphs).
  const queues = new Map<string, number[]>();
  function key(node: Node) {
    return node.type.name + ':' + node.textContent;
  }
  parsed.descendants((node) => {
    const line = node.attrs['data-line'];
    if (line == null || !ends.has(Number(line))) return;
    const id = key(node);
    const queue = queues.get(id) ?? [];
    queue.push(Number(line));
    queues.set(id, queue);
  });
  view.state.doc.descendants((node, pos) => {
    if (!node.isBlock || !('data-line' in node.attrs)) return;
    const line = queues.get(key(node))?.shift();
    if (line === undefined) return;
    const element = view.nodeDOM(pos);
    if (element instanceof HTMLElement) blocks.push({line, end: ends.get(line)!, element});
  });
  return blocks;
}

export function previewBlocks(root: HTMLElement): SourceBlock[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-line][data-source-end]'), (element) => ({
    element,
    line: Number(element.dataset.line),
    end: Number(element.dataset.sourceEnd),
  })).filter(({line, end}) => Number.isInteger(line) && line >= 0 && end > line);
}
