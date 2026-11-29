export const meta = {
  id: 'dpw.source',
  name: '66 Blockbusters',
  version: '1.1.0',
  protocol: 1,
  kind: 'source',
  description:
    '66 Blockbusters (77dpw.vip) single-file source: six home sections, paging for five channels, details and episodic HLS; the play page source is base64+urlencode ciphertext, the fast line plays directly, and the Tencent/iQIYI/Mango/Bilibili lines are handed to the system to open as external; site search requires an image captcha and is not offered',
  mature: false,
  linkDomains: ['77dpw.vip'],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const BASE = 'https://www.77dpw.vip';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Apple CMS ajax list endpoint: category pages use it natively for "load more"; it has more fields than the HTML, plus page numbers.
const AJAX = '/index.php/ajax/data';

// Line labels on the detail page are the source names; observed to match the from value on the play page one to one:
//   Jisu          → jsm3u8  → m3u8 on vv.jisuzyv.com
//   Tencent Video → qq      → v.qq.com
//   iQIYI         → qiyi    → iqiyi.com
//   Mango TV      → mgtv    → mgtv.com
// Since host 0.0.5 supports kind:"external", the licensed lines are no longer filtered out; playback hands them to the system.
const PLATFORM_TAB = /腾讯|爱奇艺|优酷|芒果|B站|bilibili|搜狐|PPTV|咪咕|抖音|乐视|AcFun/i;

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

const CATS = [
  { id: '1', label: 'Movies', type: 'movie' },
  { id: '2', label: 'Anime', type: 'anime' },
  { id: '3', label: 'Series', type: 'series' },
  { id: '4', label: 'Short Dramas', type: 'short' },
  { id: '5', label: 'Variety', type: 'variety' },
];

const DETAIL_RE = /^https?:\/\/(?:www\.)?77dpw\.vip\/voddetail\/(\d+)\.html/i;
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

let base64Impl = null;

// URLs on this site use encrypt=2: base64 first, then the whole string is percent-encoded.
//   JTY4JTc0… → %68%74%74%70%73… → https://…
function decodeUrl(raw, encrypt) {
  let text = trim(norm(raw));
  if (!text) return '';
  if (Number(encrypt) === 2 && base64Impl) {
    try {
      const bytes = base64Impl(text);
      if (bytes && bytes.length) {
        let out = '';
        for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
        text = out;
      }
    } catch {
      // If it cannot be decoded, carry on with the value as is
    }
  }
  if (/%[0-9a-f]{2}/i.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      text = text.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }
  }
  return trim(text);
}

function imageOf(raw) {
  const url = trim(raw);
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (/\/load\.gif|placeholder|^\/$/i.test(url)) return '';
  if (url.startsWith('/')) return `${BASE}${url}`;
  return url;
}

function typeOf(typeId, typeName, episodes) {
  const byId = CATS.find(c => c.id === String(typeId));
  if (byId) return byId.type;
  const t = norm(typeName);
  if (/动漫|动画/.test(t)) return 'anime';
  if (/综艺/.test(t)) return 'variety';
  if (/短剧/.test(t)) return 'short';
  if (/纪录/.test(t)) return 'documentary';
  if (/剧|连续/.test(t)) return 'series';
  return episodes > 1 ? 'series' : 'movie';
}

