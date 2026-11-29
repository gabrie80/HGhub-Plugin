export const meta = {
  id: 'hl365.source',
  name: 'Heiliao Never Closes',
  version: '1.1.0',
  protocol: 1,
  kind: 'source',
  description:
    'Heiliao Never Closes single-file source: latest feed on the home page, 20 Chigua sections, keyword search, details and per-episode HLS; playback addresses sit in the player\'s data-config with an auth_key and play directly. The time field in that signature is only checked, not expired by time. Detail pages are reused for 90 seconds. Covers come from an encrypted image host and are decrypted by the host app',
  mature: true,
  linkDomains: ['hl365.com', 'pic.biacea.cn', 'micgqv.cn', 'ucjosl.cn'],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 25 },
};

const BASE = 'https://hl365.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Sampling ten detail pages showed low player coverage for these two categories. They are mostly picture albums, so listing them only leads to empty clicks:
//   whzj adult-web-star albums 2/10 (almost all picture posts marked "still updating")
//   mrrg daily hot melons 4/10 (mostly "collection" picture posts, with videos scattered across a few posts)
// youxuan has videos, but the whole category is reposted World Cup and celebrity-gossip articles that do not follow the site's main content, so it is excluded as required.
// The other twenty categories are all above 80%. 24hcg/hlda/rgtj have a few picture posts; they stay in the category list, and the detail page filters them out.
const EXCLUDED_SLUGS = new Set(['whzj', 'mrrg', 'youxuan']);

const RESERVED_SLUGS = new Set([
  'index', 'static', 'archives', 'search', 'page', 'user', 'login', 'register',
  'about', 'contact', 'faq', 'app', 'download', 'tags', 'tag', 'api', 'feed',
  'category', 'author', 'back-home', 'weixin', 'join', 'dh', 'contribute',
]);

// The image host pic.biacea.cn does not serve the image itself but AES-128-CBC ciphertext, so handing the raw address to the host gives
// binary data. The key is the same as the heiliao source's, and decrypts to a 710×240 JPEG/PNG.
const IMG_KEY_B64 = 'ZjVkOTY1ZGY3NTMzNjI3MA==';
const IMG_IV_B64 = 'OTdiNjAzOTRhYmMyZmJlMQ==';

// Removed posts do not return 404 but a 302 to a funnel page; a hit is treated as content that no longer exists.
const FUNNEL_RE = /(back-home|app)\.html/i;
const DETAIL_RE = /^https?:\/\/hl365\.com\/archives\/(\d+)(?:\.html)?\/?/i;
const HREF_DETAIL_RE = /\/archives\/(\d+)(?:\.html)?\/?/;

