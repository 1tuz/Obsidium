// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { foldCode, foldable, foldedRanges } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { blockFoldExtension, blockFoldRange } from './fold';

function state(source: string): EditorState {
  return EditorState.create({ doc: source, extensions: [blockFoldExtension()] });
}

function lineStart(source: string, line: number): number {
  const lines = source.split('\n');
  return lines.slice(0, line - 1).reduce((sum, entry) => sum + entry.length + 1, 0);
}

describe('blockFoldRange', () => {
  it('folds a heading section through deeper subsections to the next heading of the same level', () => {
    const source = '# One\n\nbody\n\n## Two\n\ntail';
    expect(blockFoldRange(state(source), 0)).toEqual({ from: 5, to: source.length });
  });

  it('folds an inner heading section up to the next heading boundary', () => {
    const source = '# One\n\nbody\n\n## Two\n\ntail\n\n# Three';
    const heading = source.indexOf('## Two');
    const sectionEnd = source.indexOf('tail') + 'tail'.length;
    expect(blockFoldRange(state(source), heading)).toEqual({ from: heading + '## Two'.length, to: sectionEnd });
    expect(blockFoldRange(state(source), 0)).toEqual({ from: 5, to: sectionEnd });
  });

  it('skips headings immediately followed by a heading of the same or higher level', () => {
    const source = '# One\n\n# Two\n\ntail';
    expect(blockFoldRange(state(source), 0)).toBeNull();
    expect(blockFoldRange(state(source), source.indexOf('# Two'))).not.toBeNull();
  });

  it('includes a trailing empty section heading inside the parent fold', () => {
    const source = '# One\n\n## Two';
    expect(blockFoldRange(state(source), 0)).toEqual({ from: 5, to: source.length });
    expect(blockFoldRange(state(source), source.indexOf('## Two'))).toBeNull();
  });

  it('folds a closed toggle callout body', () => {
    const source = '> [!note]- Title\n> body line';
    expect(blockFoldRange(state(source), 0))
      .toEqual({ from: source.indexOf('\n'), to: source.length });
  });

  it('does not fold open callouts', () => {
    const source = '> [!note] Title\n> body line';
    expect(blockFoldRange(state(source), 0)).toBeNull();
  });

  it('folds a code fence between the opening and closing fence lines', () => {
    const source = '```js\nconst a = 1;\nconst b = 2;\n```';
    expect(blockFoldRange(state(source), 0))
      .toEqual({ from: '```js'.length, to: source.length - '```'.length - 1 });
  });

  it('never folds empty ranges or unterminated fences', () => {
    expect(blockFoldRange(state('```\ncode'), 0)).toBeNull();
    expect(blockFoldRange(state('```'), 0)).toBeNull();
    expect(blockFoldRange(state('> [!note]- Title'), 0)).toBeNull();
  });

  it('does not fold paragraphs, tables or frontmatter', () => {
    const source = '---\ntitle: x\n---\n\n| A | B |\n| --- | --- |\n| a | b |\n\nplain text';
    const doc = state(source);
    for (const line of [1, 5, 6, 7, 9]) {
      expect(blockFoldRange(doc, lineStart(source, line))).toBeNull();
    }
  });
});

describe('blockFoldExtension foldService', () => {
  it('exposes heading folds through foldable()', () => {
    const source = '# One\n\nbody\n\n## Two';
    expect(foldable(state(source), 0, 5)).toEqual({ from: 5, to: source.length });
  });

  it('folds a heading section via the foldCode command', () => {
    const source = '# One\n\nbody\n\n## Two';
    const view = new EditorView({
      state: state(source),
      parent: document.body,
    });
    view.dispatch({ selection: EditorSelection.cursor(0) });
    expect(foldCode(view)).toBe(true);
    const folded = foldedRanges(view.state);
    let seen: { from: number; to: number } | null = null;
    folded.between(0, source.length, (from, to) => { seen = { from, to }; });
    expect(seen).toEqual({ from: 5, to: source.length });
    view.destroy();
  });
});

