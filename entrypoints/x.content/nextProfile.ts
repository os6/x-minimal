// Next's two sticky bars are independent. Keep X's own name, badge, back and
// follow controls in the top one. The avatar and handle come from the owner
// card only, never from a suggested account in the timeline.
const HEAD = '[class*="[--profile-avatar-size:"]';
const SKIP = '#layers, [aria-modal="true"], [role="dialog"], article, [role="tablist"]';
const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

type State = {
  who: string;
  header: HTMLElement;
  head: Element | null;
  col?: HTMLElement;
  observer: MutationObserver;
};
let state: State | null = null;

function clearOwner(s: State) {
  s.header.removeAttribute('data-rx-phead');
  s.header.style.removeProperty('--rx-pavatar');
  s.col?.removeAttribute('data-rx-phandle');
  s.col = undefined;
}

export function clearNextProfileHeader() {
  if (!state) return;
  state.observer.disconnect();
  state.head?.removeEventListener('load', refresh, true);
  state.header.querySelectorAll('[data-rx-wrong-owner]').forEach((b) => b.removeAttribute('data-rx-wrong-owner'));
  clearOwner(state);
  state = null;
}

// X can reuse the same nodes when switching accounts. The action, title,
// picture and handle can arrive in different frames, even for namesakes.
function refresh() {
  const s = state;
  if (!s) return;
  const { header, head, who } = s;
  for (const button of header.querySelectorAll('button[aria-label], [data-rx-wrong-owner]')) {
    const target = button.getAttribute('aria-label')?.match(/@([a-zA-Z0-9_]{1,15})\b/)?.[1];
    button.toggleAttribute('data-rx-wrong-owner', !!target && target.toLowerCase() !== who);
  }

  const col = header.querySelector<HTMLElement>(':scope > div.flex-1');
  const title = head?.querySelector('h1');
  const name = textOf(title ?? null);
  // A matching photo link alone can precede both the new image and the
  // new account label. Read the label next to the profile name, not the bio.
  const identity = title?.closest('.items-start') ?? title?.parentElement;
  const owner = textOf(identity?.querySelector('span[dir="ltr"]') ?? null);
  const link = head?.querySelector<HTMLAnchorElement>('a[href*="/photo"]');
  const handle = link?.getAttribute('href')?.match(/^\/([a-zA-Z0-9_]{1,15})\/photo\/?(?:[?#].*)?$/)?.[1];
  const img = link?.querySelector('img');
  const avatar = img?.getAttribute('src') || img?.currentSrc;
  const alt = img?.alt.match(/^@(\w+)$/)?.[1];
  if (!col || !name || textOf(col.querySelector('[dir="auto"]')) !== name ||
      !handle || handle.toLowerCase() !== who || (alt && alt.toLowerCase() !== who) ||
      owner.toLowerCase() !== '@' + who || !avatar) {
    clearOwner(s);
    return;
  }
  if (s.col && s.col !== col) s.col.removeAttribute('data-rx-phandle');
  s.col = col;
  col.setAttribute('data-rx-phandle', owner);
  header.style.setProperty('--rx-pavatar', 'url(' + JSON.stringify(avatar) + ')');
  header.setAttribute('data-rx-phead', '');
}

// Reuse the app's scan to notice replacement trees. Only watch the two
// small identity regions for in-place edits, never the whole timeline.
export function syncNextProfileHeader(doc: Document, pathname: string) {
  const who = pathname.split('/')[1]?.toLowerCase();
  if (state && state.who === who && state.header.isConnected && state.head?.isConnected) return;
  const main = doc.querySelector('main');
  const header = main?.querySelector<HTMLElement>('.sticky.top-0:has(> button:first-child)');
  if (!main || !who || !/^[a-z0-9_]{1,15}$/.test(who) || !header || header.closest(SKIP)) {
    clearNextProfileHeader();
    return;
  }
  const head = main.querySelector(HEAD);
  const card = head && !head.closest(SKIP) ? head : null;
  if (state && state.who === who && state.header === header && state.head === card) return;
  clearNextProfileHeader();
  const observer = new MutationObserver(refresh);
  state = { who, header, head: card, observer };
  const options = { subtree: true, childList: true, characterData: true };
  observer.observe(header, { ...options, attributeFilter: ['aria-label'] });
  if (card) {
    observer.observe(card, { ...options, attributeFilter: ['src', 'srcset', 'alt', 'href'] });
    card.addEventListener('load', refresh, true);
  }
  refresh();
}
