import React from 'react';
import type {EditorView as CodeMirror} from '@codemirror/view';
import type {MarkdownEditorInstance} from '@gravity-ui/markdown-editor';
import type {EditorView} from '@gravity-ui/markdown-editor/pm/view';
import type {Parser} from '@gravity-ui/markdown-editor/wysiwyg/core';
import {revealYfmElement} from '@gravity-ui/markdown-viewer';
import {headingScrollContainer, revealHeading} from './outlineModel';
import {previewBlocks, visualBlocks, type SourceBlock} from './sourceLines';

type Mode = 'wysiwyg' | 'markup' | 'split' | 'preview' | 'reading';
type Bundle = MarkdownEditorInstance & {
  cm: CodeMirror;
  _wysiwygView?: EditorView;
  wysiwygEditor: {parser: Parser};
  splitModeEnabled: boolean;
};

export function viewportMode(editor: MarkdownEditorInstance, reading: boolean): Mode {
  if (reading) return 'reading';
  if (editor.previewVisible) return 'preview';
  if (editor.currentMode === 'wysiwyg') return 'wysiwyg';
  return (editor as Bundle).splitModeEnabled ? 'split' : 'markup';
}

type Anchor = {
  ratio: number;
  // Fractional zero-based line number for wrapped lines and tall blocks.
  line?: number;
  gap?: number;
};

type Surface = {
  scroller: HTMLElement;
  content: HTMLElement;
  top: () => number;
  cm?: CodeMirror;
  blocks?: () => SourceBlock[];
  visual?: boolean;
};

function surface(pane: HTMLElement, editor: Bundle, mode: Mode, source: string): Surface | null {
  const visual = mode === 'wysiwyg';
  const cm = mode === 'markup' ? editor.cm : undefined;
  const view = visual ? editor._wysiwygView : undefined;
  const content = visual ? view?.dom : cm ? cm.contentDOM : pane.querySelector<HTMLElement>(
    mode === 'reading' ? '.reader__body .preview'
      : mode === 'split' ? '.g-md-markup-preview__outer .preview'
      : '.g-md-editor-component__preview-wrapper .preview',
  );
  if (!content || !pane.contains(content)) return null;
  const root = content.closest<HTMLElement>('.main__editor');
  if (!root) return null;
  const scroller = headingScrollContainer(content, root);
  const toolbar = mode === 'split' ? null : root.querySelector<HTMLElement>('[data-layout="sticky-toolbar"]');
  const top = () => Math.max(scroller.getBoundingClientRect().top, toolbar?.getBoundingClientRect().bottom ?? 0);
  return {
    scroller, content, top, cm, visual,
    blocks: view ? () => visualBlocks(view, editor.wysiwygEditor.parser, source) : () => previewBlocks(content),
  };
}

const clamp = (n: number, max: number) => Math.min(Math.max(0, n), Math.max(0, max));

// WebKit reports nonzero rectangles even for content clipped by a closed
// <details>. The title is still visible, but its body cannot be an anchor.
function inClosedCut(element: HTMLElement) {
  return element.closest('details:not([open]) > .yfm-cut-content');
}

function blockHeight(element: HTMLElement, rect: DOMRect) {
  const nested = element.tagName === 'LI' && element.querySelector(':scope > :is(ul, ol)');
  if (!nested) return rect.height;
  const height = nested.getBoundingClientRect().top - rect.top;
  return height > 0 ? height : rect.height;
}

