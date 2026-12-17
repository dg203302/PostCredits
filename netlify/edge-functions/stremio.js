// =========================================
//  PostCredits como addon de Stremio
//  Protocolo: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md
//
//  /stremio/manifest.json                      → idioma por defecto (es-MX, cartelera de AR)
//  /stremio/<idioma>.<país>/manifest.json      → ej. /stremio/es-ES.ES/manifest.json
//  .../catalog/<tipo>/<catálogo>[/<extra>].json → grillas de pósters (con género y paginado)
//  .../stream/<tipo>/<tt…>.json                → el tráiler de YouTube del título
//
//  PostCredits solo dice QUÉ títulos mostrar (por su ID de IMDb, el que usa Stremio): la ficha la
//  arma Stremio (Cinemeta) y las fuentes para verlos salen de los addons que cada uno tenga.
//  No guarda nada; las respuestas se cachean en la CDN de Netlify.
// =========================================

// La misma clave pública que usa la app en el navegador; en Netlify se puede reemplazar con
// la variable de entorno TMDB_API_KEY.
const PUBLIC_TMDB_KEY = 'ece12ff481fd8f23e34255eadfae14f0';
const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';

const LANGS = ['es-MX', 'es-ES', 'en-US', 'pt-BR', 'pt-PT', 'fr-FR', 'it-IT', 'de-DE'];
const DEFAULT_CFG = { lang: 'es-MX', region: 'AR' };

// Géneros de series que no son ficción (noticias, reality, telenovela, talk show)
const TV_EXCLUDED = [10763, 10764, 10766, 10767];

const TEXTS = {
    es: {
        desc: 'Cartelera, tendencias, series de la semana y las mejor valoradas, elegidas por PostCredits. Incluye los tráileres en tu idioma.',
        cines: 'En cines', tendencias: 'Tendencias de la semana', series: 'Series de la semana', top: 'Mejor valoradas',
        trailer: 'Tráiler', teaser: 'Avance'
    },
    en: {
        desc: 'Now playing, this week\'s trends, series of the week and the top rated, picked by PostCredits. Includes trailers in your language.',
        cines: 'In theaters', tendencias: 'Trending this week', series: 'Series of the week', top: 'Top rated',
        trailer: 'Trailer', teaser: 'Teaser'
    },
    pt: {
        desc: 'Nos cinemas, tendências, séries da semana e as mais bem avaliadas, escolhidas pelo PostCredits. Inclui trailers no seu idioma.',
        cines: 'Nos cinemas', tendencias: 'Tendências da semana', series: 'Séries da semana', top: 'Mais bem avaliados',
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

// ---------- utilidades ----------
const apiKey = () => {
    try { return globalThis.Netlify?.env?.get('TMDB_API_KEY') || PUBLIC_TMDB_KEY; }
    catch { return PUBLIC_TMDB_KEY; }
};

const memo = new Map(); // caché en memoria del aislamiento (se pierde al reciclarse, no importa)
const MEMO_MAX = 4000;

async function tmdb(path, params = {}) {
    const qs = new URLSearchParams({ api_key: apiKey(), ...params });
    const url = `${TMDB}/${path}?${qs}`;
    if (memo.has(url)) return memo.get(url);
    const p = fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (memo.size > MEMO_MAX) memo.clear();
    memo.set(url, p);
    const data = await p;
    if (!data) memo.delete(url);
    return data;
}

const json = (body, maxAge = 21600) => new Response(JSON.stringify(body), {
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        // El navegador/Stremio guarda poco; la CDN de Netlify, varias horas
        'Cache-Control': `public, max-age=600, s-maxage=${maxAge}, stale-while-revalidate=86400`
    }
});

const notFound = () => new Response(JSON.stringify({ err: 'not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
});

function parseCfg(seg) {
    const m = /^([a-z]{2}-[A-Z]{2})\.([A-Z]{2})$/.exec(seg || '');
    if (!m || !LANGS.includes(m[1])) return null;
    return { lang: m[1], region: m[2] };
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

// ---------- manifest ----------
async function manifest(cfg, origin) {
    const t = textsFor(cfg.lang);
    const [movieGenres, tvGenres] = await Promise.all([genreList('movie', cfg.lang), genreList('tv', cfg.lang)]);
    const extraFor = (type) => [
        { name: 'genre', isRequired: false, options: (type === 'series' ? tvGenres : movieGenres).map(g => g.name) },
        { name: 'skip', isRequired: false }
    ];
    return {
        id: 'app.netlify.postcredits',
        version: '1.0.0',
        name: 'PostCredits',
        description: t.desc,
        logo: `${origin}/Icons/manifest-icon-512.maskable.png`,
        background: `${origin}/Icons/manifest-icon-512.maskable.png`,
        types: ['movie', 'series'],
        idPrefixes: ['tt'],
        resources: [
            'catalog',
            { name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] }
        ],
        catalogs: CATALOGS.map(c => ({ type: c.type, id: c.id, name: t[c.key], extra: extraFor(c.type) })),
        behaviorHints: { configurable: false }
    };
}

// ---------- catálogos ----------
const isoDaysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// Qué pedirle a TMDB para cada catálogo (con género, todo sale de /discover)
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

async function catalog(cfg, type, id, extra) {
    const def = CATALOGS.find(c => c.id === id && c.type === type);
    if (!def) return null;
    const kind = type === 'series' ? 'tv' : 'movie';

    let genreId = null;
    if (extra.genre) {
        const g = (await genreList(kind, cfg.lang)).find(x => x.name === extra.genre);
        if (!g) return { metas: [] };
        genreId = g.id;
    }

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
    results = results.filter(r => r.poster_path);

    const genresById = new Map((await genreList(kind, cfg.lang)).map(g => [g.id, g.name]));
    const metas = (await Promise.all(results.map(async (r) => {
        const imdb = await imdbIdFor(kind, r.id);
        if (!imdb) return null;
        const date = r.release_date || r.first_air_date || '';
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
            genres: (r.genre_ids || []).map(g => genresById.get(g)).filter(Boolean)
        };
    }))).filter(Boolean);

    return { metas };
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
    const langName = { of: (code) => { const n = names.of(code) || code; return n.charAt(0).toLocaleUpperCase(cfg.lang) + n.slice(1); } };
    const out = [
        ...pick(local, langName.of(short) || short),
        ...pick(english, langName.of('en') || 'English')
    ];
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

    try {
        if (parts.length === 1 && parts[0] === 'manifest.json') {
            return json(await manifest(cfg, url.origin), 86400);
        }
        const [resource, type, id, extraSeg] = parts;
        const strip = (s) => (s || '').replace(/\.json$/, '');
        if (resource === 'catalog' && type && id) {
            const out = await catalog(cfg, type, strip(id), parseExtra(strip(extraSeg)));
            return out ? json(out, 21600) : notFound();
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
