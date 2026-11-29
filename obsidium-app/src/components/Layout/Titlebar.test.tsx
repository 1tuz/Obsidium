// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n';
import { mountDom, type MountedDom } from '../../testing/mountDom';
import { emptyTabPath } from '../../modules/ui-state';
import { Titlebar } from './Titlebar';
import { isCompactTabStrip, TAB_STRIP_COMPACT_BELOW_PX } from './tabStripOverflow';

class ImmediateResizeObserver {
  static instances: ImmediateResizeObserver[] = [];
  private target: Element | null = null;

  constructor(private readonly callback: ResizeObserverCallback) {
    ImmediateResizeObserver.instances.push(this);
  }

  observe(target: Element) {
    this.target = target;
    this.resize(target.clientWidth);
  }

  resize(width: number) {
    if (!this.target) return;
    this.callback([{ target: this.target, contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }

  disconnect() {}
}

const TABS = [
  { tabId: 'a', path: 'notes/Alpha.md' },
  { tabId: 'b', path: 'notes/Beta.md' },
  { tabId: 'c', path: 'notes/Gamma.md' },
];

function stubPaneWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
}

describe('Titlebar', () => {
  let renderer: MountedDom | null = null;

  beforeEach(() => {
    ImmediateResizeObserver.instances = [];
    stubPaneWidth(800);
    vi.stubGlobal('ResizeObserver', ImmediateResizeObserver);
  });
  afterEach(() => {
    if (renderer) act(() => renderer?.unmount());
    renderer = null;
    vi.restoreAllMocks();
  });

  it('shows and invokes the right sidebar control', () => {
    const onToggleRightSidebar = vi.fn();

    act(() => {
      renderer = mountDom(<Titlebar onToggleRightSidebar={onToggleRightSidebar} />);
    });

    const button = renderer!.container.querySelector<HTMLButtonElement>(
      `[aria-label="${t('titlebar.hideRightSidebar')}"]`,
    );
    expect(button).not.toBeNull();
    expect(button?.closest('.q-titlebar-menu-wrapper')).not.toBeNull();

    act(() => button!.click());

    expect(onToggleRightSidebar).toHaveBeenCalledOnce();
  });

  it('closes a web page by its tab identity', () => {
    const onClose = vi.fn();
    const url = 'https://example.com/docs';

    act(() => {
      renderer = mountDom(
        <Titlebar tabItems={[{ tabId: 'web-tab', path: url }]} onClose={onClose} />,
      );
    });

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-tab-close')!.click());

    expect(onClose).toHaveBeenCalledWith(url, 'web-tab');
  });

  it('lists every open tab in the tab list menu and selects by tab identity', () => {
    const onSelect = vi.fn();

    act(() => {
      renderer = mountDom(<Titlebar tabItems={TABS} activeFile="notes/Beta.md" onSelect={onSelect} />);
    });

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-tab-list')!.click());

    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(options[1]?.getAttribute('aria-selected')).toBe('true');

    act(() => options[2]!.click());

    expect(onSelect).toHaveBeenCalledWith('notes/Gamma.md', 'c');
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('replaces the strip with a tab dropdown when the pane is too narrow', () => {
    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(<Titlebar tabItems={TABS} activeFile="notes/Alpha.md" />);
    });

    expect(renderer!.container.querySelector('.q-titlebar-tabs')?.hasAttribute('hidden')).toBe(true);
    expect(renderer!.container.querySelector('.q-titlebar-tab-list')).toBeNull();
    expect(renderer!.container.querySelector('.q-dropdown__label')?.textContent).toBe('Alpha');
  });

  it('keeps the strip node and its behavior bindings through compact width changes', () => {
    act(() => {
      renderer = mountDom(<Titlebar tabItems={TABS} activeFile="notes/Alpha.md" />);
    });
    const strip = renderer!.container.querySelector('.q-titlebar-tabs');
    const observer = ImmediateResizeObserver.instances[0];

    act(() => observer?.resize(TAB_STRIP_COMPACT_BELOW_PX - 1));
    expect(renderer!.container.querySelector('.q-dropdown__trigger')).not.toBeNull();
    expect(renderer!.container.querySelector('.q-titlebar-tabs')).toBe(strip);
    expect(strip?.hasAttribute('hidden')).toBe(true);

    act(() => observer?.resize(TAB_STRIP_COMPACT_BELOW_PX));
    expect(renderer!.container.querySelector('.q-dropdown__trigger')).toBeNull();
    expect(renderer!.container.querySelector('.q-titlebar-tabs')).toBe(strip);
    expect(strip?.hasAttribute('hidden')).toBe(false);
  });

  it('uses active tab identity when paths are duplicated in compact mode', () => {
    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(
        <Titlebar
          tabItems={[{ tabId: 'first', path: 'notes/Same.md' }, { tabId: 'second', path: 'notes/Same.md' }]}
          activeTabId="second"
          activeFile="notes/Same.md"
        />,
      );
    });

    expect(renderer!.container.querySelector('.q-dropdown__label')?.textContent).toBe('Same');
    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-dropdown__trigger')!.click());
    expect([...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) => option.getAttribute('aria-selected')))
      .toEqual(['false', 'true']);
  });

  it('marks only the active tab identity when paths are duplicated in the strip', () => {
    act(() => {
      renderer = mountDom(
        <Titlebar
          tabItems={[{ tabId: 'first', path: 'notes/Same.md' }, { tabId: 'second', path: 'notes/Same.md' }]}
          activeTabId="second"
          activeFile="notes/Same.md"
        />,
      );
    });

    const activeTabs = renderer!.container.querySelectorAll('.q-titlebar-tab.active');
    expect(activeTabs).toHaveLength(1);
    expect(activeTabs[0]?.getAttribute('data-tab-id')).toBe('second');
  });

