import React from 'react';
import {revealYfmElement} from '@gravity-ui/markdown-viewer';

type Props = {
  root: React.RefObject<HTMLDivElement>;
  label: string;
  markup: string;
  onExit: () => void;
};

// Read the rendered document, without adding markup to the viewer or touching the editor.
function matches(root: HTMLElement, query: string) {
  const ranges: Range[] = [];
  if (!query) return ranges;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('button, [aria-hidden=true], .yfm-anchor, style, script')) continue;
    for (const match of (node.textContent ?? '').matchAll(pattern)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      ranges.push(range);
    }
  }
  return ranges;
}

export function ReaderSearch({root, label, markup, onExit}: Props) {
  const input = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState<string | null>(null);
  const [index, setIndex] = React.useState(0);
  const [results, setResults] = React.useState<Range[]>([]);

  React.useEffect(() => {
    setResults(root.current && query ? matches(root.current, query) : []);
    setIndex(0);
  }, [root, query, markup]);

  React.useEffect(() => {
    const range = results[index];
    const target = range?.startContainer.parentElement;
    if (!target || !root.current?.contains(target)) return;
    revealYfmElement(target, {root: root.current});
    target.scrollIntoView({block: 'center'});
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return () => {
      if (selection?.rangeCount && selection.getRangeAt(0) === range) selection.removeAllRanges();
    };
  }, [results, index, root]);

  React.useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.shiftKey && event.code === 'KeyP') {
        // Gravity's standalone Markdown preview would remove the reading toolbar.
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const find = mod && !event.altKey && !event.shiftKey && event.code === 'KeyF';
      if (!find && event.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], .g-popup_open [role="menu"], .g-md-settings-content')) return;
      if (event.target instanceof Element && event.target.closest('.document-outline') && !find) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (find) {
        setQuery((value) => value ?? '');
        input.current?.select();
      } else if (query !== null) {
        setQuery(null);
        root.current?.focus({preventScroll: true});
      } else {
        onExit();
      }
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onExit, query, root]);

  if (query === null) return null;
  return (
    <div className="reader-search" role="search">
      <input ref={input} autoFocus type="search" value={query} aria-label={label} placeholder={label}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !results.length || event.nativeEvent.isComposing) return;
          event.preventDefault();
          setIndex((value) => (value + (event.shiftKey ? -1 : 1) + results.length) % results.length);
        }} />
      <output>{results.length ? index + 1 : 0} / {results.length}</output>
      <button type="button" onClick={() => setQuery(null)}>Esc</button>
    </div>
  );
}
