// The accounts signed in in this browser, as X keeps them: the same list and
// switch calls X's own account menu makes, so switching here is switching
// there. A content script cannot reach api.x.com (it asks for `storage` alone),
// so the page's own world makes the request with X's cookies:
// entrypoints/accounts.content.ts listens for these window messages.

export type Account = {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  verified: boolean;
  /** The account this tab is signed in as. */
  current: boolean;
};

// Not a secret: the public token X's own web app sends with every API request
// (it ships in X's page script). Sent here with your session exactly as X's
// page sends it.
export const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

// What X's account list returns for one account. The fields it does not have
// are absent, so each is checked before use.
type RawUser = {
  user_id?: unknown;
  name?: unknown;
  screen_name?: unknown;
  avatar_image_url?: unknown;
  is_verified?: unknown;
};

type Ask = { ask: 'list' } | { ask: 'switch'; userId: string };
type Reply =
  | { ok: true; users?: RawUser[] }
  | { ok: false; error: string };

// Both worlds share this name and nothing else: window messages are the only
// channel between a content script and the page.
const TAG = 'x-minimal/accounts';

const api = () => `https://api.${location.hostname === 'twitter.com' ? 'twitter' : 'x'}.com`;

// ── The content script's side ──────────────────────────────────────────────
let seq = 0;
function ask(msg: Ask, timeout = 8000): Promise<Reply> {
  const id = `${++seq}.${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const finish = (run: () => void) => {
      removeEventListener('message', on);
      clearTimeout(timer);
      run();
    };
    const on = (e: MessageEvent) => {
      if (e.source !== window) return;
      const d = e.data as { tag?: string; id?: string; reply?: Reply } | null;
      if (!d || d.tag !== TAG || d.id !== id || !d.reply) return;
      const reply = d.reply;
      finish(() => (reply.ok ? resolve(reply) : reject(new Error(reply.error))));
    };
    const timer = setTimeout(() => finish(() => reject(new Error('x did not answer'))), timeout);
    addEventListener('message', on);
    window.postMessage({ tag: TAG, id, msg }, location.origin);
  });
}

export async function listAccounts(me: string): Promise<Account[]> {
  const reply = await ask({ ask: 'list' });
  if (!reply.ok) throw new Error(reply.error);
  const who = me.toLowerCase();
  return (reply.users ?? []).flatMap((u) => {
    const id = typeof u.user_id === 'string' ? u.user_id : '';
    const handle = typeof u.screen_name === 'string' ? u.screen_name : '';
    if (!/^\d+$/.test(id) || !/^\w{1,20}$/.test(handle)) return [];
    const avatar = typeof u.avatar_image_url === 'string' && u.avatar_image_url.startsWith('https://pbs.twimg.com/') ? u.avatar_image_url : '';
    return [{
      id,
      handle,
      name: typeof u.name === 'string' && u.name.trim() ? u.name : handle,
      avatar,
      verified: !!u.is_verified,
      current: handle.toLowerCase() === who,
    }];
  });
}

export async function switchAccount(id: string): Promise<void> {
  const reply = await ask({ ask: 'switch', userId: id });
  if (!reply.ok) throw new Error(reply.error);
}

// ── The page's side (entrypoints/accounts.content.ts) ──────────────────────
function headers(): Record<string, string> {
  const ct0 = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/)?.[1] ?? '';
  return {
    authorization: `Bearer ${BEARER}`,
    'x-csrf-token': ct0,
    'x-twitter-active-user': 'yes',
    'x-twitter-auth-type': 'OAuth2Session',
  };
}

function answer(id: string, reply: Reply) {
  window.postMessage({ tag: TAG, id, reply }, location.origin);
}

export function answerAccountRequests(): void {
  addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data as { tag?: string; id?: string; msg?: Ask } | null;
    if (!d || d.tag !== TAG || !d.id || !d.msg) return;
    const { id, msg } = d;
    void (async () => {
      try {
        if (msg.ask === 'switch') {
          const r = await fetch(`${api()}/1.1/account/multi/switch.json`, {
            method: 'POST',
            credentials: 'include',
            headers: { ...headers(), 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ user_id: msg.userId }).toString(),
          });
          answer(id, r.ok ? { ok: true } : { ok: false, error: `x answered ${r.status}` });
          return;
        }
        const r = await fetch(`${api()}/1.1/account/multi/list.json`, { credentials: 'include', headers: headers() });
        if (!r.ok) {
          answer(id, { ok: false, error: `x answered ${r.status}` });
          return;
        }
        const j = (await r.json()) as { users?: RawUser[] };
        answer(id, { ok: true, users: Array.isArray(j.users) ? j.users : [] });
      } catch (err) {
        answer(id, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    })();
  });
}