describe('blockFoldExtension inline markers', () => {
  function mount(source: string): EditorView {
    return new EditorView({
      state: state(source),
      parent: document.body,
    });
  }

  it('renders fold markers in the pane overlay layer', () => {
    const source = '# One\n\nbody\n\n## Two';
    const view = mount(source);
    const markers = document.querySelectorAll('.q-block-fold');
    expect(markers.length).toBeGreaterThan(0);
    expect(view.dom.querySelector('.cm-foldGutter')).toBeNull();
    expect(view.scrollDOM.querySelector('.q-block-fold')).toBeNull();
    view.destroy();
    expect(document.querySelectorAll('.q-block-fold').length).toBe(0);
  });

  it('toggles a fold when the inline marker is clicked', () => {
    const source = '# One\n\nbody\n\n## Two';
    const view = mount(source);
    const marker = document.querySelector<HTMLElement>('.q-block-fold')!;
    marker.click();
    let seen: { from: number; to: number } | null = null;
    foldedRanges(view.state).between(0, source.length, (from, to) => { seen = { from, to }; });
    expect(seen).toEqual({ from: 5, to: source.length });
    document.querySelector<HTMLElement>('.q-block-fold')!.click();
    expect(foldedRanges(view.state).size).toBe(0);
    view.destroy();
  });

  it('updates visible heading, callout and code markers while scrolling and folding', async () => {
    const source = '# One\n\nbody\n\n> [!note]- Title\n> content\n\n```js\ncode\n```\n\n# Last\n\ntail';
    const view = mount(source);
    const positions = [0, source.indexOf('> [!note]'), source.indexOf('```js'), source.indexOf('# Last')];
    let visible = 0;
    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 20 } as DOMRect);
    vi.spyOn(view, 'lineBlockAt').mockImplementation((pos) => ({ top: pos === positions[visible] ? 10 : 100 } as ReturnType<EditorView['lineBlockAt']>));
    const scroll = async () => {
      view.scrollDOM.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    };
    for (visible = 0; visible < positions.length; visible += 1) {
      await scroll();
      const markers = document.querySelectorAll<HTMLElement>('.q-block-fold');
      expect(markers).toHaveLength(1);
      expect(Number(markers[0]!.dataset.blockFrom)).toBe(positions[visible]);
      markers[0]!.click();
      view.dispatch({ selection: EditorSelection.cursor(positions[visible]!) });
      await scroll();
      expect(document.querySelector<HTMLElement>('.q-block-fold')!.dataset.folded).toBe('true');
      document.querySelector<HTMLElement>('.q-block-fold')!.click();
    }
    view.destroy();
  });

  it('measures only candidates in visible ranges, once each', async () => {
    const source = Array.from({ length: 200 }, (_, index) => `# Heading ${index}\n\nbody`).join('\n\n');
    const view = mount(source);
    const first = source.indexOf('# Heading 80\n');
    const second = source.indexOf('# Heading 81\n');
    const end = source.indexOf('# Heading 82\n');
    vi.spyOn(view, 'visibleRanges', 'get').mockReturnValue([{ from: first, to: end - 1 }]);
    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 20 } as DOMRect);
    const measure = vi.spyOn(view, 'lineBlockAt').mockReturnValue({ top: 10 } as ReturnType<EditorView['lineBlockAt']>);
    view.scrollDOM.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(measure.mock.calls.map(([pos]) => pos)).toEqual([first, second]);
    expect(document.querySelectorAll('.q-block-fold')).toHaveLength(2);
    view.destroy();
  });

  it('does not show a nested heading hidden by a folded section', async () => {
    const source = '# One\n\nbody\n\n## Nested\n\ncontent\n\n# Next\n\ntail';
    const view = mount(source);
    document.querySelector<HTMLElement>('.q-block-fold')!.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const nested = source.indexOf('## Nested');
    expect([...document.querySelectorAll<HTMLElement>('.q-block-fold')].map((marker) => Number(marker.dataset.blockFrom))).not.toContain(nested);
    view.destroy();
  });

  it('renders the folded placeholder without a background or border', () => {
    const source = '# One\n\nbody\n\n## Two';
    const view = mount(source);
    document.querySelector<HTMLElement>('.q-block-fold')!.click();
    const placeholder = view.dom.querySelector<HTMLElement>('.q-block-fold-placeholder');
    expect(placeholder).not.toBeNull();
    const style = getComputedStyle(placeholder!);
    expect(style.backgroundColor).toBe('');
    expect(style.borderStyle).toBe('');
    expect(style.fontWeight).not.toBe('400');
    view.destroy();
  });
});

describe('code fence folding boundaries', () => {
  it('refuses to fold a block whose last line does not close the opener', () => {
    for (const source of ['```\ncode\n```js', '```\ncode\n```` trailing', '~~~\ncode\n```']) {
      expect(blockFoldRange(state(source), 0)).toBeNull();
    }
  });

  it('folds a closed fence at exact offsets', () => {
    const source = '~~~~js\nconst a = 1;\n~~~~';
    expect(blockFoldRange(state(source), 0))
      .toEqual({ from: '~~~~js'.length, to: source.length - '~~~~'.length - 1 });
  });
});
