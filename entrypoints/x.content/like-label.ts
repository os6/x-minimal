type Motion = { timer: number; frame: number };

const motions = new WeakMap<HTMLElement, Motion>();
const LIKE_BUTTON = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"] button';

function animateLikeLabel(group: HTMLElement) {
  const previous = motions.get(group);
  if (previous) {
    if (previous.frame) cancelAnimationFrame(previous.frame);
    if (previous.timer) window.clearTimeout(previous.timer);
  }

  group.removeAttribute('data-rx-like-motion');
  const frame = requestAnimationFrame(() => {
    group.setAttribute('data-rx-like-motion', '');
    const timer = window.setTimeout(() => {
      group.removeAttribute('data-rx-like-motion');
      motions.delete(group);
    }, 260);
    motions.set(group, { timer, frame: 0 });
  });
  motions.set(group, { timer: 0, frame });
}

export function installLikeLabelMotion(enabled: () => boolean) {
  document.addEventListener(
    'click',
    (event) => {
      if (!enabled() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const button = (event.target as Element).closest?.(
        `[role="group"] :is(${LIKE_BUTTON})`,
      ) as HTMLElement | null;
      const group = button?.closest<HTMLElement>('[role="group"]');
      if (!button || !group) return;
      animateLikeLabel(group);
    },
    { capture: true, passive: true },
  );
}
