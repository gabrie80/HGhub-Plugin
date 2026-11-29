export const meta = {
  id: 'kkphim.source',
  name: 'KKPhim',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description:
    'KKPhim (phimapi.com) single-file source: Vietnamese-subtitled and dubbed movies and series, home rows for the latest updates and four lists, categories by list, genre and country, keyword search, details with every subtitle and dub server, and direct HLS from link_m3u8; an episode with only an embed player is handed to the system as external',
  mature: false,
  timeouts: { read: 20, playback: 20 },
};

const API = 'https://phimapi.com';
// v1/api lists return image paths relative to this CDN; the latest-updates feed and details return absolute URLs.
const IMG_CDN = 'https://phimimg.com';

const LISTS = [
  { slug: 'phim-bo', label: 'Series' },
  { slug: 'phim-le', label: 'Movies' },
  { slug: 'hoat-hinh', label: 'Animation' },
  { slug: 'tv-shows', label: 'TV shows' },
  { slug: 'phim-vietsub', label: 'Vietnamese subtitles' },
  { slug: 'phim-thuyet-minh', label: 'Voice-over' },
  { slug: 'phim-long-tieng', label: 'Dubbed' },
];
const HOME_LISTS = LISTS.slice(0, 4);
const LIST_SLUGS = new Set(LISTS.map(l => l.slug));
const PAGE_LIMIT = 24;

const TYPE_MAP = { series: 'series', single: 'movie', hoathinh: 'anime', tvshows: 'variety' };
const STATUS_MAP = { ongoing: 'ongoing', completed: 'finished', trailer: 'upcoming' };
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;
// The 18+ genre is left out of the genre list because this source is not marked mature.
const HIDDEN_GENRES = new Set(['phim-18']);

const norm = s => (typeof s === 'string' ? s : '');
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function imageUrl(path) {
  const p = norm(path).trim();
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  return IMG_CDN + '/' + p.replace(/^\/+/, '');
}

