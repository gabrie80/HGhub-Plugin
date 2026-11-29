export const meta = {
  id: 'dbku.source',
  name: 'Duboku',
  version: '1.0.1',
  protocol: 1,
  kind: 'source',
  description: 'Duboku single-file source: eight channels (region/year/genre/language/sort filters), search, details and direct HLS; decodes the Base64 + URL encoding of player_data on the play page itself',
  mature: false,
  linkDomains: ['dbku.tv', 'www.dbku.tv', 'vid.dbokutv.com'],
  defaultHeaders: {
    Referer: 'https://www.dbku.tv/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const SITE = 'https://www.dbku.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The site has only these eight channels; labels are generic category names and are not rewritten at runtime.
const CATS = [
  { id: '2', label: 'TV Series', type: 'series' },
  { id: '1', label: 'Movies', type: 'movie' },
  { id: '3', label: 'Variety Shows', type: 'variety' },
  { id: '4', label: 'Anime', type: 'anime' },
  { id: '13', label: 'Mainland Dramas', type: 'series' },
  { id: '14', label: 'Taiwanese & Thai Dramas', type: 'series' },
  { id: '15', label: 'Japanese & Korean Dramas', type: 'series' },
  { id: '21', label: 'Short Dramas', type: 'short' },
];
const CAT_TYPE = new Map(CATS.map(c => [c.id, c.type]));

const DETAIL_RE = /^https?:\/\/(?:www\.)?dbku\.tv\/voddetail\/(\d+)\.html/i;
const PLAY_RE = /^https?:\/\/(?:www\.)?dbku\.tv\/vodplay\/(\d+)-(\d+)-(\d+)\.html/i;
const HREF_DETAIL_RE = /\/voddetail\/(\d+)\.html/;
const HREF_PLAY_RE = /\/vodplay\/(\d+)-(\d+)-(\d+)\.html/;
const PAGE_SIZE = 48;

// /vodshow/{tid}-{area}-{by}-{class}-{lang}-{?}-{?}-{?}-{page}-{?}-{?}-{year}.html
// The site uses a fixed 11-slot grid; empty slots still keep a hyphen, and a missing one gives 404.
const SLOT = { area: 1, by: 2, genre: 3, lang: 4, page: 8, year: 11 };

const FILTER_TTL_MS = 30 * 60 * 1000;
const PLACEHOLDER_RE = /(?:^|\/)(?:load(?:ing)?|blank|placeholder|spacer|lazy)[^/]*\.(?:gif|png|jpe?g|webp)$/i;

const norm = s => (typeof s === 'string' ? s : '');
const trim = s => norm(s).replace(/\s+/g, ' ').trim();
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// All site times are Beijing time (UTC+8, calibrated against pubDate in /rss.xml); convert to Unix milliseconds.
function toMs(text) {
  const m = norm(text).match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return undefined;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0) - 8, Number(m[5] || 0), Number(m[6] || 0));
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  // Fallback: drop results that land in the future; better to show nothing than a wrong time.
  if (ms > Date.now() + 3600 * 1000) return undefined;
  return Math.round(ms);
}

function showPath(tid, opts) {
  const o = opts || {};
  const slots = ['', '', '', '', '', '', '', '', '', '', ''];
  for (const key of Object.keys(SLOT)) {
    const idx = SLOT[key] - 1;
    if (key === 'page') {
      const n = Number(o.page);
      slots[idx] = Number.isInteger(n) && n > 1 ? String(n) : '';
    } else {
      const value = trim(o[key]);
      slots[idx] = value ? encodeURIComponent(value) : '';
    }
  }
  return `/vodshow/${encodeURIComponent(tid)}${slots.map(s => `-${s}`).join('')}.html`;
}

function slotsOf(href, tid) {
  const path = norm(href).split('?')[0];
  const m = path.match(/\/vodshow\/([^/]+)\.html$/i);
  if (!m) return null;
  const parts = safeDecode(m[1]).split('-');
  if (parts.length !== 12 || parts[0] !== tid) return null;
  return parts.slice(1);
}

function mediaTypeOf(label, episodeCount) {
  const text = norm(label);
  if (/动漫|动画/.test(text)) return 'anime';
  if (/综艺|真人秀/.test(text)) return 'variety';
  if (/短剧|微短剧/.test(text)) return 'short';
  if (/电影|片$|纪录片/.test(text)) return 'movie';
  if (/剧/.test(text)) return 'series';
  return episodeCount > 1 ? 'series' : 'movie';
}

