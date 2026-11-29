export const meta = {
  id: 'duanju55.source',
  name: '55 Short Dramas',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description:
    '55 Short Dramas (duanju55.com) single-file source: MacCMS + shoutu39 template, home carousel and three recommendation rows, paging for six plot categories plus more than forty theme tags, keyword search, details and direct HLS; each title has a single full-length source, the playback URL is in player_aaaa on the play page, and the m3u8 and segments are unencrypted',
  mature: false,
  linkDomains: [
    'duanju55.com',
    'www.duanju55.com',
    'tyyszywvod2.com',
    'lzv34.com',
    'v.lzcdn31.com',
    'tyyswimg3.com',
    'p.lzp261118.com',
  ],
  defaultHeaders: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 25 },
};

const BASE = 'https://www.duanju55.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// The site's plot categories use /vod/type/id/{6..11}; theme tags use /vod/show/class/{name}/id/1.
// Six names appear on both sides with identical content as observed (Female-lead Romance overlaps 24/24); for those the type side is used,
// because the tag page for Twist Revenge Drama is empty while type/7 has content.
const TYPE_CATS = [
  { id: '6', label: 'Female-lead Romance' },
  { id: '7', label: 'Twist Revenge Drama' },
  { id: '8', label: 'Costume Xianxia' },
  { id: '9', label: 'Period Time Travel' },
  { id: '10', label: 'Mind-bending Mystery' },
  { id: '11', label: 'Modern Urban' },
];

// The tag list comes from the category page filter bar, minus the six duplicate names above and the two empty pages (TV shows, web series).
const CLASSES = [
  '都市', '赘婿', '战神', '古代言情', '现代言情', '历史', '脑洞', '玄幻', '搞笑',
  '喜剧', '萌宝', '神豪', '致富', '奇幻脑洞', '超能', '强者回归', '甜宠', '励志',
  '豪门恩怨', '复仇', '长生', '神医', '马甲', '亲情', '小人物', '奇幻', '无敌',
  '现实', '重生', '闪婚', '职场商战', '穿越', '年代', '权谋', '高手下山', '悬疑',
  '家国情仇', '虐恋', '古装', '时空之旅', '玄幻仙侠', '欢喜冤家', '传承觉醒',
  '情感', '逆袭', '家庭',
];

// Display only. The Chinese name stays the category id and the URL segment.
const CLASS_LABELS = {
  '都市': 'Urban',
  '赘婿': 'Live-in Son-in-law',
  '战神': 'God of War',
  '古代言情': 'Ancient Romance',
  '现代言情': 'Modern Romance',
  '历史': 'History',
  '脑洞': 'Imaginative',
  '玄幻': 'Xuanhuan Fantasy',
  '搞笑': 'Funny',
  '喜剧': 'Comedy',
  '萌宝': 'Cute Kids',
  '神豪': 'Super Rich',
  '致富': 'Getting Rich',
  '奇幻脑洞': 'Imaginative Fantasy',
  '超能': 'Superpowers',
  '强者回归': 'Return of the Strong',
  '甜宠': 'Sweet Romance',
  '励志': 'Inspirational',
  '豪门恩怨': 'Rich Family Feuds',
  '复仇': 'Revenge',
  '长生': 'Immortality',
  '神医': 'Miracle Doctor',
  '马甲': 'Hidden Identity',
  '亲情': 'Kinship',
  '小人物': 'Underdog',
  '奇幻': 'Fantasy',
  '无敌': 'Invincible',
  '现实': 'Realistic',
  '重生': 'Rebirth',
  '闪婚': 'Flash Marriage',
  '职场商战': 'Workplace & Business',
  '穿越': 'Time Travel',
  '年代': 'Period Drama',
  '权谋': 'Power Struggles',
  '高手下山': 'Master Descends the Mountain',
  '悬疑': 'Suspense',
  '家国情仇': 'Patriotism & Vendetta',
  '虐恋': 'Painful Love',
  '古装': 'Costume Drama',
  '时空之旅': 'Journey Through Time',
  '玄幻仙侠': 'Xuanhuan & Xianxia',
  '欢喜冤家': 'Bickering Lovers',
  '传承觉醒': 'Inherited Awakening',
  '情感': 'Emotional',
  '逆袭': 'Comeback',
  '家庭': 'Family',
};

