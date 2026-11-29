export const meta = {
  id: 'lovebox.source',
  name: '18PORNY',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description:
    '18PORNY (lovebox.xm0108.lol) single-file source: nine home sections, paging for nine main categories and 41 subcategories, short-drama library, keyword search, single-episode details and episode selection, direct HLS; the playback address comes from player_aaaa on the play page, and the m3u8, AES-128 key and segments are all absolute URLs',
  mature: true,
  linkDomains: [
    'lovebox.xm0108.lol',
    'www.18porny.cloud',
    'play.zoyi0lzo.com',
    'aits1.vip',
    'jpts1.top',
    'pp2.xbp261111.top',
    '98jpg1.vip',
    'jpxjpg11.top',
  ],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 25 },
};

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The main site sits behind Cloudflare. Both domains render the same template, so if the main one goes down, switch to the backup.
const BASES = ['https://lovebox.xm0108.lol', 'https://www.18porny.cloud'];
const SITE = BASES[0];

// A parent category is the slug in /vod/type/id/{slug}.html. Subcategories have the same shape at the same level, so clicking a parent also lists its items directly.
const CATS = [
  {
    id: 'guochan',
    label: 'Domestic',
    children: [
      ['zipaitoupai', 'Selfies and Voyeur'],
      ['guochanjingpin', 'Domestic Premium'],
      ['heiliaochigua', 'Scandal Gossip'],
      ['jiudiantanhua', 'Hotel Visits'],
      ['guochanchuanmei', 'Domestic Studios'],
    ],
  },
  {
    id: 'rihan',
    label: 'Japan and Korea',
    children: [
      ['rihanwuma', 'Uncensored Japan and Korea'],
      ['rihanjingpin', 'Japan and Korea Premium'],
      ['zhongwenzimu', 'Chinese Subtitles'],
      ['avmingxing', 'AV Stars'],
    ],
  },
  {
    id: 'oumeihaiwai',
    label: 'Western',
    children: [
      ['oumeijiqing', 'Western Passion'],
      ['heirenticai', 'Black Themes'],
    ],
  },
  {
    id: 'dongman',
    label: 'Anime',
    children: [
      ['3ddongman', '3D Anime'],
      ['juqingdongman', 'Story Anime'],
      ['zhongzidongman', 'Subtitled Anime'],
      ['chengrendongman', 'Adult Anime'],
    ],
  },
  {
    id: 'ai',
    label: 'AI',
    children: [
      ['aiduanju', 'AI Short Drama'],
      ['aihuanlian', 'AI Face Swap'],
    ],
  },
  {
    id: 'zhuboxiezhen',
    label: 'Streamers and Photo Sets',
    children: [
      ['wanghongzhubo', 'Influencer Streamers'],
      ['zhiboluoliao', 'Live Nude Chat'],
      ['meinvxiezhen', 'Beauty Photo Sets'],
    ],
  },
  {
    id: 'juqinglunli',
    label: 'Story and Taboo',
    children: [
      ['zhongwenjuqing', 'Chinese Story'],
      ['lunliyingpian', 'Taboo Films'],
      ['avjieshuo', 'AV Commentary'],
      ['lunlunjuqing', 'Incest Story'],
      ['qiangzhiticai', 'Forced Themes'],
      ['touqingjuqing', 'Affair Story'],
    ],
  },
  {
    id: 'renwupianhao',
    label: 'Character Types',
    children: [
      ['xueshengzhifu', 'School Uniform'],
      ['renqishunv', 'Wives and Mature Women'],
      ['jurumeiru', 'Big Breasts'],
      ['shaonvticai', 'Teen Themes'],
      ['fanchaticai', 'Contrast Themes'],
    ],
  },
  {
    id: 'teseticai',
    label: 'Special Themes',
    children: [
      ['piaojishilu', 'Prostitution Footage'],
      ['renshouticai', 'Bestiality'],
      ['nvtongticai', 'Lesbian Themes'],
      ['smtiaojiao', 'SM Training'],
      ['yansheticai', 'Facial'],
      ['koujiaoticai', 'Oral Sex'],
      ['ziweiticai', 'Masturbation'],
      ['duorenhuanqi', 'Group Swap'],
      ['yezhanchezhen', 'Outdoor Car Sex'],
      ['zhongkouwei', 'Extreme'],
    ],
  },
  // The short-drama section uses a different template (/topic/index.html), and its list shows vertical series cards rather than single-episode cards.
  { id: 'series', label: 'Short Drama Library', children: [] },
];

