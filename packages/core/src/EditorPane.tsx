import React from 'react';
import {createPortal} from 'react-dom';
import {MarkdownEditorView, useMarkdownEditor, type RenderPreview, type ToolbarsPreset} from '@gravity-ui/markdown-editor';
import {full, type ToolbarOrders} from '@gravity-ui/markdown-editor/toolbars';
import {
  LatexExtension,
  latexBlockItemMarkup, latexBlockItemView, latexBlockItemWysiwyg,
  latexInlineItemMarkup, latexInlineItemView, latexInlineItemWysiwyg,
  latexListItemView,
} from '@gravity-ui/markdown-editor-yfm-latex-extension';
import {Mermaid, toolbarMermaidItem} from '@gravity-ui/markdown-editor-yfm-mermaid-extension';
import {FoldingHeading, toolbarFoldingHeadingItem} from '@gravity-ui/markdown-editor-yfm-folding-heading-extension/wysiwyg';
import {Preview} from './Preview';
import {DocumentViewport, viewportMode} from './DocumentViewport';
import {ViewportSourceLines} from './sourceLines';
import {ReaderSearch} from './ReaderSearch';
import {Button} from '@gravity-ui/uikit';
import {GitFriendlyFormatting, wysiwygEscapeConfig} from './markdownFormatting';
import type {EditingMode} from './types';
import {DocumentOutline, OutlineContext, OutlineToggle, type OutlineLabels} from './DocumentOutline';
import {OutlineSourceLines} from './outlineModel';
import {
  DocumentImages, DocumentImagesContext, defaultImageLabels, defaultImageResolver,
  type ImageLabels, type ImageSourceResolver,
} from './documentImages';

function ReadButton({reading, label, toggle}: {reading: boolean; label: string; toggle: () => void}) {
  return (
    <Button size="s" view="flat" className="reading-toggle" selected={reading}
      aria-pressed={reading} title={label} aria-label={label} onClick={toggle}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 4Q5 2 1.5 3v10Q5 12 8 14q3-2 6.5-1V3Q11 2 8 4v10" stroke="currentColor"
          strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    </Button>
  );
}

// A formula dropdown (inline + block) placed right after the code button, so it
// sits in the same group as `code`, mirroring Yandex Tracker's toolbar layout.
const mathListOrder = {id: 'math', items: ['mathInline', 'mathBlock']};

const withRichBlocks = (orders: ToolbarOrders): ToolbarOrders =>
  orders.map((group) =>
    group.some((item) => typeof item !== 'string' && item.id === 'code')
      ? [...group, mathListOrder, 'mermaid']
      : group,
  );

// `full` gives us the standard toolbar; we register rich items/actions and
// inject the formula and diagram buttons into both main toolbars.
export const toolbarsPreset: ToolbarsPreset = {
  items: {
    ...full.items,
    foldingHeading: toolbarFoldingHeadingItem,
    mathInline: {
      view: latexInlineItemView,
      wysiwyg: latexInlineItemWysiwyg,
      markup: latexInlineItemMarkup,
    },
    mathBlock: {
      view: latexBlockItemView,
      wysiwyg: latexBlockItemWysiwyg,
      markup: latexBlockItemMarkup,
    },
    math: {view: latexListItemView},
    mermaid: toolbarMermaidItem,
  },
  orders: {
    ...full.orders,
    wysiwygSelection: [['foldingHeading', ...full.orders.wysiwygSelection[0]], ...full.orders.wysiwygSelection.slice(1)],
    wysiwygSlash: [...full.orders.wysiwygSlash, ['mathInline', 'mathBlock', 'mermaid']],
    wysiwygMain: withRichBlocks(full.orders.wysiwygMain),
    markupMain: withRichBlocks(full.orders.markupMain),
  },
};

