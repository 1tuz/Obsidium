import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { ChevronDown } from 'lucide';
import { Dropdown } from '../Common/Dropdown';
import { Icon } from '../Common/Icon';
import { IconButton } from '../Common/IconButton';
import { Menu, type MenuItem, type MenuPosition } from '../Common/Menu';
import { useHorizontalWheelScroll } from '../Common/useHorizontalWheelScroll';
import { t } from '../../i18n';
import { isMacOs } from '../../modules/platform';
import { isBasePath, isMarkdownPath } from '../../modules/documents/fileGateway';
import { TitlebarTab, getTabTitle, type TabFileActions } from './TitlebarTab';
import { fileActionItems } from './fileActionItems';
import { isCompactTabStrip, useElementWidth } from './tabStripOverflow';
import { useTabStrip } from './useTabStrip';
import './Titlebar.css';

interface TitlebarProps {
  paneId?: string;
  tabItems?: Array<{ tabId: string; path: string }>;
  activeTabId?: string | null;
  activeFile?: string | null;
  openFiles?: string[];
  renamingPath?: string | null;
  tabActions?: TabFileActions;
  onSelect?: (path: string, tabId?: string) => void;
  onClose?: (path: string, tabId?: string) => void;
  onNewTab?: () => void;
  onReorder?: (from: number, to: number) => void;
  leadingInset?: boolean;
  rightSidebarOpen?: boolean;
  onToggleRightSidebar?: () => void;
  onSplitHorizontal?: () => void;
  onSplitVertical?: () => void;
  onClosePane?: () => void;
  onMoveTab?: (tabId: string, paneId: string, beforeTabId: string | null) => void;
}

