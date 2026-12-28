import React from 'react';
import {GalleryProvider} from '@gravity-ui/components';
import {MarkdownViewer, revealYfmElement} from '@gravity-ui/markdown-viewer';
import {FilesGallery, YfmCodeBlockActions} from '@gravity-ui/markdown-viewer/extensions';
import {YfmLatex} from '@gravity-ui/markdown-viewer-yfm-latex-extension';
import {YfmMermaid} from '@gravity-ui/markdown-viewer-yfm-mermaid-extension';
import hljs from 'highlight.js/lib/common';
import {transform as foldingHeadings} from '@diplodoc/folding-headings-extension';
import '@diplodoc/folding-headings-extension/runtime';
import transform, {createHighlightJsHighlighter} from '@diplodoc/transform/browser';
import {transform as latex} from '@diplodoc/latex-extension';
import {transform as mermaid} from '@diplodoc/mermaid-extension';
import '@diplodoc/tabs-extension/runtime';
import '@diplodoc/cut-extension/runtime';
import {previewSourceLines} from './sourceLines';
import {preparePreviewImages, PreviewImages} from './documentImages';

const highlighter = createHighlightJsHighlighter(hljs);

function renderDocument(markup: string) {
  try {
    const {result} = transform(markup, {
      needTitle: false,
      highlighter,
      allowHTML: true,
      linkify: true,
      breaks: true,
      pluginConfiguration: {
        plugins: [
          {id: 'folding-headings', plugin: foldingHeadings({bundle: false})},
          {id: 'latex', plugin: (md) => md.use(latex({bundle: false, validate: false}), {output: ''})},
          {id: 'mermaid', plugin: (md) => md.use(mermaid({bundle: false}), {output: ''})},
          {id: 'preview-source-lines', plugin: previewSourceLines},
        ],
      },
    });
    return {...preparePreviewImages(result.html), meta: result.meta};
  } catch (error) {
    return {error: error instanceof Error ? error.message : String(error)};
  }
}

// Never navigate the editor webview away from an unsaved document.
function followLink(event: React.MouseEvent<HTMLDivElement>) {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!link || event.defaultPrevented) return;
  const href = link.getAttribute('href') ?? '';
  // The Tauri opener handles the original _blank click at the window boundary.
  if (/^https?:\/\//i.test(href)) return;
  event.preventDefault();
  if (href.startsWith('#')) {
    let id = href.slice(1);
    try { id = decodeURIComponent(id); } catch { /* use the literal anchor */ }
    revealYfmElement({id}, {root: event.currentTarget})?.scrollIntoView({block: 'start'});
  }
}

export function Preview({markup, split = false}: {markup: string; split?: boolean}) {
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null);
  const prepared = React.useMemo(() => renderDocument(markup), [markup]);
  // Gravity also needs a first line when the file is empty or all its
  // mapped blocks are inside closed cuts. Negative lines mean document start.
  const start = split ? <span className="line" data-line={-1} aria-hidden="true" /> : null;
  if ('error' in prepared) return <>{start}<pre role="alert">{prepared.error}</pre></>;
  return (
    <GalleryProvider>
      {start}
      <MarkdownViewer ref={setRoot} html={prepared.html} className="yfm preview" onClick={followLink}>
        <YfmLatex meta={prepared.meta} />
        <YfmMermaid meta={prepared.meta} />
        <YfmCodeBlockActions />
        <FilesGallery />
        <PreviewImages root={root} images={prepared.images} />
      </MarkdownViewer>
    </GalleryProvider>
  );
}