// Search works in either language, independently of the current UI language.
const aliases: Record<string, string[]> = {
  mathInline: ['формула', 'formula', 'latex', 'inline'],
  mathBlock: ['формула блок', 'block formula', 'latex'],
  mermaid: ['диаграмма', 'схема', 'diagram'],
  yfmCut: ['кат', 'спойлер', 'cut'],
  yfmNote: ['заметка', 'примечание', 'note'],
  table: ['таблица', 'table'],
  tabs: ['вкладки', 'табы', 'tabs'],
  codeBlock: ['код', 'code'],
  checkbox: ['задача', 'чекбокс', 'task'],
};
for (const [id, terms] of Object.entries(aliases)) {
  const item = toolbarsPreset.items[id];
  toolbarsPreset.items[id] = {...item, view: {...item.view, aliases: [...(item.view.aliases ?? []), ...terms]}};
}

// Load the async KaTeX runtime once; it registers itself via window.latexJsonp,
// serving both the editor's math node views and the split-preview hydration.
// (Styles are imported statically in main.tsx.)
function loadLatexRuntime(): void {
  import('@diplodoc/latex-extension/runtime');
}

// Mermaid uses the same async JSONP pattern as the LaTeX extension.
function loadMermaidRuntime(): void {
  import('@diplodoc/mermaid-extension/runtime');
}

// The WYSIWYG editor serializes visually-identical documents to slightly
// different strings (e.g. an empty doc as "" or "\n"). Trimming trailing
// whitespace/newlines keeps the dirty comparison stable across undo/redo.
const normalizeMarkup = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+$/, '');

type Props = {
  /** Initial markup; the component is remounted (via key) when the document changes. */
  markup: string;
  resolveImageSrc?: ImageSourceResolver;
  imageLabels?: ImageLabels;
  /** Initial editing mode (wysiwyg / markup); applied at mount. */
  mode: EditingMode;
  reading?: boolean;
  onToggleReading?: () => void;
  readLabel?: string;
  editLabel?: string;
  findLabel?: string;
  spellcheck: boolean;
  outlineOpen: boolean;
  onOutlineOpenChange: (open: boolean) => void;
  outlineLabels: OutlineLabels;
  /** Reports whether the document differs from the last saved/loaded state. */
  onDirtyChange: (dirty: boolean) => void;
  /** Called when the editor emits a submit (Cmd+Enter). */
  onSubmit: () => void;
  /** Exposes a getter for the current markup so the parent can save. */
  registerGetValue: (fn: () => string) => void;
  /** Exposes a callback the parent calls after a save to reset the clean baseline. */
  registerMarkSaved: (fn: () => void) => void;
  /** Exposes a command that copies the current editor context for an agent. */
  registerCopyAgentContext: (fn: (filePath: string) => Promise<CopyAgentContextResult>) => void;
  /**
   * Exposes a command that replaces the editor contents in place (used when the
   * file is reloaded from disk). Unlike a remount, this preserves the user's
   * scroll position and reading context.
   */
  registerReplaceContent: (fn: (markup: string) => void) => void;
  /** Warning shown under the editor toolbar when the disk version diverged. */
  reloadBanner?: React.ReactNode;
};

export type CopyAgentContextResult =
  | {status: 'copied'; location: string}
  | {status: 'no-context'}
  | {status: 'use-markup-mode'};

type AgentContext = {
  startLine: number;
  endLine: number;
  text: string;
};

type CodeMirrorLike = {
  state: {
    doc: {
      lineAt(pos: number): {number: number; from: number; to: number; text: string};
      sliceString(from: number, to: number): string;
    };
    selection: {main: {from: number; to: number; empty: boolean; head: number}};
  };
};

type WysiwygViewLike = {
  state: {
    doc: {
      textBetween(from: number, to: number, blockSeparator?: string): string;
      slice(from: number, to: number, includeParents?: boolean): {content: unknown};
    };
    selection: {
      from: number;
      to: number;
      empty: boolean;
      content(): {content: unknown};
      $from: {parent: {textContent: string}};
    };
  };
};

type WysiwygEditorLike = {
  serializer: {serialize(content: unknown): string};
};

function countNewlines(text: string): number {
  return (text.match(/\n/g) || []).length;
}