const TYPE_IDS = new Set(['1', ...TYPE_CATS.map(c => c.id)]);
const CLASS_SET = new Set(CLASSES);

const DETAIL_RE = /^https?:\/\/(?:www\.)?duanju55\.com\/index\.php\/vod\/detail\/id\/(\d+)\.html/i;
const DETAIL_HREF_RE = /\/index\.php\/vod\/detail\/id\/(\d+)\.html/;
const PLAY_PATH_RE = /\/index\.php\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html/;

// The same cards use three sets of class names across three page types; the field names differ only by prefix.
const CARD_SELECTORS = ['.SecondList_secondListItem', '.BrowseList_itemBox', '.TagBookList_tagItem'];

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

// The play page inlines the whole configuration as `var player_aaaa={...}`, and vod_data nests another object,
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

function categoryIdOf(raw) {
  const text = trim(raw);
  if (!text) return '';
  const m = text.match(/^(type|class):([^:]+)$/);
  if (!m) return '';
  return m[1] === 'type'
    ? TYPE_IDS.has(m[2]) ? `type:${m[2]}` : ''
    : CLASS_SET.has(m[2]) ? `class:${m[2]}` : '';
}

// The site itself omits the page segment on page one; following suit saves a redirect.
function listPath(categoryId, page) {
  const [kind, value] = categoryId.split(':');
  const tail = page > 1 ? `/page/${page}.html` : '.html';
  if (kind === 'type') return `/index.php/vod/type/id/${value}${tail}`;
  return `/index.php/vod/show/class/${encodeURIComponent(value)}/id/1${tail}`;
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
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 600 } } : {}),
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'Content does not exist or has been removed');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `The site returned ${res.status}`);
    return norm(res.data);
  }

  async function fetchDoc(path, ctx, ttl) {
    return hg.html.parse(await fetchText(path, ctx, ttl));
  }

  function cardOf(node) {
    let href = '';
    for (const anchor of node.select('a')) {
      const h = norm(anchor.attr('href'));
      if (DETAIL_HREF_RE.test(h)) {
        href = h;
        break;
      }
    }
    const m = href.match(DETAIL_HREF_RE);
    if (!m) return null;

    const nameNode = node.first('[class*="bookName"]');
    let title = nameNode ? trim(nameNode.text()) : '';
    if (!title) {
      const img = node.first('img');
      title = trim(img && img.attr('alt'));
    }
    if (!title) return null;

    const item = { id: m[1], title: title.slice(0, 200), type: 'short', entryEpisodeId: '1' };

    const img = node.first('img');
    const cover = imageOf(img && (img.attr('src') || img.attr('data-src')));
    if (cover) item.cover = cover;

    const badge = node.first('[class*="totalChapterNum"]');
    if (badge) {
      const text = trim(badge.text());
      if (text) item.badge = text.slice(0, 20);
    }
    return item;
  }

  // A page only uses one set of class names, so stop at the first that yields results and skip the other two selector round trips.
  function cardsOf(root) {
    for (const selector of CARD_SELECTORS) {
      const nodes = root.select(selector);
      if (!nodes.length) continue;
      const out = [];
      const seen = new Set();
      for (const node of nodes) {
        const card = cardOf(node);
        if (!card || seen.has(card.id)) continue;
        seen.add(card.id);
        out.push(card);
      }
      if (out.length) return out;
    }
    // Fallback: if the structure changes, cards can at least still be picked up by link.
    const out = [];
    const seen = new Set();
    for (const anchor of root.select('a')) {
      const m = norm(anchor.attr('href')).match(DETAIL_HREF_RE);
      if (!m || seen.has(m[1])) continue;
      const title = trim(anchor.text());
      if (!title) continue;
      seen.add(m[1]);
      out.push({ id: m[1], title: title.slice(0, 200), type: 'short', entryEpisodeId: '1' });
    }
    return out;
  }

  function categoriesOf() {
    if (!catCache) {
      catCache = [
        {
          id: 'type:1',
          label: 'All short dramas',
          children: [
            ...TYPE_CATS.map(c => ({ id: `type:${c.id}`, label: c.label })),
            ...CLASSES.map(name => ({ id: `class:${name}`, label: CLASS_LABELS[name] })),
          ],
        },
      ];
    }
    return catCache;
  }

  function detailFields(doc) {
    const fields = {};
    const h1 = doc.first('.DramaDetail_bookName');
    if (h1) fields.title = trim(h1.text());

    const cover = doc.first('.DramaDetail_bookCover');
    if (cover) fields.cover = imageOf(cover.attr('src'));

    const intro = doc.first('.DramaDetail_intro');
    if (intro) fields.overview = trim(intro.text()).slice(0, 400);

    const tags = [];
    for (const anchor of doc.select('.DramaDetail_tagsBox a')) {
      const text = trim(anchor.text());
      if (text && text.length <= 20) tags.push(text);
    }
    if (tags.length) fields.tags = tags.slice(0, 8);

    const crumb = doc.first('.breadcrumb_lastTxt');
    if (crumb) fields.crumb = trim(crumb.text());

    const catalog = doc.select('.pcDrama_catalog a');
    fields.episodeCount = catalog.length;
    const status = doc.first('.pcDrama_titleText');
    if (status) fields.statusLine = trim(status.text()).slice(0, 40);

    return fields;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = await fetchDoc('/', ctx, 600);
        const sections = [];

        // The top is a carousel; `SwiperArea_content` only holds the large image, title and tags are in the left column beside it.
        const banner = [];
        const seenBanner = new Set();
        for (const slide of doc.select('.swiperItem')) {
          const link = slide.first('.SwiperArea_content') || slide.first('a');
          const href = norm(link && link.attr('href'));
          const m = href.match(DETAIL_HREF_RE);
          if (!m || seenBanner.has(m[1])) continue;
          const nameNode = slide.first('.SwiperArea_bookName');
          const img = slide.first('.SwiperArea_contentImg') || slide.first('img');
          const title = trim(nameNode && nameNode.text()) || trim(img && img.attr('alt'));
          if (!title) continue;
          seenBanner.add(m[1]);
          const item = { id: m[1], title: title.slice(0, 200), type: 'short', entryEpisodeId: '1' };
          const cover = imageOf(img && img.attr('src'));
          if (cover) item.cover = cover;
          const tagNode = slide.first('.SwiperArea_tagsBox a');
          if (tagNode) {
            const t = trim(tagNode.text());
            if (t) item.badge = t.slice(0, 20);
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

        for (const block of doc.select('.pcHome_bookColumn')) {
          const head = block.first('.pcHome_titleText');
          const items = cardsOf(block);
          if (!items.length) continue;
          sections.push({
            id: `c${sections.length}`,
            title: (trim(head && head.text()) || 'Recommended').slice(0, 20),
            layout: 'grid',
            items: items.slice(0, 24),
            more: true,
          });
        }

        if (sections.length) return { items: sections, next: null };

        const fallback = cardsOf(doc).slice(0, 30);
        if (!fallback.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'The home page structure has changed');
        return { items: [{ id: 'latest', title: 'Latest short dramas', layout: 'grid', items: fallback }], next: null };
      },
    },

    catalog: {
      async getCategories() {
        return categoriesOf();
      },

      async list(params, ctx) {
        const categoryId = categoryIdOf(params && params.categoryId);
        if (!categoryId) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        const page = pageNo(params && params.cursor);
        const doc = await fetchDoc(listPath(categoryId, page), ctx, 120);
        const items = cardsOf(doc);
        const out = { items };
        // Category pages have a fixed 24 items each, fewer on the last; a threshold of 20 avoids a cursor to an empty page.
        if (items.length >= 20) out.next = String(page + 1);
        return out;
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params && params.query);
        if (!query) return { items: [], next: null };
        const page = pageNo(params && params.cursor);
        const path = `/index.php/vod/search/page/${page}/wd/${encodeURIComponent(query)}.html`;
        const doc = await fetchDoc(path, ctx, 300);
        const items = cardsOf(doc);
        const out = { items };
        // Search results have only 10 items per page; the threshold follows the site's actual density.
        if (items.length >= 10) out.next = String(page + 1);
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params && params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');

        const doc = await fetchDoc(`/index.php/vod/detail/id/${id}.html`, ctx, 0);
        const fields = detailFields(doc);

        let title = fields.title || '';
        if (!title) {
          const t = doc.first('title');
          title = trim(t && t.text()).split(/\s*[-–]\s*/)[0];
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'The detail page structure has changed');

        const detail = { id, title: title.slice(0, 200), type: 'short', playlists: [] };
        if (fields.cover) detail.cover = fields.cover;
        if (fields.overview) detail.overview = fields.overview;
        if (fields.tags) detail.tags = fields.tags;
        if (fields.crumb) detail.genres = [fields.crumb].filter(Boolean);

        // Each title has only one full-episode source; the site's own episode bar also has just this one entry.
        const label = fields.episodeCount > 0 ? 'Full episodes' : 'Playback line';
        detail.playlists = [
          {
            id: 'main',
            label,
            kind: 'main',
            episodes: [{ id: 'e1', index: 1, episodeNumber: 1, label }],
          },
        ];
        if (fields.statusLine && /更新|完结|集/.test(fields.statusLine)) detail.badge = fields.statusLine;

        const related = [];
        for (const node of doc.select('.SecondList_secondListItem')) {
          const card = cardOf(node);
          if (card && card.id !== id) related.push(card);
        }
        if (related.length) detail.related = related.slice(0, 12);

        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params && params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');

        const html = await fetchText(`/index.php/vod/play/id/${id}/sid/1/nid/1.html`, ctx, 0);
        const cfg = playerConfig(html);
        if (!cfg) throw new hg.PluginError('UPSTREAM_CHANGED', 'No player configuration in the play page');
        if (Number(cfg.points) > 0) throw new hg.PluginError('CONTENT_LOCKED', 'This title requires payment to watch');

        const url = playUrlOf(html);
        if (!url) throw new hg.PluginError('CONTENT_LOCKED', 'This title has no source yet');

        const stream = {
          url,
          kind: 'media',
          format: 'hls',
          headers: { 'User-Agent': UA, Referer: `${BASE}/` },
        };
        const from = trim(cfg.from);
        if (from) stream.label = from.slice(0, 40);
        return { streams: [stream] };
      },

      async matchUrl(params) {
        const raw = trim(params && params.url);
        if (!raw) return null;
        const play = raw.match(PLAY_PATH_RE);
        if (play) return { mediaId: play[1], episodeId: 'e1' };
        const detail = raw.match(DETAIL_RE);
        if (detail) return { mediaId: detail[1] };
        const type = raw.match(/\/index\.php\/vod\/type\/id\/(\d+)/i);
        if (type) {
          const id = `type:${type[1]}`;
          return categoryIdOf(id) ? { categoryId: id } : null;
        }
        const cls = raw.match(/\/index\.php\/vod\/show\/class\/([^/]+)\/id\/\d+/i);
        if (cls) {
          let name = '';
          try {
            name = decodeURIComponent(cls[1]);
          } catch {
            name = cls[1];
          }
          const id = `class:${name}`;
          return categoryIdOf(id) ? { categoryId: id } : null;
        }
        return null;
      },
    },
  };
}
