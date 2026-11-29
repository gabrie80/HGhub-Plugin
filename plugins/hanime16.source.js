export const meta = {
  id: 'hanime16.source',
  name: 'H-Anime hanime16',
  version: '1.0.1',
  protocol: 1,
  kind: 'source',
  description: 'hanime16: home sections, genre and sort filters, search, details, direct 1080P/720P/480P playback',
  mature: true,
  linkDomains: ['www.hanime16.com', 'hanime16.com'],
  defaultHeaders: { Referer: 'https://www.hanime16.com/' },
  timeouts: { read: 25, playback: 30 },
};

const SITE = 'https://www.hanime16.com';
const SORTS = [
  { value: '最新上市', label: 'Newly Listed' },
  { value: '最新上傳', label: 'Latest Uploads' },
];
const GENRES = [
  { value: '裏番', label: 'Uncensored' },
  { value: '泡麵番', label: 'Budget Anime' },
  { value: 'Motion Anime', label: 'Motion Anime' },
  { value: '3DCG', label: '3DCG' },
  { value: '2.5D', label: '2.5D' },
  { value: '2D動畫', label: '2D Animation' },
  { value: 'AI生成', label: 'AI Generated' },
  { value: 'MMD', label: 'MMD' },
  { value: 'Cosplay', label: 'Cosplay' },
];

const norm = s => (typeof s === 'string' ? s : '');
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function durationSec(text) {
  const parts = norm(text).trim().split(':').map(Number);
  if (parts.length < 2 || parts.some(n => !Number.isFinite(n))) return undefined;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function cardsOf(root) {
  const out = [];
  const seen = new Set();
  const push = item => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };

  // Type A: home rows and sort pages — div.video-item-container holds a.video-link
  for (const node of root.select('div.video-item-container')) {
    const link = node.first('a.video-link') || node.first('a');
    const id = (norm(link && link.attr('href')).match(/[?&]v=(\d+)/) || [])[1];
    if (!id) continue;
    const img = node.first('img.main-thumb') || node.first('img');
    const item = {
      id,
      title: norm(node.attr('title')) || norm(node.first('div.title') && node.first('div.title').text()),
      type: 'anime',
    };
    const cover = norm(img && (img.attr('src') || img.attr('data-src')));
    if (cover) item.cover = cover;
    const sec = durationSec(norm(node.first('div.duration') && node.first('div.duration').text()));
    if (sec) item.durationSec = sec;
    push(item);
  }

  // Type B: genre and search pages — the outer a wraps div.home-rows-videos-div, the title is in .home-rows-videos-title
  for (const node of root.select('div.home-rows-videos-div')) {
    const anchor = node.parent();
    const id = (norm(anchor && anchor.attr('href')).match(/[?&]v=(\d+)/) || [])[1];
    if (!id) continue;
    const img = node.first('img');
    const item = {
      id,
      title: norm(node.first('div.home-rows-videos-title') && node.first('div.home-rows-videos-title').text()),
      type: 'anime',
    };
    const cover = norm(img && (img.attr('src') || img.attr('data-src')));
    if (cover) item.cover = cover;
    push(item);
  }

  return out;
}

function hasNext(doc, nextPage) {
  return doc.select('a[href*="page=' + nextPage + '"]').length > 0;
}