function capture({scroller, top, cm, blocks}: Surface): Anchor {
  const max = scroller.scrollHeight - scroller.clientHeight;
  if (max <= 0 || scroller.scrollTop <= 1) return {ratio: 0};
  if (scroller.scrollTop >= max - 1) return {ratio: 1};
  const ratio = scroller.scrollTop / max;
  const y = top();
  if (cm) {
    // CodeMirror only mounts visible lines. Use its height model for both directions.
    const {doc} = cm.state;
    let block = cm.lineBlockAtHeight(y - cm.documentTop + 0.5);
    let at = doc.lineAt(block.from);
    // A blank separator has no corresponding box in the rendered document.
    while (!at.text.trim() && at.number < doc.lines && block.top + cm.documentTop < y + scroller.clientHeight) {
      at = doc.line(at.number + 1);
      block = cm.lineBlockAt(at.from);
    }
    const gap = cm.documentTop + block.top - y;
    return {ratio, line: at.number - 1 + clamp(-gap / Math.max(1, block.height), 0.999), gap: Math.max(0, gap)};
  }
  const bottom = scroller.getBoundingClientRect().bottom;
  const mapped = blocks?.() ?? [];
  for (const [index, {element, line, end}] of mapped.entries()) {
    // Use the paragraph box for both directions when a list item and its
    // first paragraph share a source line but have different heights.
    if (element.tagName === 'LI' && mapped[index + 1]?.line === line) continue;
    const rect = element.getBoundingClientRect();
    if (!rect.height || rect.bottom <= y || inClosedCut(element)) continue;
    if (rect.top >= bottom) break;
    const height = blockHeight(element, rect);
    if (rect.top + height <= y) continue;
    const gap = rect.top - y;
    return {ratio, line: line + clamp(-gap / height, 0.999) * (end - line), gap: Math.max(0, gap)};
  }
  return {ratio};
}

function restorePosition(target: Surface, anchor: Anchor) {
  const {scroller, content, top, cm} = target;
  const {line, gap = 0, ratio} = anchor;
  let block: SourceBlock | undefined;
  if (!cm && line !== undefined) {
    let distance = Infinity;
    for (const candidate of target.blocks?.() ?? []) {
      const delta = Math.abs(candidate.line - line);
      if (candidate.line <= line && line < candidate.end) {
        block = candidate;
        distance = 0;
      } else if (delta < distance && delta <= 2 && !inClosedCut(candidate.element)) {
        block = candidate;
        distance = delta;
      }
    }
    if (block && (!block.element.getBoundingClientRect().height || inClosedCut(block.element))) {
      if (target.visual) revealHeading(block.element, content);
      else revealYfmElement(block.element, {root: content});
    }
  }
  // Compute the final scroll offset again if images, fonts or diagrams change size.
  return () => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (max <= 0) return;
    let offset = ratio * max;
    if (cm && line !== undefined && Math.floor(line) < cm.state.doc.lines) {
      const at = cm.state.doc.line(Math.floor(line) + 1);
      const box = cm.lineBlockAt(at.from);
      offset = scroller.scrollTop + cm.documentTop + box.top + box.height * (line % 1) - top() - gap;
    } else if (block && line !== undefined && block.element.isConnected) {
      const rect = block.element.getBoundingClientRect();
      if (rect.height) {
        const fraction = line >= block.line && line < block.end ? (line - block.line) / (block.end - block.line) : 0;
        offset = scroller.scrollTop + rect.top + fraction * blockHeight(block.element, rect) - top() - gap;
      }
    }
    const next = Math.round(clamp(offset, max));
    if (Math.abs(scroller.scrollTop - next) > 0.5) scroller.scrollTop = next;
  };
}

const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

type Props = {
  pane: React.RefObject<HTMLDivElement>;
  editor: MarkdownEditorInstance;
  mode: Mode;
  children: React.ReactNode;
};
type Snapshot = {anchor: Anchor; source: string} | null;

// React runs getSnapshotBeforeUpdate before it hides or removes the old DOM.
// This also covers mode changes made by the native menu and keyboard shortcuts.
export class DocumentViewport extends React.Component<Props, {}, Snapshot> {
  private stop?: () => void;
  private previewLast = false;
  private aligned = new WeakMap<HTMLElement, {snapshot: NonNullable<Snapshot>; offset: number; height: number}>();

  private rememberSide = (event: Event) => {
    if (this.props.mode !== 'split' || !(event.target instanceof Element)) return;
    if (event.target.closest('.g-md-markup-preview__outer')) this.previewLast = true;
    if (event.target.closest('.g-md-markup-editor__editor')) this.previewLast = false;
  };

  componentDidMount() {
    for (const type of inputs) this.props.pane.current?.addEventListener(type, this.rememberSide, true);
  }