function plainText(html) {
  return norm(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// "45 phút/tập", "1 giờ 30 phút", "120 phút"
function durationSec(text) {
  const t = norm(text).toLowerCase();
  const hours = Number((t.match(/(\d+)\s*(?:giờ|h)/) || [])[1]) || 0;
  const minutes = Number((t.match(/(\d+)\s*(?:phút|p\b|m\b)/) || [])[1]) || 0;
  const sec = hours * 3600 + minutes * 60;
  return sec > 0 ? sec : undefined;
}

const cleanLabel = s => norm(s).replace(/\s+/g, ' ').trim();
const httpsUrl = s => (/^https:\/\//i.test(norm(s).trim()) ? norm(s).trim() : '');

// "Đang cập nhật" ("being updated") is the upstream placeholder for an unknown name.
const peopleOf = (names, role) =>
  (Array.isArray(names) ? names : [])
    .filter(n => norm(n).trim() && !/đang cập nhật/i.test(n))
    .map(n => ({ name: norm(n).trim(), role }));

function toItem(row) {
  const item = { id: norm(row.slug), title: norm(row.name) };
  const type = TYPE_MAP[norm(row.type)];
  if (type) item.type = type;
  const cover = imageUrl(row.poster_url);
  if (cover) item.cover = cover;
  const backdrop = imageUrl(row.thumb_url);
  if (backdrop) item.backdrop = backdrop;
  const desc = plainText(row.content) || norm(row.origin_name);
  if (desc) item.description = desc;
  const tags = [row.quality, row.lang].map(cleanLabel).filter(Boolean);
  if (Array.isArray(row.category)) for (const c of row.category) if (c && norm(c.name)) tags.push(norm(c.name));
  if (Array.isArray(row.country)) for (const c of row.country) if (c && norm(c.name)) tags.push(norm(c.name));
  if (tags.length) item.tags = tags.slice(0, 20);
  const year = Number(row.year);
  if (Number.isInteger(year) && year > 1900) item.year = year;
  const score = Number(row.tmdb && row.tmdb.vote_average);
  if (Number.isFinite(score) && score > 0) item.score = Math.min(10, score);
  const status = STATUS_MAP[norm(row.status)];
  if (status) item.status = status;
  const total = Number(row.episode_total);
  if (Number.isInteger(total) && total > 0) item.totalEpisodes = total;
  const dur = durationSec(row.time);
  if (dur) item.durationSec = dur;
  const badge = cleanLabel(row.episode_current);
  if (badge) item.badge = badge.slice(0, 8);
  const updated = Date.parse(norm(row.modified && row.modified.time));
  if (Number.isFinite(updated)) item.updatedAt = updated;
  return item;
}

const playableUrl = ep => httpsUrl(ep && ep.link_m3u8) || httpsUrl(ep && ep.link_embed);

// Episode ids are the upstream episode slug ("tap-01", "full"); a repeated slug inside one server gets its position appended.
function toPlaylists(servers) {
  const playlists = [];
  (Array.isArray(servers) ? servers : []).forEach((server, si) => {
    const seen = new Set();
    const episodes = [];
    for (const ep of Array.isArray(server && server.server_data) ? server.server_data : []) {
      if (!playableUrl(ep)) continue;
      let id = norm(ep.slug) || 'ep' + (episodes.length + 1);
      if (seen.has(id)) id += '-' + (episodes.length + 1);
      seen.add(id);
      const label = cleanLabel(ep.name) || String(episodes.length + 1);
      const episode = { id, index: episodes.length + 1, label: label.replace(/^tập\s*/i, '') || label };
      const num = Number((label.match(/\d+(?:\.\d+)?/) || [])[0]);
      if (Number.isFinite(num)) episode.episodeNumber = num;
      episodes.push(episode);
    }
    if (!episodes.length) return;
    const label = cleanLabel(server.server_name) || 'Server ' + (si + 1);
    const playlist = { id: 'p' + si, label, episodes };
    if (/thuyết minh|lồng tiếng/i.test(label)) playlist.kind = 'dub';
    playlists.push(playlist);
  });
  return playlists;
}

function findEpisode(server, playlist, wanted) {
  const playable = (Array.isArray(server && server.server_data) ? server.server_data : []).filter(playableUrl);
  // toPlaylists keeps the same filter and order, so the episode position maps straight back to the upstream entry.
  let pos = playlist.episodes.findIndex(e => e.id === wanted);
  if (pos < 0) {
    const tail = norm(wanted).match(/(\d+)$/);
    const n = tail ? Number(tail[1]) : NaN;
    if (Number.isInteger(n)) {
      pos = playlist.episodes.findIndex(e => e.episodeNumber === n);
      if (pos < 0 && n >= 1 && n <= playlist.episodes.length) pos = n - 1;
    }
  }
  if (pos < 0) pos = 0;
  return { episode: playlist.episodes[pos], upstream: playable[pos] };
}

export default hg => {
  // One failing upstream list drops only its own section or group; the call fails only when nothing loaded.
  async function settled(promises) {
    const results = await Promise.allSettled(promises);
    const failed = results.find(r => r.status === 'rejected');
    if (failed && results.every(r => r.status === 'rejected')) throw failed.reason;
    for (const r of results) if (r.status === 'rejected') hg.log.warn('Upstream list failed', r.reason && r.reason.code);
    return results.map(r => (r.status === 'fulfilled' ? r.value : null));
  }
  async function call(path, query, ctx) {
    const res = await hg.http.fetch({
      url: API + path,
      query,
      responseType: 'json',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: ctx.signal,
      retry: 1,
      cache: { ttlSec: 120, staleIfErrorSec: 600 },
    });
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'KKPhim has no such page');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', 'KKPhim returned ' + res.status);
    if (!res.data || typeof res.data !== 'object') throw new hg.PluginError('UPSTREAM_CHANGED', 'KKPhim response structure has changed');
    return res.data;
  }

  // Two list formats: the latest-updates feed has items + pagination at the top level, v1/api lists wrap them in data.
  function pageOf(data) {
    const body = Array.isArray(data.items) ? data : data.data;
    if (!body || !Array.isArray(body.items)) throw new hg.PluginError('UPSTREAM_CHANGED', 'KKPhim list structure has changed');
    const pg = body.pagination || (body.params && body.params.pagination) || {};
    const items = body.items.filter(r => r && SLUG_RE.test(norm(r.slug))).map(toItem);
    const page = Number(pg.currentPage) || 1;
    const totalPages = Number(pg.totalPages) || 1;
    const out = { items, next: page < totalPages ? String(page + 1) : null };
    const total = Number(pg.totalItems);
    if (Number.isInteger(total) && total >= 0) out.total = total;
    return out;
  }

  const latest = (cursor, ctx) => call('/danh-sach/phim-moi-cap-nhat', { page: pageNo(cursor) }, ctx).then(pageOf);
  const listPage = (path, cursor, ctx) => call(path, { page: pageNo(cursor), limit: PAGE_LIMIT }, ctx).then(pageOf);

  function categoryPath(categoryId) {
    const m = norm(categoryId).match(/^(list|genre|country):([a-z0-9-]+)$/);
    if (!m) return null;
    if (m[1] === 'list') return LIST_SLUGS.has(m[2]) ? '/v1/api/danh-sach/' + m[2] : null;
    if (m[1] === 'genre') return HIDDEN_GENRES.has(m[2]) ? null : '/v1/api/the-loai/' + m[2];
    return '/v1/api/quoc-gia/' + m[2];
  }

  async function loadDetail(id, ctx) {
    if (!SLUG_RE.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
    const data = await call('/phim/' + id, undefined, ctx).catch(error => {
      throw error && error.code === 'NOT_FOUND' ? new hg.PluginError('NOT_FOUND', 'Title not found') : error;
    });
    if (data.status === false || !data.movie) throw new hg.PluginError('NOT_FOUND', 'Title not found');
    return data;
  }

  async function taxonomy(path, prefix, ctx) {
    const data = await call(path, undefined, ctx);
    const rows = Array.isArray(data) ? data : data.data && Array.isArray(data.data.items) ? data.data.items : null;
    if (!rows) throw new hg.PluginError('UPSTREAM_CHANGED', 'KKPhim category structure has changed');
    return rows
      .filter(r => r && /^[a-z0-9-]+$/.test(norm(r.slug)) && norm(r.name) && !(prefix === 'genre:' && HIDDEN_GENRES.has(r.slug)))
      .map(r => ({ id: prefix + r.slug, label: norm(r.name) }));
  }

  return {
    home: {
      async getSections(params, ctx) {
        const [first, ...rows] = await settled([
          latest(1, ctx),
          ...HOME_LISTS.map(l => listPage('/v1/api/danh-sach/' + l.slug, 1, ctx)),
        ]);
        const sections = [
          first && { id: 'latest', title: 'Latest updates', layout: 'banner', items: first.items.slice(0, 10), more: true },
          ...HOME_LISTS.map((l, i) => rows[i] && { id: 'list:' + l.slug, title: l.label, layout: 'row', items: rows[i].items, more: true }),
        ];
        return { items: sections.filter(Boolean), next: null };
      },

      async listSection(params, ctx) {
        const id = norm(params.sectionId);
        if (id === 'latest') return latest(params.cursor, ctx);
        const path = categoryPath(id);
        if (!path) throw new hg.PluginError('INVALID_ARGUMENT', 'Unknown home section');
        return listPage(path, params.cursor, ctx);
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        const [genres, countries] = await Promise.allSettled([
          taxonomy('/v1/api/the-loai', 'genre:', ctx),
          taxonomy('/v1/api/quoc-gia', 'country:', ctx),
        ]);
        // The two group parents have no upstream list of their own; selecting one shows the latest updates.
        // A failed taxonomy request drops only its group, so the fixed lists stay available.
        const groups = [
          genres.status === 'fulfilled' && { id: 'genres', label: 'Genres', children: genres.value },
          countries.status === 'fulfilled' && { id: 'countries', label: 'Countries', children: countries.value },
        ];
        return [...LISTS.map(l => ({ id: 'list:' + l.slug, label: l.label })), ...groups.filter(Boolean)];
      },

      async list(params, ctx) {
        const id = norm(params.categoryId);
        if (id === 'genres' || id === 'countries') return latest(params.cursor, ctx);
        const path = categoryPath(id);
        if (!path) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid category ID');
        return listPage(path, params.cursor, ctx);
      },
    },

    search: {
      async search(params, ctx) {
        const keyword = norm(params.query).trim();
        if (!keyword) return { items: [], next: null };
        return call('/v1/api/tim-kiem', { keyword, page: pageNo(params.cursor), limit: PAGE_LIMIT }, ctx).then(pageOf);
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = norm(params.id);
        const data = await loadDetail(id, ctx);
        const movie = data.movie;
        const detail = toItem(movie);
        detail.id = id;
        const playlists = toPlaylists(data.episodes);
        if (!playlists.length) throw new hg.PluginError('CONTENT_LOCKED', 'No playable episode for this title yet');
        detail.playlists = playlists;
        const count = Math.max(...playlists.map(p => p.episodes.length));
        if (count > 1) detail.episodeCount = count;
        const people = [...peopleOf(movie.director, 'Director'), ...peopleOf(movie.actor, 'Actor').slice(0, 12)];
        if (people.length) detail.people = people;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const data = await loadDetail(norm(params.mediaId), ctx);
        const servers = Array.isArray(data.episodes) ? data.episodes : [];
        const playlists = toPlaylists(servers);
        if (!playlists.length) throw new hg.PluginError('CONTENT_LOCKED', 'No playable episode for this title yet');
        const playlist = playlists.find(p => p.id === params.playlistId) || playlists[0];
        const server = servers[Number(playlist.id.slice(1))];
        const { episode, upstream } = findEpisode(server, playlist, params.episodeId);
        if (!upstream) throw new hg.PluginError('UPSTREAM_CHANGED', 'Episode URL is no longer valid');
        const m3u8 = httpsUrl(upstream.link_m3u8);
        if (m3u8) return { streams: [{ url: m3u8, kind: 'media', format: 'hls', label: playlist.label + ' · ' + episode.label }] };
        return { streams: [{ url: httpsUrl(upstream.link_embed), kind: 'external', label: playlist.label + ' · Open in browser' }] };
      },
    },
  };
};
