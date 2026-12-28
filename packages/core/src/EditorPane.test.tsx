import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {EditorView as CodeMirror} from '@codemirror/view';
import {ThemeProvider, Toaster, ToasterProvider} from '@gravity-ui/uikit';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createSlashToolbarConfig} from '@gravity-ui/markdown-editor/_/bundle/toolbars/contextual.js';
import {filterActions} from '@gravity-ui/markdown-editor/_/wysiwyg/extensions/behavior/CommandMenu/handler.js';
import {EditorPane, toolbarsPreset, type CopyAgentContextResult} from './EditorPane';
import type {ImageSourceResolver} from './documentImages';

// jsdom reports zero width, which moves every editor button into the overflow menu.
vi.mock('react-use', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-use')>(),
  useMeasure: () => [null, {width: 1200, height: 36}],
}));

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {value: vi.fn(), configurable: true});
  const createRange = document.createRange.bind(document);
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [],
    getBoundingClientRect: () => new DOMRect(),
  }));
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const markup = '# Title\n\n![Protected](https://example.invalid/image.png "Diagram"){width="800"}\n\n' +
  '[![Linked](https://example.invalid/second.png){width="400" height="300"}](https://example.com)\n';
const outlineLabels = {
  title: 'Outline', show: 'Show', hide: 'Hide', empty: 'Empty', untitled: 'Untitled',
  expand: 'Expand', collapse: 'Collapse', unavailable: 'Unavailable',
};

function openDocument(outlineOpen: boolean, options: {markup?: string; resolveImageSrc?: ImageSourceResolver; reading?: boolean; mode?: 'wysiwyg' | 'markup'} = {}) {
  const onDirtyChange = vi.fn();
  let getValue = () => '';
  let replaceContent = (_value: string) => {};
  let copyContext!: (path: string) => Promise<CopyAgentContextResult>;
  const element = (resolveImageSrc = options.resolveImageSrc, spellcheck = true, reading = options.reading) => (
    <ThemeProvider>
      <ToasterProvider toaster={new Toaster()}>
        <EditorPane
          markup={options.markup ?? markup}
          resolveImageSrc={resolveImageSrc}
          mode={options.mode ?? 'wysiwyg'}
          reading={reading}
          spellcheck={spellcheck}
          outlineOpen={outlineOpen}
          onOutlineOpenChange={() => {}}
          outlineLabels={outlineLabels}
          onDirtyChange={onDirtyChange}
          onSubmit={() => {}}
          registerGetValue={(fn) => {getValue = fn;}}
          registerMarkSaved={() => {}}
          registerReplaceContent={(fn) => {replaceContent = fn;}}
          registerCopyAgentContext={(fn) => {copyContext = fn;}}
        />
      </ToasterProvider>
    </ThemeProvider>
  );
  const view = render(element());
  return {onDirtyChange, getValue: () => getValue(), replaceContent: (value: string) => replaceContent(value),
    setReading: (reading: boolean) => view.rerender(element(options.resolveImageSrc, true, reading)),
    toggleSpelling: () => view.rerender(element(options.resolveImageSrc, false)),
    copyContext: (path: string) => copyContext(path),
    changeResolver: (resolve: ImageSourceResolver) => view.rerender(element(resolve))};
}

async function failImages() {
  await waitFor(() => expect(document.querySelectorAll('.ProseMirror [data-qa="g-md-image"] img')).toHaveLength(2));
  const images = Array.from(document.querySelectorAll('.ProseMirror [data-qa="g-md-image"] img'));
  expect(images).toHaveLength(2);
  images.forEach((image) => fireEvent.error(image));
  return images;
}

