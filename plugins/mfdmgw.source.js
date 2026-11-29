export const meta = {
  id: 'mfdmgw.source',
  name: 'Free Anime',
  version: '1.0.1',
  protocol: 1,
  kind: 'source',
  description:
    'Free Anime (mfdmgw.com) single-file source: MacCMS + mxpro template, home carousel and five language sections, hot ranking and weekly airing schedule; site-wide lists are paged through the in-site ajax API (category pages do not paginate), and search uses the ajax suggestion API to get around the image captcha; details include episodes, the play page takes the direct m3u8 from player_aaaa, and both the Feifan and Baofeng sources are returned when both exist; covers are taken from data-original because the site src is the same placeholder image',
  mature: false,
  linkDomains: [
    'mfdmgw.com',
    'www.mfdmgw.com',
    'img.picbf.com',
    'fffgood.com',
    'vip.ffzy-plays.com',
    'vip.ffzy-play6.com',
    'vip.ffzy-play9.com',
    'vip.ffzy-online.com',
    'vip.ffzy-online2.com',
    'bfeng11.com',
    'v.fengbao14.com',
    'c1.ddbbffcdn.com',
  ],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 25 },
};

const BASE = 'https://www.mfdmgw.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The site splits content into five language sections, plus two aggregate pages: the hot chart and the weekly airing schedule.
// Category pages render only the first screen (33 to 71 titles) and paging does not work: page/2 is identical to page/1,
// so All anime is paginated through the site ajax endpoint instead, which reaches all of its 12,000+ titles.
const CATS = [
  { id: 'all', label: 'All anime', kind: 'ajax' },
  { id: '1', label: 'Japanese anime', kind: 'type' },
  { id: '2', label: 'Chinese anime', kind: 'type' },
  { id: '3', label: 'Western anime', kind: 'type' },
  { id: '4', label: 'Hong Kong and Taiwan anime', kind: 'type' },
  { id: '5', label: 'Overseas anime', kind: 'type' },
  { id: 'hot', label: 'Hot chart', kind: 'label' },
  { id: 'new', label: 'Updated today', kind: 'label' },
  { id: 'week', label: 'Weekly schedule', kind: 'label' },
];

const CAT_MAP = new Map(CATS.map(c => [c.id, c]));
const AJAX_LIMIT = 30; // The site caps limit; 50 or more gets reset to 10
const SEARCH_LIMIT = 100; // The suggest endpoint ignores page, so fetch enough at once with limit

const DETAIL_RE = /^https?:\/\/(?:www\.)?mfdmgw\.com\/index\.php\/vod\/detail\/id\/(\d+)\.html/i;
const DETAIL_HREF_RE = /\/index\.php\/vod\/detail\/id\/(\d+)\.html/;
const PLAY_PATH_RE = /\/index\.php\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html/;

// Playback sources: Feifan (ff) and Baofeng (bfzy), each with its own CDN. Feifan geo-blocks overseas exits outright,
// so both are returned and the user switches between them.
const SOURCE_LABEL = [
  [/^ff/i, 'Feifan line'],
  [/^bfzy/i, 'Baofeng line'],
  [/^ty/i, 'Tianyi line'],
];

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
  if (url.startsWith('/template/') || url.startsWith('/static')) return '';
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

// This mxpro version puts the real cover on data-original; src is always the same orange placeholder
// (a logo image under /upload/mxprocms/). All 139 cards observed on the home page had an identical src,
// so reading src would fill the whole screen with placeholders.
const PLACEHOLDER_DIR = '/upload/mxprocms/';

function coverOf(img) {
  if (!img) return '';
  for (const raw of [img.attr('data-original'), img.attr('data-src'), img.attr('src')]) {
    const url = imageOf(raw);
    if (!url) continue;
    if (url.includes(PLACEHOLDER_DIR)) continue;
    // The Douban image host 301s to https; use https directly to save a hop
    return url.replace(/^http:\/\/lain\.bgm\.tv\//i, 'https://lain.bgm.tv/');
  }
  return '';
}

function sourceLabel(from) {
  const key = trim(from);
  if (!key) return '';
  for (const [re, label] of SOURCE_LABEL) if (re.test(key)) return label;
  return key.slice(0, 20);
}

// The play page inlines the configuration as `var player_aaaa={...}`, and vod_data nests another object,
// so a regex cut to the end of line is fooled by the inner closing brace; scan by matching braces instead.
function playerConfig(html) {
  const at = html.indexOf('player_aaaa');
  if (at < 0) return null;
  const start = html.indexOf('{', at);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i += 1) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
    } else if (c === '{') {
      depth += 1;
    } else if (c === '}') {
      depth -= 1;
      if (depth === 0) return safeJson(html.slice(start, i + 1));
    }
  }
  return null;
}

