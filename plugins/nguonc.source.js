export const meta = {
  id: 'nguonc.source',
  name: 'NguonC',
  version: '1.0.0',
  protocol: 1,
  kind: 'source',
  description:
    'NguonC (phim.nguonc.com) single-file source: Vietnamese-subtitled and dubbed movies and series, home rows for the latest updates and four lists, categories by list, genre and country, keyword search and details with every server; the API gives only an embed player that works framed by the NguonC site, so playback opens the title page on phim.nguonc.com in the browser as external, and a direct m3u8 plays in the app when the API provides one',
  mature: false,
  timeouts: { read: 20, playback: 20 },
};

const API = 'https://phim.nguonc.com/api';
const SITE = 'https://phim.nguonc.com';

const LISTS = [
  { slug: 'phim-bo', label: 'Series' },
  { slug: 'phim-le', label: 'Movies' },
  { slug: 'hoat-hinh', label: 'Animation' },
  { slug: 'tv-shows', label: 'TV shows' },
];
const LIST_SLUGS = new Set(LISTS.map(l => l.slug));

// The API has no endpoint that lists genres or countries. These slugs and labels are the ones films/the-loai/{slug}
// and films/quoc-gia/{slug} answer with a non-empty list. The 18+ genre is left out because this source is not marked mature.
const GENRES = [
  ['hanh-dong', 'Hành động'], ['phieu-luu', 'Phiêu lưu'], ['hoat-hinh', 'Hoạt hình'], ['phim-hai', 'Hài'],
  ['hinh-su', 'Hình sự'], ['tai-lieu', 'Tài liệu'], ['chinh-kich', 'Chính kịch'], ['gia-dinh', 'Gia đình'],
  ['gia-tuong', 'Giả tưởng'], ['lich-su', 'Lịch sử'], ['kinh-di', 'Kinh dị'], ['phim-nhac', 'Âm nhạc'],
  ['bi-an', 'Bí ẩn'], ['lang-man', 'Lãng mạn'], ['khoa-hoc-vien-tuong', 'Khoa học viễn tưởng'], ['gay-can', 'Gây cấn'],
  ['chien-tranh', 'Chiến tranh'], ['tam-ly', 'Tâm lý'], ['tinh-cam', 'Tình cảm'], ['co-trang', 'Cổ trang'],
  ['mien-tay', 'Miền Tây'],
];
const COUNTRIES = [
  ['my', 'Mỹ'], ['anh', 'Anh'], ['trung-quoc', 'Trung Quốc'], ['han-quoc', 'Hàn Quốc'], ['nhat-ban', 'Nhật Bản'],
  ['hong-kong', 'Hồng Kông'], ['dai-loan', 'Đài Loan'], ['thai-lan', 'Thái Lan'], ['viet-nam', 'Việt Nam'],
  ['an-do', 'Ấn Độ'], ['phap', 'Pháp'], ['duc', 'Đức'], ['canada', 'Canada'], ['uc', 'Úc'], ['tay-ban-nha', 'Tây Ban Nha'],
  ['nga', 'Nga'], ['philippines', 'Philippines'], ['indonesia', 'Indonesia'], ['tho-nhi-ky', 'Thổ Nhĩ Kỳ'],
  ['ha-lan', 'Hà Lan'], ['quoc-gia-khac', 'Quốc gia khác'],
];
const GENRE_SLUGS = new Set(GENRES.map(g => g[0]));
const COUNTRY_SLUGS = new Set(COUNTRIES.map(c => c[0]));

// Detail pages put the format in the category group named "Định dạng".
const FORMAT_TYPE = { 'phim bộ': 'series', 'phim lẻ': 'movie', 'tv shows': 'variety', 'hoạt hình': 'anime' };
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;

