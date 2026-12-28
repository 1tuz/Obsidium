// @vitest-environment happy-dom
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { history, undo } from '@codemirror/commands';
import { describe, expect, it, vi } from 'vitest';
import { syncedExtension } from './synced';

vi.mock('../../../../modules/blocks/syncedStore', () => ({
  ensureSyncedLoaded: () => Promise.resolve(),
  detachSyncedBlock: vi.fn(),
  getSyncedBlock: () => null,
  lastSeenRevision: () => null,
  markSyncedSeen: vi.fn(),
  updateSyncedBlock: vi.fn(),
}));

describe('synced blocks', () => {
  it('detects partial markers and keeps decorations through selection changes and undo', () => {
    const view = new EditorView({ state: EditorState.create({ doc: 'text\n', extensions: [history(), syncedExtension({ enabled: true, path: () => 'note.md' })] }) });
    const insert = (text: string) => view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
    insert('<!-- obsidium-sy');
    insert('nc:id -->\nbody\n<!-- /obsidium-sync -->');
    expect(view.dom.querySelector('.q-block-synced-badge')).not.toBeNull();
    view.dispatch({ selection: { anchor: 1 } });
    expect(view.dom.querySelector('.q-block-synced-badge')).not.toBeNull();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'plain' } });
    expect(view.dom.querySelector('.q-block-synced-badge')).toBeNull();
    undo(view);
    expect(view.dom.querySelector('.q-block-synced-badge')).not.toBeNull();
    view.destroy();
  });

  it('detects a marker formed by deleting text between its parts', () => {
    const doc = '<!-- obsidium-XXsync:id -->\nbody\n<!-- /obsidium-sync -->';
    const view = new EditorView({ state: EditorState.create({ doc, extensions: syncedExtension({ enabled: true, path: () => 'note.md' }) }) });
    expect(view.dom.querySelector('.q-block-synced-badge')).toBeNull();
    const from = doc.indexOf('XX');
    view.dispatch({ changes: { from, to: from + 2 } });
    expect(view.dom.querySelector('.q-block-synced-badge')).not.toBeNull();
    view.destroy();
  });

  it('does not materialize a large document on ordinary input', () => {
    const [field] = syncedExtension({ enabled: true, path: () => 'note.md' }) as Extension[];
    const state = EditorState.create({ doc: 'a'.repeat(1024 * 1024), extensions: [field!] });
    const toString = vi.spyOn(Object.getPrototypeOf(state.doc), 'toString');
    try {
      state.update({ changes: { from: 500_000, insert: 'x' } }).state;
      expect(toString).not.toHaveBeenCalled();
    } finally {
      toString.mockRestore();
    }
  });
});
