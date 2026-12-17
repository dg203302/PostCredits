// =========================================
//  PostCredits como addon de Stremio
//  Protocolo: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md
//
//  /stremio/manifest.json                          → general (es-MX, cartelera de AR)
//  /stremio/<idioma>.<país>/manifest.json          → ej. /stremio/es-ES.ES/manifest.json
//  /stremio/<idioma>.<país>.<clave>/manifest.json  → personal: tu biblioteca (Favoritos y
//                                                    Por ver) y tus filtros, desde la cuenta
//  .../catalog/<tipo>/<catálogo>[/<extra>].json     → grillas de pósters (con género y paginado)
//  .../stream/<tipo>/<tt…>.json                    → el tráiler de YouTube del título
//
//  PostCredits solo dice QUÉ títulos mostrar (por su ID de IMDb, el que usa Stremio): la ficha la
//  arma Stremio (Cinemeta) y las fuentes para verlos salen de los addons que cada uno tenga.
//  Un addon no puede escribir en la biblioteca de Stremio: la biblioteca de PostCredits llega
//  como catálogos propios.
// =========================================

// Claves públicas (las mismas que usa la app en el navegador). En Netlify se pueden reemplazar
// con las variables de entorno TMDB_API_KEY, SUPABASE_URL y SUPABASE_ANON_KEY.
const PUBLIC_TMDB_KEY = 'ece12ff481fd8f23e34255eadfae14f0';
const PUBLIC_SUPABASE_URL = 'https://mypinjltofzmlscantol.supabase.co';
const PUBLIC_SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im15cGluamx0b2Z6bWxzY2FudG9sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjIxOTg5MzIsImV4cCI6MjA3Nzc3NDkzMn0.uCuim1q0Id86pBR0BIj2IwBcQyd4TznT5G6n727kVtw';

const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';

const LANGS = ['es-MX', 'es-ES', 'en-US', 'pt-BR', 'pt-PT', 'fr-FR', 'it-IT', 'de-DE'];
const DEFAULT_CFG = { lang: 'es-MX', region: 'AR', token: null };

// Géneros de series que no son ficción (noticias, reality, telenovela, talk show)
const TV_EXCLUDED = [10763, 10764, 10766, 10767];

const TEXTS = {
    es: {
        desc: 'Cartelera, tendencias, series de la semana y las mejor valoradas, elegidas por PostCredits. Incluye los tráileres en tu idioma.',
        descPersonal: 'Tu biblioteca de PostCredits (Favoritos y Por ver), tus filtros y la cartelera, con los tráileres en tu idioma.',
        cines: 'En cines', tendencias: 'Tendencias de la semana', series: 'Series de la semana', top: 'Mejor valoradas',
        favMovie: 'Mis favoritos · Películas', favSeries: 'Mis favoritos · Series',
        watchMovie: 'Por ver · Películas', watchSeries: 'Por ver · Series',
        trailer: 'Tráiler', teaser: 'Avance'
    },
    en: {
        desc: 'Now playing, this week\'s trends, series of the week and the top rated, picked by PostCredits. Includes trailers in your language.',
        descPersonal: 'Your PostCredits library (Favorites and Watchlist), your filters and what\'s in theaters, with trailers in your language.',
        cines: 'In theaters', tendencias: 'Trending this week', series: 'Series of the week', top: 'Top rated',
        favMovie: 'My favorites · Movies', favSeries: 'My favorites · Series',
        watchMovie: 'Watchlist · Movies', watchSeries: 'Watchlist · Series',
        trailer: 'Trailer', teaser: 'Teaser'
    },
    pt: {
        desc: 'Nos cinemas, tendências, séries da semana e as mais bem avaliadas, escolhidas pelo PostCredits. Inclui trailers no seu idioma.',
        descPersonal: 'Sua biblioteca do PostCredits (Favoritos e Para ver), seus filtros e os cinemas, com trailers no seu idioma.',
        cines: 'Nos cinemas', tendencias: 'Tendências da semana', series: 'Séries da semana', top: 'Mais bem avaliados',
        favMovie: 'Meus favoritos · Filmes', favSeries: 'Meus favoritos · Séries',
        watchMovie: 'Para ver · Filmes', watchSeries: 'Para ver · Séries',
        trailer: 'Trailer', teaser: 'Teaser'
    }
};
const textsFor = (lang) => TEXTS[lang.split('-')[0]] || TEXTS.en;

const CATALOGS = [
    { id: 'pc-cines', type: 'movie', key: 'cines' },
    { id: 'pc-tendencias', type: 'movie', key: 'tendencias' },
    { id: 'pc-series', type: 'series', key: 'series' },
    { id: 'pc-top', type: 'movie', key: 'top' }
];

