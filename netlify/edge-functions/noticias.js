// Noticias de una película o serie: busca en Google News (RSS) del lado del servidor, porque el
// navegador no puede leer ese feed directo (CORS). Devuelve solo título, medio, fecha y enlace.
// Uso: /noticias?q=<búsqueda>&hl=es-419&gl=AR. No guarda nada; la respuesta se cachea 30 minutos.

const HL_OK = /^[a-z]{2}(-[A-Z0-9]{2,3})?$/;
const GL_OK = /^[A-Z]{2}$/;

const decode = (str = '') => str
    .replace(/^<!\[CDATA\[|\]\]>$/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&')
    .trim();

const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
    return m ? { attrs: m[1] || '', text: decode(m[2]) } : null;
};

const json = (body, status = 200, cache = 'public, max-age=1800') => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache }
});

export default async (request) => {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
    const hl = HL_OK.test(url.searchParams.get('hl') || '') ? url.searchParams.get('hl') : 'es-419';
    const gl = GL_OK.test(url.searchParams.get('gl') || '') ? url.searchParams.get('gl') : 'AR';
    if (!q) return json({ items: [] }, 400, 'no-store');

    const feed = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
    try {
        const res = await fetch(feed, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PostCreditsNews/1.0)' } });
        if (!res.ok) return json({ items: [] }, 502, 'no-store');
        const xml = await res.text();
        const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map(([, block]) => {
            const source = tag(block, 'source');
            const sourceUrl = source?.attrs.match(/url="([^"]+)"/)?.[1] || '';
            let title = tag(block, 'title')?.text || '';
            if (source?.text && title.endsWith(` - ${source.text}`)) title = title.slice(0, -(source.text.length + 3));
            return {
                title,
                link: tag(block, 'link')?.text || '',
                date: tag(block, 'pubDate')?.text || '',
                source: source?.text || '',
                sourceUrl
            };
        }).filter(i => i.title && /^https?:\/\//.test(i.link));
        return json({ items });
    } catch {
        return json({ items: [] }, 502, 'no-store');
    }
};
