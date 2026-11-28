import { useLayoutEffect, useRef, type RefObject } from 'react';

export function usePositionTransition(container: RefObject<HTMLElement | null>) {
  const animations = useRef<Animation[]>([]);
  const previous = useRef(new Map<string, DOMRect>());

  useLayoutEffect(() => {
    const element = container.current;
    if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    animations.current.forEach(animation => animation.cancel());
    animations.current = [];
    const items = element.querySelectorAll<HTMLElement>('[data-position-key]');
    if (items.length > 200) {
      previous.current.clear();
      return;
    }

    const bounds = element.getBoundingClientRect();
    const positions = new Map<string, DOMRect>();
    for (const item of items) {
      const key = item.dataset.positionKey!;
      const rect = item.getBoundingClientRect();
      positions.set(key, new DOMRect(
        rect.left - bounds.left + element.scrollLeft,
        rect.top - bounds.top + element.scrollTop,
        rect.width,
        rect.height,
      ));
    }

    for (const item of items) {
      const key = item.dataset.positionKey!;
      const prior = previous.current.get(key);
      const next = positions.get(key)!;
      const x = prior ? prior.x - next.x : 0;
      const y = prior ? prior.y - next.y : 0;
      if (Math.abs(x) + Math.abs(y) < 1) continue;
      animations.current.push(item.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
        duration: 240,
        easing: 'cubic-bezier(.22,.65,.32,1)',
      }));
    }
    previous.current = positions;
  });
}