function absoluteUrl(raw, base) {
  const url = norm(raw).trim();
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url.replace(/^http:\/\//i, 'https://');
  if (url.startsWith('//')) return `https:${url}`;
  try {
    return new URL(url, base).toString();
  } catch {
    return '';
  }
}

export default function (hg) {
  const filterCache = new Map();

  async function fetchText(path, ctx, ttl) {
    const url = /^https?:\/\//i.test(path) ? path : `${SITE}${path}`;
    const res = await hg.http.fetch({
      url,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', Referer: `${SITE}/` },
      retry: 1,
      signal: ctx.signal,
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 3600 } } : {}),
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content not found or removed');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
    return norm(res.data);
  }

  async function fetchDoc(path, ctx, ttl) {
    return hg.html.parse(await fetchText(path, ctx, ttl));
  }

  function coverOf(raw) {
    const url = norm(raw).trim();
    if (!url) return '';
    if (url.startsWith('//')) return `https:${url}`;
    if (url.startsWith('/')) return `${SITE}${url}`;
    return /^https?:\/\//i.test(url) ? url.replace(/^http:\/\//i, 'https://') : '';
  }

  function pickCover(anchor, img) {
    const cands = [
      anchor && anchor.attr('data-original'),
      anchor && anchor.attr('data-src'),
      anchor && anchor.attr('data-background'),
      img && img.attr('data-original'),
      img && img.attr('data-src'),
      img && img.attr('src'),
    ];
    for (const cand of cands) {
      const url = coverOf(cand);
      if (!url || PLACEHOLDER_RE.test(url)) continue;
      return url;
    }
    const style = norm(anchor && anchor.attr('style'));
    const m = style.match(/url\((['"]?)([^'")]+)\1\)/i);
    if (m) {
      const url = coverOf(m[2]);
      if (url && !PLACEHOLDER_RE.test(url)) return url;
    }
    return '';
  }

  // Badge limit is 8 characters: variety-show issue badges have 10, so compress to MM-DD to fit.
  function shortBadge(text) {
    const t = trim(text);
    if (!t) return '';
    if (t.length <= 8) return t;
    const date = t.match(/(\d{4})(\d{2})(\d{2})/);
    if (date) return `${date[2]}-${date[3]}`;
    const count = t.match(/(\d+)\s*集/);
    if (count) return `Ep ${count[1]}`.slice(0, 8);
    return '';
  }

  function cardsOf(root, fallbackType) {
    const out = [];
    const seen = new Set();
    for (const anchor of root.select('a')) {
      const m = norm(anchor.attr('href')).match(HREF_DETAIL_RE);
      if (!m || seen.has(m[1])) continue;
      const img = anchor.first('img');
      const title = trim(anchor.attr('title')) || trim(img && (img.attr('alt') || img.attr('title')));
      if (!title) continue;
      seen.add(m[1]);
      const item = { id: m[1], title, type: fallbackType || 'other' };
      const cover = pickCover(anchor, img);
      if (cover) item.cover = cover;
      const parent = anchor.parent();
      const badgeNode = anchor.first('span.pic-text') || (parent && parent.first('span.pic-text'));
      const badge = shortBadge(badgeNode && badgeNode.text());
      if (badge) item.badge = badge;
      out.push(item);
    }
    return out;
  }

  function episodesOf(doc) {
    const groups = new Map();
    for (const pane of doc.select('[id^="playlist"]')) {
      const sid = norm(pane.attr('id')).replace(/[^\d]/g, '');
      if (!sid) continue;
      const list = groups.get(sid) || [];
      for (const anchor of pane.select('a')) {
        const m = norm(anchor.attr('href')).match(HREF_PLAY_RE);
        if (!m || m[2] !== sid) continue;
        const ep = Number(m[3]);
        if (!Number.isInteger(ep) || ep < 1) continue;
        if (list.some(e => e.ep === ep)) continue;
        list.push({ ep, label: trim(anchor.text()) });
      }
      if (list.length) groups.set(sid, list);
    }
    if (!groups.size) {
      for (const anchor of doc.select('a')) {
        const m = norm(anchor.attr('href')).match(HREF_PLAY_RE);
        if (!m) continue;
        const sid = m[2];
        const ep = Number(m[3]);
        const list = groups.get(sid) || [];
        if (!Number.isInteger(ep) || ep < 1 || list.some(e => e.ep === ep)) continue;
        list.push({ ep, label: trim(anchor.text()) });
        groups.set(sid, list);
      }
    }
    const out = [];
    for (const [sid, list] of groups) {
      list.sort((a, b) => a.ep - b.ep);
      out.push({
        id: sid,
        label: groups.size > 1 ? `Line ${sid}` : 'Default Line',
        kind: 'main',
        episodes: list.map((e, i) => ({
          id: `${sid}-${e.ep}`,
          index: i + 1,
          episodeNumber: e.ep,
          label: (e.label || `Episode ${e.ep}`).slice(0, 200),
        })),
      });
    }
    return out;
  }

  async function filterData(tid, ctx) {
    const hit = filterCache.get(tid);
    if (hit && Date.now() - hit.at < FILTER_TTL_MS) return hit;
    const buckets = { area: new Map(), by: new Map(), genre: new Map(), lang: new Map(), year: new Map() };
    let doc;
    try {
      doc = await fetchDoc(`/vodtype/${encodeURIComponent(tid)}.html`, ctx, 1800);
    } catch (error) {
      if (error && error.code === 'CANCELLED') throw error;
      const empty = { at: Date.now(), filters: [], sorts: [] };
      return empty;
    }
    for (const anchor of doc.select('a')) {
      const slots = slotsOf(anchor.attr('href'), tid);
      if (!slots) continue;
      const label = trim(anchor.text());
      if (!label || label.length > 8) continue;
      for (const key of ['area', 'by', 'genre', 'lang', 'year']) {
        const idx = SLOT[key] - 1;
        const value = slots[idx];
        if (!value) continue;
        const others = slots.filter((v, i) => i !== idx && v);
        if (others.length) continue;
        if (!buckets[key].has(value)) buckets[key].set(value, label);
      }
    }
    const toOptions = key => Array.from(buckets[key], ([id, label]) => ({ id, label }));
    const filters = [];
    for (const [key, label] of [['area', 'Region'], ['genre', 'Genre'], ['year', 'Year'], ['lang', 'Language']]) {
      const options = toOptions(key);
      if (options.length > 1) filters.push({ id: key, label, options });
    }
    const sorts = toOptions('by');
    const data = { at: Date.now(), filters, sorts };
    filterCache.set(tid, data);
    return data;
  }

  function parsePlayerData(html) {
    const anchor = html.indexOf('player_data');
    if (anchor < 0) return null;
    const start = html.indexOf('{', anchor);
    if (start < 0) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i += 1) {
      const ch = html[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  // encrypt: 0 plain / 1 URL-encoded / 2 Base64(URL-encoded). This site currently uses only 2.
  function playbackUrl(player) {
    let raw = norm(player && player.url).replace(/\\\//g, '/').trim();
    if (!raw) return '';
    const enc = Number(player && player.encrypt);
    if (enc === 2) {
      let b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4 !== 0) b64 += '=';
      try {
        raw = hg.codec.utf8Decode(hg.codec.base64Decode(b64));
      } catch {
        return '';
      }
      raw = safeDecode(raw);
    } else if (enc === 1) {
      raw = safeDecode(raw);
    }
    return raw.trim();
  }

  async function resolveStream(url, ctx) {
    const res = await hg.http.fetch({
      url,
      responseType: 'text',
      headers: { 'User-Agent': UA, Accept: '*/*', Referer: `${SITE}/` },
      timeoutMs: 12000,
      maxBytes: 2 * 1024 * 1024,
      retry: 1,
      signal: ctx.signal,
    });
    if (!res.ok) throw new hg.PluginError('CONTENT_LOCKED', `Stream fetch failed (${res.status})`);
    const text = norm(res.data);
    const finalUrl = res.url || url;
    if (!/#EXTM3U/i.test(text)) {
      if (/\.mp4(\?|$)/i.test(url)) {
        return { streams: [{ url: finalUrl, kind: 'media', format: 'progressive', headers: { Referer: `${SITE}/` } }] };
      }
      throw new hg.PluginError('UPSTREAM_CHANGED', 'The fetched playlist is not HLS');
    }
    let target = finalUrl;
    if (/#EXT-X-STREAM-INF/i.test(text)) {
      const base = finalUrl.replace(/[?#].*$/, '');
      const variant = text
        .split('\n')
        .map(line => line.trim())
        .find(line => line && !line.startsWith('#'));
      const resolved = variant ? absoluteUrl(variant, base) : '';
      if (resolved) target = resolved;
    }
    return {
      streams: [{ url: target, kind: 'media', format: 'hls', headers: { Referer: `${SITE}/` } }],
    };
  }

  async function catalogList(params, ctx) {
    const tid = trim(params && params.categoryId);
    if (!CAT_TYPE.has(tid)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
    const page = pageNo(params && params.cursor);
    const filters = (params && params.filters) || {};
    const pick = key => {
      const value = filters[key];
      const first = Array.isArray(value) ? value[0] : value;
      return trim(first);
    };
    const opts = {
      area: pick('area'),
      genre: pick('genre'),
      lang: pick('lang'),
      year: pick('year'),
      by: trim(params && params.sort),
      page,
    };
    const doc = await fetchDoc(showPath(tid, opts), ctx, 120);
    const items = cardsOf(doc, CAT_TYPE.get(tid));
    const out = { items };
    if (items.length) {
      const nextPath = showPath(tid, { ...opts, page: page + 1 });
      const hasNext = doc
        .select('a')
        .some(a => norm(a.attr('href')).split('?')[0] === nextPath) || items.length >= PAGE_SIZE;
      if (hasNext) out.next = String(page + 1);
    }
    return out;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = await fetchDoc('/', ctx, 900);
        const sections = [];
        for (const panel of doc.select('div.myui-panel')) {
          const list = panel.first('ul.myui-vodlist');
          if (!list) continue;
          const head = panel.first('h3.title');
          const title = trim(head && head.text()) || `Section ${sections.length + 1}`;
          const moreHref = norm((panel.select('a.more')[0] || { attr: () => '' }).attr('href'));
          const tidMatch = moreHref.match(/\/vodtype\/(\d+)\.html/);
          const tid = tidMatch ? tidMatch[1] : '';
          const items = cardsOf(list, tid ? CAT_TYPE.get(tid) || 'other' : 'other');
          if (!items.length) continue;
          const section = {
            id: tid ? `cat:${tid}` : `hot:${sections.length}`,
            title,
            layout: sections.length === 0 ? 'row' : 'grid',
            items,
          };
          if (tid) section.more = true;
          sections.push(section);
          if (sections.length >= 8) break;
        }
        if (!sections.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Home page structure has changed');
        return { items: sections, next: null };
      },

      async listSection(params, ctx) {
        const id = trim(params && params.sectionId);
        const m = id.match(/^cat:(\d+)$/);
        if (!m) return { items: [], next: null };
        return catalogList({ categoryId: m[1], cursor: params && params.cursor }, ctx);
      },
    },

    catalog: {
      async getCategories() {
        return CATS.map(c => ({ id: c.id, label: c.label }));
      },

      async getFilters(params, ctx) {
        const tid = trim(params && params.categoryId) || '2';
        if (!CAT_TYPE.has(tid)) return { filters: [], sorts: [] };
        const data = await filterData(tid, ctx);
        return { filters: data.filters, sorts: data.sorts };
      },

      async list(params, ctx) {
        return catalogList(params, ctx);
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params && params.query);
        if (!query) return { items: [], next: null };
        const page = pageNo(params && params.cursor);
        const path = `/vodsearch/-------------.html?wd=${encodeURIComponent(query)}`;
        const doc = await fetchDoc(path, ctx, 60);
        const items = cardsOf(doc);
        const out = { items };
        if (page === 1 && items.length >= PAGE_SIZE) out.next = '2';
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
        const doc = await fetchDoc(`/voddetail/${id}.html`, ctx, 300);

        const head = doc.first('h1.title') || doc.first('h1');
        let title = trim(head && head.text());
        if (!title) {
          const tag = doc.first('title');
          title = trim(tag && tag.text()).split(/\s*[-_]\s*/)[0];
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'Detail page structure has changed');

        const detail = { id, title, type: 'series', playlists: [] };

        const poster = doc.first('.myui-content__thumb a') || doc.first('.myui-content__thumb img');
        const cover = poster ? pickCover(poster, poster.first('img') || poster) : '';
        if (cover) detail.cover = cover;

        const infoText = doc
          .select('p.data')
          .map(p => trim(p.text()))
          .join(' ');
        const catLabel = (infoText.match(/分类：([^地]*?)地区：/) || [])[1] || '';
        const year = (infoText.match(/年份：(\d{4})/) || [])[1] || '';
        const area = (infoText.match(/地区：([^年]*?)年份：/) || [])[1] || '';
        const actor = (infoText.match(/主演：(.+?)(?:导演：|$)/) || [])[1] || '';
        const director = (infoText.match(/导演：(.+?)(?:简介：|$)/) || [])[1] || '';
        const updated = (infoText.match(/更新：(\d{4}-\d{2}-\d{2}[^ ]*(?: \d{2}:\d{2}:\d{2})?)/) || [])[1] || '';

        const descBox = doc.first('#desc .content');
        let description = trim(descBox && descBox.text()).replace(/详情$/,'');
        if (!description) {
          const meta = doc.first('meta[name="description"]');
          description = trim(meta && meta.attr('content'));
        }
        if (description) detail.description = description.slice(0, 5000);

        const splitNames = value =>
          norm(value)
            .split(/[,，/、]/)
            .map(s => s.trim().slice(0, 30))
            .filter(Boolean);

        const tags = [];
        if (catLabel) tags.push(...splitNames(catLabel));
        if (year) tags.push(year);
        if (area) tags.push(area);
        if (tags.length) detail.tags = Array.from(new Set(tags)).slice(0, 20);
        if (year) detail.year = Number(year) || undefined;

        // MediaDetail only accepts people, so actors and directors both go in with a role.
        const people = [];
        for (const name of splitNames(director)) people.push({ name, role: 'Director' });
        for (const name of splitNames(actor)) people.push({ name, role: 'Actor' });
        if (people.length) detail.people = people.slice(0, 30);

        const updatedMs = toMs(updated);
        if (updatedMs !== undefined) detail.updatedAt = updatedMs;

        // The channel ID in the breadcrumb is the most accurate, more reliable than the category field on the detail page.
        const crumbTid = (norm((doc.select('#content-container a[href*="/vodtype/"]')[0] || { attr: () => '' }).attr('href')).match(/\/vodtype\/(\d+)\.html/) || [])[1] || '';

        detail.playlists = episodesOf(doc);
        if (!detail.playlists.length) throw new hg.PluginError('CONTENT_LOCKED', 'This title has no playable episodes yet');
        const count = detail.playlists[0].episodes.length;
        detail.episodeCount = count;
        detail.totalEpisodes = count;
        detail.type = (crumbTid && CAT_TYPE.get(crumbTid)) || mediaTypeOf(catLabel, count);
        if (count === 1 && (catLabel === '' || !/综艺|动漫/.test(catLabel))) detail.type = 'movie';
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
        const m = trim(params && params.episodeId).match(/^(\d+)-(\d+)$/);
        if (!m) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid episode ID');
        const sid = m[1];
        const ep = m[2];

        const html = await fetchText(`/vodplay/${id}-${sid}-${ep}.html`, ctx, 0);
        const player = parsePlayerData(html);
        if (!player) throw new hg.PluginError('UPSTREAM_CHANGED', 'Play page structure has changed');

        const note = trim(player.note);
        if (note && /VIP|会员|订阅|付费/.test(note)) throw new hg.PluginError('CONTENT_LOCKED', note);

        const url = playbackUrl(player);
        if (!url) throw new hg.PluginError('CONTENT_LOCKED', 'This line provided no playable URL');
        if (!/^https?:\/\//i.test(url)) {
          throw new hg.PluginError('CONTENT_LOCKED', 'This line requires a dedicated player to parse');
        }
        return resolveStream(url, ctx);
      },

      async matchUrl(params) {
        const url = norm(params && params.url);
        const play = url.match(PLAY_RE);
        if (play) return { mediaId: play[1], episodeId: `${play[2]}-${play[3]}` };
        const detail = url.match(DETAIL_RE);
        if (detail) return { mediaId: detail[1] };
        return null;
      },
    },
  };
}
