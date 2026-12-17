// Idioma y país de los datos de TMDB.
// Se decide antes que todo (script clásico en el <head>) para que Main.js ya lo tenga:
//   1. Elección manual en Ajustes (localStorage 'pc-lang').
//   2. "Automático": el país del visitante. Primero el que dio Netlify en una visita anterior
//      (/geo, guardado en 'pc-geo'); si no hay, se deduce de la zona horaria; si tampoco,
//      del idioma del navegador.
// Expone window.PC_LANG (ej. 'es-MX'), window.PC_LANG_SHORT ('es'), window.PC_REGION ('AR'),
// window.PC_LANG_MODE ('auto' o el código elegido) y window.PC_LANGUAGES (opciones de Ajustes).
(function () {
    var STORE_KEY = 'pc-lang';
    var GEO_KEY = 'pc-geo';

    // Opciones del selector de Ajustes. TMDB tiene traducciones completas en estas variantes.
    var LANGUAGES = [
        { code: 'es-MX', label: 'Español (Latinoamérica)' },
        { code: 'es-ES', label: 'Español (España)' },
        { code: 'en-US', label: 'English' },
        { code: 'pt-BR', label: 'Português (Brasil)' },
        { code: 'pt-PT', label: 'Português (Portugal)' },
        { code: 'fr-FR', label: 'Français' },
        { code: 'it-IT', label: 'Italiano' },
        { code: 'de-DE', label: 'Deutsch' }
    ];

    // Zona horaria -> país (solo las que no se pueden deducir por prefijo)
    var TZ_COUNTRY = {
        'America/Mexico_City': 'MX', 'America/Monterrey': 'MX', 'America/Merida': 'MX', 'America/Cancun': 'MX',
        'America/Chihuahua': 'MX', 'America/Hermosillo': 'MX', 'America/Mazatlan': 'MX', 'America/Tijuana': 'MX',
        'America/Matamoros': 'MX', 'America/Bahia_Banderas': 'MX', 'America/Ciudad_Juarez': 'MX', 'America/Ojinaga': 'MX',
        'America/Bogota': 'CO', 'America/Lima': 'PE', 'America/Santiago': 'CL', 'America/Punta_Arenas': 'CL',
        'America/Caracas': 'VE', 'America/Montevideo': 'UY', 'America/Asuncion': 'PY', 'America/La_Paz': 'BO',
        'America/Guayaquil': 'EC', 'America/Costa_Rica': 'CR', 'America/Panama': 'PA', 'America/Guatemala': 'GT',
        'America/El_Salvador': 'SV', 'America/Tegucigalpa': 'HN', 'America/Managua': 'NI',
        'America/Santo_Domingo': 'DO', 'America/Havana': 'CU', 'America/Puerto_Rico': 'PR',
        'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Africa/Ceuta': 'ES',
        'America/Sao_Paulo': 'BR', 'America/Bahia': 'BR', 'America/Fortaleza': 'BR', 'America/Recife': 'BR',
        'America/Belem': 'BR', 'America/Manaus': 'BR', 'America/Cuiaba': 'BR', 'America/Campo_Grande': 'BR',
        'America/Porto_Velho': 'BR', 'America/Rio_Branco': 'BR', 'America/Maceio': 'BR', 'America/Araguaina': 'BR',
        'America/Noronha': 'BR', 'America/Boa_Vista': 'BR', 'America/Santarem': 'BR',
        'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT',
        'Europe/Paris': 'FR', 'Europe/Brussels': 'BE', 'Europe/Luxembourg': 'LU', 'Europe/Monaco': 'MC',
        'Europe/Zurich': 'CH', 'Europe/Rome': 'IT', 'Europe/Berlin': 'DE', 'Europe/Vienna': 'AT',
        'Europe/London': 'GB', 'Europe/Dublin': 'IE',
        'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US',
        'America/Phoenix': 'US', 'America/Anchorage': 'US', 'Pacific/Honolulu': 'US', 'America/Detroit': 'US',
        'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Montreal': 'CA',
        'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU'
    };

    var SPANISH_LATAM = ['AR', 'MX', 'CO', 'PE', 'CL', 'VE', 'UY', 'PY', 'BO', 'EC', 'CR', 'PA', 'GT', 'SV', 'HN', 'NI', 'DO', 'CU', 'PR'];
    var FRENCH = ['FR', 'BE', 'LU', 'MC'];
    var GERMAN = ['DE', 'AT', 'CH', 'LI'];

    function read(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function write(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* modo privado */ }
    }

    function isCountry(code) {
        return typeof code === 'string' && /^[A-Z]{2}$/.test(code);
    }

    function countryFromTimeZone() {
        var tz = '';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { }
        if (TZ_COUNTRY[tz]) return TZ_COUNTRY[tz];
        // Argentina también aparece con nombres antiguos (America/Buenos_Aires, America/Cordoba...)
        if (tz.indexOf('America/Argentina/') === 0 || /^America\/(Buenos_Aires|Cordoba|Rosario|Catamarca|Jujuy|Mendoza)$/.test(tz)) return 'AR';
        if (/^(Mexico|Brazil|Chile|Canada|US)\//.test(tz)) return { Mexico: 'MX', Brazil: 'BR', Chile: 'CL', Canada: 'CA', US: 'US' }[tz.split('/')[0]];
        if (tz.indexOf('America/Indiana/') === 0 || tz.indexOf('America/Kentucky/') === 0 || tz.indexOf('America/North_Dakota/') === 0) return 'US';
        return null;
    }

    function countryFromBrowser() {
        var parts = (navigator.language || '').split('-');
        var cc = (parts[1] || '').toUpperCase();
        return isCountry(cc) ? cc : null;
    }

    // País -> idioma de TMDB. Hispanoamérica usa es-MX, que es la traducción latina completa en TMDB.
    function languageForCountry(cc) {
        if (cc === 'ES') return 'es-ES';
        if (SPANISH_LATAM.indexOf(cc) !== -1) return 'es-MX';
        if (cc === 'BR') return 'pt-BR';
        if (cc === 'PT') return 'pt-PT';
        if (FRENCH.indexOf(cc) !== -1) return 'fr-FR';
        if (cc === 'IT') return 'it-IT';
        if (GERMAN.indexOf(cc) !== -1) return 'de-DE';
        if (cc) return 'en-US';
        return null;
    }

    // Sin país reconocible: el idioma del navegador, llevado a una de las opciones soportadas
    function languageFromBrowser() {
        var short = (navigator.language || '').split('-')[0].toLowerCase();
        var match = { es: 'es-MX', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR', it: 'it-IT', de: 'de-DE' }[short];
        return match || 'es-MX';
    }

    function isSupported(code) {
        for (var i = 0; i < LANGUAGES.length; i++) if (LANGUAGES[i].code === code) return true;
        return false;
    }

    var mode = read(STORE_KEY);
    if (!isSupported(mode)) mode = 'auto';

    var storedGeo = read(GEO_KEY);
    var country = isCountry(storedGeo) ? storedGeo : (countryFromTimeZone() || countryFromBrowser());
    var lang = mode !== 'auto' ? mode : (languageForCountry(country) || languageFromBrowser());
    // Con un idioma elegido a mano, la región (cartelera, dónde ver) sigue siendo la del visitante;
    // sin país conocido se usa la del idioma.
    var region = country || lang.split('-')[1] || 'US';

    window.PC_LANGUAGES = LANGUAGES;
    window.PC_LANG_MODE = mode;
    window.PC_LANG = lang;
    window.PC_LANG_SHORT = lang.split('-')[0];
    window.PC_REGION = region;
    window.PC_AUTO_LANG = languageForCountry(country) || languageFromBrowser();
    window.PC_COUNTRY = country;
    document.documentElement.lang = window.PC_LANG_SHORT;

    window.setPCLanguage = function (code) {
        write(STORE_KEY, isSupported(code) ? code : 'auto');
        location.reload();
    };

    // Selector "Idioma de los datos" en Ajustes
    function labelFor(code) {
        for (var i = 0; i < LANGUAGES.length; i++) if (LANGUAGES[i].code === code) return LANGUAGES[i].label;
        return code;
    }

    function countryName(cc) {
        try { return new Intl.DisplayNames(['es'], { type: 'region' }).of(cc); } catch (e) { return cc; }
    }

    function bindSelect() {
        var select = document.getElementById('pc-lang-select');
        if (!select) return;
        var auto = document.createElement('option');
        auto.value = 'auto';
        auto.textContent = 'Automático · ' + labelFor(window.PC_AUTO_LANG);
        select.appendChild(auto);
        for (var i = 0; i < LANGUAGES.length; i++) {
            var opt = document.createElement('option');
            opt.value = LANGUAGES[i].code;
            opt.textContent = LANGUAGES[i].label;
            select.appendChild(opt);
        }
        select.value = mode;
        var hint = document.getElementById('pc-lang-hint');
        if (hint) {
            hint.textContent = (mode === 'auto'
                ? 'Según tu ubicación' + (country ? ' (' + countryName(country) + ')' : '') + '. '
                : '') + 'Cambia títulos, sinopsis y géneros. Al elegir, la página se recarga.';
        }
        select.addEventListener('change', function () { window.setPCLanguage(select.value); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSelect);
    else bindSelect();

    // País real según Netlify (función /geo). Se guarda para la próxima visita; si en modo automático
    // cambia el idioma respecto de lo que se dedujo ahora, se recarga una sola vez.
    if (location.protocol === 'https:' || location.hostname !== 'localhost') {
        fetch('/geo', { cache: 'no-store' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
                var cc = data && typeof data.country === 'string' ? data.country.toUpperCase() : null;
                if (!isCountry(cc) || cc === storedGeo) return;
                write(GEO_KEY, cc);
                if (mode === 'auto' && languageForCountry(cc) !== lang && !sessionStorage.getItem('pc-geo-reloaded')) {
                    try { sessionStorage.setItem('pc-geo-reloaded', '1'); } catch (e) { }
                    location.reload();
                }
            })
            .catch(function () { /* sin función de Netlify (servidor local): queda lo deducido */ });
    }
})();