  it('selects legacy openFiles entries by path in compact mode', () => {
    const onSelect = vi.fn();

    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(
        <Titlebar openFiles={['notes/Alpha.md', 'notes/Beta.md']} activeFile="notes/Alpha.md" onSelect={onSelect} />,
      );
    });

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-dropdown__trigger')!.click());
    const options = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    act(() => options[1]!.click());

    expect(onSelect).toHaveBeenCalledWith('notes/Beta.md', undefined);
  });

  it('closes and opens file actions for the active identity in compact mode', () => {
    const onClose = vi.fn();
    const actions = {
      startRename: vi.fn(),
      commitRename: vi.fn(),
      cancelRename: vi.fn(),
    };
    const tabs = [
      { tabId: 'first', path: 'notes/Same.md' },
      { tabId: 'second', path: 'notes/Same.md' },
    ];

    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(
        <Titlebar tabItems={tabs} activeTabId="second" activeFile="notes/Same.md" onClose={onClose} tabActions={actions} />,
      );
    });

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-compact-close')!.click());
    expect(onClose).toHaveBeenCalledWith('notes/Same.md', 'second');

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-compact-actions')!.click());
    const rename = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((item) => item.textContent?.includes(t('common.rename')));
    expect(rename).not.toBeUndefined();
    act(() => rename!.click());
    expect(actions.startRename).toHaveBeenCalledWith('notes/Same.md');

    act(() => renderer!.update(
      <Titlebar
        tabItems={tabs}
        activeTabId="second"
        activeFile="notes/Same.md"
        renamingPath="notes/Same.md"
        onClose={onClose}
        tabActions={actions}
      />,
    ));
    expect(renderer!.container.querySelector('.q-titlebar-tabs-host > .q-titlebar-tab .q-titlebar-tab-rename')).not.toBeNull();
  });

  it('keeps compact close available for an empty tab and omits file actions', () => {
    const onClose = vi.fn();
    const path = emptyTabPath('empty-tab');

    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(
        <Titlebar tabItems={[{ tabId: 'empty-tab', path }]} activeTabId="empty-tab" activeFile={path} onClose={onClose} />,
      );
    });

    expect(renderer!.container.querySelector('.q-titlebar-compact-actions')).toBeNull();
    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-compact-close')!.click());
    expect(onClose).toHaveBeenCalledWith(path, 'empty-tab');
  });

  it('closes the compact actions menu when the active tab changes', () => {
    const actions = {
      startRename: vi.fn(),
      commitRename: vi.fn(),
      cancelRename: vi.fn(),
    };
    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(
        <Titlebar tabItems={TABS} activeTabId="a" activeFile="notes/Alpha.md" tabActions={actions} />,
      );
    });

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-compact-actions')!.click());
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    act(() => renderer!.update(
      <Titlebar tabItems={TABS} activeTabId="b" activeFile="notes/Beta.md" tabActions={actions} />,
    ));

    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(renderer!.container.querySelector('.q-titlebar-compact-actions')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the compact actions menu on resize and does not reopen it when compact returns', () => {
    act(() => {
      stubPaneWidth(TAB_STRIP_COMPACT_BELOW_PX - 1);
      renderer = mountDom(<Titlebar tabItems={TABS} activeTabId="a" activeFile="notes/Alpha.md" tabActions={{
        startRename: () => {},
        commitRename: () => {},
        cancelRename: () => {},
      }} />);
    });
    const observer = ImmediateResizeObserver.instances[0];

    act(() => renderer!.container.querySelector<HTMLButtonElement>('.q-titlebar-compact-actions')!.click());
    expect(document.querySelector('[role="menu"]')).not.toBeNull();

    act(() => observer?.resize(TAB_STRIP_COMPACT_BELOW_PX));
    expect(document.querySelector('[role="menu"]')).toBeNull();

    act(() => observer?.resize(TAB_STRIP_COMPACT_BELOW_PX - 1));
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('keeps the strip while the pane has room for the tabs', () => {
    act(() => {
      renderer = mountDom(<Titlebar tabItems={TABS} activeFile="notes/Alpha.md" />);
    });

    expect(renderer!.container.querySelectorAll('.q-titlebar-tab')).toHaveLength(3);
    expect(renderer!.container.querySelector('.q-titlebar-tab-list')).not.toBeNull();
  });

  it('reserves room for the macOS traffic lights only when asked', () => {
    act(() => {
      renderer = mountDom(<Titlebar tabItems={TABS} leadingInset />);
    });
    expect(renderer!.container.querySelector('.q-titlebar')?.classList.contains('q-titlebar--leading-inset')).toBe(true);

    act(() => renderer!.update(<Titlebar tabItems={TABS} />));
    expect(renderer!.container.querySelector('.q-titlebar')?.classList.contains('q-titlebar--leading-inset')).toBe(false);
  });
});

describe('isCompactTabStrip', () => {
  it('is never compact before the strip has been measured', () => {
    expect(isCompactTabStrip(0)).toBe(false);
  });

  it('switches to compact below the threshold and stays a strip at it', () => {
    expect(isCompactTabStrip(TAB_STRIP_COMPACT_BELOW_PX - 1)).toBe(true);
    expect(isCompactTabStrip(TAB_STRIP_COMPACT_BELOW_PX)).toBe(false);
  });
});
