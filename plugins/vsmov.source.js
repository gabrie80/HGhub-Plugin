export const meta = {
  id: 'vsmov.source',
  name: 'VSMov',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description:
    'VSMov (vsmov.com) single-file source: Vietnamese-subtitled and dubbed movies and series, home rows for the latest updates, series, movies and cinema releases, categories by list, genre and country, keyword search and details with every server; playback reads the HLS address from the embed player config, and each segment carries a PNG header before the MPEG-TS data that the plugin strips through transformResource',
  mature: false,
  timeouts: { read: 20, playback: 20, transform: 10 },
};

const API = 'https://vsmov.com/api';

const LISTS = [
  { slug: 'phim-bo', label: 'Series' },
  { slug: 'phim-le', label: 'Movies' },
  { slug: 'phim-chieu-rap', label: 'Cinema releases' },
];
const LIST_SLUGS = new Set(LISTS.map(l => l.slug));

const TYPE_MAP = { series: 'series', single: 'movie', hoathinh: 'anime', tvshows: 'variety' };
const STATUS_MAP = { ongoing: 'ongoing', completed: 'finished', trailer: 'upcoming' };
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;

// link_embed points at the VSMov player, e.g. https://v13.streamvsmov.com/video/{uuid}; the player host number varies per title.
const EMBED_RE = /^https:\/\/([a-z0-9-]+\.streamvsmov\.com)\/video\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;
const SEGMENT_TRANSFORM = 'png-prefixed-ts';
const TS_PACKET = 188;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