export default function (hg) {
  base64Impl = s => hg.codec.base64Decode(s);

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

  async function ajax(tid, page, ctx, ttl) {
    const res = await hg.http.fetch({
      url: `${BASE}${AJAX}`,
      query: { mid: '1', tid: String(tid || 0), page: String(page), limit: '20' },
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        Referer: `${BASE}/`,
        'X-Requested-With': 'XMLHttpRequest',
      },
      responseType: 'json',
      retry: 1,
      signal: ctx.signal,
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 900 } } : {}),
    });
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `The list endpoint returned ${res.status}`);
    const data = typeof res.data === 'string' ? safeJson(res.data) : res.data;
    if (!data || !Array.isArray(data.list)) {
      throw new hg.PluginError('UPSTREAM_CHANGED', 'The list endpoint structure has changed');
    }
    return data;
  }

  function itemOf(row) {
    const id = String(row && row.vod_id);
    const title = trim(row && row.vod_name);
    if (!/^\d+$/.test(id) || !title) return null;
    const serial = Number(row.vod_serial);
    const total = Number(row.vod_total);
    const item = {
      id,
      title: title.slice(0, 200),
      type: typeOf(row.type_id, row.type_name, Number.isFinite(serial) ? serial : 0),
    };
    const cover = imageOf(row.vod_pic);
    if (cover) item.cover = cover;
    const blurb = trim(row.vod_blurb) || trim(String(row.vod_content || '').replace(/<[^>]+>/g, ''));
    if (blurb) item.description = blurb.slice(0, 400);
    const tags = [row.type_name, row.vod_area, row.vod_year].map(v => trim(norm(v))).filter(Boolean);
    if (tags.length) item.tags = tags.slice(0, 4);
    const score = Number(row.vod_score);
    if (Number.isFinite(score) && score > 0) item.score = Math.min(10, score);
    const year = Number(row.vod_year);
    if (Number.isFinite(year) && year > 1900) item.year = year;
    if (row.vod_isend !== undefined) item.status = Number(row.vod_isend) === 1 ? 'finished' : 'ongoing';
    if (Number.isFinite(total) && total > 0) item.episodeCount = total;
    else if (Number.isFinite(serial) && serial > 0) item.episodeCount = serial;
    const remark = trim(row.vod_remarks);
    if (remark && !item.episodeCount && remark.length <= 8) item.badge = remark;
    return item;
  }

  function pageOf(data, builder) {
    const page = Number(data.page) || 1;
    const pages = Number(data.pagecount) || 1;
    const out = { items: (data.list || []).map(builder).filter(Boolean) };
    const total = Number(data.total);
    if (Number.isFinite(total) && total > 0) out.total = total;
    if (page < pages) out.next = String(page + 1);
    return out;
  }

  // In the mxpro template every line panel id is panel1, so sid cannot be read from it; rely on order:
  // the i-th module-tab-item matches the i-th module-play-list-content, and sid is taken from the episode link.
  function playlistsOf(doc, id) {
    const tabNames = doc
      .select('.module-tab-item')
      .map(t => trim(t.attr('data-dropdown-value') || t.text()));
    const panes = doc.select('.module-play-list-content');
    const playlists = [];
    panes.forEach((pane, i) => {
      const label = tabNames[i] || '';
      const episodes = [];
      const seenNid = new Set();
      for (const anchor of pane.select('a')) {
        const m = norm(anchor.attr('href')).match(HREF_PLAY_RE);
        if (!m || m[1] !== id) continue;
        const sid = m[2];
        const nid = Number(m[3]);
        if (!Number.isInteger(nid) || seenNid.has(nid)) continue;
        seenNid.add(nid);
        const span = anchor.first('span');
        episodes.push({
          id: `s${sid}e${nid}`,
          index: episodes.length + 1,
          episodeNumber: nid,
          label: trim((span && span.text()) || anchor.attr('title')) || String(nid),
        });
      }
      if (!episodes.length) return;
      const sid = episodes[0].id.slice(1).replace(/e\d+$/, '');
      if (playlists.some(p => p.id === `s${sid}`)) return;
      playlists.push({
        id: `s${sid}`,
        label: (label || `Line ${sid}`).slice(0, 200),
        kind: 'main',
        episodes,
      });
    });
    return playlists;
  }

  return {
    home: {
      async getSections(params, ctx) {
        // One ajax call is over 100 KB; send them all in parallel, since chaining them takes three or four seconds.
        const [latest, ...rest] = await Promise.all([
          ajax(0, 1, ctx, 600),
          ...CATS.map(cat => ajax(cat.id, 1, ctx, 600)),
        ]);
        const pick = data => (data.list || []).map(itemOf).filter(Boolean).slice(0, 24);
        const sections = [
          { id: 'latest', title: 'Latest updates', layout: 'grid', items: pick(latest) },
        ];
        CATS.forEach((cat, i) => {
          const items = pick(rest[i]);
          if (items.length) sections.push({ id: `c${cat.id}`, title: cat.label, layout: 'row', items });
        });
        if (sections.length < 2) throw new hg.PluginError('UPSTREAM_CHANGED', 'Could not get any home page content');
        return { items: sections, next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return CATS.map(c => ({ id: c.id, label: c.label }));
      },

      async list(params, ctx) {
        const id = trim(params && params.categoryId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        const page = pageNo(params && params.cursor);
        const data = await ajax(id, page, ctx, 120);
        const out = pageOf(data, itemOf);
        const t = typeOf(id, '', 0);
        for (const item of out.items) item.type = t;
        return out;
      },
    },

    // Site search requires an image captcha (/index.php/ajax/verify_check?type=search),
    // which cannot be passed without a logged-in session, so no search capability is provided.

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
        const doc = await fetchDoc(`/voddetail/${id}.html`, ctx, 0);

        let title = '';
        const h1 = doc.first('h1');
        if (h1) title = trim(h1.text());
        if (!title) {
          const t = doc.first('.module-info-name') || doc.first('title');
          title = trim(t && t.text()).split(/\s*[-_|]\s*/)[0];
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'The detail page structure has changed');

        const out = { id, title: title.slice(0, 200), type: 'movie', playlists: [] };

        const coverImg = doc.first('.module-item-pic img') || doc.first('.module-info-pic img');
        const cover = imageOf(
          (coverImg &&
            (coverImg.attr('data-original') || coverImg.attr('data-src') || coverImg.attr('src'))) || ''
        );
        if (cover) out.cover = cover;

        const intro = doc.first('.module-info-introduction') || doc.first('.vod_content');
        const overview = trim(intro && intro.text());
        if (overview) out.description = overview.slice(0, 5000);

        // Category/year/region are all in module-info-item, in the form "key: value"
        const tags = [];
        let catName = '';
        let year = 0;
        for (const span of doc.select('.module-info-item')) {
          const text = trim(span.text());
          const m = text.match(/^(分类|类型|年份|地区|语言)[：:](.+)$/);
          if (!m) continue;
          if (m[1] === '分类' || m[1] === '类型') catName = trim(m[2]);
          else if (m[1] === '年份') year = Number(trim(m[2]).replace(/[^0-9]/g, '')) || 0;
          else if (m[1] === '地区') tags.push(trim(m[2]));
        }
        if (catName) tags.unshift(catName);
        if (year) tags.push(String(year));
        if (tags.length) out.tags = tags.slice(0, 6);

        const playlists = playlistsOf(doc, id);
        if (!playlists.length) {
          throw new hg.PluginError(
            'CONTENT_LOCKED',
            'This title only has licensed Tencent Video/iQIYI/Mango TV pages and no direct source'
          );
        }

        const total = Math.max(...playlists.map(p => p.episodes.length));
        out.type = typeOf('', catName, total);
        out.playlists = playlists;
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
        const sid = (trim(params && params.playlistId).match(/^s(\d+)$/) || [])[1];
        const nid = (trim(params && params.episodeId).match(/e(\d+)$/) || [])[1];
        if (!sid || !nid) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid episode identifier');

        // The URL is signed on the spot, so do not cache it; reread the play page on every playback.
        const html = await fetchText(`/vodplay/${id}-${sid}-${nid}.html`, ctx, 0);
        const m = html.match(/player_aaaa\s*=\s*(\{[\s\S]*?\})\s*<\/script>/);
        if (!m) throw new hg.PluginError('UPSTREAM_CHANGED', 'No player configuration in the play page');
        const cfg = safeJson(m[1].trim());
        if (!cfg) throw new hg.PluginError('UPSTREAM_CHANGED', 'Failed to parse the player configuration');

        const url = decodeUrl(cfg.url, cfg.encrypt);
        if (!url) throw new hg.PluginError('CONTENT_LOCKED', 'This line provided no URL');
        const from = trim(cfg.from);
        if (!/\.m3u8(\?|$)/i.test(url)) {
          // Licensed platform page: the host cannot play it, but the URL is valid, so hand it to the system.
          if (/^https?:\/\//i.test(url)) return { streams: [externalStream(url, from, from)] };
          throw new hg.PluginError('CONTENT_LOCKED', `${from || 'This line'} has no playable URL`);
        }
        // Deliberately no liveness probe here: the Jisu CDN (vv.jisuzyv.com) only admits mainland China networks,
        // so probing from elsewhere can never get the playlist, and the resulting "dead" verdict would be false.
        return {
          streams: [
            {
              url,
              kind: 'media',
              format: 'hls',
              label: (trim(cfg.from) || 'Direct').slice(0, 40),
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
        const c = raw.match(/^https?:\/\/(?:www\.)?77dpw\.vip\/vodtype\/(\d+)/i);
        if (c) return { categoryId: c[1] };
        return null;
      },
    },
  };
}
