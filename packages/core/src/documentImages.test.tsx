import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ThemeProvider} from '@gravity-ui/uikit';
import {Preview} from './Preview';
import {DocumentImagesContext, defaultImageLabels, defaultImageResolver, preparePreviewImages} from './documentImages';

afterEach(cleanup);

describe('document image preview', () => {
  it('does not put unresolved image sources into preview HTML', () => {
    const prepared = preparePreviewImages('<p>Before<img src="./assets/a.png" width="800" title="Diagram">After</p>');
    expect(prepared.html).not.toContain('<img');
    expect(prepared.html).toContain('Before<span data-document-image="0"></span>After');
    expect(prepared.images[0]).toMatchObject({src: './assets/a.png', width: '800', title: 'Diagram'});
  });

  it('renders local and URL images with dimensions and replaces failed loads with localized placeholders', async () => {
    const resolve = vi.fn((src: string) => src.startsWith('./') ? 'asset://localhost/docs/a.png' : src);
    const view = render(<DocumentImagesContext.Provider value={{resolve, labels: {
      unavailable: 'Изображение недоступно', retry: 'Повторить загрузку',
    }}}>
      <Preview markup={'![Local](./a.png "Diagram"){width="800"}\n\n[![Remote](https://example.com/a.png){width="400" height="300"}](https://example.com)'} />
    </DocumentImagesContext.Provider>, {wrapper: ThemeProvider});
    await waitFor(() => expect(view.container.querySelectorAll('img')).toHaveLength(2));
    const local = view.container.querySelector('img[alt="Local"]')!;
    const remote = view.container.querySelector('img[alt="Remote"]')!;
    expect(local.getAttribute('src')).toBe('asset://localhost/docs/a.png');
    expect(local.getAttribute('width')).toBe('800');
    expect(local.getAttribute('title')).toBe('Diagram');
    expect(remote.getAttribute('src')).toBe('https://example.com/a.png');
    expect(remote.getAttribute('height')).toBe('300');
    fireEvent.error(remote);
    expect(screen.getByText('Изображение недоступно: Remote')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Повторить загрузку'}));
    await waitFor(() => expect(view.container.querySelector('img[alt="Remote"]')).not.toBe(remote));
    expect(screen.queryByText('Изображение недоступно: Remote')).toBeNull();
  });

  it('updates image hosts when markup changes, and handles relative images in an unsaved document', async () => {
    const view = render(<Preview markup="![Before](https://example.com/before.png)" />, {wrapper: ThemeProvider});
    await screen.findByAltText('Before');
    view.rerender(<Preview markup='![After](./after.png){width="640"}' />);
    await screen.findByText('Image unavailable: After');
    expect(screen.queryByAltText('Before')).toBeNull();
    expect(view.container.querySelector('img[src="./after.png"]')).toBeNull();
  });

  it('retains embedded images but rejects paths without a platform resolver', () => {
    expect(defaultImageResolver('data:image/png;base64,AA==')).toBe('data:image/png;base64,AA==');
    expect(() => defaultImageResolver('./a.png')).toThrow();
    expect(() => defaultImageResolver('javascript:alert(1)')).toThrow();
    expect(defaultImageLabels.unavailable).toBe('Image unavailable');
  });
});

describe('rich YFM preview', () => {
  it('keeps the parent list item separate from its nested items and trailing blank line', () => {
    const markup = '- Parent\n  - First\n  - Second\n\nNext';
    const {container} = render(<Preview markup={markup} />, {wrapper: ThemeProvider});
    const ranges = Array.from(container.querySelectorAll('li'), (item) =>
      [item.dataset.line, item.dataset.sourceEnd]);
    expect(ranges).toEqual([['0', '1'], ['1', '2'], ['2', '3']]);
  });

  it('maps repeated blocks to separate source lines and keeps an anchor in an empty split preview', () => {
    const view = render(<Preview split markup={'# Intro\n\nOne\n\nOne'} />, {wrapper: ThemeProvider});
    const lines = () => Array.from(
      view.container.querySelectorAll<HTMLElement>('.line[data-line]'), (node) => node.dataset.line,
    );
    expect(lines()).toEqual(['-1', '0', '2', '4']);
    view.rerender(<Preview split markup="" />);
    expect(lines()).toEqual(['-1']);
  });

  it('keeps external links out of the editor webview and strips scripts', () => {
    const markup = '[Link](https://example.com/doc?a=1#notes)\n\n<script>alert(1)</script>';
    const {container} = render(<Preview markup={markup} />, {wrapper: ThemeProvider});
    const link = container.querySelector('a')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('href')).toBe('https://example.com/doc?a=1#notes');
    expect(container.querySelector('script')).toBeNull();
  });

  it('renders formatted text, code actions, formulas and Mermaid markup', async () => {
    const markup = [
      '# Intro', '', '**Bold** and $x^2$', '',
      '```js', 'const x = 1;', '```', '',
      '```mermaid', 'graph LR', 'A --> B', '```',
    ].join('\n');
    const {container} = render(<Preview markup={markup} />, {wrapper: ThemeProvider});
    expect(container.querySelector('h1')?.textContent).toContain('Intro');
    expect(container.querySelector('strong')?.textContent).toBe('Bold');
    expect(container.querySelector('pre code')?.textContent).toContain('const x = 1;');
    expect(container.querySelector('.mermaid[data-content]')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('.yfm-latex .katex')).toBeTruthy());
    expect(container.querySelectorAll('.g-md-v-yfm-code-block__actions button')).toHaveLength(2);
  });
});