function contextLinesForRange(markup: string, from: number, to: number): AgentContext {
  const safeFrom = Math.max(0, Math.min(from, markup.length));
  const safeTo = Math.max(safeFrom, Math.min(to, markup.length));
  const effectiveEnd = safeTo > safeFrom ? safeTo - 1 : safeFrom;
  const lineStart = markup.lastIndexOf('\n', Math.max(0, safeFrom - 1)) + 1;
  const nextBreak = markup.indexOf('\n', effectiveEnd);
  const lineEnd = nextBreak === -1 ? markup.length : nextBreak;

  return {
    startLine: countNewlines(markup.slice(0, lineStart)) + 1,
    endLine: countNewlines(markup.slice(0, effectiveEnd)) + 1,
    text: markup.slice(lineStart, lineEnd),
  };
}

function findContextInMarkup(markup: string, text: string): AgentContext | null {
  const candidates = Array.from(new Set([text, text.trim()].filter(Boolean)));
  for (const candidate of candidates) {
    const index = markup.indexOf(candidate);
    if (index !== -1) return contextLinesForRange(markup, index, index + candidate.length);
  }
  for (const candidate of candidates) {
    const context = findContextByNonEmptyLines(markup, candidate);
    if (context) return context;
  }
  for (const candidate of candidates) {
    const context = findContextByMarkdownTextLines(markup, candidate);
    if (context) return context;
  }
  return null;
}

function findContextByNonEmptyLines(markup: string, text: string): AgentContext | null {
  const needle = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (needle.length < 2) return null;

  const lines = markup.replace(/\r\n/g, '\n').split('\n');
  for (let start = 0; start < lines.length; start++) {
    if (!lines[start].trim()) continue;
    let matched = 0;
    let end = start;

    for (; end < lines.length && matched < needle.length; end++) {
      const line = lines[end].trim();
      if (!line) continue;
      if (line !== needle[matched]) break;
      matched++;
    }

    if (matched === needle.length) {
      return {
        startLine: start + 1,
        endLine: end,
        text: lines.slice(start, end).join('\n'),
      };
    }
  }

  return null;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^_])_([^_]+)_(?!_)/g, '$1$2')
    // Drop backslash escapes so a selection still matches a source line that
    // escapes the same text differently, e.g. a legacy `# 1\. Заголовок`.
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>^$])/g, '$1');
}

function normalizeMarkdownLineForMatch(line: string): string {
  return stripInlineMarkdown(
    line
      .trim()
      .replace(/^>\s*/, '')
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-+*]\s+\[[ xX]\]\s+/, '')
      .replace(/^[-+*]\s+/, '')
      .replace(/^\d+[.)]\s+/, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function findContextByMarkdownTextLines(markup: string, text: string): AgentContext | null {
  const needle = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(normalizeMarkdownLineForMatch)
    .filter(Boolean);
  if (needle.length < 1) return null;

  const lines = markup.replace(/\r\n/g, '\n').split('\n');
  const normalizedLines = lines.map(normalizeMarkdownLineForMatch);

  for (let start = 0; start < normalizedLines.length; start++) {
    // Don't anchor the match on a blank line, otherwise the reported range and
    // copied text would include a leading empty line.
    if (!normalizedLines[start]) continue;
    let matched = 0;
    let end = start;

    for (; end < normalizedLines.length && matched < needle.length; end++) {
      const line = normalizedLines[end];
      if (!line) continue;
      if (line !== needle[matched]) break;
      matched++;
    }

    if (matched === needle.length) {
      return {
        startLine: start + 1,
        endLine: end,
        text: lines.slice(start, end).join('\n'),
      };
    }
  }

  return null;
}

function getMarkupContext(cm: CodeMirrorLike): AgentContext {
  const {doc, selection} = cm.state;
  const from = Math.min(selection.main.from, selection.main.to);
  const to = Math.max(selection.main.from, selection.main.to);

  if (selection.main.empty) {
    const line = doc.lineAt(selection.main.head);
    return {startLine: line.number, endLine: line.number, text: line.text};
  }

  const startLine = doc.lineAt(from);
  const endLine = doc.lineAt(Math.max(from, to - 1));
  return {
    startLine: startLine.number,
    endLine: endLine.number,
    text: doc.sliceString(startLine.from, endLine.to),
  };
}

