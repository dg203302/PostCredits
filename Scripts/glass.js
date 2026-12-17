// =========================================
//  PostCredits – Modo Glass (WebGlassFX)
//  Vidrio líquido / esmerilado sobre el carrusel de fondos.
//  Se activa o desactiva en Ajustes del fondo → "Glass effect" (por defecto: activado).
//  La librería se carga solo cuando el modo está activo.
// =========================================

const LIB_URL = new URL('../vendor/webglassfx/webglassfx.module.js', import.meta.url).href;
const STORE_KEY = 'pc-glass';

// Qué elementos se vuelven vidrio y con qué efectos.
// Los que se muestran/ocultan con transform (hojas, chat, lector, "volver arriba")
// van sin animaciones de puntero: WebGlassFX también usa transform y lo pisaría.
const TARGETS = [
    { sel: '.app-header-card',      opts: { liquid: { refraction: 0.4, aberration: 0.15, bezel: 22 }, animate: { highlight: true } } },
    { sel: '.tab-footer-group',     opts: { liquid: { refraction: 0.7, aberration: 0.3 }, animate: { highlight: true, press: 0.04 } } },
    { sel: '.backdrop-controls',    opts: { liquid: { refraction: 0.6, aberration: 0.25 }, animate: { highlight: true } } },
    { sel: '.pch-tools-toggle',     opts: { liquid: { refraction: 0.6, aberration: 0.25 }, animate: { highlight: true, press: 0.05, ripple: true } } },
    { sel: '.explore-more-btn',     opts: { liquid: { refraction: 0.5, aberration: 0.2 }, animate: { highlight: true, press: 0.06 } } },
    { sel: '.app-topbar-settings-btn', opts: { liquid: { refraction: 0.65, aberration: 0.25 }, animate: { highlight: true, press: 0.08, ripple: true } } },
    { sel: '.app-topbar-back-btn',  opts: { liquid: { refraction: 0.6 }, animate: { highlight: true, press: 0.08 } } },
    { sel: '.fullscreen-exit-btn',  opts: { animate: { highlight: true, press: 0.06 } } },
    { sel: '#back-to-top-btn',      opts: { liquid: { refraction: 0.6 } } },
    // Ver fondo: la barra es vidrio líquido; sus botones, solo animaciones
    { sel: '#pcf',                  opts: { liquid: { refraction: 0.45, aberration: 0.18, bezel: 26 } } },
    { sel: '#pcf .pcf-btn, #pcf .pch-cta, #pcf .pcs-pill', opts: { animate: { highlight: true, press: 0.06 } } },
    { sel: '.app-sheet',            opts: { preset: 'dark' } },
    { sel: '#chat-window',          opts: { preset: 'dark' } },
    { sel: '.news-reader__panel',   opts: { preset: 'dark' } },
    { sel: '.trivia-modal-content', opts: { preset: 'dark' } },
    { sel: '.actor-drawer',         opts: { preset: 'dark' } },
    { sel: '.pcc-modal__panel',     opts: { preset: 'dark' } },

    // Página de detalle (película / serie / persona)
    { sel: '.pcd-bar',              opts: { liquid: { refraction: 0.55, aberration: 0.2 } } },
    { sel: '.pcd-cta',              opts: { liquid: { refraction: 0.6, aberration: 0.25 }, animate: { highlight: true, press: 0.06, ripple: true } } },
    { sel: '.pcd-play',             opts: { liquid: { refraction: 0.6 }, animate: { highlight: true, press: 0.08 } } },
    { sel: '.pcd-tabs',             opts: { liquid: { refraction: 0.45, aberration: 0.15 } } },
    { sel: '.pcd-actions .pcd-icon-btn, .pcd-actions .pcd-pill-btn, .pcd-chip--link',
                                    opts: { animate: { highlight: true, press: 0.06 } } },

    // Inicio, Películas y Series, Tráileres (los botones dentro de paneles de vidrio llevan
    // solo animaciones: un vidrio líquido dentro de otro vidrio no ve el fondo)
    { sel: '.pch .pch-cta',         opts: { liquid: { refraction: 0.6, aberration: 0.25 }, animate: { highlight: true, press: 0.06, ripple: true } } },
    { sel: '.pch-btn, .pch-arrow',  opts: { liquid: { refraction: 0.55, aberration: 0.2 }, animate: { highlight: true, press: 0.08 } } },
    { sel: '.pch-shortcut',         opts: { liquid: { refraction: 0.4, aberration: 0.15 }, animate: { highlight: true, press: 0.04 } } },
    { sel: '.pcs-seg',              opts: { liquid: { refraction: 0.5, aberration: 0.2 } } },
    { sel: '.pcs-round',            opts: { liquid: { refraction: 0.55 }, animate: { highlight: true, press: 0.08 } } },
    { sel: '.pct-filters button',   opts: { liquid: { refraction: 0.45, aberration: 0.15 }, animate: { highlight: true, press: 0.06 } } },
    { sel: '.pct-play',             opts: { liquid: { refraction: 0.6 }, animate: { highlight: true, press: 0.08 } } },
    { sel: '.pcs-feat__actions .pch-cta, .pcs-feat__actions .pcs-pill, .pct-player__actions .pch-cta, .pct-player__actions .pcs-pill',
                                    opts: { animate: { highlight: true, press: 0.06 } } },

    // Listas: vidrio esmerilado (sin refracción, que es cara repetida muchas veces)
    { sel: '.pct-card',             opts: { animate: { highlight: true } } },
    { sel: '.news-card-home',       opts: { animate: { highlight: true } } },
    { sel: '.trailer-card',         opts: { animate: { highlight: true } } },
    // Búsqueda (Styles/search.css)
    { sel: '.pcq-filter',           opts: { liquid: { refraction: 0.45, aberration: 0.15 }, animate: { highlight: true, press: 0.06 } } },
    { sel: '.pcq-best__actions .pch-cta, .pcq-best__actions .pcs-pill, .pcq-more', opts: { animate: { highlight: true, press: 0.06 } } },
    { sel: '.links-grid .external-link', opts: { animate: { highlight: true, press: 0.06 } } },
    { sel: '.pcl-card',             opts: { animate: { highlight: true, press: 0.04 } } },
    { sel: '.pcd-news__item',       opts: { animate: { highlight: true, press: 0.03 } } },
];