const norm = s => (typeof s === 'string' ? s : '');
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};
const cleanLabel = s => norm(s).replace(/\s+/g, ' ').trim();
const httpsUrl = s => (/^https:\/\//i.test(norm(s).trim()) ? norm(s).trim() : '');

// "Đang cập nhật" ("being updated") is the upstream placeholder for an unknown name.
const peopleOf = (names, role) =>
  (Array.isArray(names) ? names : [])
    .filter(n => norm(n).trim() && !/đang cập nhật/i.test(n))
    .map(n => ({ name: norm(n).trim(), role }));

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

// Movies give a bare minute count ("88"), series "45 phút".
function durationSec(text) {
  const t = norm(text).toLowerCase().trim();
  if (/^\d+$/.test(t)) return Number(t) > 0 ? Number(t) * 60 : undefined;
  const hours = Number((t.match(/(\d+)\s*(?:giờ|h)/) || [])[1]) || 0;
  const minutes = Number((t.match(/(\d+)\s*(?:phút|p\b|m\b)/) || [])[1]) || 0;
  const sec = hours * 3600 + minutes * 60;
  return sec > 0 ? sec : undefined;
}

function toItem(row) {
  const item = { id: norm(row.slug), title: norm(row.name) };
  const type = TYPE_MAP[norm(row.type)];
  if (type) item.type = type;
  // thumb_url is the portrait poster and poster_url the landscape still, the reverse of what the names suggest.
  const backdrop = httpsUrl(row.poster_url);
  const cover = httpsUrl(row.thumb_url) || backdrop;
  if (cover) item.cover = cover;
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

// Episode ids are the upstream episode slug ("tap-01", "tap-full"); a repeated slug inside one server gets its position appended.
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
    // server_name arrives with embedded line breaks and indentation ("Vietsub\r\n      #1").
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

// The player page builds its source as signedMasterUrl when enableSignedUrl is on, otherwise baseUrl + '/stream/' + videoHash + '/master.m3u8'.
function masterFromPlayer(html, host, hash) {
  const signed = /enableSignedUrl\s*:\s*true/.test(html) && (html.match(/signedMasterUrl\s*:\s*"([^"]+)"/) || [])[1];
  if (signed && httpsUrl(signed)) return signed;
  const baseUrl = (html.match(/const\s+baseUrl\s*=\s*"([^"]+)"/) || [])[1];
  const videoHash = (html.match(/const\s+videoHash\s*=\s*"([^"]+)"/) || [])[1];
  if (!baseUrl || !videoHash) return '';
  if (baseUrl.toLowerCase() !== 'https://' + host.toLowerCase() || videoHash.toLowerCase() !== hash.toLowerCase()) return '';
  return baseUrl + '/stream/' + videoHash + '/master.m3u8';
}

function isPng(data) {
  return data.length > PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => data[i] === b);
}

// Offset just past the PNG's IEND chunk (8-byte signature, then length/type/data/CRC chunks), or -1 if the chunks do not parse.
function pngEnd(data) {
  let pos = 8;
  while (pos + 12 <= data.length) {
    const length = ((data[pos] << 24) | (data[pos + 1] << 16) | (data[pos + 2] << 8) | data[pos + 3]) >>> 0;
    const type = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
    pos += 12 + length;
    if (type === 'IEND') return pos <= data.length ? pos : -1;
  }
  return -1;
}

// After the image comes 0xFF padding, then MPEG-TS: three sync bytes one packet apart mark where it starts.
function tsStart(data) {
  const from = pngEnd(data);
  if (from < 0) return -1;
  const limit = Math.min(data.length - 2 * TS_PACKET, from + 64 * 1024);
  for (let i = from; i < limit; i++) {
    if (data[i] === 0x47 && data[i + TS_PACKET] === 0x47 && data[i + 2 * TS_PACKET] === 0x47) return i;
  }
  return -1;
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
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'VSMov has no such page');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', 'VSMov returned ' + res.status);
    if (!res.data || typeof res.data !== 'object') throw new hg.PluginError('UPSTREAM_CHANGED', 'VSMov response structure has changed');
    return res.data;
  }

  function pageOf(data) {
    if (!Array.isArray(data.items)) throw new hg.PluginError('UPSTREAM_CHANGED', 'VSMov list structure has changed');
    const pg = data.pagination || {};
    const items = data.items.filter(r => r && SLUG_RE.test(norm(r.slug))).map(toItem);
    const page = Number(pg.currentPage) || 1;
    const totalPages = Number(pg.totalPages) || 1;
    const out = { items, next: page < totalPages ? String(page + 1) : null };
    const total = Number(pg.totalItems);
    if (Number.isInteger(total) && total >= 0) out.total = total;
    return out;
  }

  const listPage = (path, cursor, ctx) => call(path, { page: pageNo(cursor) }, ctx).then(pageOf);
  const latest = (cursor, ctx) => listPage('/danh-sach/phim-moi-cap-nhat', cursor, ctx);

  function categoryPath(categoryId) {
    const m = norm(categoryId).match(/^(list|genre|country):([a-z0-9-]+)$/);
    if (!m) return null;
    if (m[1] === 'list') return LIST_SLUGS.has(m[2]) ? '/danh-sach/' + m[2] : null;
    if (m[1] === 'genre') return '/the-loai/' + m[2];
    return '/quoc-gia/' + m[2];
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
    const rows = data.data && Array.isArray(data.data.items) ? data.data.items : null;
    if (!rows) throw new hg.PluginError('UPSTREAM_CHANGED', 'VSMov category structure has changed');
    return rows
      .filter(r => r && /^[a-z0-9-]+$/.test(norm(r.slug)) && norm(r.name))
      .map(r => ({ id: prefix + r.slug, label: norm(r.name) }));
  }

  async function playerStream(embed, label, ctx) {
    const m = embed.match(EMBED_RE);
    if (!m) return null;
    const res = await hg.http.fetch({
      url: embed,
      responseType: 'text',
      credentials: 'omit',
      signal: ctx.signal,
      retry: 1,
      maxBytes: 512 * 1024,
    });
    // Not cached: with signed URLs switched on, a cached page would hand out an expired signedMasterUrl.
    if (!res.ok) {
      hg.log.warn('VSMov player returned ' + res.status);
      return null;
    }
    const master = masterFromPlayer(norm(res.data), m[1], m[2]);
    if (!master) return null;
    return { url: master, kind: 'media', format: 'hls', label, transforms: { segment: { type: 'plugin', name: SEGMENT_TRANSFORM } } };
  }

  return {
    home: {
      async getSections(params, ctx) {
        const [first, ...rows] = await settled([
          latest(1, ctx),
          ...LISTS.map(l => listPage('/danh-sach/' + l.slug, 1, ctx)),
        ]);
        const sections = [
          first && { id: 'latest', title: 'Latest updates', layout: 'banner', items: first.items.slice(0, 10), more: true },
          ...LISTS.map((l, i) => rows[i] && { id: 'list:' + l.slug, title: l.label, layout: 'row', items: rows[i].items, more: true }),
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
          taxonomy('/the-loai', 'genre:', ctx),
          taxonomy('/quoc-gia', 'country:', ctx),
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
        return call('/tim-kiem', { keyword, page: pageNo(params.cursor) }, ctx).then(pageOf);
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
        const label = playlist.label + ' · ' + episode.label;
        const m3u8 = httpsUrl(upstream.link_m3u8);
        if (m3u8) return { streams: [{ url: m3u8, kind: 'media', format: 'hls', label }] };
        const embed = httpsUrl(upstream.link_embed);
        const stream = await playerStream(embed, label, ctx);
        if (stream) return { streams: [stream] };
        hg.log.warn('VSMov player page unavailable or not recognised, opening it externally');
        return { streams: [{ url: embed, kind: 'external', label: playlist.label + ' · Open in browser' }] };
      },
    },

    async transformResource(params) {
      if (params.name !== SEGMENT_TRANSFORM) throw new hg.PluginError('UNSUPPORTED', 'Unknown transform');
      const data = params.data;
      if (!isPng(data)) return { data };
      const start = tsStart(data);
      if (start < 0) throw new hg.PluginError('UPSTREAM_CHANGED', 'VSMov segment has no MPEG-TS data after its PNG header');
      return { data: data.subarray(start), contentType: 'video/mp2t' };
    },
  };
};