function getWysiwygContext(
  markup: string,
  view?: WysiwygViewLike,
  wysiwygEditor?: WysiwygEditorLike,
): AgentContext | null {
  if (!view) return null;
  const {doc, selection} = view.state;
  const selectedMarkup =
    !selection.empty && wysiwygEditor
      ? wysiwygEditor.serializer.serialize(selection.content().content)
      : '';
  const selectedText = selection.empty
    ? selection.$from.parent.textContent
    : doc.textBetween(selection.from, selection.to, '\n');

  return (
    findContextInMarkup(markup, selectedMarkup) ||
    findContextInMarkup(markup, selectedText) ||
    findContextInMarkup(markup, window.getSelection()?.toString() || '')
  );
}

function markdownFenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) || []).map((ticks) => ticks.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

function formatLocation(filePath: string, context: AgentContext): string {
  return context.startLine === context.endLine
    ? `${filePath}:${context.startLine}`
    : `${filePath}:${context.startLine}-${context.endLine}`;
}

function formatAgentContext(filePath: string, context: AgentContext): string {
  const fence = markdownFenceFor(context.text);
  return `${formatLocation(filePath, context)}\n\n${fence}markdown\n${context.text}\n${fence}`;
}

export function EditorPane({
  markup,
  resolveImageSrc,
  imageLabels = defaultImageLabels,
  mode,
  reading: controlledReading,
  onToggleReading,
  readLabel = 'Read',
  editLabel = 'Return to editing',
  findLabel = 'Find in document',
  spellcheck,
  outlineOpen,
  onOutlineOpenChange,
  outlineLabels,
  onDirtyChange,
  onSubmit,
  registerGetValue,
  registerMarkSaved,
  registerCopyAgentContext,
  registerReplaceContent,
  reloadBanner,
}: Props) {
  const renderPreview = React.useCallback<RenderPreview>(
    ({getValue, mode: previewMode}) => <Preview markup={getValue()} split={previewMode === 'split'} />,
    [],
  );

  const [localReading, setLocalReading] = React.useState(false);
  const reading = controlledReading ?? localReading;
  const toggleReading = onToggleReading ?? (() => setLocalReading((value) => !value));
  const readerRef = React.useRef<HTMLDivElement>(null);
  const inputAttributes = React.useMemo(() => ({
    spellcheck: String(spellcheck),
    autocorrect: spellcheck ? 'on' : 'off',
    autocapitalize: spellcheck ? 'on' : 'off',
  }), [spellcheck]);

  const editor = useMarkdownEditor({
    preset: 'full',
    md: {html: true, linkify: true},
    initial: {markup, mode},
    markupConfig: {renderPreview, splitMode: 'horizontal'},
    wysiwygConfig: {
      tableCellSelection: true,
      escapeConfig: wysiwygEscapeConfig,
      extensions: (builder) => {
        builder.use(LatexExtension, {
          loadRuntimeScript: loadLatexRuntime,
          katexOptions: {throwOnError: false},
        });
        builder.use(Mermaid, {
          loadRuntimeScript: loadMermaidRuntime,
        });
        builder.use(GitFriendlyFormatting);
        builder.use(FoldingHeading);
        builder.use(DocumentImages);
        builder.use(OutlineSourceLines);
        builder.use(ViewportSourceLines);
      },
    },
  });
  // The editor stays mounted so entering reading mode preserves undo, selection and unsaved edits.
  const [reloadRevision, markReloaded] = React.useReducer((revision: number) => revision + 1, 0);
  const readMarkup = React.useMemo(
    () => reading ? editor.getValue() : null,
    [editor, reading, reloadRevision],
  );
  const wasReading = React.useRef(false);
  React.useLayoutEffect(() => {
    if (reading) readerRef.current?.focus({preventScroll: true});
    else if (wasReading.current) editor.focus();
    wasReading.current = reading;
  }, [editor, reading]);
  const paneRef = React.useRef<HTMLDivElement>(null);
  const editorRootRef = React.useRef<HTMLDivElement>(null);
  const outlinePanelId = React.useId();
  const outlineContext = React.useMemo(() => ({
    open: outlineOpen,
    toggle: () => onOutlineOpenChange(!outlineOpen),
    labels: outlineLabels,
    panelId: outlinePanelId,
  }), [outlineOpen, onOutlineOpenChange, outlineLabels, outlinePanelId]);
  const [navigationHost, setNavigationHost] = React.useState<HTMLDivElement | null>(null);
  const [bannerHost, setBannerHost] = React.useState<HTMLDivElement | null>(null);
  const [layoutRevision, refreshLayout] = React.useReducer((revision: number) => revision + 1, 0);

  // Keep the latest parent callbacks in refs so the change subscription below
  // depends only on `editor` and never re-subscribes / re-captures the baseline
  // on unrelated re-renders (which would let the baseline drift to the current
  // text and make the dirty flag non-deterministic).
  const onDirtyChangeRef = React.useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const onSubmitRef = React.useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  // Baseline = the editor's own serialization of the loaded document, captured
  // once per editor instance. Comparing against it means undoing back to the
  // saved state (or emptying a new doc) reliably clears the dirty flag.
  const baselineRef = React.useRef<string | null>(null);
  // True while an in-place content replacement (reload from disk) is running.
  // Suppresses the transient dirty signal from the editor's `change` event so
  // the baseline can be re-anchored to the new content without flicker.
  const replacingRef = React.useRef(false);

  React.useEffect(() => {
    baselineRef.current = normalizeMarkup(editor.getValue());
    const emitDirty = () => {
      if (replacingRef.current) return;
      onDirtyChangeRef.current(normalizeMarkup(editor.getValue()) !== baselineRef.current);
    };
    const handleSubmit = () => onSubmitRef.current();
    editor.on('change', emitDirty);
    editor.on('submit', handleSubmit);
    return () => {
      editor.off('change', emitDirty);
      editor.off('submit', handleSubmit);
    };
  }, [editor]);

  React.useEffect(() => {
    registerGetValue(() => editor.getValue());
  }, [registerGetValue, editor]);

  React.useEffect(() => {
    registerMarkSaved(() => {
      baselineRef.current = normalizeMarkup(editor.getValue());
      onDirtyChangeRef.current(false);
    });
  }, [registerMarkSaved, editor]);

  // Replace the editor contents in place (reload from disk) without remounting,
  // so the user's scroll position and reading context are preserved. The editor
  // emits a `change` event during the swap; `replacingRef` keeps it from
  // flipping the dirty flag before the baseline is re-anchored to the new text.
  React.useEffect(() => {
    registerReplaceContent((newMarkup: string) => {
      replacingRef.current = true;
      try {
        editor.replace(newMarkup);
        markReloaded();
        baselineRef.current = normalizeMarkup(editor.getValue());
      } finally {
        replacingRef.current = false;
      }
      onDirtyChangeRef.current(false);
    });
  }, [registerReplaceContent, editor]);

  React.useEffect(() => {
    registerCopyAgentContext(async (filePath) => {
      const markup = editor.getValue();
      const editorInternals = editor as unknown as {
        cm?: CodeMirrorLike;
        _wysiwygView?: WysiwygViewLike;
        wysiwygEditor?: WysiwygEditorLike;
      };
      const selection = reading ? window.getSelection() : null;
      const selectedText = selection && readerRef.current?.contains(selection.anchorNode)
        ? selection.toString().trim() : '';
      const context = reading
        ? selectedText && findContextInMarkup(markup, selectedText)
        : editor.currentMode === 'markup'
          ? editorInternals.cm && getMarkupContext(editorInternals.cm)
          : getWysiwygContext(
              markup,
              editorInternals._wysiwygView,
              editorInternals.wysiwygEditor,
            );

      if (!context) {
        return {status: !reading && editor.currentMode === 'wysiwyg' ? 'use-markup-mode' : 'no-context'};
      }
      await navigator.clipboard.writeText(formatAgentContext(filePath, context));
      return {status: 'copied', location: formatLocation(filePath, context)};
    });
  }, [registerCopyAgentContext, editor, reading]);

  // The two navigation buttons must never move into Gravity's overflow menu.
  // Keep the same host when toggling reading, including in a narrow split pane.
  React.useLayoutEffect(() => {
    const toolbar = paneRef.current?.querySelector<HTMLElement>('[data-layout="sticky-toolbar"]');
    if (!toolbar) {
      setNavigationHost(null);
      setBannerHost(null);
      return;
    }
    const navigation = document.createElement('div');
    navigation.className = 'document-navigation';
    toolbar.prepend(navigation);
    setNavigationHost(navigation);
    const banner = document.createElement('div');
    banner.className = 'reload-banner-slot';
    toolbar.after(banner);
    setBannerHost(banner);
    return () => {
      navigation.remove();
      banner.remove();
    };
  }, [editor, layoutRevision]);

  React.useLayoutEffect(() => {
    editor.on('change-editor-mode', refreshLayout);
    editor.on('change-toolbar-visibility', refreshLayout);
    editor.on('change-split-mode-enabled', refreshLayout);
    editor.on('change-preview-visible', refreshLayout);
    return () => {
      editor.off('change-editor-mode', refreshLayout);
      editor.off('change-toolbar-visibility', refreshLayout);
      editor.off('change-split-mode-enabled', refreshLayout);
      editor.off('change-preview-visible', refreshLayout);
    };
  }, [editor]);

  React.useLayoutEffect(() => {
    const root = paneRef.current;
    if (!reading || !root) return;
    const gear = root.querySelector<HTMLButtonElement>('[data-qa="g-md-settings-button"]');
    // The native shortcut can enter reading mode while Gravity's menu is open
    // in a portal outside the toolbar. Close it before blocking its trigger.
    if (gear && root.ownerDocument.querySelector('.g-popup_open .g-md-settings-content')) {
      gear.click();
    }
    if (gear) gear.disabled = true;
    // Block keyboard focus as well as clicks, including the overflow menu.
    const controls = root.querySelectorAll(
      '.g-md-flex-toolbar, .g-md-editor-settings, .g-md-wysiwyg-editor__editor, .g-md-markup-editor__editor',
    );
    // Older WebViews may still dispatch keyboard-generated clicks on inert elements.
    const blockAction = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    controls.forEach((element) => {
      element.setAttribute('inert', '');
      element.addEventListener('click', blockAction, true);
    });
    return () => {
      if (gear) gear.disabled = false;
      controls.forEach((element) => {
        element.removeAttribute('inert');
        element.removeEventListener('click', blockAction, true);
      });
    };
  }, [reading, layoutRevision]);

  const navigation = (
    <>
      <OutlineToggle />
      <ReadButton reading={reading} label={reading ? editLabel : readLabel} toggle={toggleReading} />
    </>
  );

  return (
    <OutlineContext.Provider value={outlineContext}>
      <DocumentImagesContext.Provider value={{
        resolve: resolveImageSrc ?? defaultImageResolver,
        labels: imageLabels,
      }}>
        <div className="document-workspace">
          <DocumentOutline editor={editor} editorRoot={reading ? readerRef : editorRootRef} readMarkup={readMarkup} />
          <DocumentViewport pane={paneRef} editor={editor} mode={viewportMode(editor, reading)}>
            <div ref={paneRef} className={reading ? 'document-pane document-pane_reading' : 'document-pane'}>
              {navigationHost ? createPortal(navigation, navigationHost) : reading && (
                <div className="document-navigation document-navigation_standalone">{navigation}</div>
              )}
              <MarkdownEditorView
                ref={editorRootRef}
                className="main__editor"
                contenteditableAttributes={inputAttributes}
                editor={editor}
                toolbarsPreset={toolbarsPreset}
                stickyToolbar
                autofocus={!reading}
              />
              {reloadBanner && (bannerHost ? createPortal(reloadBanner, bannerHost) : reloadBanner)}
              {readMarkup !== null && (
                <section className="reader" aria-label={readLabel}>
                  <ReaderSearch root={readerRef} label={findLabel} markup={readMarkup} onExit={toggleReading} />
                  <div className="reader__body main__editor" ref={readerRef} tabIndex={-1}>
                    <Preview markup={readMarkup} />
                  </div>
                </section>
              )}
            </div>
          </DocumentViewport>
        </div>
      </DocumentImagesContext.Provider>
    </OutlineContext.Provider>
  );
}
