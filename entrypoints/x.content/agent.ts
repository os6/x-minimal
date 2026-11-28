// "agent": a post, or an opened post's thread, as Markdown an agent can read.
//
// Everything is read off the page that is already drawn: no request is made. Photos are given as direct
// pbs.twimg.com links at their original size, GIFs as their mp4, and a video (which the page plays from a blob an
// agent cannot open) as its poster frame plus a JSON link on X's own syndication host that lists the mp4 files.
// The text opens with a short brief for the agent: start with the author's posts, look at the media, say what it
// is, then ask what the user wants.

const ORIGIN = 'https://x.com';

function abs(href: string | null): string {
  if (!href) return '';
  try {
    return new URL(href, ORIGIN).href;
  } catch {
    return '';
  }
}

/** Inline content (post text, a paragraph): text, emoji by their alt text, links as [text](url). */
function inline(node: Node): string {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? '';
    else if (n instanceof HTMLImageElement) out += n.alt;
    else if (n instanceof HTMLBRElement) out += '\n';
    else if (n instanceof HTMLAnchorElement) {
      const text = inline(n).replace(/…$/, '').trim();
      const url = abs(n.getAttribute('href'));
      out += !url ? text : /^[@#$]/.test(text) || !text ? `[${text || url}](${url})` : `[${text}](${url})`;
    } else if (n instanceof HTMLElement) {
      if (n.getAttribute('aria-hidden') === 'true' && !n.textContent?.trim()) continue;
      const s = inline(n);
      const w = n.tagName === 'STRONG' || n.tagName === 'B' ? '**' : n.tagName === 'EM' || n.tagName === 'I' ? '*' : n.tagName === 'CODE' ? '`' : '';
      out += w && s.trim() ? `${w}${s.trim()}${w}` : s;
    }
  }
  return out;
}

/** A photo's address at its original size. */
function photo(src: string): string {
  try {
    const u = new URL(src);
    if (u.hostname !== 'pbs.twimg.com') return src;
    if (u.pathname.startsWith('/media/')) u.searchParams.set('name', 'orig');
    return u.href;
  } catch {
    return src;
  }
}

/** X's syndication JSON for a post (text, photos, and the mp4 files of a video). Public posts only. */
function syndication(id: string): string {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  return `https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}`;
}

/** What the agent is asked to do with the export: look at everything first, then ask what the user wants. */
const PREAMBLE = `> **For the agent reading this.** The user copied this from X (Twitter) to give you its full context.
> 1. Start with the author's own posts only. A quoted post (shown as a blockquote) is background: read its text,
>    but do not open its links or media unless the user asks.
> 2. Open the author's media links below and look at them yourself: do not answer from the text alone.
>    - Images: fetch each image URL and view it.
>    - GIFs: fetch the mp4 and sample frames (for example \`ffmpeg -i in.mp4 -vf fps=2 frame_%03d.png\`).
>    - Videos: fetch the JSON link, pick the highest-bitrate mp4 under \`mediaDetails[].video_info.variants\`, download
>      it, then sample frames with ffmpeg and transcribe the audio if there is speech. If the JSON link does not
>      answer, say so and work from the poster frame.
>    - Link cards and links in the text: open them when they matter to what the post is about.
> 3. Say in two or three lines what this is, and name anything you could not open.
> 4. Then ask the user what they want to do with it, unless they have already told you.`;

type Bits = { name: string; handle: string; id: string; url: string; time: string; text: string; media: string[]; quote?: Bits };

function own<T extends Element>(art: Element, sel: string): T[] {
  // Not inside a quoted post, which is drawn inside the post that quotes it.
  const quote = art.querySelector('[data-rx-quote], [role="link"][tabindex="0"]:has([data-testid="tweetText"], [data-testid="User-Name"])');
  return [...art.querySelectorAll<T>(sel)].filter((e) => !quote || !quote.contains(e) || quote === art);
}

