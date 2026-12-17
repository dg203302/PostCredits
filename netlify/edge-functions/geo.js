// Devuelve solo el código de país del visitante (ej. {"country":"AR"}), que Netlify ya conoce por la IP.
// Lo usa Scripts/locale.js para elegir el idioma de los datos en modo automático. No guarda nada.
export default async (request, context) => {
    const country = context.geo?.country?.code || null;
    return new Response(JSON.stringify({ country }), {
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, no-store'
        }
    });
};