const SLUGS = new Set();
for (const cat of CATS) {
  SLUGS.add(cat.id);
  for (const [slug] of cat.children) SLUGS.add(slug);
}

const SORTS = [
  { id: 'time', label: 'Latest' },
  { id: 'hits', label: 'Most Viewed' },
  { id: 'score', label: 'Top Rated' },
];

const SITE_RE = /^https?:\/\/(?:lovebox\.xm0108\.lol|(?:www\.)?18porny\.cloud)\//i;
const ID_HREF_RE = /\/vod\/(?:play|detail)\/id\/(\d+)/;
const PLAY_PATH_RE = /\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html/;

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
  if (url.startsWith('/template/') || url.startsWith('/static/')) return '';
  if (url.startsWith('/')) return `${SITE}${url}`;
  return /^https?:\/\//i.test(url) ? url : '';
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function cleanTitle(raw) {
  const t = trim(raw).replace(/^《/, '').replace(/》$/, '');
  return t.slice(0, 200);
}

// The play page inlines the whole player config in <script>var player_aaaa={...}</script>, with nested objects inside,
// A regex that runs to the end of the line gets fooled by the closing brace of vod_data, so the code scans with bracket matching instead.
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

// player_aaaa.url is JSON-escaped slashes and sometimes has one more layer of &amp;.
function unescapeUrl(raw) {
  return trim(norm(raw).replace(/\\\//g, '/').replace(/&amp;/g, '&'));
}

function playUrlOf(html) {
  const cfg = playerConfig(html);
  if (!cfg) return '';
  const url = unescapeUrl(cfg.url);
  if (!/^https?:\/\//i.test(url)) return '';
  return url;
}

export default function (hg) {
  let baseIndex = 0;
  let catCache = null;
  // Play pages already fetched by getDetail are reused directly by resolvePlayback, so tapping an episode does not fetch the page again.
  const pageCache = new Map();

  function rememberPage(key, html) {
    pageCache.set(key, { at: Date.now(), html });
    if (pageCache.size > 40) {
      const oldest = pageCache.keys().next().value;
      pageCache.delete(oldest);
    }
  }

  function recallPage(key) {
    const hit = pageCache.get(key);
    if (!hit) return '';
    if (Date.now() - hit.at > 120000) {
      pageCache.delete(key);
      return '';
    }
    return hit.html;
  }

  async function request(path, ctx, ttl) {
    const order = [baseIndex];
    for (let i = 0; i < BASES.length; i += 1) if (!order.includes(i)) order.push(i);
    let lastError = null;
    for (const index of order) {
      const url = /^https?:\/\//i.test(path) ? path : `${BASES[index]}${path}`;
      let res;
      try {
        res = await hg.http.fetch({
          url,
          headers: {
            'User-Agent': UA,
            Accept: 'text/html,application/xhtml+xml',
            Referer: `${BASES[index]}/`,
          },
          retry: 0,
          signal: ctx.signal,
          ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 600 } } : {}),
        });
      } catch (error) {
        if (error && error.code === 'CANCELLED') throw error;
        lastError = error;
        continue;
      }
      // A 404 or 403 is a verdict on the content, and switching domains will not change it, so fail immediately.
      if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been taken down');
      if (!res.ok) {
        if (res.status >= 500) {
          lastError = new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
          continue;
        }
        throw new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
      }
      baseIndex = index;
      return { html: norm(res.data), url: norm(res.url) || url };
    }
    if (lastError && lastError.code) throw lastError;
    throw new hg.PluginError('NETWORK', 'Cannot reach the site, try again later');
  }

  async function fetchHtml(path, ctx, ttl) {
    const res = await request(path, ctx, ttl);
    return res.html;
  }

  // Single-episode cards (.ys2-card) and vertical series cards (.ys2-series-card) share one parser:
  // Both put the id in /vod/play/id/N or /vod/detail/id/N, so the id's path tells the type.
  function cardOf(node) {
    const kind = norm(node.attr('data-content-kind'));
    let href = '';
    let title = '';
    for (const anchor of node.select('a')) {
      const h = norm(anchor.attr('href'));
      if (!ID_HREF_RE.test(h)) continue;
      if (!href) href = h;
      const t = trim(anchor.attr('title'));
      if (t) {
        title = t;
        break;
      }
    }
    const m = href.match(ID_HREF_RE);
    if (!m) return null;
    const id = m[1];
    if (!title) {
      const head = node.first('h3') || node.first('h2');
      title = head ? trim(head.text()) : '';
    }
    if (!title) return null;

    const isSeries = kind === 'series' || href.includes('/vod/detail/');
    const item = {
      id,
      title: (isSeries ? cleanTitle(title) : title.slice(0, 200)) || id,
      type: isSeries ? 'series' : 'short',
    };

    const img = node.first('img');
    const cover = imageOf(img ? img.attr('src') || img.attr('data-src') : '');
    if (cover) item.cover = cover;

    const badge = node.first('.ys2-series-episodes');
    if (badge) {
      const b = trim(badge.text()).replace(/\s+/g, '');
      if (b) item.badge = b.slice(0, 20);
    } else {
      const dur = node.first('.ys2-card-duration');
      if (dur) {
        const d = trim(dur.text());
        if (d && /^\d/.test(d)) item.badge = d.slice(0, 20);
      }
    }
    return item;
  }

  function cardsOf(root, selector) {
    const out = [];
    const seen = new Set();
    for (const node of root.select(selector || 'article')) {
      const card = cardOf(node);
      if (!card || seen.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
    }
    return out;
  }

  // Empty result pages also render a "Popular now" block. Grabbing every article on the page would count those as hits,
  // so cards are read only from the results grid. The series library uses a different grid.
  function gridOf(doc) {
    return doc.first('.ys2-results-grid') || doc.first('.ys2-series-grid') || doc;
  }

  function categoriesOf() {
    if (!catCache) {
      catCache = CATS.map(cat => ({
        id: cat.id,
        label: cat.label,
        ...(cat.children.length
          ? { children: cat.children.map(([id, label]) => ({ id, label })) }
          : {}),
      }));
    }
    return catCache;
  }

  function sortQuery(sort) {
    const key = trim(sort);
    if (!key) return '';
    if (!SORTS.some(s => s.id === key)) return '';
    return `?by=${key}`;
  }

  // There are two kinds of detail page: a short drama stays on /vod/detail/id/N.html with body class ys2-series-detail-page;
  // a single episode gets a 302 to /vod/play/id/N/sid/S/nid/E.html with body class ys2-video-detail-page.
  // Following the redirect and checking the final URL is most reliable; the body class is only a fallback.
  async function openPage(id, ctx) {
    const res = await request(`/vod/detail/id/${id}.html`, ctx, 0);
    // When the id is not found on the site, it returns a 302 to the home page (the version with the age gate), not a 404.
    // A wrong landing page would be parsed into a fake entry titled "This site contains adult content", so check the landing URL first.
    if (!new RegExp(`/vod/(?:detail|play)/id/${id}(?:[./])`).test(res.url)) {
      throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been taken down');
    }
    const play = res.url.match(PLAY_PATH_RE);
    const doc = hg.html.parse(res.html);
    const body = doc.first('body');
    const bodyClass = body ? norm(body.attr('class')) : '';
    const isSeries = /ys2-series-detail-page/.test(bodyClass)
      ? true
      : /ys2-video-detail-page/.test(bodyClass)
        ? false
        : !play;
    return { doc, html: res.html, url: res.url, play, isSeries };
  }

  function ldJson(doc) {
    for (const node of doc.select('script[type="application/ld+json"]')) {
      const cfg = safeJson(trim(node.text()));
      if (cfg && (cfg['@type'] === 'Movie' || cfg['@type'] === 'TVSeries')) return cfg;
    }
    return null;
  }

  function episodesOfSeries(doc) {
    const list = [];
    const seen = new Set();
    for (const anchor of doc.select('.ys2-series-episode-list a')) {
      const href = norm(anchor.attr('href'));
      const m = href.match(PLAY_PATH_RE);
      if (!m || seen.has(m[3])) continue;
      seen.add(m[3]);
      const nid = Number(m[3]);
      const label = trim(anchor.text()) || `Episode ${nid}`;
      list.push({ nid, sid: Number(m[2]) || 1, label: label.slice(0, 60) });
    }
    list.sort((a, b) => a.nid - b.nid);
    return list;
  }

  function metaFacts(doc) {
    const facts = {};
    for (const row of doc.select('.ys2-vod-metadata > div')) {
      const dt = row.first('dt');
      const dd = row.first('dd');
      if (!dt || !dd) continue;
      const key = trim(dt.text());
      const value = trim(dd.text());
      if (!key || !value || value === '暫無資料' || value === '暂无资料') continue;
      facts[key] = value;
    }
    return facts;
  }

  function overviewOf(doc) {
    const summary = doc.first('.ys2-series-summary') || doc.first('.ys2-detail-description');
    if (summary) {
      const t = trim(summary.text());
      if (t) return t.slice(0, 400);
    }
    const desc = doc.first('meta[name="description"]');
    return desc ? trim(desc.attr('content')).slice(0, 400) : '';
  }

  function coverOf(doc, ld) {
    const poster = doc.first('[data-poster]');
    const img = doc.first('.ys2-series-media img') || doc.first('img');
    return imageOf(
      (ld && ld.image) ||
        (poster && poster.attr('data-poster')) ||
        (img && img.attr('src')) ||
        ''
    );
  }

  return {
    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml('/', ctx, 600);
        const doc = hg.html.parse(html);
        const sections = [];
        for (const node of doc.select('section.ys2-home-video-section')) {
          const head = node.first('h2');
          const items = cardsOf(node, 'article');
          if (!items.length) continue;
          sections.push({
            id: `home-${sections.length + 1}`,
            title: head ? trim(head.text()).slice(0, 40) : 'Latest Updates',
            layout: 'grid',
            items,
            more: true,
          });
        }
        if (sections.length) return { items: sections, next: null };
        const fallback = cardsOf(doc, 'article').slice(0, 30);
        if (!fallback.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Home page structure has changed');
        return { items: [{ id: 'latest', title: 'Latest Updates', layout: 'grid', items: fallback }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return categoriesOf();
      },

      async list(params, ctx) {
        const slug = trim(params && params.categoryId).toLowerCase();
        if (!SLUGS.has(slug)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        const page = pageNo(params && params.cursor);

        let path;
        if (slug === 'series') {
          path = `/topic/index.html?by=time&page=${page}`;
        } else {
          const query = sortQuery(params && params.sort);
          path =
            page > 1
              ? `/vod/show/id/${slug}/page/${page}.html${query}`
              : `/vod/type/id/${slug}.html${query}`;
        }

        const doc = hg.html.parse(await fetchHtml(path, ctx, 120));
        const items = cardsOf(gridOf(doc), 'article');
        const out = { items };
        if (items.length >= 12) out.next = String(page + 1);
        return out;
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params && params.query);
        if (!query) return { items: [], next: null };
        const page = pageNo(params && params.cursor);
        const path = `/vod/search/by/time/page/${page}/wd/${encodeURIComponent(query)}.html`;
        const doc = hg.html.parse(await fetchHtml(path, ctx, 300));
        const items = cardsOf(gridOf(doc), 'article');
        const out = { items };
        if (items.length >= 12) out.next = String(page + 1);
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');

        const page = await openPage(id, ctx);
        const { doc } = page;
        const ld = ldJson(doc);

        let title = '';
        const h1 = doc.first('h1');
        if (h1) title = trim(h1.text());
        if (!title && ld) title = trim(ld.name);
        if (!title) {
          const t = doc.first('title');
          title = trim(t && t.text()).split(/\s*[-–]\s*/)[0];
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'Detail page structure has changed');

        const isSeries = page.isSeries;
        const detail = {
          id,
          title: (isSeries ? cleanTitle(title) : title).slice(0, 200),
          type: isSeries ? 'series' : 'short',
          playlists: [],
        };

        const cover = coverOf(doc, ld);
        if (cover) detail.cover = cover;

        const overview = overviewOf(doc) || (ld ? trim(ld.description) : '');
        if (overview) detail.overview = overview;

        const facts = metaFacts(doc);
        if (facts['年份'] && /^\d{4}$/.test(facts['年份'])) detail.year = Number(facts['年份']);
        const region = facts['地區'] || facts['地区'];
        if (region) detail.country = region;
        const genre = facts['類型'] || facts['类型'];
        if (genre) detail.genres = genre.split(/[,，、/]/).map(s => trim(s)).filter(Boolean).slice(0, 6);

        const primary = doc.first('.ys2-detail-primary-type');
        if (primary) {
          const text = trim(primary.text()).replace(/^#\s*/, '');
          if (text) detail.category = text;
        }

        if (!isSeries) {
          // Single episode: the play page is its own detail page, and the only episode is always sid=1/nid=1.
          detail.playlists = [
            {
              id: 'main',
              label: 'Playback Route',
              kind: 'main',
              episodes: [{ id: 'e1', index: 1, episodeNumber: 1, label: detail.title }],
            },
          ];
          const raw = page.html;
          rememberPage(`${id}:1`, raw);
          return detail;
        }

        const episodes = episodesOfSeries(doc);
        if (!episodes.length) {
          // Some series are listed without an episode list; fall back to a single episode so at least it can be opened.
          detail.playlists = [
            {
              id: 'main',
              label: 'Playback Route',
              kind: 'main',
              episodes: [{ id: 'e1', index: 1, episodeNumber: 1, label: detail.title }],
            },
          ];
          return detail;
        }

        detail.playlists = [
          {
            id: 'main',
            label: 'Episodes',
            kind: 'main',
            episodes: episodes.map((ep, i) => ({
              id: `e${ep.nid}`,
              index: i + 1,
              episodeNumber: i + 1,
              label: ep.label,
            })),
          },
        ];
        detail.episodeCount = episodes.length;
        detail.totalEpisodes = episodes.length;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');

        const wanted = trim(params && params.episodeId).replace(/^e/, '');
        const nid = /^\d+$/.test(wanted) && Number(wanted) > 0 ? Number(wanted) : 1;

        let html = recallPage(`${id}:${nid}`);
        if (!html) {
          const res = await request(`/vod/play/id/${id}/sid/1/nid/${nid}.html`, ctx, 0);
          if (!new RegExp(`/vod/play/id/${id}/sid/\\d+/nid/${nid}\\.html`).test(res.url)) {
            throw new hg.PluginError('NOT_FOUND', 'This episode does not exist or has been taken down');
          }
          html = res.html;
          rememberPage(`${id}:${nid}`, html);
        }

        const url = playUrlOf(html);
        if (!url) {
          const cfg = playerConfig(html);
          if (!cfg) throw new hg.PluginError('UPSTREAM_CHANGED', 'Play page has no player config');
          if (Number(cfg.points) > 0) throw new hg.PluginError('CONTENT_LOCKED', 'This episode requires payment');
          throw new hg.PluginError('CONTENT_LOCKED', 'This episode has no video source yet');
        }

        const stream = {
          url,
          kind: 'media',
          format: 'hls',
          headers: { 'User-Agent': UA, Referer: `${SITE}/` },
        };
        if (nid > 1) stream.label = `Episode ${nid}`;
        return { streams: [stream] };
      },

      async matchUrl(params) {
        const raw = trim(params && params.url);
        if (!raw) return null;
        const play = raw.match(PLAY_PATH_RE);
        if (play && SITE_RE.test(raw)) return { mediaId: play[1], episodeId: `e${play[3]}` };
        const detail = raw.match(/\/vod\/detail\/id\/(\d+)/);
        if (detail && SITE_RE.test(raw)) return { mediaId: detail[1] };
        const type = raw.match(/\/vod\/type\/id\/([a-z0-9_]+)\.html/i);
        if (type && SLUGS.has(type[1].toLowerCase())) return { categoryId: type[1].toLowerCase() };
        const show = raw.match(/\/vod\/show\/id\/([a-z0-9_]+)\//i);
        if (show && SLUGS.has(show[1].toLowerCase())) return { categoryId: show[1].toLowerCase() };
        return null;
      },
    },
  };
}