// Biblioteca: [id del catálogo, tipo de Stremio, lista en la cuenta, clave del texto]
const LIBRARY = [
    ['pc-fav-movie', 'movie', 'favoritos', 'favMovie'],
    ['pc-fav-series', 'series', 'favoritos', 'favSeries'],
    ['pc-watch-movie', 'movie', 'por_ver', 'watchMovie'],
    ['pc-watch-series', 'series', 'por_ver', 'watchSeries']
];

const LIB_PAGE = 50;

// ---------- utilidades ----------
const env = (name, fallback) => {
    try { return globalThis.Netlify?.env?.get(name) || fallback; }
    catch { return fallback; }
};

const memo = new Map(); // caché en memoria del aislamiento (se pierde al reciclarse, no importa)
const MEMO_MAX = 4000;

async function tmdb(path, params = {}) {
    const qs = new URLSearchParams({ api_key: env('TMDB_API_KEY', PUBLIC_TMDB_KEY), ...params });
    const url = `${TMDB}/${path}?${qs}`;
    if (memo.has(url)) return memo.get(url);
    const p = fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (memo.size > MEMO_MAX) memo.clear();
    memo.set(url, p);
    const data = await p;
    if (!data) memo.delete(url);
    return data;
}

// Configuración personal (filtros e IDs de la biblioteca), por la clave. Se guarda 60 s.
const accountCache = new Map();
async function accountData(token) {
    const hit = accountCache.get(token);
    if (hit && Date.now() - hit.at < 60000) return hit.data;
    const res = await fetch(`${env('SUPABASE_URL', PUBLIC_SUPABASE_URL)}/rest/v1/rpc/addon_config`, {
        method: 'POST',
        headers: {
            apikey: env('SUPABASE_ANON_KEY', PUBLIC_SUPABASE_ANON),
            Authorization: `Bearer ${env('SUPABASE_ANON_KEY', PUBLIC_SUPABASE_ANON)}`,
            'Content-Type': 'application/json',
            'Content-Profile': 'PostCred',
            'Accept-Profile': 'PostCred'
        },
        body: JSON.stringify({ p_token: token })
    }).catch(() => null);
    const data = res && res.ok ? await res.json().catch(() => null) : null;
    if (accountCache.size > 500) accountCache.clear();
    accountCache.set(token, { at: Date.now(), data });
    return data;
}

const headers = (maxAge, personal) => ({
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    // Lo personal cambia cuando editás tus filtros o tu biblioteca: se guarda solo un minuto
    'Cache-Control': personal
        ? 'public, max-age=60, s-maxage=60'
        : `public, max-age=600, s-maxage=${maxAge}, stale-while-revalidate=86400`
});

const json = (body, maxAge = 21600, personal = false) =>
    new Response(JSON.stringify(body), { headers: headers(maxAge, personal) });

