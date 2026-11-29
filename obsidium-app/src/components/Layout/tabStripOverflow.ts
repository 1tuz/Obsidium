import { useLayoutEffect, useState, type RefObject } from 'react';

export const TAB_STRIP_COMPACT_BELOW_PX = 320;

export function useElementWidth(element: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [element]);

  return width;
}

export function isCompactTabStrip(width: number): boolean {
  return width > 0 && width < TAB_STRIP_COMPACT_BELOW_PX;
}
