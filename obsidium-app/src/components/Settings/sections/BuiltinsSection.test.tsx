// @vitest-environment happy-dom
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../modules/settings';
import { mountDom, type MountedDom } from '../../../testing/mountDom';
import { BuiltinsSection } from './BuiltinsSection';
import { searchKnowledgeBase } from '../../../modules/search/gateway';

vi.mock('../../../modules/search/gateway', () => ({ searchKnowledgeBase: vi.fn() }));

describe('BuiltinsSection', () => {
  let renderer: MountedDom | null = null;

  afterEach(() => {
    if (renderer) act(() => renderer?.unmount());
    renderer = null;
  });

  it('enables hybrid search and preserves existing search settings', () => {
    const config = { builtins: {}, search: { candidatePoolSize: 256, maxQueryTerms: 64, synonymGroups: [] } } as unknown as AppConfig;
    const onChange = vi.fn();
    act(() => { renderer = mountDom(<BuiltinsSection config={config} onChange={onChange} />); });
    const toggle = [...renderer!.container.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
      .find((button) => button.getAttribute('aria-label') === 'Enable hybrid search')!;
    act(() => toggle.click());
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      search: expect.objectContaining({ hybridEnabled: true, candidatePoolSize: 256 }),
    }));
  });

  it.each([
    ['indexing', 'Indexing started'],
    ['not_allowed', 'Indexing is not allowed'],
  ] as const)('reports reindex status %s', async (status, message) => {
    vi.mocked(searchKnowledgeBase).mockResolvedValueOnce({ hybridFallback: true, hybridStatus: status } as never);
    const config = { builtins: {}, search: { hybridEnabled: true } } as unknown as AppConfig;
    act(() => { renderer = mountDom(<BuiltinsSection config={config} workspacePath="/vault" onChange={vi.fn()} />); });
    expect(renderer!.container.querySelector('[aria-label="Unload model after idle time, sec."]')).not.toBeNull();
    const button = [...renderer!.container.querySelectorAll('button')].find((item) => item.textContent === 'Reindex')!;
    await act(async () => { button.click(); await Promise.resolve(); });
    expect(searchKnowledgeBase).toHaveBeenCalledWith('/vault', '', 1, true);
    expect(renderer!.container.textContent).toContain(message);
  });

  it('allows the Kanban feature to be enabled', () => {
    const config = { builtins: { editingToolbar: true, kanban: false, toolbarPosition: 'top' } } as AppConfig;
    const onChange = vi.fn();
    act(() => { renderer = mountDom(<BuiltinsSection config={config} onChange={onChange} />); });

    const toggle = [...renderer!.container.querySelectorAll<HTMLButtonElement>('[role="switch"]')]
      .find((button) => button.getAttribute('aria-label') === 'Kanban')!;
    expect(toggle.disabled).toBe(false);
    act(() => toggle.click());
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      builtins: expect.objectContaining({ kanban: true }),
    }));
  });
});