const notFound = () => new Response(JSON.stringify({ err: 'not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
});

function parseCfg(seg) {
    const m = /^([a-z]{2}-[A-Z]{2})\.([A-Z]{2})(?:\.([a-f0-9]{32}))?$/.exec(seg || '');
    if (!m || !LANGS.includes(m[1])) return null;
    return { lang: m[1], region: m[2], token: m[3] || null };
}

// "genre=Acción&skip=20" → { genre: 'Acción', skip: '20' }
function parseExtra(seg) {
    const out = {};
    if (!seg) return out;
    for (const part of seg.split('&')) {
        const i = part.indexOf('=');
        if (i > 0) out[decodeURIComponent(part.slice(0, i))] = decodeURIComponent(part.slice(i + 1));
    }
    return out;
}

async function genreList(kind, lang) {
    const data = await tmdb(`genre/${kind}/list`, { language: lang });
    return (data?.genres || []).filter(g => !(kind === 'tv' && TV_EXCLUDED.includes(g.id)));
}

// ---------- filtros guardados ----------
const int = (v, min, max) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const ids = (list) => (Array.isArray(list) ? list : []).map(v => int(v, 1, 1e7)).filter(Boolean).slice(0, 30);

// Lo que guarda el panel de Ajustes, validado (nada de la cuenta llega a TMDB sin revisar)
function cleanFilter(f) {
    if (!f || typeof f !== 'object' || !/^[a-z0-9]{4,16}$/.test(f.id || '')) return null;
    return {
        id: f.id,
        nombre: String(f.nombre || '').trim().slice(0, 40) || 'Mi filtro',
        tipo: f.tipo === 'series' ? 'series' : 'movie',
        generos: ids(f.generos),
        excluir: ids(f.excluir),
        desde: int(f.desde, 1874, 2100),
        hasta: int(f.hasta, 1874, 2100),
        nota: Math.min(10, Math.max(0, Number(f.nota) || 0)),
        votos: int(f.votos, 0, 100000) || 0,
        proveedores: ids(f.proveedores),
        idioma: /^[a-z]{2}$/.test(f.idioma || '') ? f.idioma : '',
        duracion: int(f.duracion, 30, 400),
        orden: ['populares', 'valoradas', 'recientes'].includes(f.orden) ? f.orden : 'populares'
    };
}

function filterParams(f, cfg, extraGenreId, page) {
    const tv = f.tipo === 'series';
    const dateKey = tv ? 'first_air_date' : 'primary_release_date';
    const today = new Date().toISOString().slice(0, 10);
    const p = { language: cfg.lang, page: String(page), include_adult: 'false' };

    const generos = [...f.generos];
    if (f.generos.length) p.with_genres = f.generos.join('|');            // cualquiera de
    if (extraGenreId) p.with_genres = generos.length ? `${p.with_genres},${extraGenreId}` : String(extraGenreId);
    const excluir = [...f.excluir, ...(tv ? TV_EXCLUDED : [])];
    if (excluir.length) p.without_genres = [...new Set(excluir)].join('|');

    if (f.desde) p[`${dateKey}.gte`] = `${f.desde}-01-01`;
    p[`${dateKey}.lte`] = f.hasta ? `${f.hasta}-12-31` : today;
    if (f.nota) p['vote_average.gte'] = String(f.nota);
    p['vote_count.gte'] = String(Math.max(f.votos, f.orden === 'valoradas' ? 200 : 0));
    if (f.proveedores.length) {
        p.with_watch_providers = f.proveedores.join('|');
        p.watch_region = cfg.region;
        p.with_watch_monetization_types = 'flatrate|free|ads';
    }
    if (f.idioma) p.with_original_language = f.idioma;
    if (f.duracion && !tv) p['with_runtime.lte'] = String(f.duracion);
    p.sort_by = f.orden === 'valoradas' ? 'vote_average.desc'
        : f.orden === 'recientes' ? `${dateKey}.desc` : 'popularity.desc';
    return [tv ? 'discover/tv' : 'discover/movie', p];
}

// ---------- manifest ----------
async function manifest(cfg, origin) {
    const t = textsFor(cfg.lang);
    const [movieGenres, tvGenres] = await Promise.all([genreList('movie', cfg.lang), genreList('tv', cfg.lang)]);
    const extraFor = (type) => [
        { name: 'genre', isRequired: false, options: (type === 'series' ? tvGenres : movieGenres).map(g => g.name) },
        { name: 'skip', isRequired: false }
    ];

    const catalogs = [];
    if (cfg.token) {
        const acc = await accountData(cfg.token);
        if (acc) {
            for (const [id, type, list, key] of LIBRARY) {
                const has = (acc[list] || []).some(x => (x.tipo === 'tv' ? 'series' : 'movie') === type);
                if (has) catalogs.push({ type, id, name: t[key], extra: extraFor(type) });
            }
            for (const f of (acc.filtros || []).map(cleanFilter).filter(Boolean)) {
                catalogs.push({ type: f.tipo, id: `pc-f-${f.id}`, name: f.nombre, extra: extraFor(f.tipo) });
            }
        }
    }
    catalogs.push(...CATALOGS.map(c => ({ type: c.type, id: c.id, name: t[c.key], extra: extraFor(c.type) })));

    return {
        id: 'app.netlify.postcredits',
        version: '1.1.0',
        name: 'PostCredits',
        description: cfg.token ? t.descPersonal : t.desc,
        logo: `${origin}/Icons/manifest-icon-512.maskable.png`,
        background: `${origin}/Icons/manifest-icon-512.maskable.png`,
        types: ['movie', 'series'],
        idPrefixes: ['tt'],
        resources: [
            'catalog',
            { name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] }
        ],
        catalogs,
        behaviorHints: { configurable: false }
    };
}