export function Titlebar({
  paneId = 'main',
  tabItems,
  activeTabId,
  activeFile,
  openFiles = [],
  renamingPath = null,
  tabActions,
  onSelect,
  onClose,
  onNewTab,
  onReorder,
  leadingInset = false,
  rightSidebarOpen = true,
  onToggleRightSidebar,
  onSplitHorizontal,
  onSplitVertical,
  onClosePane,
  onMoveTab,
}: TitlebarProps) {
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const tabsHostRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLSpanElement | null>(null);
  const compactActionsRef = useRef<HTMLSpanElement | null>(null);
  const [tabListPosition, setTabListPosition] = useState<MenuPosition | null>(null);
  const [compactActionsMenu, setCompactActionsMenu] = useState<{ owner: string; position: MenuPosition } | null>(null);
  useTabStrip(tabsRef, (from, to) => onReorder?.(from, to), onMoveTab);
  useHorizontalWheelScroll(tabsRef, true, null);
  const tabs = tabItems ?? openFiles.map((path) => ({ tabId: '', path }));
  const tabsHostWidth = useElementWidth(tabsHostRef);
  const compact = isCompactTabStrip(tabsHostWidth);
  const compactActiveTab = tabs.find((tab) => tab.tabId && tab.tabId === activeTabId)
    ?? tabs.find((tab) => tab.path === activeFile)
    ?? tabs[0];
  const compactActionOwner = compactActiveTab ? `${compactActiveTab.tabId}\u0000${compactActiveTab.path}` : null;
  const visibleCompactActionsMenu = compact && compactActionOwner && compactActionsMenu?.owner === compactActionOwner
    ? compactActionsMenu
    : null;
  const compactRenaming = Boolean(compactActiveTab && renamingPath === compactActiveTab.path);
  const compactHasFileActions = Boolean(tabActions && compactActiveTab
    && (isMarkdownPath(compactActiveTab.path) || isBasePath(compactActiveTab.path)));
  const selectTab = (tab: { tabId: string; path: string }) => onSelect?.(tab.path, tab.tabId || undefined);

  useLayoutEffect(() => {
    if (!compact || !compactActionOwner || compactActionsMenu?.owner !== compactActionOwner) {
      setCompactActionsMenu(null);
    }
  }, [compact, compactActionOwner, compactActionsMenu?.owner]);

  const inset = !isMacOs() && !rightSidebarOpen ? 'q-titlebar--trailing-inset' : '';
  const leading = leadingInset ? 'q-titlebar--leading-inset' : '';

  const tabListItems: MenuItem[] = tabs.map((tab) => ({
    id: tab.tabId || tab.path,
    label: getTabTitle(tab.path),
    checked: activeTabId ? tab.tabId === activeTabId : tab.path === activeFile,
    onSelect: () => selectTab(tab),
  }));

  return (
    <div data-tauri-drag-region="deep" className={`q-titlebar ${inset} ${leading}`.trim()}>
      <div className="q-titlebar-tabs-host" ref={tabsHostRef} data-compact={compact ? '' : undefined}>
        {compact && (
          <>
            {compactRenaming && compactActiveTab ? (
              <TitlebarTab
                tabId={compactActiveTab.tabId || undefined}
                path={compactActiveTab.path}
                isActive
                renaming
                actions={tabActions}
                onSelect={() => selectTab(compactActiveTab)}
                onClose={(path) => onClose?.(path, compactActiveTab.tabId || undefined)}
              />
            ) : (
              <Dropdown
                value={compactActiveTab?.tabId || compactActiveTab?.path || ''}
                options={tabs.map((tab) => ({ value: tab.tabId || tab.path, label: getTabTitle(tab.path) }))}
                onChange={(tabValue) => {
                  const tab = tabs.find((item) => (item.tabId || item.path) === tabValue);
                  setCompactActionsMenu(null);
                  if (tab) selectTab(tab);
                }}
                ariaLabel={t('tabs.openTabs')}
              />
            )}
            {compactActiveTab && onClose && !compactRenaming && (
              <IconButton
                label={t('tabs.closeNamed', { title: getTabTitle(compactActiveTab.path) })}
                size="medium"
                className="q-titlebar-compact-close"
                onClick={() => onClose(compactActiveTab.path, compactActiveTab.tabId || undefined)}
              >
                <Icon icon="x" />
              </IconButton>
            )}
            {compactHasFileActions && !compactRenaming && (
              <span ref={compactActionsRef}>
                <IconButton
                  label={t('tabs.actions')}
                  size="medium"
                  className="q-titlebar-compact-actions"
                  aria-expanded={Boolean(visibleCompactActionsMenu)}
                  aria-haspopup="menu"
                  onClick={(event: MouseEvent<HTMLButtonElement>) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const position = { top: rect.bottom + 4, left: rect.left };
                    setCompactActionsMenu((current) => current?.owner === compactActionOwner
                      ? null
                      : { owner: compactActionOwner!, position });
                  }}
                >
                  <Icon icon="more-horizontal" />
                </IconButton>
              </span>
            )}
          </>
        )}
        <div
          className="q-titlebar-tabs"
          ref={tabsRef}
          data-pane-id={paneId}
          hidden={compact}
        >
          {tabs.map((tab) => (
            <TitlebarTab
              key={tab.tabId || tab.path}
              tabId={tab.tabId || undefined}
              path={tab.path}
              isActive={activeTabId ? tab.tabId === activeTabId : tab.path === activeFile}
              renaming={renamingPath === tab.path}
              actions={tabActions}
              onSelect={(selectedPath) => onSelect?.(selectedPath, tab.tabId || undefined)}
              onClose={(closedPath) => onClose?.(closedPath, tab.tabId || undefined)}
            />
          ))}
        </div>
      </div>

      <IconButton
        label={t('tabs.newTab')}
        size="medium"
        className="q-titlebar-new-tab"
        onClick={onNewTab}
      >
        <Icon icon="plus" />
      </IconButton>

      {!compact && (
        <span ref={tabListRef}>
          <IconButton
            label={t('tabs.openTabs')}
            size="medium"
            className="q-titlebar-tab-list"
            aria-expanded={Boolean(tabListPosition)}
            aria-haspopup="listbox"
            onClick={(event: MouseEvent<HTMLButtonElement>) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setTabListPosition((current) => (current ? null : { top: rect.bottom + 4, left: rect.left }));
            }}
          >
            <Icon icon={ChevronDown} />
          </IconButton>
        </span>
      )}

      {onSplitHorizontal && (
        <IconButton label={t('titlebar.splitSide')} size="medium" onClick={onSplitHorizontal}>
          <Icon icon="split-horizontal" />
        </IconButton>
      )}
      {onSplitVertical && (
        <IconButton label={t('titlebar.splitBelow')} size="medium" onClick={onSplitVertical}>
          <Icon icon="split-vertical" />
        </IconButton>
      )}
      {onClosePane && (
        <IconButton label={t('titlebar.closePane')} size="medium" onClick={onClosePane}>
          <Icon icon="x" />
        </IconButton>
      )}

      <div className="q-titlebar-menu-wrapper">
        {onToggleRightSidebar && (
          <IconButton
            label={rightSidebarOpen ? t('titlebar.hideRightSidebar') : t('titlebar.showRightSidebar')}
            size="medium"
            aria-expanded={rightSidebarOpen}
            onClick={onToggleRightSidebar}
          >
            <Icon icon={rightSidebarOpen ? 'panel-right-close' : 'panel-right-open'} />
          </IconButton>
        )}
      </div>

      <Menu
        open={Boolean(tabListPosition)}
        position={tabListPosition}
        items={tabListItems}
        role="listbox"
        showCheck
        ariaLabel={t('tabs.openTabs')}
        excludeRef={tabListRef}
        onClose={() => setTabListPosition(null)}
      />
      <Menu
        open={Boolean(visibleCompactActionsMenu)}
        position={visibleCompactActionsMenu?.position ?? null}
        items={compactActiveTab && tabActions ? fileActionItems(tabActions, compactActiveTab.path) : []}
        ariaLabel={t('tabs.actions')}
        excludeRef={compactActionsRef}
        onClose={() => setCompactActionsMenu(null)}
      />
    </div>
  );
}