export default hg => {
  async function fetchDoc(path, ctx, ttl) {
    const res = await hg.http.fetch({
      url: path.startsWith('http') ? path : `${SITE}${path}`,
      cache: { ttlSec: ttl || 300, staleIfErrorSec: 3600 },
      signal: ctx.signal,
    });
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
    return hg.html.parse(res.data);
  }

  return {
    home: {
      async getSections(params, ctx) {
        const doc = await fetchDoc('/enter', ctx, 900);
        const titles = doc.select('a.horizontal-row-title');
        const wrappers = doc.select('div.home-rows-videos-wrapper');
        const seen = new Set();
        const sections = [];
        const count = Math.min(titles.length, wrappers.length);
        for (let i = 0; i < count; i++) {
          const title = norm(titles[i].text()).replace(/查看更多/g, '').replace(/arrow_forward_ios/g, '').trim();
          const items = cardsOf(wrappers[i]);
          if (!title || !items.length || seen.has(title)) continue;
          seen.add(title);
          sections.push({ id: `s${sections.length}`, title, layout: 'grid', items });
          if (sections.length >= 8) break;
        }
        if (!sections.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Home page structure has changed');
        return { items: sections, next: null };
      },
    },

    catalog: {
      async getCategories() {
        return [
          {
            id: 'sort',
            label: 'Sort',
            children: SORTS.map(s => ({ id: `s:${s.value}`, label: s.label })),
          },
          {
            id: 'genre',
            label: 'Genre',
            children: GENRES.map(g => ({ id: `g:${g.value}`, label: g.label })),
          },
        ];
      },

      async list(params, ctx) {
        // When the host passes a parent category ('sort' / 'genre') directly, fall through to its first child
        const raw = norm(params.categoryId).trim();
        let key;
        let value;
        if (raw === 'sort') {
          key = 'sort';
          value = SORTS[0].value;
        } else if (raw === 'genre') {
          key = 'genre';
          value = GENRES[0].value;
        } else {
          const sep = raw.indexOf(':');
          if (sep < 1) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
          const kind = raw.slice(0, sep);
          key = kind === 's' ? 'sort' : kind === 'g' ? 'genre' : '';
          value = raw.slice(sep + 1);
          if (!key || !value) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        }
        const want = pageNo(params.cursor);
        const doc = await fetchDoc(`/search?${key}=${encodeURIComponent(value)}&page=${want}`, ctx, 300);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length && hasNext(doc, want + 1)) out.next = String(want + 1);
        return out;
      },
    },

    search: {
      async search(params, ctx) {
        const query = norm(params.query).trim();
        if (!query) return { items: [], next: null };
        const want = pageNo(params.cursor);
        const doc = await fetchDoc(`/search?query=${encodeURIComponent(query)}&page=${want}`, ctx, 120);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length && hasNext(doc, want + 1)) out.next = String(want + 1);
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = norm(params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');
        const doc = await fetchDoc(`/watch?v=${id}`, ctx, 600);
        const heading = doc.first('h3#shareBtn-title') || doc.first('div.video-title') || doc.first('h1');
        let title = norm(heading && heading.text());
        if (!title) {
          const og = doc.first('meta[property="og:title"]');
          title = norm(og && og.attr('content')).replace(/\s*-\s*hanime16\.com\s*$/, '').trim();
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'Detail page structure has changed');
        const detail = { id, title, type: 'anime' };
        const video = doc.first('video');
        const poster = norm(video && video.attr('poster'));
        if (poster) detail.cover = poster;
        const caption = doc.first('div.video-caption-text');
        const description = norm(caption && caption.text()).trim();
        if (description) detail.description = description;
        else {
          const desc = doc.first('meta[name="description"]');
          if (desc && desc.attr('content')) detail.description = norm(desc.attr('content'));
        }
        // The real tags are inside video-tags-wrapper; the genre link in the top nav is not this title's tag
        const tags = [];
        for (const link of doc.select('div.video-tags-wrapper a')) {
          const text = norm(link.text()).replace(/^#\s*/, '').replace(/\s*\(\d+\)\s*$/, '').trim();
          if (text && text.length < 20 && tags.indexOf(text) < 0) tags.push(text);
        }
        if (tags.length) detail.tags = tags.slice(0, 8);
        detail.playlists = [{ id: 'main', label: 'Main Feature', episodes: [{ id: 'main-1', index: 1, label: 'Main Feature' }] }];
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = norm(params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');
        const doc = await fetchDoc(`/watch?v=${id}`, ctx, 600);
        const sources = [];
        for (const node of doc.select('source')) {
          const url = norm(node.attr('src'));
          if (!/^https?:\/\//.test(url)) continue;
          const height = Number(node.attr('size'));
          sources.push({ url, height: Number.isFinite(height) ? height : undefined });
        }
        if (!sources.length) throw new hg.PluginError('CONTENT_LOCKED', 'This title has no playable source yet');
        sources.sort((a, b) => (b.height || 0) - (a.height || 0));

        const streams = [];
        for (const source of sources) {
          let url = source.url;
          let ok = true;
          try {
            const probe = await hg.http.fetch({
              url,
              method: 'HEAD',
              headers: { Referer: `${SITE}/` },
              signal: ctx.signal,
            });
            ok = probe.ok;
            if (probe.url) url = probe.url;
          } catch {
            ok = false;
          }
          if (!ok) continue;
          const stream = { url, kind: 'media', format: 'progressive' };
          if (source.height) {
            stream.height = source.height;
            stream.label = `${source.height}P`;
          }
          streams.push(stream);
        }
        if (!streams.length) throw new hg.PluginError('CONTENT_LOCKED', 'All stream URLs are unavailable');
        return { streams };
      },

      async matchUrl(params, ctx) {
        const m = norm(params.url).match(/^https?:\/\/(?:www\.)?hanime16\.com\/watch\?v=(\d+)/i);
        if (!m) return null;
        return { mediaId: m[1], episodeId: 'main-1' };
      },
    },
  };
}