function read(art: Element, isQuote = false): Bits {
  const scope = <T extends Element>(sel: string) => (isQuote ? [...art.querySelectorAll<T>(sel)] : own<T>(art, sel));
  const user = scope<HTMLElement>('[data-testid="User-Name"]')[0];
  const handle = user?.textContent?.match(/@(\w{1,20})/)?.[1] ?? '';
  const nameEl = user?.querySelector('a, span');
  const name = (nameEl ? inline(nameEl) : '').replace(/@\w+.*$/, '').trim() || handle;
  const link = scope<HTMLAnchorElement>('a[href*="/status/"]').find((a) => a.querySelector('time'));
  const href = link?.getAttribute('href') ?? '';
  const id = href.match(/\/status\/(\d+)/)?.[1] ?? (art as HTMLElement).dataset?.rxPid ?? '';
  const url = id && handle ? `${ORIGIN}/${handle}/status/${id}` : abs(href);
  const time = scope<HTMLTimeElement>('time')[0]?.dateTime ?? '';
  const text = scope<HTMLElement>('[data-testid="tweetText"]')
    .map((t) => inline(t).trim())
    .filter(Boolean)
    .join('\n\n');
  const media: string[] = [];
  for (const img of scope<HTMLImageElement>('[data-testid="tweetPhoto"] img')) {
    if (img.src.startsWith('https://')) media.push(`![${img.alt && img.alt !== 'Image' ? img.alt : 'image'}](${photo(img.src)})`);
  }
  let hasVideo = false;
  for (const v of scope<HTMLVideoElement>('video')) {
    if (v.src.startsWith('https://')) media.push(`[gif (mp4)](${v.src})`);
    else {
      hasVideo = true;
      if (v.poster.startsWith('https://')) media.push(`![video poster](${v.poster})`);
    }
  }
  if (hasVideo && id) media.push(`[video files (json: mediaDetails[].video_info.variants)](${syndication(id)})`);
  for (const a of scope<HTMLAnchorElement>('[data-testid="card.wrapper"] a[href]')) {
    const u = abs(a.getAttribute('href'));
    if (u && !media.includes(`[link card](${u})`)) media.push(`[link card](${u})`);
  }
  const bits: Bits = { name, handle, id, url, time, text, media };
  if (!isQuote) {
    const q = art.querySelector('[data-rx-quote], [role="link"][tabindex="0"]:has([data-testid="tweetText"], [data-testid="User-Name"])');
    if (q && q !== art) bits.quote = read(q, true);
  }
  return bits;
}

function block(b: Bits, heading: string): string {
  const lines: string[] = [];
  lines.push(`${heading} ${b.name}${b.handle ? ` (@${b.handle})` : ''}`);
  const meta = [b.url, b.time].filter(Boolean).join(' · ');
  if (meta) lines.push(meta);
  if (b.text) lines.push('', b.text);
  if (b.media.length) lines.push('', ...b.media.map((m) => `- ${m}`));
  if (b.quote) {
    const q = block(b.quote, '**Quoted:**')
      .split('\n')
      .map((l) => `> ${l}`.trimEnd());
    lines.push('', ...q);
  }
  return lines.join('\n');
}

/** A long-form article's body as Markdown: headings, paragraphs, lists, quotes and pictures in page order. */
function articleBody(root: Element): string {
  const out: string[] = [];
  const seen = new Set<Element>();
  for (const el of root.querySelectorAll<HTMLElement>('h1, h2, h3, li, blockquote, img, [data-block="true"], p')) {
    if ([...seen].some((s) => s.contains(el))) continue;
    if (el instanceof HTMLImageElement) {
      if (el.src.startsWith('https://pbs.twimg.com/') && el.width > 80) out.push(`![${el.alt || 'image'}](${photo(el.src)})`);
      continue;
    }
    const s = inline(el).trim();
    if (!s) continue;
    seen.add(el);
    const tag = el.tagName;
    out.push(tag === 'H1' ? `# ${s}` : tag === 'H2' ? `## ${s}` : tag === 'H3' ? `### ${s}` : tag === 'LI' ? `- ${s}` : tag === 'BLOCKQUOTE' ? `> ${s}` : s);
  }
  return out.join('\n\n');
}

/** The Markdown for one post, or, on an opened post's page, for the thread: every loaded post by the same author. */
export function postMarkdown(art: HTMLElement): { text: string; posts: number } {
  const first = read(art);
  const onPage = /\/status\/\d+/.test(location.pathname);
  let posts: Bits[] = [first];
  if (onPage && first.handle) {
    const all = [...document.querySelectorAll<HTMLElement>('main article[data-testid="tweet"]')].map((a) => read(a)).filter((b) => b.handle === first.handle && b.id);
    const ids = new Set<string>();
    const thread = all.filter((b) => (ids.has(b.id) ? false : (ids.add(b.id), true)));
    if (thread.length > 1 && thread.some((b) => b.id === first.id)) posts = thread;
  }
  const parts: string[] = [PREAMBLE];
  const article = art.querySelector('[data-testid*="twitterArticle"], [data-testid*="longform"]');
  if (posts.length === 1) parts.push(block(first, '# Post by'));
  else {
    parts.push(`# Thread by ${first.name} (@${first.handle}), ${posts.length} posts`, (posts[0] ?? first).url);
    posts.forEach((b, i) => parts.push(block(b, `## ${i + 1}/${posts.length}`)));
  }
  if (article) {
    const body = articleBody(article);
    if (body) parts.push('---', body);
  }
  if (first.id) parts.push('---', `Source: ${first.url}`, `Machine-readable (public posts): ${syndication(first.id)}`);
  return { text: parts.join('\n\n') + '\n', posts: posts.length };
}
