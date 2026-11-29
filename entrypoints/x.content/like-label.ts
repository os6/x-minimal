type Motion = { frame: number; settleTimer: number; clearTimer: number };

const motions = new WeakMap<HTMLElement, Motion>();
const LIKE_BUTTON = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"] button';

function animateLikeLabel(group: HTMLElement) {
  const previous = motions.get(group);
  if (previous) {
    if (previous.frame) cancelAnimationFrame(previous.frame);
    if (previous.settleTimer) window.clearTimeout(previous.settleTimer);
    if (previous.clearTimer) window.clearTimeout(previous.clearTimer);
  }

  group.removeAttribute('data-rx-like-motion');
  const motion: Motion = { frame: 0, settleTimer: 0, clearTimer: 0 };
  motion.frame = requestAnimationFrame(() => {
    motion.frame = 0;
    group.setAttribute('data-rx-like-motion', 'dip');
    motion.settleTimer = window.setTimeout(() => {
      if (motions.get(group) === motion) group.setAttribute('data-rx-like-motion', 'settle');
    }, 32);
    motion.clearTimer = window.setTimeout(() => {
      if (motions.get(group) !== motion) return;
      group.removeAttribute('data-rx-like-motion');
      motions.delete(group);
    }, 240);
  });
  motions.set(group, motion);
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
