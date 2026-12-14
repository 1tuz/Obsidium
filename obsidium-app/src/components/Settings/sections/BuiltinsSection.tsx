import { useState } from 'react';
import { NumberControl } from '../controls/NumberControl';
import { searchKnowledgeBase } from '../../../modules/search/gateway';
import { Switch } from '../../Common/Switch';
import { Dropdown } from '../../Common/Dropdown';
import { ColorControl } from '../controls/ColorControl';
import { Button } from '../../Common/Button';
import { t } from '../../../i18n';
import {
  DEFAULT_BUILTINS,
  type BuiltinPluginSettings,
} from '../../../modules/settings';
import { Row } from '../Row';
import { Section } from '../Section';
import type { SettingsSectionProps } from '../types';

export function BuiltinsSection({ config, onChange, workspacePath = null }: SettingsSectionProps & { workspacePath?: string | null }) {
  const [hybridStatus, setHybridStatus] = useState<'idle' | 'working' | 'indexing' | 'ready' | 'not_allowed' | 'fallback'>('idle');
  const search = config.search;
  const patchSearch = (value: Partial<typeof search>) => onChange({ ...config, search: { ...search, ...value } });
  const reindex = async () => {
    if (!workspacePath) return;
    setHybridStatus('working');
    try {
      const response = await searchKnowledgeBase(workspacePath, '', 1, true);
      setHybridStatus(response.hybridStatus === 'indexing' ? 'indexing' : response.hybridStatus === 'not_allowed' ? 'not_allowed' : response.hybridFallback ? 'fallback' : 'ready');
    } catch {
      setHybridStatus('fallback');
    }
  };
  const builtins = { ...DEFAULT_BUILTINS, ...config.builtins };
  const patch = (value: Partial<BuiltinPluginSettings>) => onChange({
    ...config,
    builtins: { ...builtins, ...value },
  });
  const colors = builtins.highlightColors ?? DEFAULT_BUILTINS.highlightColors;
  const patchColors = (next: string[]) => patch({ highlightColors: next });

  return (
    <>
      <Section title={t('settings.builtins.section')}>
        <Row
          label={t('settings.builtins.toolbar')}
          description={t('settings.builtins.toolbarHint')}
        >
          <Switch
            checked={builtins.editingToolbar}
            label={t('settings.builtins.toolbar')}
            onChange={(editingToolbar) => patch({ editingToolbar })}
          />
        </Row>
        {builtins.editingToolbar ? (
          <Row label={t('settings.builtins.toolbarPosition')}>
            <Dropdown
              ariaLabel={t('settings.builtins.toolbarPosition')}
              value={builtins.toolbarPosition}
              options={[
                { value: 'top', label: t('settings.builtins.top') },
                { value: 'selection', label: t('settings.builtins.selection') },
              ]}
              onChange={(toolbarPosition) => patch({
                toolbarPosition: toolbarPosition as BuiltinPluginSettings['toolbarPosition'],
              })}
            />
          </Row>
        ) : null}
        <Row label={t('settings.builtins.highlightr')} description={t('settings.builtins.highlightrHint')}>
          <Switch checked={builtins.highlightr ?? true}
            label={t('settings.builtins.highlightr')}
            onChange={(highlightr) => patch({ highlightr })} />
        </Row>
        <Row label={t('settings.builtins.outliner')} description={t('settings.builtins.outlinerHint')}>
          <Switch checked={builtins.outliner ?? true}
            label={t('settings.builtins.outliner')}
            onChange={(outliner) => patch({ outliner })} />
        </Row>
        <Row label={t('settings.builtins.iconize')} description={t('settings.builtins.iconizeHint')}>
          <Switch checked={builtins.iconize ?? true}
            label={t('settings.builtins.iconize')}
            onChange={(iconize) => patch({ iconize })} />
        </Row>
        <Row label={t('settings.builtins.kanban')}
          description={t('settings.builtins.kanbanHint')}>
          <Switch
            checked={builtins.kanban}
            label={t('settings.builtins.kanban')}
            onChange={(kanban) => patch({ kanban })}
          />
        </Row>
        <Row label={t('settings.builtins.panes')} description={t('settings.builtins.panesHint')}>
          <Switch
            checked={builtins.panes}
            label={t('settings.builtins.panes')}
            onChange={(panes) => patch({ panes })}
          />
        </Row>
      </Section>
      <Section title={t('settings.hybrid.title')}>
        <Row label={t('settings.hybrid.enable')} description={t('settings.hybrid.hint')}>
          <Switch checked={search?.hybridEnabled ?? false} label={t('settings.hybrid.enable')}
            onChange={(hybridEnabled) => patchSearch({ hybridEnabled })} />
        </Row>
        {search?.hybridEnabled && <>
          <Row label={t('settings.hybrid.auto')}>
            <Switch checked={search.hybridAutoIndex ?? true} label={t('settings.hybrid.auto')}
              onChange={(hybridAutoIndex) => patchSearch({ hybridAutoIndex })} />
          </Row>
          <Row label={t('settings.hybrid.idle')}>
            <NumberControl value={search.hybridIdleSeconds ?? 60} min={5} max={600}
              ariaLabel={t('settings.hybrid.idle')}
              onChange={(hybridIdleSeconds) => patchSearch({ hybridIdleSeconds: Math.round(hybridIdleSeconds) })} />
          </Row>
          <Row label={t('settings.hybrid.index')} description={t(`settings.hybrid.${hybridStatus === 'idle' ? 'idleStatus' : hybridStatus}`)}>
            <Button size="xs" disabled={!workspacePath || hybridStatus === 'working'} onClick={() => void reindex()}>
              {t('settings.hybrid.reindex')}
            </Button>
          </Row>
        </>}
      </Section>
      {builtins.highlightr !== false && <Section title={t('settings.builtins.palette')}>
        {colors.map((color, index) => <Row key={`${index}-${color}`}
          label={t('settings.builtins.color', { index: index + 1 })}>
          <ColorControl ariaLabel={t('settings.builtins.color', { index: index + 1 })}
            value={color} onChange={(next) => {
              patchColors(colors.map((entry, i) => i === index ? next : entry));
            }} />
          <Button size="xs" variant="ghost" disabled={index === 0}
            onClick={() => {
              const next = [...colors];
              [next[index - 1], next[index]] = [next[index], next[index - 1]];
              patchColors(next);
            }}>{t('settings.builtins.moveUp')}</Button>
          <Button size="xs" variant="ghost" disabled={colors.length <= 1}
            onClick={() => patchColors(colors.filter((_, i) => i !== index))}>
            {t('settings.builtins.removeColor')}</Button>
        </Row>)}
        {colors.length < 24 && <Row label={t('settings.builtins.addColor')}>
          <Button size="xs" onClick={() => patchColors([...colors, '#ffe96b'])}>
            {t('settings.builtins.addColor')}</Button>
        </Row>}
      </Section>}
    </>
  );
}