const norm = s => (typeof s === 'string' ? s : '');
const pageNo = cursor => {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 1;
};
const cleanLabel = s => norm(s).replace(/\s+/g, ' ').trim();
const httpsUrl = s => (/^https:\/\//i.test(norm(s).trim()) ? norm(s).trim() : '');
const splitNames = s => norm(s).split(',').map(x => x.trim()).filter(Boolean);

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

// "24 phút/tập", "1 giờ 30 phút", "120 phút"
function durationSec(text) {
  const t = norm(text).toLowerCase();
  const hours = Number((t.match(/(\d+)\s*(?:giờ|h)/) || [])[1]) || 0;
  const minutes = Number((t.match(/(\d+)\s*(?:phút|p\b|m\b)/) || [])[1]) || 0;
  const sec = hours * 3600 + minutes * 60;
  return sec > 0 ? sec : undefined;
}

function toItem(row) {
  const item = { id: norm(row.slug), title: norm(row.name) };
  // thumb_url is the portrait poster and poster_url the landscape still; poster_url is sometimes an empty string.
  const backdrop = httpsUrl(row.poster_url);
  const cover = httpsUrl(row.thumb_url) || backdrop;
  if (cover) item.cover = cover;
  if (backdrop) item.backdrop = backdrop;
  const desc = plainText(row.description) || norm(row.original_name);
  if (desc) item.description = desc;
  const tags = [row.quality, row.language].map(cleanLabel).filter(Boolean);
  if (tags.length) item.tags = tags;
  const year = Number(row.year);
  if (Number.isInteger(year) && year > 1900) item.year = year;
  const total = Number(row.total_episodes);
  if (Number.isInteger(total) && total > 0) item.totalEpisodes = total;
  const dur = durationSec(row.time);
  if (dur) item.durationSec = dur;
  const badge = cleanLabel(row.current_episode);
  if (badge) item.badge = badge.slice(0, 8);
  if (/hoàn tất|full/i.test(badge)) item.status = 'finished';
  const updated = Date.parse(norm(row.modified));
  if (Number.isFinite(updated)) item.updatedAt = updated;
  return item;
}

// category is an object keyed "1".."4", each { group: { name }, list: [{ name }] }.
function categoryGroups(movie) {
  const groups = {};
  const raw = movie && movie.category;
  for (const g of raw && typeof raw === 'object' ? Object.values(raw) : []) {
    const name = cleanLabel(g && g.group && g.group.name);
    if (!name || !Array.isArray(g.list)) continue;
    groups[name] = g.list.map(x => cleanLabel(x && x.name)).filter(Boolean);
  }
  return groups;
}

const playableUrl = ep => httpsUrl(ep && ep.m3u8) || httpsUrl(ep && ep.embed);

// Episode ids are the upstream episode slug ("tap-1", "full"); a repeated slug inside one server gets its position appended.
function toPlaylists(servers) {
  const playlists = [];
  (Array.isArray(servers) ? servers : []).forEach((server, si) => {
    const seen = new Set();
    const episodes = [];
    for (const ep of Array.isArray(server && server.items) ? server.items : []) {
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
  const playable = (Array.isArray(server && server.items) ? server.items : []).filter(playableUrl);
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
    if (res.status === 404) throw new hg.PluginError('NOT_FOUND', 'NguonC has no such page');
    if (!res.ok) throw new hg.PluginError('UPSTREAM_ERROR', 'NguonC returned ' + res.status);
    if (!res.data || typeof res.data !== 'object') throw new hg.PluginError('UPSTREAM_CHANGED', 'NguonC response structure has changed');
    return res.data;
  }

  function pageOf(data) {
    if (!Array.isArray(data.items)) throw new hg.PluginError('UPSTREAM_CHANGED', 'NguonC list structure has changed');
    const pg = data.paginate || {};
    const items = data.items.filter(r => r && SLUG_RE.test(norm(r.slug))).map(toItem);
    const page = Number(pg.current_page) || 1;
    const totalPages = Number(pg.total_page) || 1;
    const out = { items, next: page < totalPages ? String(page + 1) : null };
    const total = Number(pg.total_items);
    if (Number.isInteger(total) && total >= 0) out.total = total;
    return out;
  }

  const listPage = (path, cursor, ctx) => call(path, { page: pageNo(cursor) }, ctx).then(pageOf);
  const latest = (cursor, ctx) => listPage('/films/phim-moi-cap-nhat', cursor, ctx);

  function categoryPath(categoryId) {
    const m = norm(categoryId).match(/^(list|genre|country):([a-z0-9-]+)$/);
    if (!m) return null;
    if (m[1] === 'list') return LIST_SLUGS.has(m[2]) ? '/films/danh-sach/' + m[2] : null;
    if (m[1] === 'genre') return GENRE_SLUGS.has(m[2]) ? '/films/the-loai/' + m[2] : null;
    return COUNTRY_SLUGS.has(m[2]) ? '/films/quoc-gia/' + m[2] : null;
  }

  async function loadDetail(id, ctx) {
    if (!SLUG_RE.test(id)) throw new hg.PluginError('INVALID_ARGUMENT', 'Invalid title ID');
    const data = await call('/film/' + id, undefined, ctx).catch(error => {
      throw error && error.code === 'NOT_FOUND' ? new hg.PluginError('NOT_FOUND', 'Title not found') : error;
    });
    if (data.status !== 'success' || !data.movie) throw new hg.PluginError('NOT_FOUND', 'Title not found');
    return data.movie;
  }

  return {
    home: {
      async getSections(params, ctx) {
        const [first, ...rows] = await settled([
          latest(1, ctx),
          ...LISTS.map(l => listPage('/films/danh-sach/' + l.slug, 1, ctx)),
        ]);
        const sections = [
          first && { id: 'latest', title: 'Latest updates', layout: 'banner', items: first.items, more: true },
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
      async getCategories() {
        // The two group parents have no upstream list of their own; selecting one shows the latest updates.
        return [
          ...LISTS.map(l => ({ id: 'list:' + l.slug, label: l.label })),
          { id: 'genres', label: 'Genres', children: GENRES.map(([slug, label]) => ({ id: 'genre:' + slug, label })) },
          { id: 'countries', label: 'Countries', children: COUNTRIES.map(([slug, label]) => ({ id: 'country:' + slug, label })) },
        ];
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
        return call('/films/search', { keyword, page: pageNo(params.cursor) }, ctx).then(pageOf);
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = norm(params.id);
        const movie = await loadDetail(id, ctx);
        const detail = toItem(movie);
        detail.id = id;
        const groups = categoryGroups(movie);
        const format = cleanLabel((groups['Định dạng'] || [])[0]).toLowerCase();
        if (FORMAT_TYPE[format]) detail.type = FORMAT_TYPE[format];
        const tags = [...(detail.tags || []), ...(groups['Thể loại'] || []), ...(groups['Quốc gia'] || [])];
        if (tags.length) detail.tags = tags.slice(0, 20);
        const playlists = toPlaylists(movie.episodes);
        if (!playlists.length) throw new hg.PluginError('CONTENT_LOCKED', 'No playable episode for this title yet');
        detail.playlists = playlists;
        const count = Math.max(...playlists.map(p => p.episodes.length));
        if (count > 1) detail.episodeCount = count;
        const people = [
          ...splitNames(movie.director).map(name => ({ name, role: 'Director' })),
          ...splitNames(movie.casts).slice(0, 12).map(name => ({ name, role: 'Actor' })),
        ];
        if (people.length) detail.people = people;
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const movie = await loadDetail(norm(params.mediaId), ctx);
        const servers = Array.isArray(movie.episodes) ? movie.episodes : [];
        const playlists = toPlaylists(servers);
        if (!playlists.length) throw new hg.PluginError('CONTENT_LOCKED', 'No playable episode for this title yet');
        const playlist = playlists.find(p => p.id === params.playlistId) || playlists[0];
        const server = servers[Number(playlist.id.slice(1))];
        const { episode, upstream } = findEpisode(server, playlist, params.episodeId);
        if (!upstream) throw new hg.PluginError('UPSTREAM_CHANGED', 'Episode URL is no longer valid');
        const m3u8 = httpsUrl(upstream.m3u8);
        if (m3u8) return { streams: [{ url: m3u8, kind: 'media', format: 'hls', label: playlist.label + ' · ' + episode.label }] };
        // The embed player only works framed by the NguonC site (a direct request without that referrer gets a Cloudflare
        // 403), and its playlist comes from a guarded bootstrap call the plugin does not reproduce. The title page on the
        // site is what a browser can open, so the user picks the episode there.
        return {
          streams: [{ url: SITE + '/phim/' + norm(params.mediaId), kind: 'external', label: playlist.label + ' · ' + episode.label + ' · Open on NguonC' }],
        };
      },
    },
  };
};