function playUrlOf(html) {
  const cfg = playerConfig(html);
  if (!cfg) return '';
  const url = trim(norm(cfg.url).replace(/\\\//g, '/').replace(/&amp;/g, '&'));
  return /^https?:\/\//i.test(url) ? url : '';
}

export default function (hg) {
  let catCache = null;
  const episodeCache = new Map();
  const CACHE_KEEP = 6;
  const CACHE_TTL = 120000;

  function remember(key, value) {
    episodeCache.delete(key);
    episodeCache.set(key, { at: Date.now(), value });
    while (episodeCache.size > CACHE_KEEP) episodeCache.delete(episodeCache.keys().next().value);
  }

  function recall(key) {
    const hit = episodeCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > CACHE_TTL) {
      episodeCache.delete(key);
      return null;
    }
    return hit.value;
  }

  async function request(path, ctx, options) {
    const opts = options || {};
    const url = /^https?:\/\//i.test(path) ? path : `${BASE}${path}`;
    const headers = {
      'User-Agent': UA,
      Accept: 'text/html,application/json',
      Referer: `${BASE}/`,
    };
    if (opts.body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const res = await hg.http.fetch({
      url,
      method: opts.method || 'GET',
      headers,
      ...(opts.body ? { body: opts.body } : {}),
      retry: 0,
      signal: ctx.signal,
      ...(opts.ttl ? { cache: { ttlSec: opts.ttl, staleIfErrorSec: 600 } } : {}),
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `The site returned ${res.status}`);
    return norm(res.data);
  }

  function cardOf(node) {
    const href = norm(node.attr('href'));
    const m = href.match(DETAIL_HREF_RE);
    if (!m) return null;

    const titleNode = node.first('.module-poster-item-title');
    let title = titleNode ? trim(titleNode.text()) : '';
    if (!title) title = trim(node.attr('title'));
    if (!title) {
      const img = node.first('img');
      title = trim(img && img.attr('alt'));
    }
    if (!title) return null;

    const item = { id: m[1], title: title.slice(0, 200), type: 'anime' };
    const cover = coverOf(node.first('img'));
    if (cover) item.cover = cover;
    const note = node.first('.module-item-note');
    if (note) {
      const text = trim(note.text());
      if (text) item.badge = text.slice(0, 20);
    }
    return item;
  }

  function cardsOf(root) {
    const out = [];
    const seen = new Set();
    for (const node of root.select('.module-poster-item')) {
      const card = cardOf(node);
      if (!card || seen.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
    }
    if (out.length) return out;
    // The hot chart page is a pure ranking list (.module-paper-item-main); this site version gives no covers, so they stay empty.
    for (const anchor of root.select('.module-paper-item-main a')) {
      const m = norm(anchor.attr('href')).match(DETAIL_HREF_RE);
      if (!m || seen.has(m[1])) continue;
      const titleNode = anchor.first('.module-paper-item-infotitle');
      const title = trim(titleNode ? titleNode.text() : anchor.text());
      if (!title) continue;
      seen.add(m[1]);
      const item = { id: m[1], title: title.slice(0, 200), type: 'anime' };
      const rank = anchor.first('.module-paper-item-num');
      if (rank) {
        const text = trim(rank.text());
        if (text) item.badge = `No.${text}`.slice(0, 20);
      }
      out.push(item);
    }
    return out;
  }

  function ajaxItem(row) {
    const id = trim(String((row && row.vod_id) || ''));
    const title = trim(row && row.vod_name);
    if (!/^\d+$/.test(id) || !title) return null;
    const item = { id, title: title.slice(0, 200), type: 'anime' };
    const cover = imageOf(row.vod_pic);
    if (cover) item.cover = cover;
    const note = trim(row.vod_remarks);
    if (note) item.badge = note.slice(0, 20);
    return item;
  }

  function categoriesOf() {
    if (!catCache) {
      catCache = [
        {
          id: 'all',
          label: 'Anime',
          children: CATS.filter(c => c.id !== 'all').map(c => ({ id: c.id, label: c.label })),
        },
      ];
    }
    return catCache;
  }

  async function detailOf(id, ctx) {
    const html = await request(`/index.php/vod/detail/id/${id}.html`, ctx, { ttl: 0 });
    const doc = hg.html.parse(html);

    let title = '';
    const h1 = doc.first('h1');
    if (h1) title = trim(h1.text());
    if (!title) {
      const t = doc.first('title');
      title = trim(t && t.text()).split(/\s*[-–]\s*/)[0];
    }
    if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'The detail page structure has changed');

    const episodes = [];
    const seen = new Set();
    for (const anchor of doc.select('.module-play-list a')) {
      const href = norm(anchor.attr('href'));
      const m = href.match(PLAY_PATH_RE);
      if (!m || m[1] !== id) continue;
      const nid = Number(m[3]);
      if (!Number.isInteger(nid) || seen.has(nid)) continue;
      seen.add(nid);
      episodes.push({ nid, sid: Number(m[2]) || 1 });
    }
    episodes.sort((a, b) => a.nid - b.nid);

    const result = { doc, title, episodes };
    remember(id, result);
    return result;
  }

  async function playOf(id, sid, nid, ctx) {
    const html = await request(`/index.php/vod/play/id/${id}/sid/${sid}/nid/${nid}.html`, ctx, { ttl: 0 });
    const cfg = playerConfig(html);
    if (!cfg) return null;
    if (Number(cfg.points) > 0) return null;
    const url = playUrlOf(html);
    if (!url) return null;
    return { url, from: trim(cfg.from) };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = hg.html.parse(await request('/', ctx, { ttl: 600 }));
        const sections = [];

        const banner = [];
        const seenBanner = new Set();
        for (const slide of doc.select('.swiper-slide')) {
          const link = slide.first('.banner');
          if (!link) continue;
          const m = norm(link.attr('href')).match(DETAIL_HREF_RE);
          if (!m || seenBanner.has(m[1])) continue;
          const titleNode = slide.first('.v-title');
          const title = trim(titleNode && titleNode.text());
          if (!title) continue;
          seenBanner.add(m[1]);
          const item = { id: m[1], title: title.slice(0, 200), type: 'anime' };
          // The carousel cover is written in style="background: url(...) ..."
          const style = norm(link.attr('style'));
          const bg = style.match(/url\((['"]?)([^'")]+)\1\)/i);
          const cover = imageOf(bg && bg[2]);
          if (cover && !cover.includes(PLACEHOLDER_DIR)) {
            item.cover = cover.replace(/^http:\/\/lain\.bgm\.tv\//i, 'https://lain.bgm.tv/');
          }
          const noteNode = slide.first('.v-ins p');
          if (noteNode) {
            const note = trim(noteNode.text());
            if (note) item.badge = note.slice(0, 20);
          }
          banner.push(item);
        }
        if (banner.length) {
          sections.push({
            id: 'banner',
            title: 'Featured',
            layout: 'banner',
            imageAspect: 'landscape',
            items: banner.slice(0, 10),
          });
        }

        // Each language section occupies one .module; its title is in .module-heading
        for (const block of doc.select('.module')) {
          // The home page also carries ranking blocks; that list version has no covers and would waste a screen of blank space, so skip it.
          const items = cardsOf(block).filter(item => item.cover);
          if (items.length < 3) continue;
          const head = block.first('.module-title') || block.first('.module-heading');
          let title = '';
          if (head) {
            // The title node embeds an English subtitle (ribendongman / RANKING and the like); strip it before reading
            const en = head.first('.module-title-en');
            const full = trim(head.text());
            const extra = en ? trim(en.text()) : '';
            title = trim(extra && full.includes(extra) ? full.split(extra)[0] : full);
          }
          title = title.replace(/\s*(更多|选择类型).*$/, '').trim();
          // The site's own featured block duplicates the banner row, whose title is translated.
          if (title === '精选推荐' && banner.length) continue;
          if (title === '精选推荐') title = 'Featured';
          title = (title === '推荐' ? 'Recommended' : title || 'Recommended').slice(0, 20);
          if (sections.some(s => s.title === title)) continue;
          sections.push({
            id: `s${sections.length}`,
            title,
            layout: 'grid',
            items: items.slice(0, 24),
            more: true,
          });
          if (sections.length >= 8) break;
        }

        if (sections.length) return { items: sections, next: null };

        const fallback = cardsOf(doc).slice(0, 30);
        if (!fallback.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'The home page structure has changed');
        return { items: [{ id: 'latest', title: 'Latest anime', layout: 'grid', items: fallback }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return categoriesOf();
      },

      async list(params, ctx) {
        const catId = trim(params && params.categoryId).toLowerCase();
        const cat = CAT_MAP.get(catId);
        if (!cat) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        const page = pageNo(params && params.cursor);

        if (cat.kind === 'ajax') {
          const raw = await request('/index.php/ajax/data', ctx, {
            method: 'POST',
            body: `mid=1&page=${page}&limit=${AJAX_LIMIT}`,
            ttl: 120,
          });
          const data = safeJson(raw);
          const rows = (data && Array.isArray(data.list) && data.list) || [];
          const items = rows.map(ajaxItem).filter(Boolean);
          const out = { items };
          const total = Number(data && data.total);
          if (Number.isFinite(total) && total > 0) out.total = total;
          if (items.length >= AJAX_LIMIT) out.next = String(page + 1);
          return out;
        }

        // Category and chart pages render only one screen with no pager; page>1 still returns the first screen.
        if (page > 1) return { items: [], next: null };
        const path =
          cat.kind === 'type'
            ? `/index.php/vod/type/id/${cat.id}.html`
            : `/index.php/label/${cat.id}.html`;
        const doc = hg.html.parse(await request(path, ctx, { ttl: 120 }));
        const items = cardsOf(doc);
        return { items, next: null };
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params && params.query);
        if (!query) return { items: [], next: null };
        // The site search page requires an image captcha; the suggest endpoint does not, and its limit is uncapped.
        const raw = await request(
          `/index.php/ajax/suggest?mid=1&wd=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}`,
          ctx,
          { ttl: 300 }
        );
        const data = safeJson(raw);
        const rows = (data && Array.isArray(data.list) && data.list) || [];
        const items = [];
        const seen = new Set();
        for (const row of rows) {
          const id = trim(String((row && row.id) || ''));
          const title = trim(row && row.name);
          if (!/^\d+$/.test(id) || !title || seen.has(id)) continue;
          seen.add(id);
          const item = { id, title: title.slice(0, 200), type: 'anime' };
          const cover = imageOf(row.pic);
          if (cover) item.cover = cover;
          items.push(item);
        }
        return { items, next: null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');

        const info = await detailOf(id, ctx);
        const detail = { id, title: info.title.slice(0, 200), type: 'anime', playlists: [] };

        const cover = coverOf(
          info.doc.first('.module-item-pic img') || info.doc.first('.module-item-cover img')
        );
        if (cover) detail.cover = cover;

        const intro = info.doc.first('.module-info-introduction-content');
        if (intro) {
          const text = trim(intro.text());
          if (text) detail.overview = text.slice(0, 400);
        }

        const genres = [];
        for (const anchor of info.doc.select('.module-info-tag-link a')) {
          const text = trim(anchor.text());
          if (text && text.length <= 12 && !genres.includes(text)) genres.push(text);
        }
        if (genres.length) detail.genres = genres.slice(0, 8);

        if (!info.episodes.length) {
          throw new hg.PluginError('CONTENT_LOCKED', 'This title has no source yet');
        }

        const multi = info.episodes.length > 1;
        detail.playlists = [
          {
            id: 'main',
            label: multi ? 'Episodes' : 'Playback line',
            kind: 'main',
            episodes: info.episodes.map((ep, i) => ({
              id: `e${ep.nid}`,
              index: i + 1,
              episodeNumber: i + 1,
              label: multi ? `Episode ${ep.nid}` : info.title,
            })),
          },
        ];
        if (multi) {
          detail.episodeCount = info.episodes.length;
          detail.totalEpisodes = info.episodes.length;
        }
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');

        const wanted = trim(params && params.episodeId).replace(/^e/, '');
        const nid = /^\d+$/.test(wanted) && Number(wanted) > 0 ? Number(wanted) : 1;

        // The first source is always fetched; the second is only a supplement, so treat its failure as absent and never hold up playback.
        let picked = nid;
        let first = await playOf(id, 1, picked, ctx);
        // If the episode number does not match (old link, out of range), fall back to episode 1, which beats a plain error
        if (!first && picked !== 1) {
          picked = 1;
          first = await playOf(id, 1, picked, ctx);
        }
        if (!first) throw new hg.PluginError('CONTENT_LOCKED', 'This episode has no source yet');

        const streams = [];
        const push = play => {
          const stream = {
            url: play.url,
            kind: 'media',
            format: 'hls',
            headers: { 'User-Agent': UA, Referer: `${BASE}/` },
          };
          const label = sourceLabel(play.from);
          if (label) stream.label = label;
          streams.push(stream);
        };
        push(first);

        const second = await playOf(id, 2, picked, ctx).catch(error => {
          if (error && error.code === 'CANCELLED') throw error;
          return null;
        });
        if (second && second.url !== first.url) push(second);

        return { streams };
      },

      async matchUrl(params) {
        const raw = trim(params && params.url);
        if (!raw) return null;
        const play = raw.match(PLAY_PATH_RE);
        if (play) return { mediaId: play[1], episodeId: `e${play[3]}` };
        const detail = raw.match(DETAIL_RE);
        if (detail) return { mediaId: detail[1] };
        const type = raw.match(/\/index\.php\/vod\/type\/id\/([1-5])\.html/i);
        if (type) return { categoryId: type[1] };
        const label = raw.match(/\/index\.php\/label\/(hot|new|week)\.html/i);
        if (label) return { categoryId: label[1].toLowerCase() };
        return null;
      },
    },
  };
}