  getSnapshotBeforeUpdate(previous: Props): Snapshot {
    const pane = this.props.pane.current;
    if (!pane || previous.mode === this.props.mode) return null;
    const editor = this.props.editor as Bundle;
    const mode = previous.mode === 'split' && !this.previewLast ? 'markup' : previous.mode;
    const source = mode === 'markup' || mode === 'split' || mode === 'preview'
      ? editor.cm.state.doc.toString() : editor.getValue();
    const from = surface(pane, editor, mode, source);
    if (!from) return null;
    // Keep the original source position through repeated switches until the
    // user scrolls or edits. Re-mapping a rounded pixel loses a little each
    // time, especially on wrapped lines and between blocks.
    const last = this.aligned.get(from.scroller);
    if (last && last.snapshot.source === source && last.offset === from.scroller.scrollTop &&
        last.height === from.scroller.scrollHeight) return last.snapshot;
    return {source, anchor: capture(from)};
  }

  componentDidUpdate(_prev: Props, _state: {}, snapshot: Snapshot) {
    if (!snapshot) return;
    this.stop?.();
    this.previewLast = false;
    this.aligned = new WeakMap();
    const {mode, pane, editor} = this.props;
    const root = pane.current!;
    const modes: Mode[] = mode === 'split' ? ['markup', 'split'] : [mode];
    const updates = new Map<Mode, () => void>();
    // Gravity attaches ProseMirror after the commit, while CodeMirror can
    // initially report zero height during measurement.
    const align = () => {
      for (const kind of modes) {
        if (!updates.has(kind)) {
          const target = surface(root, editor as Bundle, kind, snapshot.source);
          if (!target || !target.scroller.clientHeight) continue;
          const restore = restorePosition(target, snapshot.anchor);
          const {scroller} = target;
          updates.set(kind, () => {
            restore();
            this.aligned.set(scroller, {snapshot, offset: scroller.scrollTop, height: scroller.scrollHeight});
          });
          observer.observe(target.content);
        }
        updates.get(kind)?.();
      }
    };
    const observer = new ResizeObserver(align);
    // Gravity inserts the visual editor in a passive effect. Position it in
    // the same microtask checkpoint, before the browser paints the first page.
    const mount = new MutationObserver(() => {
      align();
      if (updates.size === modes.length) mount.disconnect();
    });
    const workspace = root.closest('.document-workspace') ?? root;
    // The editor focuses asynchronously after a mode switch. Correct the
    // resulting scroll once more, but never fight subsequent user navigation.
    const frame = requestAnimationFrame(align);
    const focusTimer = setTimeout(align, 60);
    const timer = setTimeout(() => stop(), 2500);
    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(focusTimer);
      clearTimeout(timer);
      observer.disconnect();
      mount.disconnect();
      inputs.forEach((type) => workspace.removeEventListener(type, stop, true));
      this.stop = undefined;
    };
    this.stop = stop;
    inputs.forEach((type) => workspace.addEventListener(type, stop, true));
    align();
    if (updates.size < modes.length) mount.observe(root, {childList: true, subtree: true});
    if (modes.includes('markup')) {
      // Once the new pane width is committed, measure the virtual lines at
      // the destination before painting. lineBlockAt alone uses old heights.
      queueMicrotask(() => {
        if (this.stop !== stop) return;
        const {cm} = editor as Bundle;
        if (!cm.scrollDOM.clientHeight) return;
        // A large correction can mount a different set of wrapped lines.
        // Measure those once as well, without looping on subpixel changes.
        for (let pass = 0; pass < 2; pass++) {
          const before = cm.scrollDOM.scrollTop;
          cm.requestMeasure();
          cm.lineBlockAtHeight(before);
          align();
          if (Math.abs(cm.scrollDOM.scrollTop - before) < 1) break;
        }
      });
    }
  }

  componentWillUnmount() {
    this.stop?.();
    for (const type of inputs) this.props.pane.current?.removeEventListener(type, this.rememberSide, true);
  }

  render() {
    return this.props.children;
  }
}