// Menús nativos que pasan a ser menús de vidrio (el <select> real sigue siendo la fuente de verdad)
const SELECTS = [
    { sel: '#pcs-genre',             opts: { popup: { preset: 'dark', animate: { highlight: true } } } },
    { sel: '#pc-lang-select',        opts: { popup: { preset: 'dark', animate: { highlight: true } } } },
];

let lib = null;
let libPromise = null;
let active = false;
let observer = null;
let scanQueued = false;
const instances = new Map(); // elemento → instancia de glass() / glassSelect()

// Main.js anima algunos paneles con los resortes de la librería (enter/exit)
window.pcGlassOf = (el) => instances.get(el) || null;

export function readGlassSetting() {
    try { return localStorage.getItem(STORE_KEY) !== 'off'; }
    catch { return true; }
}

function loadLib() {
    libPromise ??= import(LIB_URL).then(m => (lib = m));
    return libPromise;
}

function apply(el, make) {
    if (instances.has(el)) return;
    try { instances.set(el, make()); }
    catch (err) { console.warn('[PostCredits glass]', err); }
}

// Aplica el vidrio a lo que hay en pantalla, también a lo que Main.js crea después
// (por ejemplo, la barra de controles del fondo cuando se reconstruye Inicio).
function scan() {
    scanQueued = false;
    if (!active || !lib) return;

    for (const [el, inst] of instances) {
        if (!el.isConnected) { inst.destroy(); instances.delete(el); }
    }
    for (const { sel, opts } of TARGETS) {
        document.querySelectorAll(sel).forEach(el => apply(el, () => lib.glass(el, opts)));
    }
    for (const { sel, opts } of SELECTS) {
        document.querySelectorAll(sel).forEach(el => apply(el, () => lib.glassSelect(el, opts)));
    }
}

function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(scan);
}

async function enable() {
    if (active) return;
    active = true;
    document.documentElement.dataset.glass = 'on';
    await loadLib();
    if (!active) return; // se apagó mientras cargaba
    scan();
    observer = new MutationObserver(queueScan);
    observer.observe(document.body, { childList: true, subtree: true });
}

function disable() {
    if (!active) return;
    active = false;
    document.documentElement.dataset.glass = 'off';
    observer?.disconnect();
    observer = null;
    for (const inst of instances.values()) inst.destroy();
    instances.clear();
}

export function setGlass(on) {
    try { localStorage.setItem(STORE_KEY, on ? 'on' : 'off'); } catch { /* modo privado */ }
    return on ? enable() : disable();
}

// Interruptor en Ajustes del fondo
function bindToggle() {
    const radios = document.querySelectorAll('input[name="glass-effect"]');
    const on = readGlassSetting();
    radios.forEach(r => {
        r.checked = (r.value === 'on') === on;
        r.addEventListener('change', e => { if (e.target.checked) setGlass(e.target.value === 'on'); });
    });
}

bindToggle();
if (readGlassSetting()) enable().catch(err => {
    console.warn('[PostCredits glass] no se pudo cargar WebGlassFX', err);
    document.documentElement.dataset.glass = 'off';
});