// ---------- catálogos ----------
const isoDaysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// Qué pedirle a TMDB para cada catálogo fijo (con género, todo sale de /discover)
function sourceFor(catalog, cfg, genreId, page) {
    const base = { language: cfg.lang, page: String(page) };
    if (catalog.id === 'pc-cines') {
        return genreId
            ? ['discover/movie', {
                ...base, region: cfg.region, with_genres: String(genreId), with_release_type: '2|3',
                'release_date.gte': isoDaysAgo(50), 'release_date.lte': isoDaysAgo(-3), sort_by: 'popularity.desc'
            }]
            : ['movie/now_playing', { ...base, region: cfg.region }];
    }
    if (catalog.id === 'pc-tendencias') {
        return genreId
            ? ['discover/movie', { ...base, with_genres: String(genreId), sort_by: 'popularity.desc', 'vote_count.gte': '50' }]
            : ['trending/movie/week', base];
    }
    if (catalog.id === 'pc-series') {
        return genreId
            ? ['discover/tv', { ...base, with_genres: String(genreId), without_genres: TV_EXCLUDED.join('|'), sort_by: 'popularity.desc', 'vote_count.gte': '50' }]
            : ['trending/tv/week', base];
    }
    // pc-top
    return ['discover/movie', {
        ...base, sort_by: 'vote_average.desc', 'vote_count.gte': '3000',
        ...(genreId ? { with_genres: String(genreId) } : {})
    }];
}

async function imdbIdFor(kind, id) {
    const data = await tmdb(`${kind}/${id}/external_ids`);
    return data?.imdb_id && /^tt\d+$/.test(data.imdb_id) ? data.imdb_id : null;
}

function toMeta(r, type, imdb, genresById) {
    const date = r.release_date || r.first_air_date || '';
    const genreIds = r.genre_ids || (r.genres || []).map(g => g.id);
    return {
        id: imdb,
        type,
        name: r.title || r.name,
        poster: `${IMG}/w342${r.poster_path}`,
        posterShape: 'poster',
        background: r.backdrop_path ? `${IMG}/w1280${r.backdrop_path}` : undefined,
        description: r.overview || undefined,
        releaseInfo: date ? date.slice(0, 4) : undefined,
        imdbRating: r.vote_average ? r.vote_average.toFixed(1) : undefined,
        genres: genreIds.map(g => genresById.get(g)).filter(Boolean)
    };
}

// Resultados de TMDB → metas de Stremio (solo los que tienen póster e ID de IMDb)
async function metasFrom(results, kind, type, cfg) {
    const genresById = new Map((await genreList(kind, cfg.lang)).map(g => [g.id, g.name]));
    return (await Promise.all(results.filter(r => r.poster_path).map(async (r) => {
        const imdb = await imdbIdFor(kind, r.id);
        return imdb ? toMeta(r, type, imdb, genresById) : null;
    }))).filter(Boolean);
}

async function genreIdFor(kind, cfg, name) {
    if (!name) return null;
    const g = (await genreList(kind, cfg.lang)).find(x => x.name === name);
    return g ? g.id : -1;
}

async function libraryCatalog(cfg, def, extra) {
    const [, type, list] = def;
    const kind = type === 'series' ? 'tv' : 'movie';
    const acc = await accountData(cfg.token);
    if (!acc) return { metas: [] };
    const genreId = await genreIdFor(kind, cfg, extra.genre);
    if (genreId === -1) return { metas: [] };

    const wanted = (acc[list] || []).filter(x => (x.tipo === 'tv' ? 'tv' : 'movie') === kind).slice(0, 500);
    // Ficha de cada título (trae géneros, póster y, para películas, el ID de IMDb)
    const details = await Promise.all(wanted.map(x => tmdb(`${kind}/${x.id}`, {
        language: cfg.lang, append_to_response: 'external_ids'
    })));
    const genresById = new Map((await genreList(kind, cfg.lang)).map(g => [g.id, g.name]));
    const all = details
        .filter(d => d && d.poster_path)
        .filter(d => !genreId || (d.genres || []).some(g => g.id === genreId))
        .map(d => {
            const imdb = d.imdb_id || d.external_ids?.imdb_id;
            return imdb && /^tt\d+$/.test(imdb) ? toMeta(d, type, imdb, genresById) : null;
        })
        .filter(Boolean);
    const skip = Math.max(0, parseInt(extra.skip || '0', 10) || 0);
    return { metas: all.slice(skip, skip + LIB_PAGE) };
}

async function filterCatalog(cfg, filterId, type, extra) {
    const acc = await accountData(cfg.token);
    const f = (acc?.filtros || []).map(cleanFilter).find(x => x && x.id === filterId);
    if (!f || f.tipo !== type) return { metas: [] };
    const kind = type === 'series' ? 'tv' : 'movie';
    const genreId = await genreIdFor(kind, cfg, extra.genre);
    if (genreId === -1) return { metas: [] };

    const skip = Math.max(0, parseInt(extra.skip || '0', 10) || 0);
    const page = Math.floor(skip / 20) + 1;
    if (page > 25) return { metas: [] };
    const [path, params] = filterParams(f, cfg, genreId, page);
    const data = await tmdb(path, params);
    return { metas: await metasFrom(data?.results || [], kind, type, cfg) };
}

