export const meta = {
  id: 'pianku.source',
  name: 'Pianku',
  version: '1.1.0',
  protocol: 1,
  kind: 'source',
  description:
    'Pianku (4k01.pianku.online) single-file source: nine-grid home sections, four main categories, keyword search, details and episodic HLS; the play page puts the source in player_aaaa, its own m3u8 lines play directly, and the Tencent/Youku/Bilibili/iQIYI lines are handed to the system to open as external',
  mature: false,
  linkDomains: ['pianku.online'],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const BASE = 'https://4k01.pianku.online';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// A single title on the site often has five lines: two or three are its own m3u8, the rest are Tencent, Youku, Bilibili and iQIYI
// play pages. Since host 0.0.5 supports kind:"external", these URLs can be opened in the system browser, so they are no longer
// filtered out by label; they stay in the episode list and playback routes them by URL type.
const PLATFORM_TAB = /腾讯|优酷|奇异|爱奇艺|B站|bilibili|芒果|搜狐|PPTV|咪咕|抖音|乐视|AcFun/i;

const EXTERNAL_APP = [
  [/qq|腾讯/i, 'Tencent Video'],
  [/qiyi|奇异|爱奇艺/i, 'iQIYI'],
  [/youku|优酷/i, 'Youku'],
  [/bilibili|B站/i, 'Bilibili'],
  [/mgtv|芒果/i, 'Mango TV'],
  [/sohu|搜狐/i, 'Sohu Video'],
  [/pptv|pp视频/i, 'PPTV'],
  [/migu|咪咕/i, 'Migu Video'],
  [/letv|乐视/i, 'LeTV Video'],
  [/acfun/i, 'AcFun'],
];

function appOf(...hints) {
  const text = hints.filter(Boolean).join(' ');
  for (const [re, app] of EXTERNAL_APP) if (re.test(text)) return app;
  return '';
}

// External opening carries no request headers, cookies or transforms; the host only passes the URL to the system, so no headers here.
function externalStream(url, label, from) {
  const app = appOf(from, label, url);
  const stream = { url, kind: 'external' };
  if (app) stream.external = { app };
  stream.label = (app || trim(label) || 'Open externally').slice(0, 60) + ' · Open externally';
  return stream;
}

const CAT_TYPE = { 20: 'movie', 37: 'series', 43: 'anime', 45: 'variety' };
const SUB_PARENT = {
  28: 'movie', 29: 'movie', 30: 'movie', 31: 'movie', 32: 'movie', 33: 'movie',
  34: 'movie', 35: 'movie', 36: 'movie', 21: 'movie', 22: 'movie', 23: 'movie',
  24: 'movie', 25: 'movie', 26: 'movie', 27: 'movie', 46: 'movie', 47: 'movie',
  38: 'series', 39: 'series', 40: 'series', 41: 'series', 42: 'series',
  44: 'anime', 48: 'variety', 49: 'variety', 50: 'variety',
};

const DETAIL_RE = /^https?:\/\/4k01\.pianku\.online\/voddetail\/(\d+)\.html/i;
const HREF_DETAIL_RE = /\/voddetail\/(\d+)\.html/;
const HREF_PLAY_RE = /\/vodplay\/(\d+)-(\d+)-(\d+)\.html/;

const norm = s => (typeof s === 'string' ? s : '');
const trim = s => norm(s).replace(/\s+/g, ' ').trim();
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Covers come from Tencent/Youku image hosts and from the site's own /upload/. Site-relative paths get the domain prepended.
function imageOf(raw) {
  const url = trim(raw);
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (/^\/load\.gif/i.test(url)) return '';
  if (url.startsWith('/')) return `${BASE}${url}`;
  return url;
}

function typeOf(catId, name, episodes) {
  const byId = CAT_TYPE[Number(catId)] || SUB_PARENT[Number(catId)];
  if (byId) return byId;
  const t = norm(name);
  if (/动漫|动画/.test(t)) return 'anime';
  if (/综艺/.test(t)) return 'variety';
  if (/纪录/.test(t)) return 'documentary';
  if (/剧|连续/.test(t)) return 'series';
  if (episodes > 1) return 'series';
  return 'movie';
}

export default function (hg) {
  let catCache = null;

  async function fetchText(path, ctx, ttl) {
    const url = /^https?:\/\//i.test(path) ? path : `${BASE}${path}`;
    const res = await hg.http.fetch({
      url,
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', Referer: `${BASE}/` },
      retry: 0,
      signal: ctx.signal,
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 900 } } : {}),
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `The site returned ${res.status}`);
    return norm(res.data);
  }

  async function fetchDoc(path, ctx, ttl) {
    return hg.html.parse(await fetchText(path, ctx, ttl));
  }

  function cardOf(anchor) {
    const href = norm(anchor.attr('href'));
    const m = href.match(HREF_DETAIL_RE);
    if (!m) return null;
    const box = anchor.first('.vod-info');
    const title = trim(
      (box && box.first('.title') && box.first('.title').text()) ||
        anchor.attr('title') ||
        anchor.text()
    );
    if (!title) return null;
    const item = { id: m[1], title: title.slice(0, 200), type: 'movie' };

    const img = anchor.first('img');
    const cover = imageOf(
      (img && (img.attr('data-original') || img.attr('data-src') || img.attr('src'))) || ''
    );
    if (cover) item.cover = cover;

    const sub = box && box.first('.subtitle');
    const subText = trim(sub && sub.text());
    const tag = subText.split(/\s*\/\s*/)[0];
    if (tag) {
      item.type = typeOf('', tag, 0);
      item.tags = [tag];
    }
    const year = (subText.match(/\b(19|20)\d{2}\b/) || [])[0];
    if (year) {
      item.year = Number(year);
      if (item.tags) item.tags = [tag, year];
    }
    const remarks = anchor.first('.remarks');
    const note = trim(remarks && remarks.text());
    if (note && note.length <= 8 && !/^\d{4}年/.test(note)) item.badge = note;
    return item;
  }

  function cardsOf(root) {
    const out = [];
    const seen = new Set();
    for (const anchor of root.select('a')) {
      const card = cardOf(anchor);
      if (!card || seen.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
    }
    return out;
  }

  async function categoriesOf(ctx) {
    if (catCache) return catCache;
    const doc = await fetchDoc('/', ctx, 1800);
    const seen = new Map();
    for (const anchor of doc.select('a')) {
      const m = norm(anchor.attr('href')).match(/^\/vodtype\/(\d+)\.html$/);
      if (!m) continue;
      const label = trim(anchor.text());
      if (!label || label.length > 12 || label === '更多') continue;
      if (seen.has(m[1])) continue;
      seen.set(m[1], label);
    }
    const cats = Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
    if (!cats.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Could not parse the category navigation');
    catCache = cats;
    return cats;
  }

  // Detail page: title, cover and synopsis are in detail-*, lines and episodes are in play-source-section.
  async function detailOf(id, ctx) {
    const doc = await fetchDoc(`/voddetail/${id}.html`, ctx, 0);

    const h1 = doc.first('h1.detail-title');
    let title = '';
    if (h1) {
      // The title wraps a detail-remarks schedule note, which must be removed first.
      const note = h1.first('.detail-remarks');
      title = trim(h1.text());
      const remark = trim(note && note.text());
      if (remark && title.endsWith(remark)) title = trim(title.slice(0, -remark.length));
    }
    if (!title) {
      const t = doc.first('title');
      title = trim(t && t.text()).split(/\s*[-_|]\s*/)[0];
    }
    if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'The detail page structure has changed');

    const coverImg = doc.first('.detail-pic img') || doc.first('.detail-pic');
    const cover = imageOf(
      (coverImg && (coverImg.attr('data-original') || coverImg.attr('data-src') || coverImg.attr('src'))) || ''
    );

    const meta = [];
    let catName = '';
    let year = 0;
    let area = '';
    for (const row of doc.select('.detail-meta span')) {
      const text = trim(row.text());
      if (!text) continue;
      if (/^分类[：:]/.test(text)) {
        catName = trim(text.replace(/^分类[：:]/, ''));
      } else if (/^年份[：:]/.test(text)) {
        const n = Number(text.replace(/[^0-9]/g, ''));
        if (Number.isFinite(n)) year = n;
      } else if (/^地区[：:]/.test(text)) {
        area = trim(text.replace(/^地区[：:]/, ''));
      } else if (/^主演[：:]/.test(text)) {
        const names = trim(text.replace(/^主演[：:]/, '')).split(/[,，\/、]/).map(s => s.trim()).filter(Boolean);
        if (names.length) meta.push({ people: names.slice(0, 8) });
      } else if (/^导演[：:]/.test(text)) {
        const names = trim(text.replace(/^导演[：:]/, '')).split(/[,，\/、]/).map(s => s.trim()).filter(Boolean);
        if (names.length) meta.push({ director: names[0] });
      }
    }

    const desc = doc.first('.detail-desc p');
    const overview = trim(desc && desc.text());

    // Lines: source-tab-item gives the label, source-pane gives the episodes
    const tabs = new Map();
    for (const tab of doc.select('.source-tab-item')) {
      const target = norm(tab.attr('data-target')).replace(/^playlist-/, '');
      if (!/^\d+$/.test(target)) continue;
      tabs.set(target, trim(tab.text()));
    }
    const playlists = [];
    for (const pane of doc.select('.source-pane')) {
      const sid = norm(pane.attr('id')).replace(/^playlist-/, '');
      if (!/^\d+$/.test(sid)) continue;
      const label = tabs.get(sid) || `Line ${sid}`;
      const episodes = [];
      const seenNid = new Set();
      for (const anchor of pane.select('a')) {
        const m = norm(anchor.attr('href')).match(HREF_PLAY_RE);
        if (!m || m[1] !== id || m[2] !== sid) continue;
        const nid = Number(m[3]);
        if (!Number.isInteger(nid) || seenNid.has(nid)) continue;
        seenNid.add(nid);
        episodes.push({
          id: `s${sid}e${nid}`,
          index: episodes.length + 1,
          episodeNumber: nid,
          label: trim(anchor.attr('title') || anchor.text()) || String(nid),
        });
      }
      if (!episodes.length) continue;
      playlists.push({ id: `s${sid}`, label: label.slice(0, 200), kind: 'main', episodes });
    }

    return { doc, title, cover, playlists, overview, catName, year, area, meta };
  }

  function metaOf(detail) {
    const out = {};
    if (detail.overview) out.description = detail.overview.slice(0, 5000);
    const tags = [detail.catName, detail.area, detail.year ? String(detail.year) : ''].filter(Boolean);
    if (tags.length) out.tags = tags;
    const people = [];
    for (const row of detail.meta) {
      if (row.director) people.push({ name: row.director, role: 'Director' });
      if (row.people) for (const name of row.people) people.push({ name, role: 'Actor' });
    }
    if (people.length) out.people = people.slice(0, 12);
    return out;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = await fetchDoc('/', ctx, 600);
        const sections = [];
        const seen = new Set();
        for (const block of doc.select('section, .section')) {
          const head = block.first('h2') || block.first('.section-title');
          const title = trim(head && head.text()).replace(/\s*更多\s*$/, '');
          if (!title || title.length > 16 || seen.has(title)) continue;
          const items = cardsOf(block);
          if (items.length < 3) continue;
          seen.add(title);
          sections.push({
            id: `s${sections.length}`,
            title,
            // The first home block is the featured carousel; each later block is a six-cell grid.
            layout: sections.length === 0 ? 'banner' : 'grid',
            items: items.slice(0, 24),
          });
          if (sections.length >= 9) break;
        }
        if (!sections.length) {
          const items = cardsOf(doc).slice(0, 30);
          if (!items.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'The home page structure has changed');
          sections.push({ id: 'latest', title: 'Recently added', layout: 'grid', items });
        }
        return { items: sections, next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return categoriesOf(ctx);
      },

      async list(params, ctx) {
        const id = trim(params && params.categoryId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        const page = pageNo(params && params.cursor);
        const path = page > 1 ? `/vodtype/${id}-${page}.html` : `/vodtype/${id}.html`;
        const doc = await fetchDoc(path, ctx, 120);
        const items = cardsOf(doc);
        const t = typeOf(id, '', 0);
        for (const item of items) item.type = t;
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
        // The Apple CMS search path is a fixed run of hyphens; the keyword goes in the wd parameter.
        const path = `/vodsearch/${'-'.repeat(13)}.html?wd=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ''}`;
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
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
        const detail = await detailOf(id, ctx);

        const out = { id, title: detail.title.slice(0, 200), type: 'movie', playlists: [] };
        if (detail.cover) out.cover = detail.cover;
        Object.assign(out, metaOf(detail));

        if (!detail.playlists.length) {
          throw new hg.PluginError(
            'CONTENT_LOCKED',
            'This title only has licensed Tencent/Youku/Bilibili/iQIYI pages and no direct source'
          );
        }

        const total = Math.max(...detail.playlists.map(p => p.episodes.length));
        out.type = typeOf('', detail.catName, total);
        out.playlists = detail.playlists;
        if (total > 1) {
          if (out.type === 'movie') out.type = 'series';
          out.episodeCount = total;
          out.totalEpisodes = total;
        }
        return out;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
        const playlistId = trim(params && params.playlistId);
        const episodeId = trim(params && params.episodeId);
        const sid = (playlistId.match(/^s(\d+)$/) || [])[1];
        const nid = (episodeId.match(/e(\d+)$/) || [])[1];
        if (!sid || !nid) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid episode identifier');

        // Refetch the play page on every playback: the URL in player_aaaa is signed on the spot and a cached one will expire.
        const html = await fetchText(`/vodplay/${id}-${sid}-${nid}.html`, ctx, 0);
        const m = html.match(/player_aaaa\s*=\s*(\{[\s\S]*?\})\s*<\/script>/);
        if (!m) throw new hg.PluginError('UPSTREAM_CHANGED', 'No player configuration in the play page');
        const cfg = safeJson(m[1].trim());
        if (!cfg) throw new hg.PluginError('UPSTREAM_CHANGED', 'Failed to parse the player configuration');

        const url = trim(norm(cfg.url).replace(/\\\//g, '/'));
        if (!url) throw new hg.PluginError('CONTENT_LOCKED', 'This line provided no URL');
        const from = trim(cfg.from);
        if (!/\.m3u8(\?|$)/i.test(url)) {
          // Licensed platform page: the host cannot play it, but the URL is valid, so hand it to the system.
          if (/^https?:\/\//i.test(url)) return { streams: [externalStream(url, from, from)] };
          throw new hg.PluginError('CONTENT_LOCKED', `${from || 'This line'} has no playable URL`);
        }
        return {
          streams: [
            {
              url,
              kind: 'media',
              format: 'hls',
              label: (from || 'Direct').slice(0, 40),
            },
          ],
        };
      },

      async matchUrl(params) {
        const raw = trim(params && params.url);
        const d = raw.match(DETAIL_RE);
        if (d) return { mediaId: d[1] };
        const p = raw.match(/\/vodplay\/(\d+)-(\d+)-(\d+)\.html/i);
        if (p) return { mediaId: p[1], episodeId: `s${p[2]}e${p[3]}` };
        const c = raw.match(/^https?:\/\/4k01\.pianku\.online\/vodtype\/(\d+)/i);
        if (c) return { categoryId: c[1] };
        return null;
      },
    },
  };
}