describe('unavailable document images', () => {
  it.each([true, false])('preserves image markup and stays clean with outline open=%s', async (outlineOpen) => {
    const editor = openDocument(outlineOpen);
    expect(editor.getValue()).toBe(markup.trimEnd());
    const images = await failImages();
    // Repeated load failures must also be harmless.
    images.forEach((image) => fireEvent.error(image));
    expect(editor.getValue()).toBe(markup.trimEnd());
    expect(Array.from(document.querySelectorAll('.ProseMirror [data-qa="g-md-image"] img'))).toEqual(images);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
    expect(screen.getAllByText(/Image unavailable:/)).toHaveLength(2);
  });

  it('still marks real edits dirty and clears the flag after undo', async () => {
    const editor = openDocument(true);
    await failImages();
    const heading = document.querySelector('.ProseMirror h1')!;
    heading.textContent = 'Changed title';
    fireEvent.input(heading);
    await waitFor(() => expect(editor.onDirtyChange).toHaveBeenLastCalledWith(true));
    expect(editor.getValue()).toContain('# Changed title');
    fireEvent.keyDown(document.querySelector('.ProseMirror')!, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => expect(editor.onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(editor.getValue()).toBe(markup.trimEnd());
  });

  it('keeps reloaded images intact and clean when they fail to load', async () => {
    const editor = openDocument(true);
    const reloaded = markup.replace('Title', 'Reloaded').replace('800', '640');
    act(() => editor.replaceContent(reloaded));
    await failImages();
    expect(editor.getValue()).toBe(reloaded.trimEnd());
    expect(editor.onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('loads local images without serializing the resolved URL or losing YFM dimensions', async () => {
    const path = `./assets/${encodeURIComponent('схема 1.svg')}`;
    const source = `![Схема](${path} "Caption"){width="640" height="320"}`;
    const resolve = vi.fn().mockResolvedValue('asset://localhost/docs/assets/схема%201.svg');
    const editor = openDocument(false, {markup: source, resolveImageSrc: resolve});
    // No request to the app's origin while the platform resolves the path.
    expect(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')).toBeNull();
    await waitFor(() => expect(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')?.getAttribute('src'))
      .toBe('asset://localhost/docs/assets/схема%201.svg'));
    expect(resolve).toHaveBeenCalledWith(path);
    expect(editor.getValue()).toBe(source);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
    fireEvent.error(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')!);
    expect(screen.getByText('Image unavailable: Схема')).toBeTruthy();
    expect(editor.getValue()).toBe(source);
  });

  it('shows a placeholder for missing local files and can retry without editing the document', async () => {
    const source = '![Missing](./missing.png){width="400"}';
    const resolve = vi.fn().mockRejectedValueOnce(new Error('Missing')).mockResolvedValue('asset://localhost/found.png');
    const editor = openDocument(false, {markup: source, resolveImageSrc: resolve});
    await screen.findByText('Image unavailable: Missing');
    expect(screen.getByText('./missing.png')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Retry'}));
    await waitFor(() => expect(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')?.getAttribute('src')).toBe('asset://localhost/found.png'));
    expect(screen.queryByText('Image unavailable: Missing')).toBeNull();
    expect(editor.getValue()).toBe(source);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('uses the new document location and ignores a late resolution from the old location', async () => {
    let finishOld!: (url: string) => void;
    const oldResolver = () => new Promise<string>((resolve) => {finishOld = resolve;});
    const editor = openDocument(false, {markup: '![Local](./a.png)', resolveImageSrc: oldResolver});
    await waitFor(() => expect(finishOld).toBeDefined());
    editor.changeResolver(() => 'asset://localhost/new/a.png');
    await waitFor(() => expect(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')?.getAttribute('src')).toBe('asset://localhost/new/a.png'));
    await act(async () => finishOld('asset://localhost/old/a.png'));
    expect(document.querySelector('.ProseMirror [data-qa="g-md-image"] img')?.getAttribute('src')).toBe('asset://localhost/new/a.png');
    expect(editor.getValue()).toBe('![Local](./a.png)');
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });
});

describe('quick insert', () => {
  it('finds built-in and custom commands by Russian and English keywords', () => {
    const commands = createSlashToolbarConfig(toolbarsPreset);
    for (const [query, id] of [
      ['формула', 'mathInline'], ['latex', 'mathBlock'], ['diagram', 'mermaid'],
      ['диаграмма', 'mermaid'], ['заметка', 'yfmNote'], ['кат', 'yfmCut'],
      ['таблица', 'table'], ['вкладки', 'tabs'], ['код', 'codeBlock'],
    ]) {
      expect(filterActions(commands, query).map((action) => action.id), query).toContain(id);
    }
  });
});

describe('reading mode', () => {
  it.each(['wysiwyg', 'markup'] as const)('keeps the book active and locks editing tools and settings in %s', async (mode) => {
    const editor = openDocument(false, {mode, markup: '# Heading'});
    const book = screen.getByRole('button', {name: 'Read'});
    const toolbar = book.closest('[data-layout="sticky-toolbar"]')!;
    const formatting = toolbar.querySelector('.g-md-flex-toolbar')!;
    const outline = screen.getByRole('button', {name: 'Show'});
    const settings = screen.getByRole('button', {name: 'Settings'});
    expect(book.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(book);
    expect(screen.getByRole('button', {name: 'Return to editing'})).toBe(book);
    expect(book.getAttribute('aria-pressed')).toBe('true');
    expect(book.closest('[data-layout="sticky-toolbar"]')).toBe(toolbar);
    expect(toolbar.querySelector('.g-md-flex-toolbar')).toBe(formatting);
    expect(formatting.hasAttribute('inert')).toBe(true);
    const bold = toolbar.querySelector('[data-toolbar-item="bold"]')!;
    expect(bold.closest('[inert]')).toBe(formatting);
    expect(fireEvent.click(bold)).toBe(false);
    expect(settings.isConnected).toBe(true);
    expect(settings.hasAttribute('disabled')).toBe(true);
    expect(settings.closest('[inert]')).toBeTruthy();
    fireEvent.click(settings);
    expect(document.querySelector('.g-md-settings-content')).toBeNull();
    for (const control of [book, outline]) {
      expect(control.isConnected).toBe(true);
      expect(control.closest('[inert]')).toBeNull();
    }
    fireEvent.click(book);
    expect(screen.getByRole('button', {name: 'Read'})).toBe(book);
    expect(formatting.hasAttribute('inert')).toBe(false);
    expect(settings.hasAttribute('disabled')).toBe(false);
    expect(settings.closest('[inert]')).toBeNull();
    fireEvent.click(settings);
    await waitFor(() => expect(document.querySelector('.g-popup_open .g-md-settings-content')).toBeTruthy());
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('closes an open settings menu when the native shortcut enters reading mode', async () => {
    const editor = openDocument(false, {markup: '# Heading', reading: false});
    const gear = screen.getByRole('button', {name: 'Settings'});
    fireEvent.click(gear);
    const menu = () => document.querySelector('.g-popup_open .g-md-settings-content');
    await waitFor(() => expect(menu()).toBeTruthy());
    editor.setReading(true);
    await waitFor(() => expect(menu()).toBeNull());
    expect(gear.hasAttribute('disabled')).toBe(true);
    editor.setReading(false);
    expect(gear.hasAttribute('disabled')).toBe(false);
    expect(menu()).toBeNull();
  });

  it('lets a dialog or search handle Escape before returning to editing', () => {
    openDocument(false, {markup: 'First match and another match'});
    fireEvent.click(screen.getByRole('button', {name: 'Read'}));
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    document.body.append(modal);
    fireEvent.keyDown(modal, {key: 'Escape'});
    modal.remove();
    expect(document.querySelector('.reader')).toBeTruthy();
    fireEvent.keyDown(window, {key: 'f', code: 'KeyF', metaKey: true});
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, {target: {value: 'MATCH'}});
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(window.getSelection()?.toString()).toBe('match');
    fireEvent.keyDown(search, {key: 'Enter'});
    expect(screen.getByText('2 / 2')).toBeTruthy();
    fireEvent.keyDown(search, {key: 'Escape'});
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.querySelector('.reader')).toBeTruthy();
    fireEvent.keyDown(window, {key: 'Escape'});
    expect(document.querySelector('.reader')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.ProseMirror'));
  });

  it('copies selected text with the source location for an agent without editing the draft', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {value: {writeText}, configurable: true});
    try {
      const editor = openDocument(false, {reading: true, markup: '# Heading\n\nSelected text'});
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('.reader p')!);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      expect(await editor.copyContext('/docs/a.md')).toEqual({status: 'copied', location: '/docs/a.md:3'});
      expect(writeText).toHaveBeenCalledWith('/docs/a.md:3\n\n```markdown\nSelected text\n```');
      expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('opens a file directly for reading', () => {
    openDocument(false, {reading: true, markup: '# Read directly'});
    expect(document.querySelector('.reader h1')?.textContent).toContain('Read directly');
    expect(document.activeElement).toBe(document.querySelector('.reader__body'));
  });

  it('returns to the same Markdown source without rewriting it', () => {
    const source = '# Original\n\n**Markup**\n';
    const editor = openDocument(false, {mode: 'markup', markup: source});
    const code = document.querySelector('.cm-content');
    expect(code).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Read'}));
    expect(document.querySelector('.reader strong')?.textContent).toBe('Markup');
    fireEvent.click(screen.getByRole('button', {name: 'Return to editing'}));
    expect(document.querySelector('.cm-content')).toBe(code);
    expect(editor.getValue()).toBe(source);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('shows live edits and keeps selection history for undo when returning to the editor', async () => {
    const editor = openDocument(true, {markup: '# Before\n\n## Section'});
    const heading = document.querySelector('.ProseMirror h1')!;
    heading.textContent = 'After';
    fireEvent.input(heading);
    await waitFor(() => expect(editor.onDirtyChange).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByRole('button', {name: 'Read'}));
    expect(document.querySelector('.reader h1')?.textContent).toContain('After');
    expect(document.querySelector('.reader [contenteditable=true]')).toBeNull();
    expect(document.querySelector('.document-outline')?.textContent).toContain('Section');
    editor.toggleSpelling();
    expect(document.querySelector('.ProseMirror')?.getAttribute('spellcheck')).toBe('false');
    expect(editor.getValue()).toContain('# After');
    fireEvent.click(screen.getByRole('button', {name: 'Return to editing'}));
    expect(document.querySelector('.reader')).toBeNull();
    expect(document.querySelector('.ProseMirror h1')).toBe(heading);
    fireEvent.keyDown(document.querySelector('.ProseMirror')!, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => expect(editor.onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(editor.getValue()).toContain('# Before');
  });

  it('refreshes the reader and its outline after an external reload', async () => {
    const editor = openDocument(true, {markup: '# Before'});
    fireEvent.click(screen.getByRole('button', {name: 'Read'}));
    act(() => editor.replaceContent('# Reloaded\n\n## New section'));
    expect(document.querySelector('.reader h1')?.textContent).toContain('Reloaded');
    expect(document.querySelector('.document-outline')?.textContent).toContain('New section');
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('opens the image gallery with the resolved path and leaves Markdown untouched', async () => {
    const source = '![Diagram](./a.png)\n\n![Photo](./b.png)';
    const editor = openDocument(false, {markup: source, resolveImageSrc: (src) => 'asset://localhost/' + src.slice(2)});
    fireEvent.click(screen.getByRole('button', {name: 'Read'}));
    await waitFor(() => expect(document.querySelectorAll('.reader img')).toHaveLength(2));
    const image = document.querySelector('.reader img')!;
    fireEvent.load(image);
    expect(image.getAttribute('role')).toBe('button');
    fireEvent.click(image);
    await waitFor(() => expect(document.querySelector('[role=dialog] img[src="asset://localhost/a.png"]')).toBeTruthy());
    expect(editor.getValue()).toBe(source);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });
});

describe('document scroll position', () => {
  const draft = ['# Start', 'Repeated', 'Middle', 'Repeated', 'End'].join('\n\n');
  const scroller = (selector: string) => document.querySelector<HTMLElement>(selector)!;

  // jsdom has no layout. The visual and rendered versions intentionally have
  // different heights and spacing, with the same paragraph occurring twice.
  function mockLayout() {
    const isPane = (el: Element) => el.matches('.main__editor, .g-md-markup-preview__outer, .g-md-editor-component__preview-wrapper');
    const getStyle = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      const style = getStyle(element);
      if (isPane(element)) style.overflowY = 'auto';
      return style;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return isPane(this) ? 300 : 0;
    });
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
      return isPane(this) ? (this.matches('.reader__body') ? 1800 : 1200) : 0;
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (isPane(this)) return new DOMRect(0, 40, 650, 300);
      if (this.matches('[data-layout="sticky-toolbar"]')) return new DOMRect(0, 0, 650, 40);
      // WebKit can lay out paragraphs even inside a closed details element.
      if (this.matches('.preview details:not([open]) .yfm-cut-content p')) {
        return new DOMRect(0, 40, 650, 120);
      }
      if (this.matches('p, h1') && this.parentElement?.matches('.ProseMirror, .preview')) {
        const pos = Array.from(this.parentElement.children).indexOf(this);
        const area = this.closest('.main__editor, .g-md-markup-preview__outer, .g-md-editor-component__preview-wrapper')!;
        const step = this.parentElement.matches('.ProseMirror') ? 200 : 310;
        return new DOMRect(0, 40 + pos * step - area.scrollTop, 650, 50);
      }
      return new DOMRect();
    });
  }

  async function switchEditor(mode: 'wysiwyg' | 'markup') {
    fireEvent.click(screen.getByRole('button', {name: 'Settings'}));
    const selector = '[data-qa="g-md-settings-mode-' + mode + '"]';
    await waitFor(() => expect(document.querySelector(selector)).toBeTruthy());
    fireEvent.click(scroller(selector));
    await waitFor(() => expect(document.querySelector('.g-popup_open .g-md-settings-content')).toBeNull());
  }

  function mockCodeMirror() {
    // Use real CodeMirror line blocks, including blank lines between paragraphs.
    vi.spyOn(CodeMirror.prototype, 'documentTop', 'get').mockImplementation(function (this: CodeMirror) {
      return 40 - (this.dom.closest('.main__editor')?.scrollTop ?? 0);
    });
  }

  it('transfers source lines through Gravity mode changes, preview and reading', async () => {
    mockLayout();
    mockCodeMirror();
    const editor = openDocument(false, {markup: draft});
    const area = scroller('.main__editor');
    area.scrollTop = 600;
    await switchEditor('markup');
    const cm = CodeMirror.findFromDOM(scroller('.cm-content'))!;
    const lineTop = (n: number) => cm.lineBlockAt(cm.state.doc.line(n).from).top;
    await waitFor(() => expect(area.scrollTop).toBeCloseTo(lineTop(7)));
    area.scrollTop = lineTop(5);
    editor.setReading(true);
    expect(scroller('.reader__body').scrollTop).toBeCloseTo(620);
    scroller('.reader__body').scrollTop = 310;
    editor.setReading(false);
    expect(area.scrollTop).toBeCloseTo(lineTop(3));
    const preview = () => fireEvent.click(scroller('[data-qa="g-md-markup-preview-button"]'));
    preview();
    expect(scroller('.g-md-editor-component__preview-wrapper .preview')).toBeTruthy();
    const previewArea = scroller('.g-md-editor-component__preview-wrapper');
    expect(previewArea.scrollTop).toBeCloseTo(310);
    previewArea.scrollTop = 620;
    preview();
    expect(area.scrollTop).toBeCloseTo(lineTop(5));
    await switchEditor('wysiwyg');
    await waitFor(() => expect(area.scrollTop).toBeCloseTo(400));
    expect(editor.getValue()).toBe(draft);
  });

  it('keeps the correct repeated paragraph and its offset in both directions', () => {
    mockLayout();
    const editor = openDocument(false, {markup: draft});
    const visual = scroller('.main__editor');
    visual.scrollTop = 612;
    editor.setReading(true);
    const reader = scroller('.reader__body');
    expect(reader.scrollTop).toBeCloseTo(942);
    reader.scrollTop = 615;
    editor.setReading(false);
    expect(visual.scrollTop).toBeCloseTo(395);
    expect(editor.getValue()).toBe(draft);
    expect(editor.onDirtyChange.mock.calls).not.toContainEqual([true]);
  });

  it('ignores a hidden paragraph overlapping the first visible line after scrolling in the reader', () => {
    mockLayout();
    const markup = ['# Start', '{% cut "Reasons" %}', 'Hidden', '{% endcut %}', 'Visible', 'End'].join('\n\n');
    const editor = openDocument(false, {markup});
    const visual = scroller('.main__editor');
    editor.setReading(true);
    const reader = scroller('.reader__body');
    const hidden = scroller('.preview details:not([open]) .yfm-cut-content p');
    expect(hidden.getBoundingClientRect().height).toBe(120);
    const visible = within(reader).getByText('Visible');
    reader.scrollTop = visible.getBoundingClientRect().top - 40 + 7;
    editor.setReading(false);
    expect(visual.querySelector('.yfm-cut-open')).toBeNull();
    expect(within(visual).getByText('Visible').getBoundingClientRect().top).toBe(33);
  });

  it('keeps an unchanged position across repeated round trips, including unmapped gaps', () => {
    mockLayout();
    const editor = openDocument(false, {markup: draft});
    const visual = scroller('.main__editor');
    visual.scrollTop = 481;
    for (let i = 0; i < 3; i++) {
      editor.setReading(true);
      expect(scroller('.reader__body').scrollTop).toBe(811);
      editor.setReading(false);
      expect(visual.scrollTop).toBe(481);
    }
  });

  it('preserves the start and end even with different document heights', () => {
    mockLayout();
    const editor = openDocument(false, {markup: draft});
    const visual = scroller('.main__editor');
    visual.scrollTop = 900;
    editor.setReading(true);
    expect(scroller('.reader__body').scrollTop).toBe(1500);
    scroller('.reader__body').scrollTop = 0;
    editor.setReading(false);
    expect(visual.scrollTop).toBe(0);
  });

  it('uses relative progress where no mapped block is visible', () => {
    mockLayout();
    const editor = openDocument(false, {markup: 'Only content'});
    scroller('.main__editor').scrollTop = 450;
    editor.setReading(true);
    expect(scroller('.reader__body').scrollTop).toBe(750);
  });
});