async function catalog(cfg, type, id, extra) {
    if (cfg.token) {
        const lib = LIBRARY.find(([cid, ctype]) => cid === id && ctype === type);
        if (lib) return libraryCatalog(cfg, lib, extra);
        if (id.startsWith('pc-f-')) return filterCatalog(cfg, id.slice(5), type, extra);
    }

    const def = CATALOGS.find(c => c.id === id && c.type === type);
    if (!def) return null;
    const kind = type === 'series' ? 'tv' : 'movie';
    const genreId = await genreIdFor(kind, cfg, extra.genre);
    if (genreId === -1) return { metas: [] };

    // Stremio pagina con "skip" (cuántos ya mostró); TMDB, de a 20 por página
    const skip = Math.max(0, parseInt(extra.skip || '0', 10) || 0);
    const page = Math.floor(skip / 20) + 1;
    if (page > 20) return { metas: [] };

    const [path, params] = sourceFor(def, cfg, genreId, page);
    const data = await tmdb(path, params);
    let results = data?.results || [];
    if (def.id === 'pc-series') {
        results = results.filter(r => !(r.genre_ids || []).some(g => TV_EXCLUDED.includes(g)));
    }
    return { metas: await metasFrom(results, kind, type, cfg) };
}

// ---------- streams: el tráiler ----------
async function streams(cfg, type, rawId) {
    // Los episodios llegan como "tt123:1:2": para ellos no hay tráiler propio
    if (!/^tt\d+$/.test(rawId)) return { streams: [] };
    const kind = type === 'series' ? 'tv' : 'movie';
    const found = await tmdb(`find/${rawId}`, { external_source: 'imdb_id' });
    const hit = (kind === 'tv' ? found?.tv_results : found?.movie_results)?.[0];
    if (!hit) return { streams: [] };

    const short = cfg.lang.split('-')[0];
    const [local, english] = await Promise.all([
        tmdb(`${kind}/${hit.id}/videos`, { language: cfg.lang }),
        short === 'en' ? Promise.resolve(null) : tmdb(`${kind}/${hit.id}/videos`, { language: 'en-US' })
    ]);
    const t = textsFor(cfg.lang);
    const pick = (list, label) => (list?.results || [])
        .filter(v => v.site === 'YouTube' && /^(Trailer|Teaser)$/.test(v.type))
        .sort((a, b) => (b.official - a.official) || (a.type === 'Trailer' ? -1 : 1) || (Date.parse(b.published_at) - Date.parse(a.published_at)))
        .slice(0, 2)
        .map(v => ({
            ytId: v.key,
            name: 'PostCredits',
            title: `${v.type === 'Teaser' ? t.teaser : t.trailer} · ${label}\n${v.name}`
        }));

    const names = new Intl.DisplayNames([cfg.lang], { type: 'language' });
    const langName = (code) => { const n = names.of(code) || code; return n.charAt(0).toLocaleUpperCase(cfg.lang) + n.slice(1); };
    const out = [...pick(local, langName(short)), ...pick(english, langName('en'))];
    // Sin repetidos (a veces el mismo video figura en los dos idiomas)
    const seen = new Set();
    return { streams: out.filter(s => !seen.has(s.ytId) && seen.add(s.ytId)) };
}

// ---------- router ----------
export default async (request) => {
    if (request.method === 'OPTIONS') {
        return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    }
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/stremio\/?/, '').split('/').filter(Boolean);

    let cfg = DEFAULT_CFG;
    const parsed = parseCfg(parts[0]);
    if (parsed) { cfg = parsed; parts.shift(); }
    const personal = !!cfg.token;

    try {
        if (parts.length === 1 && parts[0] === 'manifest.json') {
            return json(await manifest(cfg, url.origin), 86400, personal);
        }
        const [resource, type, id, extraSeg] = parts;
        const strip = (s) => (s || '').replace(/\.json$/, '');
        if (resource === 'catalog' && type && id) {
            const out = await catalog(cfg, type, strip(id), parseExtra(strip(extraSeg)));
            return out ? json(out, 21600, personal) : notFound();
        }
        if (resource === 'stream' && type && id) {
            return json(await streams(cfg, type, decodeURIComponent(strip(id))), 86400);
        }
    } catch (err) {
        return new Response(JSON.stringify({ err: 'error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
    }
    return notFound();
};
