import { renderMarkdownToHtml } from '../../../obsidium-app/src/modules/export/markdownToHtml';
import { themePalettes } from '../../../obsidium-app/src/modules/theme';
import { bindMinimap } from './minimap';
import '../../../obsidium-app/vendor/foliate-js/view.js';

declare global {
  interface Window {
    Reader: { open(): void; save(key: string, value: string): void };
    restoreSettings: (palette: string, mode: string) => void;
    showDocument: (name: string, markdown: string) => void;
    showError: (message: string) => void;
    showBook: (name: string, data: string) => void;
  }
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const article = element<HTMLElement>('document');
let documentObserver: ResizeObserver | null = null;
const minimap = element<HTMLElement>('minimap');
const palette = element<HTMLSelectElement>('palette');
const mode = element<HTMLSelectElement>('mode');
const themeToggle = element<HTMLButtonElement>('theme-toggle');
const settingsBackdrop = element<HTMLElement>('settings-backdrop');
type BookView = HTMLElement & {
  open(file: File): Promise<void>; init(options: object): Promise<void>; close(): void;
  goTo(href: string): Promise<void>; goToFraction(fraction: number): Promise<void>;
  next(): Promise<void>; prev(): Promise<void>;
  getCFI(index: number, range: Range): string;
  renderer?: HTMLElement & { setStyles?(css: string): void; start: number; end: number; viewSize: number };
};
let book: BookView | null = null;
let revision = 0;
let pendingTarget: number | string | { direction: -1 | 1 } | null = null;
let seeking = false;
async function seekBook() {
  if (seeking) return;
  seeking = true;
  const startedAt = revision;
  try {
    while (book && pendingTarget !== null) {
      const current = book;
      const target = pendingTarget;
      pendingTarget = null;
      if (typeof target === 'number') await current.goToFraction(target);
      else if (typeof target === 'string') await current.goTo(target);
      else if (target.direction === 1) await current.next();
      else await current.prev();
    }
  } catch (error) {
    if (startedAt === revision) window.showError(`Не удалось перейти к странице: ${String(error)}`);
  } finally {
    seeking = false;
    if (book && pendingTarget !== null) void seekBook();
  }
}
const scroll = element<HTMLInputElement>('scroll');
scroll.addEventListener('input', () => {
  if (book) { pendingTarget = Number(scroll.value) / 1000; void seekBook(); }
  else article.scrollTop = Number(scroll.value) / 1000 * (article.scrollHeight - article.clientHeight);
});

for (const item of themePalettes) {
  const option = document.createElement('option');
  option.value = item.id;
  option.textContent = item.name;
  palette.add(option);
}
window.Reader ||= {
  open: () => { window.location.href = 'obsidium-reader://open'; },
  save: (key, value) => { window.location.href = `obsidium-reader://save?key=${encodeURIComponent(key)}&value=${encodeURIComponent(value)}`; },
};
palette.value = 'obsidium';
mode.value = 'system';
window.restoreSettings = (savedPalette, savedMode) => {
  palette.value = savedPalette || 'obsidium';
  if (!palette.value) palette.value = 'obsidium';
  mode.value = savedMode || 'system';
  if (!mode.value) mode.value = 'system';
  applyTheme();
};

function applyTheme() {
  const resolved = mode.value === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode.value;
  for (const token of ['background', 'text', 'accent']) {
    document.documentElement.style.setProperty(`--${token === 'background' ? 'bg' : token}`, `var(--q-palette-${palette.value}-${resolved}-${token})`);
  }
  document.documentElement.style.colorScheme = resolved;
  const nextMode = resolved === 'dark' ? 'light' : 'dark';
  themeToggle.textContent = nextMode === 'dark' ? 'Тёмная' : 'Светлая';
  themeToggle.setAttribute('aria-label', `Включить ${nextMode === 'dark' ? 'тёмную' : 'светлую'} тему`);
  if (book?.renderer?.setStyles) {
    const colors = getComputedStyle(document.body);
    book.renderer.setStyles(`html,body { background:${colors.backgroundColor} !important; } body,body * { color:${colors.color} !important; background-color:transparent !important; } a,a * { color:${colors.color} !important; }`);
  }
}

for (const select of [palette, mode]) select.addEventListener('change', () => {
  window.Reader.save(select.id, select.value);
  applyTheme();
});
themeToggle.addEventListener('click', () => {
  mode.value = mode.value === 'system'
    ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark')
    : mode.value === 'dark' ? 'light' : 'dark';
  window.Reader.save('mode', mode.value);
  applyTheme();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
applyTheme();

for (const id of ['open', 'open-empty']) element<HTMLButtonElement>(id).addEventListener('click', () => window.Reader.open());
const closeSettings = () => { settingsBackdrop.hidden = true; };
element<HTMLButtonElement>('settings').addEventListener('click', () => { settingsBackdrop.hidden = false; });
element<HTMLButtonElement>('settings-close').addEventListener('click', closeSettings);
settingsBackdrop.addEventListener('click', (event) => { if (event.target === settingsBackdrop) closeSettings(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeSettings(); });
article.addEventListener('click', (event) => {
  if ((event.target as Element).closest('a')) event.preventDefault();
});

window.showDocument = (name, markdown) => {
  revision++;
  pendingTarget = null;
  book?.close();
  book = null;
  documentObserver?.disconnect();
  article.classList.remove('book');
  document.body.classList.remove('empty-state');
  document.title = name;
  if (/\.(md|markdown|mdown|mkd)$/i.test(name)) article.innerHTML = renderMarkdownToHtml(markdown);
  else {
    const code = document.createElement('pre');
    code.className = 'plain-file';
    code.textContent = markdown;
    article.replaceChildren(code);
  }
  article.scrollTop = 0;
  minimap.replaceChildren();
  const headings = [...article.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')];
  const setActive = bindMinimap(minimap, headings);
  let positions: number[] = [];
  const measure = () => {
    const top = article.getBoundingClientRect().top;
    positions = headings.map((heading) => heading.getBoundingClientRect().top - top + article.scrollTop);
    update();
  };
  const update = () => {
    const extent = article.scrollHeight - article.clientHeight;
    scroll.disabled = extent <= 0;
    scroll.value = extent > 0 ? String(Math.round(article.scrollTop / extent * 1000)) : '0';
    let low = 0;
    let high = positions.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (positions[middle] <= article.scrollTop + 40) low = middle + 1;
      else high = middle;
    }
    setActive(low - 1);
  };
  article.onscroll = update;
  documentObserver = new ResizeObserver(measure);
  documentObserver.observe(article);
  measure();
};
window.showError = (message) => {
  revision++;
  pendingTarget = null;
  documentObserver?.disconnect();
  article.onscroll = null;
  book?.close();
  book = null;
  const error = document.createElement('p');
  error.textContent = message;
  article.classList.remove('book');
  document.body.classList.remove('empty-state');
  article.replaceChildren(error);
  scroll.disabled = true;
  minimap.replaceChildren();
};

window.showBook = (name, encoded) => {
  const current = ++revision;
  pendingTarget = null;
  documentObserver?.disconnect();
  article.onscroll = null;
  document.body.classList.remove('empty-state');
  book?.close();
  const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  const file = new File([bytes], name);
  const view = document.createElement('foliate-view') as BookView;
  article.classList.add('book');
  article.replaceChildren(view);
  minimap.replaceChildren();
  book = view;
  scroll.disabled = false;
  let currentDocument: Document | null = null;
  let currentIndex = 0;
  let visibleHeadings: Element[] = [];
  let removeTouches = () => {};
  const refreshPage = () => {
    if (current !== revision || book !== view || !currentDocument) return;
    const frame = currentDocument.defaultView?.frameElement;
    if (!frame) return;
    const frameTop = frame.getBoundingClientRect().top;
    const viewport = article.getBoundingClientRect();
    const visible = [...currentDocument.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((heading) => {
      const rect = heading.getBoundingClientRect();
      return frameTop + rect.bottom > viewport.top && frameTop + rect.top < viewport.bottom;
    });
    if (visible.length === visibleHeadings.length && visible.every((heading, index) => heading === visibleHeadings[index])) return;
    visibleHeadings = visible;
    bindMinimap(minimap, visible as HTMLElement[], (index) => {
      const range = currentDocument!.createRange();
      range.selectNodeContents(visible[index]);
      pendingTarget = view.getCFI(currentIndex, range);
      void seekBook();
    });
  };
  view.addEventListener('load', (event) => {
    if (current !== revision || book !== view) return;
    const detail = (event as CustomEvent<{ doc: Document; index: number }>).detail;
    currentDocument = detail.doc;
    currentIndex = detail.index;
    let touchY = 0;
    let atStart = false;
    let atEnd = false;
    removeTouches();
    const onTouchStart = (touch: TouchEvent) => {
      if (current !== revision || book !== view || touch.touches.length !== 1 || !view.renderer) return;
      touchY = touch.touches[0].screenY;
      atStart = view.renderer.start <= 2;
      atEnd = view.renderer.viewSize - view.renderer.end <= 2;
    };
    const onTouchEnd = (touch: TouchEvent) => {
      if (current !== revision || book !== view || !touch.changedTouches.length) return;
      const delta = touchY - touch.changedTouches[0].screenY;
      const direction = delta >= 40 && atEnd ? 1 : delta <= -40 && atStart ? -1 : 0;
      if (direction) {
        pendingTarget = { direction };
        void seekBook();
      }
      atStart = false;
      atEnd = false;
    };
    for (const target of [detail.doc, view]) {
      target.addEventListener('touchstart', onTouchStart as EventListener, { passive: true });
      target.addEventListener('touchend', onTouchEnd as EventListener, { passive: true });
    }
    removeTouches = () => {
      for (const target of [detail.doc, view]) {
        target.removeEventListener('touchstart', onTouchStart as EventListener);
        target.removeEventListener('touchend', onTouchEnd as EventListener);
      }
    };
    visibleHeadings = [];
    minimap.replaceChildren();
    requestAnimationFrame(refreshPage);
  });
  view.addEventListener('relocate', (event) => {
    if (current !== revision || book !== view) return;
    requestAnimationFrame(refreshPage);
    const fraction = (event as CustomEvent<{ fraction?: number }>).detail.fraction;
    if (typeof fraction === 'number') scroll.value = String(Math.round(fraction * 1000));
  });
  void (async () => {
    try {
      await view.open(file);
      if (current !== revision) { view.close(); return; }
      if (view.renderer) view.renderer.setAttribute('flow', 'scrolled');
      applyTheme();
      await view.init({ showTextStart: true });
      if (current !== revision) return;
      requestAnimationFrame(refreshPage);
    } catch (error) {
      if (current === revision) window.showError(`Не удалось открыть книгу: ${String(error)}`);
    }
  })();
};
