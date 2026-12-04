const observers = new WeakMap<HTMLElement, ResizeObserver>();

export function bindMinimap(container: HTMLElement, headings: HTMLElement[], navigate = (index: number) => headings[index].scrollIntoView({ block: 'start', behavior: 'smooth' })): (active: number) => void {
  observers.get(container)?.disconnect();
  container.replaceChildren();
  const buttons = headings.map((heading, index) => {
    const button = document.createElement('button');
    const mark = document.createElement('span');
    const label = document.createElement('span');
    const level = Number(heading.tagName.slice(1));
    button.setAttribute('aria-label', heading.textContent || `Заголовок ${level}`);
    button.style.setProperty('--width', `${16 - (level - 1)}px`);
    mark.className = 'minimap-mark';
    label.className = 'minimap-label';
    label.textContent = heading.textContent || '';
    button.append(mark, label);
    button.addEventListener('click', (event) => {
      if (event.detail === 0) navigate(index);
    });
    container.append(button);
    return button;
  });
  const resize = () => container.style.setProperty('--step', `${Math.max(3, Math.min(12, container.clientHeight / Math.max(1, buttons.length)))}px`);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  observers.set(container, observer);
  resize();
  let selected = -1;
  const select = (clientY: number) => {
    if (!buttons.length) return;
    const first = buttons[0].getBoundingClientRect();
    const step = first.height || 1;
    selected = Math.max(0, Math.min(buttons.length - 1, Math.floor((clientY - first.top) / step)));
    buttons.forEach((button, index) => {
      const distance = Math.abs(index - selected);
      button.style.setProperty('--scale', String(1 + .6 * Math.max(0, 1 - distance / 3)));
      button.classList.toggle('selected', index === selected);
    });
  };
  const clear = () => {
    selected = -1;
    buttons.forEach((button) => { button.style.removeProperty('--scale'); button.classList.remove('selected'); });
  };
  container.onpointerdown = (event) => {
    if (!buttons.length) return;
    event.preventDefault();
    container.setPointerCapture(event.pointerId);
    select(event.clientY);
  };
  container.onpointermove = (event) => { if (selected >= 0) select(event.clientY); };
  container.onpointerup = () => {
    if (selected >= 0) navigate(selected);
    clear();
  };
  container.onpointercancel = clear;
  return (active) => buttons.forEach((button, index) => button.classList.toggle('active', index === active));
}