const norm = s => (typeof s === 'string' ? s : '');
const trim = s => norm(s).replace(/\s+/g, ' ').trim();
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function imageOf(raw) {
  const url = trim(raw);
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('/usr/') || url.startsWith('/static/')) return '';
  if (url.startsWith('/')) return `${BASE}${url}`;
  return /^https?:\/\//i.test(url) ? url : '';
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Player config URLs use JSON-escaped slashes, and sometimes carry &amp;.
function unescapeUrl(raw) {
  return trim(norm(raw).replace(/\\\//g, '/').replace(/&amp;/g, '&'));
}

function shortBadge(text) {
  const t = trim(text).split(/[,，、]/)[0];
  if (!t) return '';
  return t.length <= 8 ? t : t.slice(0, 8);
}

// Image-host URLs always go through the decryption transform; the site's own theme images (/usr/themes/) are unencrypted, and imageOf already filters them out.
function coverRef(url) {
  if (!url) return null;
  return {
    url,
    transform: { type: 'aes-cbc', key: IMG_KEY_B64, iv: IMG_IV_B64, padding: 'pkcs7' },
  };
}

export default function (hg) {
  let catCache = null;
  // The auth_key from the play page looks like `exp-rand-uid-md5`. exp is only signing material, and the CDN checks only
  // whether the md5 is correct. It never compares exp with the current time: the same address still returns 200 eight minutes past exp, while deleting auth_key,
  // changing one hash digit, or moving exp into the past, all return 400 at once. So the address does not expire with time,
  // so the detail page can be reused briefly instead of being refetched for every episode.
  // The host calls getDetail before resolvePlayback, and sometimes preloads the next episode,
  // so a few recent small cache entries are enough, and the cache need not grow without bound.
  const detailCache = new Map();
  const DETAIL_TTL = 90000;
  const DETAIL_KEEP = 4;

  async function fetchText(path, ctx, ttl) {
    const url = /^https?:\/\//i.test(path) ? path : `${BASE}${path}`;
    const res = await hg.http.fetch({
      url,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', Referer: `${BASE}/` },
      retry: 0,
      signal: ctx.signal,
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 900 } } : {}),
    });
    // Removed posts do not return 404; they redirect with 302 to back-home.html / app.html. After following it the URL changes,
    // and without following you get a bare 3xx. Both cases are treated as content that no longer exists.
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (res.status >= 300 && res.status < 400) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (res.ok && FUNNEL_RE.test(norm(res.url))) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
    return norm(res.data);
  }

  async function fetchDoc(path, ctx, ttl) {
    return hg.html.parse(await fetchText(path, ctx, ttl));
  }

  function cardOf(node) {
    const anchor = node.select('a')[0] || node;
    const href = norm(anchor.attr('href'));
    const m = href.match(HREF_DETAIL_RE);
    if (!m) return null;
    const head = node.first('[itemprop="headline"]');
    let title = trim(
      (head && (head.first('p') || head).text()) ||
        (node.first('.post-card-bottom-text') && node.first('.post-card-bottom-text').text()) ||
        (node.first('img') && node.first('img').attr('alt')) ||
        anchor.text()
    );
    if (!title) return null;
    const item = { id: m[1], title: title.slice(0, 200), type: 'short' };

    const meta = node.first('meta[itemprop="image"]');
    const img = node.first('img');
    const cover = imageOf(
      (meta && meta.attr('content')) ||
        (img && (img.attr('z-image-loader-url') || img.attr('data-src') || img.attr('src'))) ||
        ''
    );
    // Only image-host addresses get the decryption transform; the theme's own png files are unencrypted.
    if (cover && /pic\.biacea\.cn/i.test(cover)) {
      const ref = coverRef(cover);
      if (ref) item.cover = ref;
    } else if (cover) {
      item.cover = cover;
    }

    const info = node.first('.post-card-info');
    if (info) {
      const cats = info.select('span').map(s => trim(s.text())).filter(Boolean).join(',');
      const badge = shortBadge(cats);
      if (badge) item.badge = badge;
    }
    return item;
  }

  function cardsOf(root) {
    const out = [];
    const seen = new Set();
    const add = node => {
      const card = cardOf(node);
      if (!card || seen.has(card.id)) return;
      seen.add(card.id);
      out.push(card);
    };
    for (const node of root.select('article')) add(node);
    if (out.length) return out;
    // Search pages and some templates do not wrap items in article, so fall back to matching by link.
    for (const anchor of root.select('a')) add(anchor);
    return out;
  }

  // Each episode has one .dplayer; video.url in its config is that episode's m3u8.
  function episodesOf(root) {
    const list = [];
    const seen = new Set();
    for (const node of root.select('.dplayer')) {
      const cfg = safeJson(norm(node.attr('data-config')).trim());
      const video = cfg && cfg.video;
      const url = unescapeUrl(video && video.url);
      if (!/^https?:\/\//i.test(url) || !/\.m3u8(\?|$)/i.test(url.split('#')[0])) continue;
      if (seen.has(url)) continue;
      seen.add(url);
      const index = Number(norm(node.attr('data-video_index')));
      list.push({
        index: Number.isInteger(index) && index >= 0 ? index : list.length,
        title: trim(node.attr('data-video_title')),
        pic: imageOf(unescapeUrl(video.pic)),
        kind: trim(video.type) || 'hls',
        url,
      });
    }
    list.sort((a, b) => a.index - b.index);
    return list;
  }

  async function categoriesOf(ctx) {
    if (catCache) return catCache;
    const doc = await fetchDoc('/', ctx, 1800);
    const seen = new Map();
    for (const anchor of doc.select('a')) {
      const href = norm(anchor.attr('href'));
      const m = href.match(/^\/category\/([a-z0-9]{2,12})\/$/i);
      if (!m) continue;
      const slug = m[1].toLowerCase();
      if (RESERVED_SLUGS.has(slug) || EXCLUDED_SLUGS.has(slug) || seen.has(slug)) continue;
      const label = trim(anchor.text());
      if (!label || label.length > 12) continue;
      seen.set(slug, label);
    }
    const cats = Array.from(seen.entries()).map(([slug, label]) => ({ id: slug, label }));
    if (!cats.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Could not parse the category navigation');
    catCache = cats;
    return cats;
  }

  // doc is a node handle the host parses out. It is valid only within this call and must not be cached across calls;
  // passing doc:false when selecting an episode lets a cache hit skip re-parsing the HTML.
  async function detailOf(id, ctx, options) {
    const force = !!(options && options.force);
    const needDoc = !(options && options.doc === false);
    const hit = detailCache.get(id);
    if (!force && !needDoc && hit && Date.now() - hit.at < DETAIL_TTL) {
      return { doc: null, episodes: hit.episodes, title: hit.title };
    }
    const html = await fetchText(`/archives/${id}.html`, ctx, 0);
    // The detail page sidebar lists about fifty related posts; the funnel page has only two pinned posts, so a landing on the funnel must not be read as a picture post.
    if ((html.match(/\/archives\/\d+\.html/g) || []).length < 8) {
      throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    }
    const doc = hg.html.parse(html);
    const episodes = episodesOf(doc);

    let title = '';
    const h1 = doc.first('h1');
    if (h1) title = trim(h1.text());
    if (!title) {
      const head = doc.first('[itemprop="headline"]');
      title = head ? trim((head.first('p') || head).text()) : '';
    }
    if (!title) {
      const t = doc.first('title');
      title = trim(t && t.text()).split(/\s*[-_|]\s*/)[0];
    }
    if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'Detail page structure has changed');
    detailCache.delete(id);
    detailCache.set(id, { at: Date.now(), episodes, title });
    while (detailCache.size > DETAIL_KEEP) detailCache.delete(detailCache.keys().next().value);
    return { doc, episodes, title };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = await fetchDoc('/', ctx, 600);
        const items = cardsOf(doc).slice(0, 30);
        if (!items.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Home page structure has changed');
        return { items: [{ id: 'latest', title: 'Latest Heiliao', layout: 'grid', items }], next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return categoriesOf(ctx);
      },

      async list(params, ctx) {
        const slug = trim(params && params.categoryId).toLowerCase();
        if (!/^[a-z0-9]{2,12}$/.test(slug)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        if (EXCLUDED_SLUGS.has(slug)) throw new hg.PluginError('NOT_FOUND', 'This section has no playable videos');
        const page = pageNo(params && params.cursor);
        const path = page > 1 ? `/category/${slug}/${page}/` : `/category/${slug}/`;
        const doc = await fetchDoc(path, ctx, 120);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length >= 15) out.next = String(page + 1);
        return out;
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params && params.query);
        if (!query) return { items: [], next: null };
        const page = pageNo(params && params.cursor);
        const path = page > 1
          ? `/search/${encodeURIComponent(query)}/${page}/`
          : `/search/${encodeURIComponent(query)}/`;
        const doc = await fetchDoc(path, ctx, 300);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length >= 15) out.next = String(page + 1);
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid work ID');
        const { doc, episodes, title } = await detailOf(id, ctx);

        const detail = { id, title: title.slice(0, 200), type: 'short', playlists: [] };

        const meta = doc.first('meta[itemprop="image"]');
        const img = doc.first('img[z-image-loader-url]');
        const cover = imageOf(
          (episodes[0] && episodes[0].pic) ||
            (meta && meta.attr('content')) ||
            (img && img.attr('z-image-loader-url')) ||
            ''
        );
        if (cover && /pic\.biacea\.cn/i.test(cover)) {
          const ref = coverRef(cover);
          if (ref) detail.cover = ref;
        } else if (cover) {
          detail.cover = cover;
        }

        const desc = doc.first('meta[name="description"]');
        if (desc) {
          const text = trim(desc.attr('content'));
          if (text) detail.overview = text.slice(0, 400);
        }

        if (!episodes.length) {
          throw new hg.PluginError('CONTENT_LOCKED', 'This item is a picture post with no playable video');
        }

        const multi = episodes.length > 1;
        detail.playlists = [
          {
            id: 'main',
            label: multi ? 'Episodes' : 'Playback line',
            kind: 'main',
            episodes: episodes.map((ep, i) => ({
              id: `e${ep.index}`,
              index: i + 1,
              episodeNumber: i + 1,
              label: (multi ? `Episode ${i + 1}` : ep.title || title).slice(0, 200),
            })),
          },
        ];
        if (multi) {
          detail.episodeCount = episodes.length;
          detail.totalEpisodes = episodes.length;
        }
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid work ID');

        const wanted = trim(params && params.episodeId).replace(/^e/, '');
        const idx = Number(wanted);

        let episodes = [];
        let picked = null;
        let probe = null;
        // Cached addresses have been observed not to expire with time; if a probe fails, drop the cache, refetch once and retry,
        // so the code also recovers if the site ever adds a time check.
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const detail = await detailOf(id, ctx, { doc: false, force: attempt > 0 });
          episodes = detail.episodes;
          if (!episodes.length) {
            throw new hg.PluginError('CONTENT_LOCKED', 'This item is a picture post with no playable video');
          }
          picked = episodes.find(ep => ep.index === idx) || episodes[0];
          probe = await hg.http.fetch({
            url: picked.url,
            responseType: 'text',
            headers: { 'User-Agent': UA, Referer: `${BASE}/` },
            timeoutMs: 8000,
            maxBytes: 512 * 1024,
            retry: 0,
            signal: ctx.signal,
          }).catch(error => {
            if (error && error.code === 'CANCELLED') throw error;
            return null;
          });
          if (probe && probe.ok && norm(probe.data).startsWith('#EXTM3U')) break;
        }

        if (probe && probe.ok && norm(probe.data).startsWith('#EXTM3U')) {
          const stream = {
            url: picked.url,
            kind: 'media',
            format: 'hls',
            headers: { 'User-Agent': UA, Referer: `${BASE}/` },
          };
          if (episodes.length > 1) stream.label = `Episode ${picked.index + 1}`;
          return { streams: [stream] };
        }
        throw new hg.PluginError(
          'CONTENT_LOCKED',
          probe && !probe.ok
            ? `Video source returned ${probe.status}; try another episode or try again later`
            : 'The video source did not respond; try again later'
        );
      },

      async matchUrl(params) {
        const raw = trim(params && params.url);
        const m = raw.match(DETAIL_RE);
        if (m) return { mediaId: m[1] };
        const c = raw.match(/^https?:\/\/hl365\.com\/category\/([a-z0-9]{2,12})\/?/i);
        if (c && !EXCLUDED_SLUGS.has(c[1].toLowerCase())) return { categoryId: c[1].toLowerCase() };
        return null;
      },
    },
  };
}
