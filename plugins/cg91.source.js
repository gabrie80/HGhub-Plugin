export const meta = {
  id: 'cg91.source',
  name: '91 Chigua',
  version: '1.0.2',
  protocol: 1,
  kind: 'source',
  description: '91 Chigua (91cg1.com): paging for 25 categories, search, details with multi-part videos; covers are decrypted with ResourceRef and a native aes-cbc transform, and playback uses the HLS direct link from the DPlayer config',
  mature: true,
  linkDomains: ['91cg1.com', 'www.91cg1.com', 'pic.biacea.cn', 'op.micgqv.cn', 'qw.mkimfs.cn'],
  timeouts: { read: 25, playback: 30 },
};

const SITE = 'https://www.91cg1.com';

// Cover ciphertext parameters: AES-128-CBC key/iv recovered from the theme's zzz.js string table
// Passed as Base64 to the host's native transform, which decrypts each cover; the plugin runtime is not involved
const PIC_KEY_B64 = 'ZjVkOTY1ZGY3NTMzNjI3MA==';   // 'f5d965df75336270'
const PIC_IV_B64 = 'OTdiNjAzOTRhYmMyZmJlMQ==';    // '97b60394abc2fbe1'

// Covers are ciphertext, so return a ResourceRef for the host to decrypt natively (a data URL is rejected by the host as an invalid address)
function coverRef(rawUrl) {
  const url = typeof rawUrl === 'string' ? rawUrl : '';
  if (!/^https?:\/\//i.test(url)) return '';
  if (!/\.(jpe?g|png|webp|gif)$/i.test(url)) return '';
  return {
    url: url.replace(/^http:\/\//i, 'https://'),
    transform: { type: 'aes-cbc', key: PIC_KEY_B64, iv: PIC_IV_B64, padding: 'pkcs7' },
  };
}

const CATS = [
  { slug: 'zxcghl', label: 'Today Gossip' },
  { slug: 'bcdg', label: 'Must-See Gossip' },
  { slug: 'mrds', label: 'Daily Contest' },
  { slug: 'stjx', label: 'ST Picks' },
  { slug: '91th', label: '91 Hunter' },
  { slug: 'whhl', label: 'Influencer Dirt' },
  { slug: 'mxhl', label: 'Celebrity Dirt' },
  { slug: 'gcwh', label: 'Adult Influencer Collection' },
  { slug: 'hjll', label: 'Taboo Family' },
  { slug: 'xyjj', label: 'Campus Taboo' },
  { slug: 'zptp', label: 'Selfies & Candid Shots' },
  { slug: 'fclv', label: 'Contrast Beauties' },
  { slug: 'lqzk', label: 'Extreme Shock' },
  { slug: 'crdm', label: 'Adult Anime' },
  { slug: 'dydj', label: 'AI Short Drama' },
  { slug: 'aikj', label: 'Celebrity AI' },
  { slug: 'qwys', label: 'Social Oddities' },
  { slug: 'lpsd', label: 'Late-Night Clips' },
  { slug: 'tgqg', label: 'Submit a Tip' },
  { slug: 'rsdg', label: 'Most Viewed' },
  { slug: 'sports-live', label: 'Sports Live' },
];

const HOME_SECTIONS = [
  { title: 'Latest Updates', path: '' },
  { title: 'Today Gossip', path: '/category/zxcghl/' },
  { title: 'Must-See Gossip', path: '/category/bcdg/' },
  { title: 'Influencer Dirt', path: '/category/whhl/' },
  { title: '91 Hunter', path: '/category/91th/' },
];

const DETAIL_RE = /^https?:\/\/(?:www\.)?91cg1\.com\/(?:archives|index\.php\/archives)\/(\d+)(?:\.html|\/)?/i;

const norm = s => (typeof s === 'string' ? s : '');
const trim = s => norm(s).replace(/\s+/g, ' ').trim();
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

export default hg => {
  // Sister sites (e.g. the 91cg2.com entry page) put the whole page HTML inside document.write(Base64.decode('…'))
  function unwrapShell(html) {
    const raw = norm(html);
    if (/<html/i.test(raw.slice(0, 800))) return raw;
    const m = raw.match(/Base64\.decode\(\s*'([A-Za-z0-9+/=]{200,})'\s*\)/);
    if (!m) return raw;
    try {
      const decoded = hg.codec.utf8Decode(hg.codec.base64Decode(m[1]));
      return decoded.indexOf('<') >= 0 ? decoded : raw;
    } catch (error) {
      return raw;
    }
  }

  async function fetchText(path, ctx, ttl) {
    const url = path.startsWith('http') ? path : `${SITE}${path}`;
    const res = await hg.http.fetch({
      url,
      headers: { Accept: 'text/html,application/xhtml+xml,image/*' },
      signal: ctx.signal,
      ...(ttl ? { cache: { ttlSec: ttl, staleIfErrorSec: 3600 } } : {}),
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'This post does not exist or has been deleted');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', `Site returned ${res.status}`);
    return unwrapShell(res.data);
  }

  async function fetchDoc(path, ctx, ttl) {
    const doc = hg.html.parse(await fetchText(path, ctx, ttl));
    if (!doc.select('a').length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Unexpected page structure, try again later');
    return doc;
  }

  function cardsOf(root) {
    const out = [];
    const seen = new Set();
    for (const card of root.select('div.post-card')) {
      const m = norm(card.attr('id')).match(/post-card-(\d+)/);
      if (!m || seen.has(m[1])) continue;
      const head = card.first('h2.post-card-title');
      const title = trim(head && head.text());
      if (!title) continue;
      seen.add(m[1]);
      const item = { id: m[1], title, type: 'movie' };
      const banner = card.html().match(/loadBannerDirect\(\s*'([^']+)'/);
      const cover = coverRef(banner ? banner[1] : '');
      if (cover) item.cover = cover;
      const badge = card.first('span.wraps');
      const badgeText = trim(badge && badge.text());
      if (badgeText && badgeText.length <= 8) item.badge = badgeText;
      out.push(item);
    }
    return out;
  }

  function hasNext(root, nextHref) {
    if (root.select(`a[href="${nextHref}"]`).length) return true;
    const info = root.first('span.page-info');
    const text = trim(info && info.text());
    const m = text.match(/^(\d+)\s*\/\s*(\d+)$/);
    return !!(m && Number(m[1]) < Number(m[2]));
  }

  function configOf(node) {
    const raw = norm(node.attr('data-config'));
    if (!raw) return null;
    try {
      return JSON.parse(raw.replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
    } catch {
      return null;
    }
  }

  async function probeMedia(url, ctx) {
    try {
      let res = await hg.http.fetch({ url, method: 'HEAD', signal: ctx.signal });
      if (!res.ok) res = await hg.http.fetch({ url, headers: { Range: 'bytes=0-1' }, signal: ctx.signal });
      return { res };
    } catch (error) {
      return { res: null, error };
    }
  }

  return {
    home: {
      async getSections(params, ctx) {
        const sections = [];
        for (const sec of HOME_SECTIONS) {
          let doc;
          try {
            doc = await fetchDoc(sec.path || '/', ctx, 900);
          } catch (error) {
            if (error && (error.code === 'CANCELLED' || error.code === 'RATE_LIMITED')) throw error;
            continue;
          }
          const items = cardsOf(doc);
          if (!items.length) continue;
          sections.push({ id: `s${sections.length}`, title: sec.title, layout: 'grid', items });
        }
        if (!sections.length) throw new hg.PluginError('UPSTREAM_CHANGED', 'Homepage structure has changed');
        return { items: sections, next: null };
      },
    },

    catalog: {
      async getCategories() {
        return CATS.map((c, i) => ({ id: String(i + 1), label: c.label }));
      },

      async list(params, ctx) {
        const id = norm(params.categoryId);
        const idx = Number(id) - 1;
        if (!Number.isInteger(idx) || idx < 0 || idx >= CATS.length) {
          throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        }
        const cat = CATS[idx];
        const want = pageNo(params.cursor);
        const base = `/category/${cat.slug}/`;
        const doc = await fetchDoc(want === 1 ? base : `${base}${want}/`, ctx, 300);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length && hasNext(doc, `${base}${want + 1}/`)) out.next = String(want + 1);
        return out;
      },
    },

    search: {
      async search(params, ctx) {
        const query = trim(params.query);
        if (!query) return { items: [], next: null };
        const want = pageNo(params.cursor);
        const base = `/search/${encodeURIComponent(query)}/`;
        const doc = await fetchDoc(want === 1 ? base : `${base}${want}/`, ctx, 120);
        const items = cardsOf(doc);
        const out = { items };
        if (items.length && hasNext(doc, `${base}${want + 1}/`)) out.next = String(want + 1);
        return out;
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = trim(params.id);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');
        const doc = await fetchDoc(`/archives/${id}/`, ctx, 120);

        const h1 = doc.first('h1');
        let title = trim(h1 && h1.text());
        if (!title) {
          const og = doc.first('meta[property="og:title"]');
          title = trim(og && og.attr('content'));
        }
        if (!title) {
          const tag = doc.first('title');
          title = trim(tag && tag.text()).split(/\s+-\s+/)[0];
        }
        if (!title) throw new hg.PluginError('UPSTREAM_CHANGED', 'Detail page structure has changed');

        const detail = { id, title, type: 'movie', playlists: [] };

        // Cover: prefer the first image in the body (ciphertext), decrypted into a data URL
        let coverSource = '';
        for (const img of doc.select('img')) {
          const raw = norm(img.attr('data-xkrkllgl')) || norm(img.attr('z-image-loader-url'));
          if (/\.(jpe?g|png)$/i.test(raw)) { coverSource = raw; break; }
        }
        if (!coverSource) {
          const nodes = doc.select('div.dplayer');
          if (nodes.length) {
            const config = configOf(nodes[0]);
            coverSource = norm(config && config.video && config.video.pic);
          }
        }
        if (coverSource) {
          const cover = coverRef(coverSource);
          if (cover) detail.cover = cover;
        }

        const desc = doc.first('meta[name="description"]');
        const description = trim(desc && desc.attr('content'));
        if (description) detail.description = description.slice(0, 5000);

        const players = doc.select('div.dplayer');
        const tagSet = [];
        for (const node of players) {
          for (const one of norm(node.attr('data-video_tag_name')).split(',')) {
            const text = trim(one);
            if (text && text.length <= 30 && tagSet.indexOf(text) < 0) tagSet.push(text);
          }
        }
        const category = trim(players.length ? players[0].attr('data-video_type_name') : '');
        if (category && tagSet.indexOf(category) < 0) tagSet.unshift(category);
        if (tagSet.length) detail.tags = tagSet.slice(0, 20);

        const episodes = [];
        for (const node of players) {
          const videoId = trim(node.attr('data-video_id'));
          if (!videoId) continue;
          const index = episodes.length + 1;
          const fullTitle = trim(node.attr('data-video_title'));
          episodes.push({
            id: videoId,
            index,
            label: players.length > 1 ? `Part ${index}` : 'Main feature',
            ...(players.length > 1 && fullTitle ? { title: fullTitle.slice(-60) } : {}),
          });
        }
        if (!episodes.length) {
          throw new hg.PluginError('CONTENT_LOCKED', 'This post is an image set only, with no playable video');
        }
        detail.playlists.push({ id: 'main', label: 'Main feature', kind: 'main', episodes });
        detail.type = episodes.length === 1 ? 'movie' : 'series';
        detail.episodeCount = episodes.length;
        detail.totalEpisodes = episodes.length;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const id = trim(params.mediaId);
        if (!/^\d+$/.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid media ID');
        const want = trim(params.episodeId);

        // auth_key is signed when the page renders and expires quickly, so fetch it fresh on every call
        const doc = hg.html.parse(await fetchText(`/archives/${id}/`, ctx, 0));
        const players = doc.select('div.dplayer');
        if (!players.length) throw new hg.PluginError('CONTENT_LOCKED', 'This post has no playable video');

        let node = players.find(n => trim(n.attr('data-video_id')) === want);
        if (!node && players.length === 1) node = players[0];
        if (!node) throw new hg.PluginError('CONTENT_LOCKED', 'This episode no longer exists, go back to the detail page and refresh');

        const config = configOf(node);
        const video = config && config.video;
        const url = norm(video && video.url);
        if (!url) throw new hg.PluginError('CONTENT_LOCKED', 'This video has no playback URL');

        const probe = await probeMedia(url, ctx);
        if (probe.res && !probe.res.ok) {
          throw new hg.PluginError('CONTENT_LOCKED', `Playback URL unavailable (${probe.res.status})`);
        }
        if (!probe.res) hg.log.warn('Playback URL probe failed, returning the upstream URL directly');

        const headers = (probe.res && probe.res.headers) || {};
        const finalUrl = (probe.res && probe.res.url) || url;
        const contentType = norm(headers['content-type']).toLowerCase();
        const isHls = norm(video && video.type) === 'hls'
          || /\.m3u8(\?|$)/i.test(finalUrl)
          || /mpegurl/.test(contentType);
        return { streams: [{ url: finalUrl, kind: 'media', format: isHls ? 'hls' : 'progressive' }] };
      },

      async matchUrl(params) {
        const m = norm(params.url).match(DETAIL_RE);
        if (!m) return null;
        return { mediaId: m[1] };
      },
    },
  };
};
