// Idioma y región de los datos: los decide Scripts/locale.js (Ajustes o ubicación del visitante)
var PC_LANG = window.PC_LANG || 'es-MX';
var PC_LANG_SHORT = window.PC_LANG_SHORT || PC_LANG.split('-')[0];
var PC_REGION = window.PC_REGION || PC_LANG.split('-')[1] || 'US';

// Copia del marcado inicial de las pestañas: restoreHome() lo reutiliza en lugar de mantener
// una segunda versión del mismo HTML.
const INITIAL_MAIN_HTML = document.getElementById('main-content')?.innerHTML || '';

const searchForm = document.querySelector('[data-search-form]');
const searchInput = document.querySelector('[data-search-input]');

const searchAPI = {
    onSearch: null,
    getQuery() {
        return searchInput ? searchInput.value.trim() : '';
    },
    setHandler(handler) {
        this.onSearch = typeof handler === 'function' ? handler : null;
    }
};

window.PostCreditsSearch = searchAPI;

// Inicio is now just the ambient backdrop + the "Now Showing" widget (both fixed/global) —
// homeScrollTarget/is-scrolled tracking is kept only because a couple of legacy rules still
// key off `body.is-scrolled`; it no longer drives a hero to compact since there isn't one.
let homeScrollTarget = null;

function updateHeaderState() {
    const y = homeScrollTarget ? homeScrollTarget.scrollTop : window.scrollY;
    document.body.classList.toggle('is-scrolled', y > 24);
}

function bindHomeScrollState() {
    if (homeScrollTarget) {
        homeScrollTarget.removeEventListener('scroll', updateHeaderState);
    }
    homeScrollTarget = document.querySelector('.tab-panel[data-tab="home"]');
    if (homeScrollTarget) {
        homeScrollTarget.addEventListener('scroll', updateHeaderState, { passive: true });
    }
    updateHeaderState();
}

window.addEventListener('resize', updateHeaderState);

if (searchForm) {
    searchForm.addEventListener('submit', (event) => {
        event.preventDefault();

        const query = searchAPI.getQuery();
        const searchEvent = new CustomEvent('postcredits:search', {
            detail: {
                query
            }
        });

        searchForm.dispatchEvent(searchEvent);

        if (typeof searchAPI.onSearch === 'function') {
            searchAPI.onSearch(query);
        }
    });
}

// --- Tabbed layout (Inicio / Películas & Series / Trailers / Noticias) ---
const tabFooterNav = document.getElementById('tab-footer-nav');
let tabIntersectionObserver = null;

function setActiveTab(name, { scroll = true } = {}) {
    const viewport = document.getElementById('tab-viewport');
    if (!viewport) return;

    if (document.body.dataset.activeTab !== name && typeof stopInlinePlayer === 'function') {
        stopInlinePlayer();
    }
    document.body.dataset.activeTab = name;

    if (tabFooterNav) {
        tabFooterNav.querySelectorAll('.tab-footer-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.tab === name);
        });
    }

    syncFooterToggleIcon();

    if (scroll) {
        const panel = viewport.querySelector(`.tab-panel[data-tab="${name}"]`);
        // Desenfoque mientras se desliza a la otra sección
        if (panel && Math.abs(viewport.scrollLeft - panel.offsetLeft) > 4 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            viewport.classList.remove('pc-tab-switching');
            void viewport.offsetWidth;
            viewport.classList.add('pc-tab-switching');
            clearTimeout(setActiveTab.blurTimer);
            setActiveTab.blurTimer = setTimeout(() => viewport.classList.remove('pc-tab-switching'), 620);
        }
        if (panel) {
            viewport.scrollTo({ left: panel.offsetLeft, behavior: 'smooth' });
        }
    }
}

// --- Barra inferior contenida en un botón ---
// Colapsada muestra solo el ícono de la sección activa; al tocarla se expande con todas las
// secciones. Se vuelve a colapsar al elegir una opción, al tocar fuera o con Escape.
const tabFooterToggle = document.getElementById('tab-footer-toggle');
const tabFooterToggleIcon = document.getElementById('tab-footer-toggle-icon');

function syncFooterToggleIcon() {
    if (!tabFooterNav || !tabFooterToggleIcon) return;
    const active = tabFooterNav.querySelector('.tab-footer-btn.active[data-tab]')
        || tabFooterNav.querySelector('.tab-footer-btn[data-tab="home"]');
    const svg = active && active.querySelector('svg');
    if (svg) tabFooterToggleIcon.replaceChildren(svg.cloneNode(true));
    if (tabFooterToggle && active) {
        tabFooterToggle.title = `${active.title} — abrir menú`;
    }
}

// CineBot se despega de la barra hacia la derecha: primero corre la animación de
// apertura con el chat adentro (es el último botón) y al terminar se muda a su propia
// píldora con un "despegue" en tres tiempos:
//   1. unidos: las dos píldoras se tocan (gap 0) con la unión casi recta, como una grieta
//   2. estirón: CineBot tira hacia la derecha y se estira, la barra lo acompaña un poco
//   3. despegue: se suelta, rebota (squash & stretch) y el hueco se asienta en 10px
// Al cerrar hace el camino inverso (se vuelven a pegar) y recién entonces colapsa.
const footerChatFab = document.getElementById('chat-fab');
const footerChatGroup = document.getElementById('tab-footer-chat-group');
const footerChatDivider = tabFooterNav ? tabFooterNav.querySelector('.tab-footer-divider') : null;
const footerMainGroup = tabFooterNav ? tabFooterNav.querySelector('.tab-footer-group:not(.tab-footer-group--chat)') : null;
const FOOTER_EXPAND_MS = 340;  // = transición de max-width de .tab-footer-items
const FOOTER_DETACH_MS = 860;
const FOOTER_REJOIN_MS = 260;
const FOOTER_RADIUS = 30;      // = radio de .tab-footer-group
const FOOTER_SEAM = 8;         // radio de la unión mientras están pegados
let footerSplitTimer = null;
let footerAnims = [];
let footerNavTarget = false; // último estado pedido (abierta / cerrada)

// Hueco entre píldoras tal como lo define el CSS (10px; 8px en móvil)
function footerGap() {
    return parseFloat(getComputedStyle(tabFooterNav).columnGap) || 10;
}

function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function canAnimateFooter() {
    return !prefersReducedMotion() && footerChatGroup && typeof footerChatGroup.animate === 'function';
}

function stopFooterAnims() {
    footerAnims.forEach((a) => a.cancel());
    footerAnims = [];
}

// Radios: la barra tiene la unión a la derecha; la píldora del chat, a la izquierda.
const seamRight = (r) => `${FOOTER_RADIUS}px ${r}px ${r}px ${FOOTER_RADIUS}px`;
const seamLeft = (r) => `${r}px ${FOOTER_RADIUS}px ${FOOTER_RADIUS}px ${r}px`;

function splitFooterChat() {
    if (!tabFooterNav || !footerChatFab || !footerChatGroup || tabFooterNav.classList.contains('is-split')) return;
    if (tabFooterNav.classList.contains('is-collapsed')) return;

    const from = footerChatFab.getBoundingClientRect();
    footerChatGroup.appendChild(footerChatFab);
    tabFooterNav.classList.add('is-split');
    if (!canAnimateFooter()) return;

    stopFooterAnims();
    // Medir con las píldoras pegadas para compensar el pequeño salto del cambio de DOM
    const FOOTER_GAP = footerGap();
    tabFooterNav.style.columnGap = '0px';
    const dx = from.left - footerChatFab.getBoundingClientRect().left;
    tabFooterNav.style.columnGap = '';

    const timing = { duration: FOOTER_DETACH_MS, fill: 'none' };
    const pull = 'cubic-bezier(0.55, 0, 0.75, 0.3)';   // tira despacio, acelerando
    const snap = 'cubic-bezier(0.2, 0.9, 0.3, 1)';     // se suelta de golpe
    const settle = 'cubic-bezier(0.45, 0, 0.55, 1)';

    footerAnims = [
        tabFooterNav.animate([
            { columnGap: '0px', easing: pull },
            { columnGap: '0px', offset: 0.32, easing: snap },
            { columnGap: `${FOOTER_GAP + 8}px`, offset: 0.58, easing: settle },
            { columnGap: `${FOOTER_GAP - 2}px`, offset: 0.8, easing: settle },
            { columnGap: `${FOOTER_GAP}px` }
        ], timing),
        footerChatGroup.animate([
            { transformOrigin: 'left center', transform: `translateX(${dx}px) scale(1, 1)`, borderRadius: seamLeft(FOOTER_SEAM), easing: pull },
            { transformOrigin: 'left center', transform: `translateX(${dx + 3}px) scale(1.09, 0.95)`, borderRadius: seamLeft(FOOTER_SEAM + 4), offset: 0.32, easing: snap },
            { transformOrigin: 'left center', transform: 'translateX(2px) scale(0.95, 1.05)', borderRadius: seamLeft(FOOTER_RADIUS), offset: 0.58, easing: settle },
            { transformOrigin: 'left center', transform: 'translateX(0) scale(1.02, 0.99)', borderRadius: seamLeft(FOOTER_RADIUS), offset: 0.8, easing: settle },
            { transformOrigin: 'left center', transform: 'translateX(0) scale(1, 1)', borderRadius: seamLeft(FOOTER_RADIUS) }
        ], timing),
        ...(footerMainGroup ? [footerMainGroup.animate([
            { transformOrigin: 'right center', transform: 'scale(1, 1)', borderRadius: seamRight(FOOTER_SEAM), easing: pull },
            { transformOrigin: 'right center', transform: 'scale(1.015, 0.98)', borderRadius: seamRight(FOOTER_SEAM + 4), offset: 0.32, easing: snap },
            { transformOrigin: 'right center', transform: 'scale(0.99, 1.02)', borderRadius: seamRight(FOOTER_RADIUS), offset: 0.58, easing: settle },
            { transformOrigin: 'right center', transform: 'scale(1, 1)', borderRadius: seamRight(FOOTER_RADIUS) }
        ], timing)] : [])
    ];
}

// Vuelve a pegar CineBot a la barra; done() corre cuando ya está adentro otra vez.
function mergeFooterChat(done) {
    clearTimeout(footerSplitTimer);
    if (!tabFooterNav || !footerChatFab || !tabFooterNav.classList.contains('is-split')) {
        done && done();
        return;
    }

    const finish = () => {
        stopFooterAnims();
        if (footerChatDivider) footerChatDivider.after(footerChatFab);
        tabFooterNav.classList.remove('is-split');
        done && done();
    };

    if (!canAnimateFooter()) {
        finish();
        return;
    }

    stopFooterAnims();
    const FOOTER_GAP = footerGap();
    const timing = { duration: FOOTER_REJOIN_MS, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' };
    footerAnims = [
        tabFooterNav.animate([{ columnGap: `${FOOTER_GAP}px` }, { columnGap: '0px' }], timing),
        footerChatGroup.animate([
            { borderRadius: seamLeft(FOOTER_RADIUS), transform: 'scale(1, 1)', transformOrigin: 'left center' },
            { borderRadius: seamLeft(FOOTER_SEAM), transform: 'scale(1.04, 0.97)', transformOrigin: 'left center' }
        ], timing),
        ...(footerMainGroup ? [footerMainGroup.animate([
            { borderRadius: seamRight(FOOTER_RADIUS) },
            { borderRadius: seamRight(FOOTER_SEAM) }
        ], timing)] : [])
    ];
    footerAnims[0].finished.then(finish, () => { /* cancelada: otra animación tomó el control */ });
}

function setFooterNavExpanded(expanded) {
    if (!tabFooterNav) return;
    footerNavTarget = expanded;
    const apply = () => {
        if (footerNavTarget !== expanded) return; // se volvió a abrir mientras se reunían
        tabFooterNav.classList.toggle('is-collapsed', !expanded);
        if (tabFooterToggle) tabFooterToggle.setAttribute('aria-expanded', String(expanded));
        if (!expanded) syncFooterToggleIcon();
    };

    if (!expanded) {
        // Primero se vuelven a pegar, después colapsa con la animación de siempre
        mergeFooterChat(apply);
        return;
    }

    stopFooterAnims(); // cancela una reunión en curso: CineBot sigue separado
    apply();
    clearTimeout(footerSplitTimer);
    footerSplitTimer = setTimeout(splitFooterChat, prefersReducedMotion() ? 0 : FOOTER_EXPAND_MS + 40);
}

if (tabFooterToggle) {
    tabFooterToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        setFooterNavExpanded(true);
    });
}

if (tabFooterNav) {
    // Al tocar cualquier opción (incluido CineBot) la barra vuelve a ser un botón.
    tabFooterNav.addEventListener('click', (e) => {
        if (e.target.closest('.tab-footer-btn') && !tabFooterNav.classList.contains('is-collapsed')) {
            setTimeout(() => setFooterNavExpanded(false), 180);
        }
    });
}

document.addEventListener('click', (e) => {
    if (tabFooterNav && !tabFooterNav.classList.contains('is-collapsed') && !tabFooterNav.contains(e.target)) {
        setFooterNavExpanded(false);
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tabFooterNav && !tabFooterNav.classList.contains('is-collapsed')) {
        setFooterNavExpanded(false);
    }
});

syncFooterToggleIcon();

function bindTabViewport(initialTab = 'home') {
    const viewport = document.getElementById('tab-viewport');
    if (!viewport) return;

    if (tabIntersectionObserver) {
        tabIntersectionObserver.disconnect();
    }

    tabIntersectionObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
                setActiveTab(entry.target.dataset.tab, { scroll: false });
            }
        });
    }, { root: viewport, threshold: [0.6] });

    viewport.querySelectorAll('.tab-panel').forEach((panel) => tabIntersectionObserver.observe(panel));

    const targetPanel = viewport.querySelector(`.tab-panel[data-tab="${initialTab}"]`);
    viewport.scrollTo({ left: targetPanel ? targetPanel.offsetLeft : 0, behavior: 'instant' });
    setActiveTab(initialTab, { scroll: false });
    bindHomeScrollState();
}

if (tabFooterNav) {
    tabFooterNav.addEventListener('click', (e) => {
        const btn = e.target.closest('.tab-footer-btn');
        if (!btn || !btn.dataset.tab) return; // ignore the chat button, handled separately

        // The footer nav also shows on detail pages (movie/person/search results); tapping a
        // section there first rebuilds the tabbed home layout, then jumps to the requested tab.
        if (!document.body.classList.contains('tabs-active')) {
            if (typeof window.restoreHome === 'function') window.restoreHome();
            if (btn.dataset.tab !== 'home') {
                setActiveTab(btn.dataset.tab, { scroll: true });
            }
            return;
        }

        setActiveTab(btn.dataset.tab, { scroll: true });
    });
}

function enterHomeMode() {
    document.body.classList.add('tabs-active');
    document.body.classList.remove('search-active');
    const main = document.getElementById('main-content');
    if (main) main.classList.remove('content-grid');
}

function enterDetailMode() {
    document.body.classList.remove('tabs-active');
    document.body.classList.remove('search-active');
    const main = document.getElementById('main-content');
    if (main) main.classList.add('content-grid');
}

// Search results keep the topbar (with its own back button) visible instead of the
// footer-nav + floating back button the other detail pages use.
let preSearchTab = 'home';
function enterSearchMode() {
    preSearchTab = document.body.dataset.activeTab || 'home';
    enterDetailMode();
    document.body.classList.add('search-active');
}

const appTopbarBackBtn = document.getElementById('app-topbar-back-btn');
if (appTopbarBackBtn) {
    appTopbarBackBtn.addEventListener('click', () => {
        document.body.classList.remove('search-active');
        restoreHome();
        if (preSearchTab !== 'home') {
            setActiveTab(preSearchTab, { scroll: false });
        }
    });
}

bindTabViewport();

// --- Búsqueda: sugerencias mientras escribís + página de resultados ---
// Mientras escribís solo se abre un panel con sugerencias; la página cambia recién con
// Enter, "Ver los N resultados" o al elegir una sugerencia.
var PCQ_ICON_SEARCH = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.5" y2="16.5"></line></svg>';
var PCQ_ICON_CLOCK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>';
var PCQ_ICON_TREND = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 17 9 11 13 15 21 7"></polyline><polyline points="15 7 21 7 21 13"></polyline></svg>';
var PCQ_ICON_X = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg>';
var PCQ_ICON_CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"></polyline></svg>';
var PCQ_ICON_PLAY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"></path></svg>';

var pcqDrop = document.getElementById('search-history-container');
var pcq = {
    history: (function () { try { return JSON.parse(localStorage.getItem('searchHistory') || '[]'); } catch (e) { return []; } })(),
    trending: null,
    timer: null,
    req: 0,
    query: '',
    data: null,        // { query, media, people, total }
    active: -1
};
var pcqRes = { query: '', kind: 'all', sort: 'relevance', counts: null, items: [], people: [], best: null, page: 0, pages: 1, loading: false, req: 0 };

var PCQ_DEPT = { Acting: 'Actuación', Directing: 'Dirección', Writing: 'Guion', Production: 'Producción', Sound: 'Música', Camera: 'Fotografía', Editing: 'Montaje', Art: 'Arte', 'Costume & Make-Up': 'Vestuario', Crew: 'Equipo', 'Visual Effects': 'Efectos visuales', Creator: 'Creación', Lighting: 'Iluminación' };

function pcqNorm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function pcqFmtInt(n) {
    return Number(n || 0).toLocaleString('es-AR');
}

// Qué tan bien coincide un título con lo buscado, más cuánta gente lo votó
function pcqScore(r, q) {
    const nq = pcqNorm(q);
    const titles = [r.title, r.name, r.original_title, r.original_name].filter(Boolean).map(pcqNorm);
    let tier = 0;
    if (titles.some(t => t === nq)) tier = 4;
    else if (titles.some(t => t.startsWith(nq))) tier = 3;
    else if (titles.some(t => new RegExp(`(^|[^a-z0-9])${nq.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t))) tier = 2;
    return tier + Math.log((r.vote_count || 0) + 1);
}

// Resalta lo buscado dentro del título (sin importar mayúsculas ni tildes)
function pcqMark(text, q) {
    const t = String(text || '');
    const i = pcqNorm(t).indexOf(pcqNorm(q));
    if (!q || i < 0) return escapeHTML(t);
    return escapeHTML(t.slice(0, i)) + '<mark>' + escapeHTML(t.slice(i, i + q.length)) + '</mark>' + escapeHTML(t.slice(i + q.length));
}

function pcqBadge(type) {
    return `<span class="pcq-badge pcq-badge--${type}">${type === 'tv' ? 'Serie' : 'Película'}</span>`;
}

function pcqSaveHistory() {
    localStorage.setItem('searchHistory', JSON.stringify(pcq.history));
}

function addToHistory(query) {
    if (!query) return;
    pcq.history = pcq.history.filter(item => item.toLowerCase() !== query.toLowerCase());
    pcq.history.unshift(query);
    pcq.history = pcq.history.slice(0, 8);
    pcqSaveHistory();
}

function pcqIsOpen() {
    return !!pcqDrop && pcqDrop.classList.contains('active');
}

function pcqOpen() {
    if (!pcqDrop) return;
    pcqDrop.classList.add('active');
    document.body.classList.add('pcq-open');
    if (searchInput) searchInput.setAttribute('aria-expanded', 'true');
}

function pcqClose() {
    if (!pcqDrop) return;
    pcqDrop.classList.remove('active');
    document.body.classList.remove('pcq-open');
    if (searchInput) {
        searchInput.setAttribute('aria-expanded', 'false');
        searchInput.removeAttribute('aria-activedescendant');
    }
    pcq.active = -1;
}

async function pcqLoadTrending() {
    if (pcq.trending) return pcq.trending;
    try {
        const list = await tmdbList('trending/all/day');
        // Solo títulos en alfabeto latino y sin especiales (documentales, talk shows, noticieros)
        const latin = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u;
        pcq.trending = list
            .filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path)
            .filter(r => latin.test(r.title || r.name || '') && !(r.genre_ids || []).some(g => [99, 10763, 10767].includes(g)))
            .slice(0, 8).map(r => toItem(r));
    } catch (e) {
        pcq.trending = [];
    }
    return pcq.trending;
}

function pcqTrendChips(items, inPage) {
    // En el panel van como opciones del buscador; en la página, como enlaces a la ficha
    return items.map(it => inPage
        ? `<button type="button" class="pcq-chip" data-open-id="${it.id}" data-open-type="${it.type}" data-open-title="${escapeAttr(it.title)}">${escapeHTML(it.title)}</button>`
        : `<button type="button" class="pcq-chip pcq-opt" data-pcq-act="open" data-id="${it.id}" data-type="${it.type}" data-title="${escapeAttr(it.title)}">${escapeHTML(it.title)}</button>`).join('');
}

// Panel con el buscador vacío: recientes y tendencias de hoy
function pcqRenderEmpty() {
    if (!pcqDrop) return;
    const rec = pcq.history.slice(0, 6);
    const recHTML = rec.length ? `
        <div class="pcq-block">
            <div class="pcq-head"><p class="pcq-k">Recientes</p><button type="button" class="pcq-link" data-pcq-act="clear-history">Borrar todo</button></div>
            <div class="pcq-list">
                ${rec.map(q => `
                    <div class="pcq-recent">
                        <button type="button" class="pcq-row pcq-opt" data-pcq-act="recent" data-q="${escapeAttr(q)}">${PCQ_ICON_CLOCK}<span>${escapeHTML(q)}</span></button>
                        <button type="button" class="pcq-del" data-pcq-act="del-history" data-q="${escapeAttr(q)}" aria-label="Quitar ${escapeAttr(q)} de recientes">${PCQ_ICON_X}</button>
                    </div>`).join('')}
            </div>
        </div>` : '';
    const trend = pcq.trending;
    const trendHTML = `
        <div class="pcq-block">
            <p class="pcq-k pcq-k--accent">${PCQ_ICON_TREND} Tendencias hoy</p>
            <div class="pcq-chips">${trend ? pcqTrendChips(trend) : '<span class="pcq-muted">Cargando…</span>'}</div>
        </div>`;
    pcqDrop.innerHTML = recHTML + trendHTML;
    pcq.active = -1;
    if (!trend) pcqLoadTrending().then(() => { if (pcqIsOpen() && !searchInput.value.trim()) pcqRenderEmpty(); });
}

function pcqRenderLoading(q) {
    if (!pcqDrop) return;
    if (pcq.data && pcq.data.query && pcqNorm(q).startsWith(pcqNorm(pcq.data.query))) return; // deja las anteriores mientras llega lo nuevo
    pcqDrop.innerHTML = `<div class="pcq-block"><p class="pcq-k">Sugerencias</p>${'<div class="pcq-sk"></div>'.repeat(3)}</div>`;
}

function pcqRenderSuggestions() {
    if (!pcqDrop || !pcq.data) return;
    const { query: q, media, people, total } = pcq.data;
    if (!media.length && !people.length) {
        pcqDrop.innerHTML = `
            <div class="pcq-block pcq-none">
                <p>No encontramos nada para <b>“${escapeHTML(q)}”</b>.</p>
                <span class="pcq-muted">Revisá la ortografía o probá con el título original.</span>
            </div>`;
        pcq.active = -1;
        return;
    }
    const mediaHTML = media.length ? `
        <div class="pcq-block">
            <p class="pcq-k">Sugerencias</p>
            <div class="pcq-list">
                ${media.map(it => `
                    <button type="button" class="pcq-sug pcq-opt" data-pcq-act="open" data-id="${it.id}" data-type="${it.type}" data-title="${escapeAttr(it.title)}">
                        <span class="pcq-sug__poster">${it.poster ? `<img src="https://image.tmdb.org/t/p/w92${it.poster}" alt="" loading="lazy">` : ''}</span>
                        <span class="pcq-sug__body">
                            <span class="pcq-sug__title">${pcqMark(it.title, q)}</span>
                            <span class="pcq-sug__meta">${pcqBadge(it.type)}${it.date ? `<span>${it.date.slice(0, 4)}</span>` : ''}${it.rating > 0 ? `<span class="pcq-star">★ ${fmtRating(it.rating)}</span>` : ''}</span>
                        </span>
                        <span class="pcq-enter" aria-hidden="true">Enter ↵</span>
                    </button>`).join('')}
            </div>
        </div>` : '';
    const peopleHTML = people.length ? `
        <div class="pcq-block">
            <p class="pcq-k">Personas</p>
            <div class="pcq-people">
                ${people.map(p => `
                    <button type="button" class="pcq-pp pcq-opt" data-pcq-act="person" data-id="${p.id}" data-title="${escapeAttr(p.name)}">
                        <span class="pcq-pp__img">${p.profile_path ? `<img src="https://image.tmdb.org/t/p/w185${p.profile_path}" alt="" loading="lazy">` : escapeHTML((p.name || '?').slice(0, 1))}</span>
                        <span class="pcq-pp__name">${escapeHTML(p.name)}</span>
                    </button>`).join('')}
            </div>
        </div>` : '';
    pcqDrop.innerHTML = mediaHTML + peopleHTML + `
        <button type="button" class="pcq-all pcq-opt" data-pcq-act="all">Ver ${total > 1 ? `los ${pcqFmtInt(total)} resultados` : 'el resultado'} ${PCQ_ICON_CHEV}</button>
        <p class="pcq-hint">↑ ↓ moverse · Enter abrir · Esc cerrar</p>`;
    pcq.active = -1;
}

async function pcqFetchSuggestions(q) {
    const id = ++pcq.req;
    try {
        const res = await fetch(`https://api.themoviedb.org/3/search/multi?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&query=${encodeURIComponent(q)}&page=1`);
        const data = await res.json();
        if (id !== pcq.req) return;
        const all = data.results || [];
        const media = all.filter(r => r.media_type === 'movie' || r.media_type === 'tv')
            .map((r, i) => ({ r, i, s: pcqScore(r, q) }))
            .sort((a, b) => b.s - a.s || a.i - b.i)
            .slice(0, 5)
            .map(x => toItem(x.r));
        const people = all.filter(r => r.media_type === 'person')
            .sort((a, b) => (b.profile_path ? 1 : 0) - (a.profile_path ? 1 : 0) || (b.popularity || 0) - (a.popularity || 0))
            .slice(0, 4);
        pcq.data = { query: q, media, people, total: data.total_results || 0 };
        if (pcqIsOpen() && searchInput.value.trim() === q) pcqRenderSuggestions();
    } catch (err) {
        console.error('Error en la búsqueda:', err);
    }
}

function pcqOptions() {
    return pcqDrop ? [...pcqDrop.querySelectorAll('.pcq-opt')] : [];
}

function pcqSetActive(i) {
    const opts = pcqOptions();
    opts.forEach(o => o.classList.remove('is-active'));
    if (!opts.length) { pcq.active = -1; return; }
    pcq.active = (i + opts.length) % opts.length;
    const el = opts[pcq.active];
    el.classList.add('is-active');
    if (!el.id) el.id = `pcq-opt-${pcq.active}`;
    searchInput.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest' });
}

function openPersonDetail(id, name) {
    if (!id) return;
    if (searchInput && name) searchInput.value = name;
    saveCurrentState();
    window.scrollTo({ top: 30, behavior: 'smooth' });
    fetch(`https://api.themoviedb.org/3/person/${id}?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&append_to_response=combined_credits,external_ids`)
        .then(r => r.json())
        .then(renderPersonDetails)
        .catch(err => console.error(err));
}

function pcqActivate(el) {
    if (!el) return;
    const act = el.dataset.pcqAct;
    if (act === 'open' || act === 'person') {
        const q = searchInput.value.trim();
        if (q) addToHistory(q);
        pcqClose();
        searchInput.blur();
        if (act === 'person') openPersonDetail(el.dataset.id, el.dataset.title);
        else openMediaDetail(el.dataset.id, el.dataset.type, el.dataset.title);
    } else if (act === 'all') {
        showSearchResults(searchInput.value);
    } else if (act === 'recent') {
        searchInput.value = el.dataset.q;
        searchInput.focus();
        pcqOnInput();
    } else if (act === 'del-history') {
        pcq.history = pcq.history.filter(h => h !== el.dataset.q);
        pcqSaveHistory();
        pcqRenderEmpty();
        searchInput.focus();
    } else if (act === 'clear-history') {
        pcq.history = [];
        pcqSaveHistory();
        pcqRenderEmpty();
        searchInput.focus();
    }
}

function pcqOnInput() {
    const q = searchInput.value.trim();
    clearTimeout(pcq.timer);
    pcqOpen();
    if (!q) {
        pcq.req++;
        pcq.data = null;
        pcqRenderEmpty();
        return;
    }
    if (pcq.data && pcq.data.query === q) { pcqRenderSuggestions(); return; }
    pcqRenderLoading(q);
    pcq.timer = setTimeout(() => pcqFetchSuggestions(q), 220);
}

if (searchInput && pcqDrop) {
    searchInput.setAttribute('role', 'combobox');
    searchInput.setAttribute('aria-autocomplete', 'list');
    searchInput.setAttribute('aria-controls', 'search-history-container');
    searchInput.setAttribute('aria-expanded', 'false');
    pcqDrop.setAttribute('role', 'listbox');
    pcqDrop.setAttribute('aria-label', 'Sugerencias de búsqueda');

    searchInput.addEventListener('focus', pcqOnInput);
    searchInput.addEventListener('input', pcqOnInput);
    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!pcqIsOpen()) pcqOnInput();
            e.preventDefault();
            pcqSetActive(pcq.active + (e.key === 'ArrowDown' ? 1 : -1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const opts = pcqOptions();
            if (pcqIsOpen() && pcq.active >= 0 && opts[pcq.active]) pcqActivate(opts[pcq.active]);
            else if (searchInput.value.trim()) showSearchResults(searchInput.value);
        } else if (e.key === 'Escape') {
            if (pcqIsOpen()) { e.preventDefault(); pcqClose(); }
            else searchInput.blur();
        }
    });

    // mousedown y no click: así el input no pierde el foco antes de tiempo
    pcqDrop.addEventListener('mousedown', (e) => {
        if (e.target.closest('.pcq-opt, .pcq-del, .pcq-link')) e.preventDefault();
    });
    pcqDrop.addEventListener('click', (e) => {
        pcqActivate(e.target.closest('[data-pcq-act]'));
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-wrapper')) pcqClose();
    });
}

const pcqCancelBtn = document.getElementById('pcq-cancel');
if (pcqCancelBtn) {
    pcqCancelBtn.addEventListener('mousedown', (e) => e.preventDefault());
    pcqCancelBtn.addEventListener('click', () => { pcqClose(); searchInput.blur(); });
}

// --- Página de resultados ---
function pcqResCardHTML(it) {
    const meta = [kindLabel(it.type), (it.date || '').slice(0, 4)].filter(Boolean).join(' · ');
    return `
        <button type="button" class="pcs-card pcq-card" data-open-id="${it.id}" data-open-type="${it.type}" data-open-title="${escapeAttr(it.title)}">
            <span class="pcs-card__poster">
                ${it.poster ? `<img src="https://image.tmdb.org/t/p/w342${it.poster}" alt="" loading="lazy">` : `<span class="pcq-noimg">${escapeHTML(it.title)}</span>`}
                ${it.rating > 0 ? `<span class="pcs-card__rating"><span class="pc-star">★</span> ${fmtRating(it.rating)}</span>` : ''}
            </span>
            <span class="pcs-card__title">${escapeHTML(it.title)}</span>
            <span class="pcs-card__meta">${escapeHTML(meta)}</span>
        </button>`;
}

function pcqPersonHTML(p, big) {
    const dept = PCQ_DEPT[p.known_for_department] || p.known_for_department || '';
    const known = (p.known_for || []).map(k => k.title || k.name).filter(Boolean).slice(0, 2).join(', ');
    return `
        <button type="button" class="pcq-person${big ? ' pcq-person--big' : ''}" data-pcq-person="${p.id}" data-title="${escapeAttr(p.name)}">
            <span class="pcq-person__img">${p.profile_path ? `<img src="https://image.tmdb.org/t/p/w185${p.profile_path}" alt="" loading="lazy">` : escapeHTML((p.name || '?').slice(0, 1))}</span>
            <span class="pcq-person__name">${escapeHTML(p.name)}</span>
            ${dept ? `<span class="pcq-person__meta">${escapeHTML(dept)}</span>` : ''}
            ${big && known ? `<span class="pcq-person__known">${escapeHTML(known)}</span>` : ''}
        </button>`;
}

function pcqSorted(items) {
    const list = items.slice();
    if (pcqRes.sort === 'relevance') list.sort((a, b) => (b.score || 0) - (a.score || 0));
    else if (pcqRes.sort === 'votes') list.sort((a, b) => (b.votes || 0) - (a.votes || 0));
    else if (pcqRes.sort === 'recent') list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return list;
}

function pcqResultsHTML() {
    const r = pcqRes;
    const c = r.counts || { all: 0, movie: 0, tv: 0, person: 0 };
    const chip = (k, label) => `<button type="button" class="pcq-filter" data-pcq-kind="${k}" aria-pressed="${r.kind === k}">${label}<span>${pcqFmtInt(c[k])}</span></button>`;
    const sortBtn = (k, label) => `<button type="button" data-pcq-sort="${k}" aria-pressed="${r.sort === k}">${label}</button>`;
    const best = r.kind === 'all' && r.best ? r.best : null;
    const bestHTML = best ? `
        <section class="pcq-best">
            ${best.backdrop ? `<img class="pcq-best__bg" src="https://image.tmdb.org/t/p/w1280${best.backdrop}" alt="">` : ''}
            <button type="button" class="pcq-best__poster" data-open-id="${best.id}" data-open-type="${best.type}" data-open-title="${escapeAttr(best.title)}" aria-label="Ver ficha de ${escapeAttr(best.title)}">
                ${best.poster ? `<img src="https://image.tmdb.org/t/p/w342${best.poster}" alt="">` : ''}
            </button>
            <div class="pcq-best__body">
                <p class="pcq-k pcq-k--accent">Mejor coincidencia</p>
                <h3 class="pcq-best__title">${escapeHTML(best.title)}</h3>
                <p class="pcq-best__meta">${pcqBadge(best.type)}${ratingMetaHTML(best)}</p>
                ${best.overview ? `<p class="pcq-best__overview">${escapeHTML(best.overview)}</p>` : ''}
                <div class="pcq-best__actions">
                    <button type="button" class="pch-cta" data-open-id="${best.id}" data-open-type="${best.type}" data-open-title="${escapeAttr(best.title)}">Ver ficha</button>
                    <button type="button" class="pcs-pill" data-pcq-trailer>${PCQ_ICON_PLAY}Tráiler</button>
                </div>
            </div>
        </section>` : '';
    const peopleRow = r.kind === 'all' && r.people.length ? `
        <section class="pcq-section">
            <div class="pcq-section__head"><h3 class="pcq-h2">Personas</h3>${c.person > r.people.length ? `<button type="button" class="pcq-link" data-pcq-kind="person">Ver todas ${PCQ_ICON_CHEV}</button>` : ''}</div>
            <div class="pcq-people-row">${r.people.map(p => pcqPersonHTML(p)).join('')}</div>
        </section>` : '';
    let gridHTML;
    if (r.kind === 'person') {
        gridHTML = r.items.length ? `<div class="pcq-people-grid">${r.items.map(p => pcqPersonHTML(p, true)).join('')}</div>` : '';
    } else {
        let list = pcqSorted(r.items);
        // Mientras haya más páginas, solo filas completas (12 entra justo en 6, 4 y 3 columnas)
        if (r.page < r.pages && list.length > 12) list = list.slice(0, Math.floor(list.length / 12) * 12);
        gridHTML = list.length ? `<div class="pcq-grid">${list.map(pcqResCardHTML).join('')}</div>` : '';
    }
    const gridTitle = r.kind === 'all' ? 'Películas y series' : r.kind === 'movie' ? 'Películas' : r.kind === 'tv' ? 'Series' : 'Personas';
    const empty = !r.items.length && !best && !(r.kind === 'all' && r.people.length);
    const more = r.page < r.pages ? `<button type="button" class="pcs-pill pcq-more" data-pcq-more ${r.loading ? 'disabled' : ''}>${r.loading ? 'Cargando…' : 'Cargar más'}</button>` : '';
    return `
        <section class="pcq-results">
            <header class="pcq-top">
                <div>
                    <p class="pcq-k">${r.counts ? `${pcqFmtInt(c.all)} resultado${c.all === 1 ? '' : 's'}` : 'Buscando…'}</p>
                    <h2 class="pcq-h1">Resultados para “${escapeHTML(r.query)}”</h2>
                </div>
                ${r.kind !== 'person' ? `<div class="pcs-seg pcq-sort" role="group" aria-label="Ordenar">${sortBtn('relevance', 'Relevancia')}${sortBtn('votes', 'Más votadas')}${sortBtn('recent', 'Recientes')}</div>` : ''}
            </header>
            <div class="pcq-filters" role="group" aria-label="Tipo de resultado">
                ${chip('all', 'Todo')}${chip('movie', 'Películas')}${chip('tv', 'Series')}${chip('person', 'Personas')}
            </div>
            ${r.counts ? '' : `<div class="pcq-grid">${skeletonCards(12)}</div>`}
            ${bestHTML}
            ${peopleRow}
            ${gridHTML ? `<section class="pcq-section">${r.kind === 'person' ? '' : `<h3 class="pcq-h2">${gridTitle}</h3>`}${gridHTML}${more}</section>` : ''}
            ${r.counts && empty ? `
                <div class="pcq-empty">
                    <h3 class="pcq-h2">No encontramos nada para “${escapeHTML(r.query)}”</h3>
                    <p class="pcq-muted">Revisá la ortografía, probá con el título original o con menos palabras.</p>
                    ${pcq.trending && pcq.trending.length ? `<p class="pcq-k pcq-k--accent">${PCQ_ICON_TREND} Tendencias hoy</p><div class="pcq-chips">${pcqTrendChips(pcq.trending, true)}</div>` : ''}
                </div>` : ''}
        </section>`;
}

function pcqRenderResults() {
    const main = document.getElementById('main-content');
    if (!main || !document.body.classList.contains('search-active')) return;
    const holder = main.querySelector('.pcq-results');
    if (!holder) return;
    holder.outerHTML = pcqResultsHTML();
}

function pcqSourcePath(kind) {
    return kind === 'all' ? 'search/multi' : `search/${kind}`;
}

function pcqMap(raw, kind) {
    if (kind === 'person') return raw.filter(p => p.media_type === undefined || p.media_type === 'person');
    return raw
        .filter(x => kind !== 'all' || x.media_type === 'movie' || x.media_type === 'tv')
        .map(x => Object.assign(toItem(x, kind === 'all' ? undefined : kind), { votes: x.vote_count || 0, score: pcqScore(x, pcqRes.query) }));
}

async function pcqLoadPage() {
    const r = pcqRes;
    if (r.loading || r.page >= r.pages) return;
    const id = r.req;
    r.loading = true;
    pcqRenderResults();
    try {
        const res = await fetch(`https://api.themoviedb.org/3/${pcqSourcePath(r.kind)}?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&query=${encodeURIComponent(r.query)}&page=${r.page + 1}`);
        const data = await res.json();
        if (id !== r.req) return;
        r.page = data.page || r.page + 1;
        r.pages = Math.min(data.total_pages || 1, 500);
        const seen = new Set(r.items.map(x => `${x.type || 'p'}-${x.id}`));
        if (r.best) seen.add(`${r.best.type}-${r.best.id}`);
        pcqMap(data.results || [], r.kind).forEach(x => {
            const k = `${x.type || 'p'}-${x.id}`;
            if (!seen.has(k)) { seen.add(k); r.items.push(x); }
        });
    } catch (err) {
        console.error('Error en la búsqueda:', err);
    }
    if (id !== r.req) return;
    r.loading = false;
    pcqRenderResults();
}

function pcqSetKind(kind) {
    const r = pcqRes;
    if (r.kind === kind) return;
    r.req++;
    Object.assign(r, { kind, items: [], page: 0, pages: 1, loading: false });
    // La primera página de cada tipo ya vino junto con los totales
    const first = r.firstPages && r.firstPages[kind];
    if (first) {
        r.page = 1;
        r.pages = Math.min(first.total_pages || 1, 500);
        const skip = kind === 'all' && r.best ? `${r.best.type}-${r.best.id}` : '';
        r.items = pcqMap(first.results || [], kind).filter(x => `${x.type || 'p'}-${x.id}` !== skip);
        pcqRenderResults();
    } else {
        pcqLoadPage();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function showSearchResults(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return;
    addToHistory(q);
    pcqClose();
    if (searchInput) { searchInput.value = q; searchInput.blur(); }
    appHistory = [];
    enterSearchMode();
    window.scrollTo({ top: 0, behavior: 'instant' });
    const r = pcqRes;
    r.req++;
    const id = r.req;
    Object.assign(r, { query: q, kind: 'all', sort: 'relevance', counts: null, items: [], people: [], best: null, page: 0, pages: 1, loading: false, firstPages: null });
    const main = document.getElementById('main-content');
    pcNavDir = 'fwd';
    main.innerHTML = pcqResultsHTML();
    pcqLoadTrending();

    const enc = encodeURIComponent(q);
    const get = (path) => fetch(`https://api.themoviedb.org/3/${path}?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&query=${enc}&page=1`).then(res => res.json()).catch(() => ({}));
    const [multi, movie, tv, person] = await Promise.all([get('search/multi'), get('search/movie'), get('search/tv'), get('search/person')]);
    if (id !== r.req) return;

    const counts = { movie: movie.total_results || 0, tv: tv.total_results || 0, person: person.total_results || 0 };
    counts.all = counts.movie + counts.tv + counts.person;
    r.counts = counts;
    r.firstPages = { all: multi, movie, tv, person };

    // Mejor coincidencia: la que mejor calza con el texto y más votos tiene, entre películas y series
    const pool = [...(multi.results || []), ...(movie.results || []).map(x => ({ ...x, media_type: 'movie' })), ...(tv.results || []).map(x => ({ ...x, media_type: 'tv' }))]
        .filter(x => (x.media_type === 'movie' || x.media_type === 'tv') && x.poster_path);
    const top = pool.map(x => ({ x, s: pcqScore(x, q) })).sort((a, b) => b.s - a.s)[0];
    r.best = top && top.s >= 2 ? Object.assign(toItem(top.x), { votes: top.x.vote_count || 0 }) : null;

    r.people = (person.results || []).filter(p => p.profile_path).sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 8);
    r.page = 1;
    r.pages = Math.min(multi.total_pages || 1, 500);
    const skip = r.best ? `${r.best.type}-${r.best.id}` : '';
    r.items = pcqMap(multi.results || [], 'all').filter(x => `${x.type}-${x.id}` !== skip);
    pcqRenderResults();
}

document.addEventListener('click', (e) => {
    if (!document.body.classList.contains('search-active')) return;
    const kindBtn = e.target.closest('[data-pcq-kind]');
    if (kindBtn) { pcqSetKind(kindBtn.dataset.pcqKind); return; }
    const sortBtn = e.target.closest('[data-pcq-sort]');
    if (sortBtn) { pcqRes.sort = sortBtn.dataset.pcqSort; pcqRenderResults(); return; }
    if (e.target.closest('[data-pcq-more]')) { pcqLoadPage(); return; }
    if (e.target.closest('[data-pcq-trailer]') && pcqRes.best) { playTrailerInLightbox(pcqRes.best); return; }
    const person = e.target.closest('[data-pcq-person]');
    if (person) openPersonDetail(person.dataset.pcqPerson, person.dataset.title);
});

// --- Lightbox Media ---
window.openLightbox = function (mediaHTML, title = '', overview = '', year = '', rating = '') {
    const lightbox = document.getElementById('media-lightbox');
    const body = document.getElementById('lightbox-body');
    const detailsContainer = document.getElementById('lightbox-details');
    if (!lightbox || !body || !detailsContainer) return;

    body.innerHTML = mediaHTML;

    if (title) {
        detailsContainer.style.display = 'flex';
        let ratingHTML = rating ? `<span class="lightbox-details-rating">⭐ ${rating}</span>` : '';
        detailsContainer.innerHTML = `
            <h4 class="lightbox-details-title">${title}</h4>
            <div class="lightbox-details-meta">
                ${year ? `<span>${year}</span>` : ''}
                ${year && rating ? `<span>•</span>` : ''}
                ${ratingHTML}
            </div>
            ${overview ? `<p class="lightbox-details-overview">${overview}</p>` : ''}
        `;
    } else {
        detailsContainer.style.display = 'none';
        detailsContainer.innerHTML = '';
    }

    lightbox.classList.add('active');
};

// --- Reproductor de vídeo en línea ---
// Los vídeos se reproducen dentro de su propia tarjeta (sin lightbox a pantalla completa).
// Solo hay uno activo a la vez; se detiene al cambiar de pestaña o al abrir otro.
// youtube.com (no youtube-nocookie): así el reproductor usa la sesión/cookies de YouTube del
// navegador y YouTube no bloquea el vídeo con "confirma que no eres un bot".
function buildYouTubeEmbedUrl(videoKey) {
    const params = new URLSearchParams({
        rel: '0',
        autoplay: '1',
        playsinline: '1',
        modestbranding: '1',
        enablejsapi: '1'
    });
    if (window.location.origin && window.location.origin.startsWith('http')) {
        params.set('origin', window.location.origin);
        params.set('widget_referrer', window.location.href);
    }
    return `https://www.youtube.com/embed/${encodeURIComponent(videoKey)}?${params}`;
}

let activeInlinePlayer = null;

function stopInlinePlayer() {
    if (!activeInlinePlayer) return;
    const { host, card, player } = activeInlinePlayer;
    activeInlinePlayer = null;
    player.remove(); // quitar el iframe detiene el vídeo
    host.classList.remove('is-playing');
    if (card) {
        card.classList.remove('is-playing');
        card.removeAttribute('aria-busy');
    }
}

/**
 * Monta el reproductor dentro de `host` (la zona de imagen de la tarjeta).
 * `card` es la tarjeta completa, que recibe .is-playing para poder agrandarse.
 */
function playVideoInline(host, videoKey, { card = null, title = '' } = {}) {
    if (!host || !videoKey) return;
    if (activeInlinePlayer && activeInlinePlayer.host === host) return; // ya está sonando aquí
    stopInlinePlayer();

    const player = document.createElement('div');
    player.className = 'inline-player';

    const iframe = document.createElement('iframe');
    iframe.src = buildYouTubeEmbedUrl(videoKey);
    iframe.title = title ? `Trailer: ${title}` : 'Trailer';
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
    // No allowfullscreen: el vídeo siempre se queda dentro de su contenedor

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'inline-player__close';
    closeBtn.setAttribute('aria-label', 'Stop video');
    closeBtn.title = 'Stop video';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        stopInlinePlayer();
        (card || host).focus?.({ preventScroll: true });
    });

    player.append(iframe, closeBtn);
    // Los clics dentro del reproductor no deben volver a disparar la tarjeta
    player.addEventListener('click', (e) => e.stopPropagation());
    player.addEventListener('keydown', (e) => e.stopPropagation());
    host.appendChild(player);
    host.classList.add('is-playing');
    if (card) card.classList.add('is-playing');

    activeInlinePlayer = { host, card, player };

    // Si la tarjeta cambió de tamaño (desktop) o quedó fuera de vista, llevarla a la vista
    requestAnimationFrame(() => {
        (card || host).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
}

const lightboxEl = document.getElementById('media-lightbox');
const lightboxCloseEl = document.getElementById('lightbox-close');
if (lightboxEl) {
    lightboxEl.addEventListener('click', (e) => {
        if (e.target === lightboxEl || e.target === lightboxCloseEl) {
            lightboxEl.classList.remove('active');
            document.getElementById('lightbox-body').innerHTML = ''; // Stop video
            const detailsContainer = document.getElementById('lightbox-details');
            if (detailsContainer) detailsContainer.innerHTML = '';
        }
    });
}

// --- TMDB Background Carousel ---
const TMDB_API_KEY = "ece12ff481fd8f23e34255eadfae14f0";
const BACKDROP_CONTAINER = document.getElementById('backdrop-container');
let currentBackdropIndex = 0;
let backdrops = [];
let originalBackdrops = [];

function setBackdrops(newBackdrops) {
    originalBackdrops = [...newBackdrops];
    applyBackdropOrdering();
}

function applyBackdropOrdering() {
    const order = localStorage.getItem('backdrop-order') || 'default';
    if (order === 'random' && originalBackdrops.length > 4) {
        backdrops = [...originalBackdrops];
        for (let i = backdrops.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [backdrops[i], backdrops[j]] = [backdrops[j], backdrops[i]];
        }
    } else {
        backdrops = [...originalBackdrops];
    }
    updateOrderControlsVisibility();
}

function updateOrderControlsVisibility() {
    const orderSection = document.getElementById('backdrop-order-section');
    if (orderSection) {
        if (originalBackdrops.length > 4) {
            orderSection.style.display = 'block';
            const savedOrder = localStorage.getItem('backdrop-order') || 'default';
            const radios = document.querySelectorAll('input[name="bg-order"]');
            radios.forEach(radio => {
                radio.checked = (radio.value === savedOrder);
            });
        } else {
            orderSection.style.display = 'none';
        }
    }
}

async function fetchLatestBackdrops() {
    if (!BACKDROP_CONTAINER) return;

    // Do not override backdrop if currently viewing movie or series details
    if (!document.body.classList.contains('tabs-active') && document.body.classList.contains('content-grid')) {
        return;
    }

    const bgSource = localStorage.getItem('bg-source') || 'theaters';
    const labelEl = document.getElementById('backdrop-label');
    const settingsBtn = document.getElementById('settings-backdrop-btn');
    if (settingsBtn) settingsBtn.style.display = '';

    if (bgSource === 'favorites') {
        const favs = JSON.parse(localStorage.getItem('postCreditsFavs') || '[]');
        if (!favs.some(f => f.backdrop_path)) {
            // "Mis favoritos" sin ningún favorito con fondo: antes se mostraba "En cines" en silencio
            // y el ajuste quedaba en favoritos, así que el primer favorito cambiaba todo el fondo.
            // Ahora el ajuste vuelve a "En cines" para que coincida con lo que se ve.
            localStorage.setItem('bg-source', 'theaters');
            document.querySelectorAll('input[name="bg-source"]').forEach(r => { r.checked = (r.value === 'theaters'); });
            if (typeof updateFavoritesVisibility === 'function') updateFavoritesVisibility();
        } else {
            if (labelEl) labelEl.textContent = 'Favoritos';
            const favBackdrops = favs.filter(movie => movie.backdrop_path).map(movie => ({
                url: `https://image.tmdb.org/t/p/original${movie.backdrop_path}`,
                title: movie.title || 'Sin título',
                id: movie.id,
                type: movie.media_type === 'tv' ? 'tv' : 'movie',
                poster: movie.poster_path || ''
            }));
            setBackdrops(favBackdrops);
            initCarousel();
            return;
        }
    }

    if (labelEl) labelEl.textContent = 'En cines';
    try {
        const region = PC_REGION;
        // Películas en cines, en el idioma del navegador (el fondo muestra sus datos en Inicio)
        const response = await fetch(`https://api.themoviedb.org/3/movie/now_playing?api_key=${TMDB_API_KEY}&language=${PC_LANG}&region=${region}&page=1`);
        const data = await response.json();

        if (data.results && data.results.length > 0) {
            // Filtrar las películas que tengan imagen de fondo
            const theaterBackdrops = data.results
                .filter(movie => movie.backdrop_path)
                .map(movie => ({
                    url: `https://image.tmdb.org/t/p/original${movie.backdrop_path}`,
                    title: movie.title || movie.original_title || 'Sin título',
                    id: movie.id,
                    type: 'movie',
                    rating: movie.vote_average || 0,
                    genreIds: movie.genre_ids || [],
                    date: movie.release_date || '',
                    overview: movie.overview || '',
                    poster: movie.poster_path || ''
                }));

            if (theaterBackdrops.length > 0) {
                setBackdrops(theaterBackdrops);
                initCarousel();
            }
        }
    } catch (error) {
        console.error("Error al obtener los backdrops de TMDB:", error);
    }
}

let carouselGoTo = null; // Inicio: flechas y puntos del fondo
// Temporizador del carrusel: un setTimeout que se reprograma, para poder pausarlo
// y saber cuánto falta para el próximo cambio (barra de progreso de "Ver fondo").
const carouselClock = { timer: null, speed: 30000, nextAt: 0, remaining: 0, paused: false, tick: null };

function extractColorFromUrl(url) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'Anonymous';
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width = 50;
            canvas.height = 50;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let r = 0, g = 0, b = 0, count = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i] + data[i + 1] + data[i + 2] > 60 && data[i] + data[i + 1] + data[i + 2] < 700) {
                    r += data[i];
                    g += data[i + 1];
                    b += data[i + 2];
                    count++;
                }
            }
            if (count > 0) {
                r = Math.floor(r / count);
                g = Math.floor(g / count);
                b = Math.floor(b / count);
                const max = Math.max(r, g, b);
                if (max < 150) {
                    const factor = 150 / (max || 1);
                    r = Math.min(255, Math.floor(r * factor));
                    g = Math.min(255, Math.floor(g * factor));
                    b = Math.min(255, Math.floor(b * factor));
                }
                resolve({ r, g, b });
            } else {
                resolve({ r: 241, g: 245, b: 249 });
            }
        };
        img.onerror = () => resolve({ r: 241, g: 245, b: 249 });
        img.src = url;
    });
}

function initCarousel() {
    const infoEl = document.getElementById('backdrop-info');
    const titleEl = document.getElementById('backdrop-title');
    const titleRowEl = infoEl ? infoEl.querySelector('.backdrop-title-row') : null;

    const updateTitle = async (index) => {
        const b = backdrops[index];
        if (!b) return;
        if (titleEl) {
            titleEl.textContent = b.title;
            if (titleRowEl) titleRowEl.classList.add('visible');
        }
        // Inicio muestra la película del fondo como contenido (título, datos, Ver ficha)
        renderHomeNow(b, index);
        renderBackdropView();

        const smallUrl = b.url.replace('original', 'w300');
        const color = await extractColorFromUrl(smallUrl);
        if (backdrops[currentBackdropIndex] !== b) return; // ya cambió de nuevo
        const root = document.documentElement;
        root.style.setProperty('--title-color', `rgb(${Math.min(255, color.r + 80)}, ${Math.min(255, color.g + 80)}, ${Math.min(255, color.b + 80)})`);
        root.style.setProperty('--title-glow', `rgba(${color.r}, ${color.g}, ${color.b}, 0.7)`);
        root.style.setProperty('--title-glow-dim', `rgba(${color.r}, ${color.g}, ${color.b}, 0.5)`);
        root.style.setProperty('--title-glow-dimmer', `rgba(${color.r}, ${color.g}, ${color.b}, 0.4)`);
        root.style.setProperty('--search-bg', `rgba(${color.r}, ${color.g}, ${color.b}, 0.92)`);
    };

    BACKDROP_CONTAINER.innerHTML = '';
    currentBackdropIndex = 0;

    // Crear los elementos div para cada imagen y poder hacer una transición suave
    backdrops.forEach((backdrop, index) => {
        const div = document.createElement('div');
        div.classList.add('backdrop');
        div.style.backgroundImage = `url(${backdrop.url})`;
        if (index === 0) div.classList.add('active');
        BACKDROP_CONTAINER.appendChild(div);
    });

    updateTitle(0);

    const show = (target, delay) => {
        const backdropElements = BACKDROP_CONTAINER.querySelectorAll('.backdrop');
        const total = backdropElements.length;
        if (total <= 1) return;
        const nextIndex = ((target % total) + total) % total;
        if (nextIndex === currentBackdropIndex) return;

        backdropElements[currentBackdropIndex].classList.remove('active');
        if (titleRowEl) titleRowEl.classList.remove('visible');
        const heroNow = document.getElementById('hero-now');
        if (heroNow) heroNow.classList.add('is-swapping');

        currentBackdropIndex = nextIndex;
        backdropElements[nextIndex].classList.add('active');

        setTimeout(() => {
            if (currentBackdropIndex === nextIndex) updateTitle(nextIndex);
        }, delay);
    };

    // Cambiar el fondo según la velocidad seleccionada (por defecto 30000ms)
    carouselClock.speed = parseInt(localStorage.getItem('backdrop-speed') || '30000', 10);
    carouselClock.tick = () => show(currentBackdropIndex + 1, 600);
    carouselGoTo = (index) => {
        show(index, 280);
        scheduleCarousel(carouselClock.speed);
    };
    scheduleCarousel(carouselClock.speed);
}

function scheduleCarousel(ms) {
    const c = carouselClock;
    clearTimeout(c.timer);
    c.timer = null;
    if (c.paused) {
        c.remaining = ms;
        return;
    }
    c.nextAt = Date.now() + ms;
    c.timer = setTimeout(() => {
        if (c.tick) c.tick();
        scheduleCarousel(c.speed);
    }, ms);
}

function setCarouselPaused(paused) {
    const c = carouselClock;
    if (c.paused === paused) return;
    if (paused) {
        c.remaining = Math.max(0, c.nextAt - Date.now());
        clearTimeout(c.timer);
        c.timer = null;
        c.paused = true;
    } else {
        c.paused = false;
        scheduleCarousel(c.remaining > 300 ? c.remaining : c.speed);
    }
    renderBackdropView();
}

// Iniciar el ciclo al cargar la página
fetchLatestBackdrops();

async function loadMovieBackdrops(id, mediaType, defaultTitle) {
    try {
        const res = await fetch(`https://api.themoviedb.org/3/${mediaType}/${id}/images?api_key=${TMDB_API_KEY}`);
        const data = await res.json();

        // If no longer in detail view, don't overwrite the backdrop
        if (document.body.classList.contains('tabs-active')) return;

        if (data.backdrops && data.backdrops.length > 0) {
            const movieBackdrops = data.backdrops.slice(0, 10).map(img => ({
                url: `https://image.tmdb.org/t/p/original${img.file_path}`,
                title: defaultTitle,
                id,
                type: mediaType === 'tv' ? 'tv' : 'movie',
                fromDetail: true
            }));
            setBackdrops(movieBackdrops);
            initCarousel();
            const settingsBtn = document.getElementById('settings-backdrop-btn');
            if (settingsBtn) settingsBtn.style.display = 'none';
            const labelEl = document.getElementById('backdrop-label');
            if (labelEl) labelEl.textContent = (mediaType === 'tv') ? 'Serie' : 'Película';
        }
    } catch (e) {
        console.error("Error fetching specific backdrops", e);
    }
}

// Lógica del botón para ver el Backdrop
window.toggleBackdropView = function (force) {
    const isActive = document.body.classList.toggle('backdrop-view-mode', force);
    document.documentElement.classList.toggle('backdrop-view-active', isActive);
    onBackdropViewToggle(isActive);
};

// --- Barra de controles del fondo (Inicio) ---
// restoreHome() reconstruye Inicio con innerHTML, lo que borraba estos botones y sus
// listeners. Por eso se generan siempre desde aquí y sus clics van por delegación.
const BACKDROP_CONTROLS_HTML = `
	<button type="button" class="backdrop-control-btn" id="roulette-backdrop-btn" data-backdrop-action="roulette"
		title="Ruleta de películas">
		<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<rect x="3" y="3" width="18" height="18" rx="3"></rect>
			<circle cx="8" cy="8" r="1.2" fill="currentColor"></circle>
			<circle cx="16" cy="8" r="1.2" fill="currentColor"></circle>
			<circle cx="12" cy="12" r="1.2" fill="currentColor"></circle>
			<circle cx="8" cy="16" r="1.2" fill="currentColor"></circle>
			<circle cx="16" cy="16" r="1.2" fill="currentColor"></circle>
		</svg>
		<span class="backdrop-control-label">Ruleta</span>
	</button>
	<button type="button" class="backdrop-control-btn" id="trivia-backdrop-btn" data-backdrop-action="trivia"
		title="Trivia de cine">
		<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.6"></path><circle cx="12" cy="17" r=".9" fill="currentColor"></circle></svg>
		<span class="backdrop-control-label">Trivia</span>
	</button>
	<button type="button" class="backdrop-control-btn" id="view-backdrop-btn" data-backdrop-action="fullscreen"
		title="Ver el fondo a pantalla completa">
		<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"></path>
			<circle cx="12" cy="12" r="3"></circle>
		</svg>
		<span class="backdrop-control-label">Ver fondo</span>
	</button>
	<button type="button" class="backdrop-control-btn" id="settings-backdrop-btn" data-backdrop-action="settings"
		title="Ajustes del fondo" aria-expanded="false" aria-controls="backdrop-settings-menu">
		<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<line x1="4" y1="6" x2="20" y2="6"></line>
			<line x1="4" y1="12" x2="20" y2="12"></line>
			<line x1="4" y1="18" x2="20" y2="18"></line>
			<circle cx="9" cy="6" r="2" fill="currentColor"></circle>
			<circle cx="15" cy="12" r="2" fill="currentColor"></circle>
			<circle cx="7" cy="18" r="2" fill="currentColor"></circle>
		</svg>
		<span class="backdrop-control-label">Ajustes</span>
	</button>
`;

function renderBackdropControls() {
    document.querySelectorAll('[data-backdrop-controls]').forEach((el) => {
        el.innerHTML = BACKDROP_CONTROLS_HTML;
    });
}

renderBackdropControls();

// ---------- Menú de herramientas en móvil ----------
// En pantallas angostas Ruleta, Trivia, Ver fondo y Ajustes se juntan en un menú que se despliega
// hacia arriba desde la píldora "Herramientas". Con el vidrio encendido el panel entra y sale con
// el resorte de WebGlassFX (escala, opacidad y refracción); sin vidrio, con una transición CSS.
// El cierre es igual en los dos casos: una animación CSS corta hacia la píldora.
const pchToolsWrap = document.getElementById('pch-tools-wrap');
const pchToolsToggle = document.getElementById('pch-tools-toggle');
const pchToolsMenu = document.getElementById('pch-tools-menu');
const pchToolsMQ = window.matchMedia('(max-width: 768px)');
let pchToolsSeq = 0;

function isToolsMenuOpen() {
    return !!pchToolsWrap && pchToolsWrap.classList.contains('is-open');
}

function setToolsMenuOpen(open, { focusToggle = false } = {}) {
    if (!pchToolsWrap || !pchToolsToggle || !pchToolsMenu) return;
    if (open && !pchToolsMQ.matches) return;
    if (open === isToolsMenuOpen()) return;

    const seq = ++pchToolsSeq;
    const glassInst = typeof window.pcGlassOf === 'function' ? window.pcGlassOf(pchToolsMenu) : null;
    pchToolsToggle.setAttribute('aria-expanded', String(open));

    if (open) {
        pchToolsWrap.classList.remove('is-closing');
        pchToolsWrap.classList.add('is-open');
        if (glassInst) glassInst.enter();
        return;
    }

    // El cierre es corto y por CSS (pch-tools-out), con o sin vidrio: el resorte de salida de la
    // librería era lento y apagaba la refracción antes que el texto
    pchToolsWrap.classList.remove('is-open');
    pchToolsWrap.classList.add('is-closing');
    setTimeout(() => { if (seq === pchToolsSeq) pchToolsWrap.classList.remove('is-closing'); }, 230);
    if (focusToggle) pchToolsToggle.focus();
}

window.setToolsMenuOpen = setToolsMenuOpen;

if (pchToolsToggle) {
    pchToolsToggle.addEventListener('click', () => setToolsMenuOpen(!isToolsMenuOpen()));
}

// Tocar fuera del menú lo cierra (pointerdown: antes de que el toque llegue a otro botón)
document.addEventListener('pointerdown', (e) => {
    if (isToolsMenuOpen() && !pchToolsWrap.contains(e.target)) setToolsMenuOpen(false);
}, true);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isToolsMenuOpen()) {
        e.stopPropagation();
        setToolsMenuOpen(false, { focusToggle: true });
    }
});

// Al pasar a escritorio la columna vuelve a ser fija: se descarta el estado del menú
pchToolsMQ.addEventListener('change', () => {
    if (!pchToolsWrap) return;
    pchToolsSeq++;
    pchToolsWrap.classList.remove('is-open', 'is-closing');
    pchToolsToggle?.setAttribute('aria-expanded', 'false');
});

document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-backdrop-action]');
    if (!btn) return;
    if (isToolsMenuOpen() && pchToolsWrap.contains(btn)) setToolsMenuOpen(false);

    switch (btn.dataset.backdropAction) {
        case 'fullscreen':
            window.toggleBackdropView();
            break;
        case 'settings':
            toggleSettingsMenu();
            break;
        case 'roulette':
            openCineRoulette();
            break;
        case 'trivia':
            if (typeof window.toggleChat === 'function') window.toggleChat(false);
            if (typeof window.closeSettingsMenu === 'function') window.closeSettingsMenu();
            initCineTrivia(null);
            break;
    }
});

// En pantalla completa <main> queda oculto (y con él la fila de controles del hero),
// así que la salida es este botón, visible solo en ese modo.
const fullscreenExitBtn = document.getElementById('fullscreen-exit-btn');

if (fullscreenExitBtn) {
    fullscreenExitBtn.addEventListener('click', () => window.toggleBackdropView());
}

// Evitar desplazamiento en la página al estar en vista de fondo (backdrop-view-mode) o con el menú de configuración activo
const preventDefault = (e) => {
    if (document.body.classList.contains('backdrop-view-mode')) {
        e.preventDefault();
        return;
    }
    const settingsMenu = document.getElementById('backdrop-settings-menu');
    const favSheet = document.getElementById('fav-search-sheet');
    if (settingsMenu && settingsMenu.classList.contains('active')) {
        const addonSheet = document.getElementById('addon-sheet');
        if (!settingsMenu.contains(e.target) && !(favSheet && favSheet.contains(e.target))
            && !(addonSheet && addonSheet.contains(e.target))) {
            e.preventDefault();
        }
    }
};

const preventKeys = (e) => {
    if (document.body.classList.contains('backdrop-view-mode')) {
        const keys = ['Space', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'End', 'Home'];
        if (keys.includes(e.code)) {
            e.preventDefault();
        }
        return;
    }
    const settingsMenu = document.getElementById('backdrop-settings-menu');
    if (settingsMenu && settingsMenu.classList.contains('active')) {
        const activeEl = document.activeElement;
        const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
        if (!isInput) {
            const keys = ['Space', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'End', 'Home'];
            if (keys.includes(e.code)) {
                e.preventDefault();
            }
        }
    }
};

window.addEventListener('wheel', preventDefault, { passive: false });
window.addEventListener('touchmove', preventDefault, { passive: false });
window.addEventListener('keydown', preventKeys, { passive: false });

// Settings Menu Logic
const settingsMenu = document.getElementById('backdrop-settings-menu');
const settingsCloseBtn = document.getElementById('settings-close-btn');
const bgSourceRadios = document.querySelectorAll('input[name="bg-source"]');
const bgOrderRadios = document.querySelectorAll('input[name="bg-order"]');
const bgSpeedRadios = document.querySelectorAll('input[name="bg-speed"]');

function updateFavoritesVisibility() {
    const bgSource = localStorage.getItem('bg-source') || 'theaters';
    const isFav = (bgSource === 'favorites');
    const favList = document.getElementById('settings-favorites-list');
    const favSearch = document.getElementById('settings-favorites-search');

    if (favList) favList.style.display = isFav ? 'flex' : 'none';
    if (favSearch) favSearch.style.display = isFav ? 'block' : 'none';
}

// El botón de ajustes se re-renderiza con Inicio, así que se busca en cada uso.
function setSettingsMenuOpen(open) {
    if (!settingsMenu) return;
    if (open) {
        if (typeof window.toggleChat === 'function') window.toggleChat(false);
        if (typeof window.closeCineRoulette === 'function') window.closeCineRoulette();
    }
    settingsMenu.classList.toggle('active', open);
    if (!open) {
        setFavSearchOpen(false);
        window.pcAddonSheet?.close();
    }
    // El del hero (Inicio) y el flotante del topbar (resto de las secciones)
    document.querySelectorAll('#settings-backdrop-btn, .app-topbar-settings-btn').forEach((btn) => {
        btn.classList.toggle('active', open);
        btn.setAttribute('aria-expanded', String(open));
    });
    if (open) {
        renderSettingsFavorites();
        updateOrderControlsVisibility();
        updateFavoritesVisibility();
    }
}
window.setSettingsMenuOpen = setSettingsMenuOpen;
window.closeSettingsMenu = () => setSettingsMenuOpen(false);

function toggleSettingsMenu() {
    if (!settingsMenu) return;
    setSettingsMenuOpen(!settingsMenu.classList.contains('active'));
}

if (settingsMenu) {
    document.addEventListener('click', (e) => {
        if (!settingsMenu.classList.contains('active')) return;
        // Un panel que se re-dibuja al tocarlo (chips del addon) deja el destino fuera de la página
        if (!e.target.isConnected) return;
        if (settingsMenu.contains(e.target) || e.target.closest('[data-backdrop-action="settings"]')) return;
        if (favSearchSheet && favSearchSheet.contains(e.target)) return;
        if (e.target.closest('#addon-sheet')) return;
        setSettingsMenuOpen(false);
    });
}

if (settingsCloseBtn && settingsMenu) {
    settingsCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setSettingsMenuOpen(false);
    });
}

/* Cerrar deslizando hacia abajo, igual que la hoja del chat: el tirador arrastra la
   hoja, el fondo se va aclarando y al pasar de 120px se cierra. */
function enableSheetSwipe(sheetEl, closeSheet) {
    if (!sheetEl) return;
    const handle = sheetEl.querySelector('[data-sheet-handle]');
    if (!handle) return;

    const setOverlayProgress = (value) => {
        document.body.style.setProperty('--sheet-drag-progress', String(value));
    };

    handle.addEventListener('touchstart', (e) => {
        const startY = e.touches[0].clientY;
        let currentY = startY;

        sheetEl.classList.add('sheet-dragging');

        const onMove = (moveEvent) => {
            currentY = moveEvent.touches[0].clientY;
            const dy = Math.max(0, currentY - startY);
            sheetEl.style.transform = `translateY(${dy}px)`;
            setOverlayProgress(Math.max(0, 1 - dy / 300));
            moveEvent.preventDefault();
        };

        const onEnd = () => {
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
            sheetEl.classList.remove('sheet-dragging');

            if (currentY - startY > 120) {
                sheetEl.style.transform = 'translateY(100%)';
                setOverlayProgress(0);
                setTimeout(() => {
                    closeSheet();
                    sheetEl.style.transform = '';
                    setOverlayProgress(1);
                }, 380);
            } else {
                sheetEl.style.transform = '';
                setOverlayProgress(1);
            }
        };

        document.addEventListener('touchmove', onMove, { passive: false });
        document.addEventListener('touchend', onEnd, { passive: true });
        e.preventDefault();
    }, { passive: false });
}

if (settingsMenu) {
    enableSheetSwipe(settingsMenu, () => setSettingsMenuOpen(false));
}

// --- Buscador de favoritos: ventana flotante propia, abierta desde Ajustes ---
const favSearchSheet = document.getElementById('fav-search-sheet');
const openFavSearchBtn = document.getElementById('open-fav-search-btn');

function setFavSearchOpen(open) {
    if (!favSearchSheet) return;
    favSearchSheet.classList.toggle('active', open);
    favSearchSheet.setAttribute('aria-hidden', String(!open));
    if (openFavSearchBtn) openFavSearchBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('fav-search-open', open);
    if (open && window.matchMedia('(min-width: 769px)').matches) {
        // Tras la animación de entrada, para que el foco no haga saltar la tarjeta
        setTimeout(() => document.getElementById('settings-mini-search')?.focus({ preventScroll: true }), 420);
    }
}

if (favSearchSheet) {
    openFavSearchBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        setFavSearchOpen(!favSearchSheet.classList.contains('active'));
    });
    document.getElementById('fav-search-close-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setSettingsMenuOpen(false);
    });
    document.getElementById('fav-search-back-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setFavSearchOpen(false);
    });
    enableSheetSwipe(favSearchSheet, () => setFavSearchOpen(false));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (window.pcAddonSheet?.isOpen()) window.pcAddonSheet.close();
        else if (favSearchSheet.classList.contains('active')) setFavSearchOpen(false);
        else if (settingsMenu?.classList.contains('active')) setSettingsMenuOpen(false);
    });
}

const downloadBackdropBtn = document.getElementById('download-backdrop-btn');
if (downloadBackdropBtn) {
    downloadBackdropBtn.addEventListener('click', async () => {
        if (typeof backdrops === 'undefined' || backdrops.length === 0 || !backdrops[currentBackdropIndex]) {
            return;
        }

        const originalText = downloadBackdropBtn.innerHTML;
        downloadBackdropBtn.disabled = true;
        downloadBackdropBtn.innerHTML = `
			<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line></svg>
			<span>Descargando…</span>
		`;

        try {
            const backdrop = backdrops[currentBackdropIndex];
            const url = backdrop.url;
            const title = backdrop.title || 'backdrop';
            const cleanTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
            const filename = `${cleanTitle}_backdrop.jpg`;

            const response = await fetch(url);
            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);

            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            URL.revokeObjectURL(blobUrl);
        } catch (error) {
            console.error('Download failed', error);
            const backdrop = backdrops[currentBackdropIndex];
            window.open(backdrop.url, '_blank');
        } finally {
            downloadBackdropBtn.disabled = false;
            downloadBackdropBtn.innerHTML = originalText;
        }
    });
}

if (bgSourceRadios.length > 0) {
    const currentSource = localStorage.getItem('bg-source') || 'theaters';
    bgSourceRadios.forEach(radio => {
        if (radio.value === currentSource) {
            radio.checked = true;
        }
        radio.addEventListener('change', (e) => {
            localStorage.setItem('bg-source', e.target.value);
            if (document.body.classList.contains('tabs-active')) {
                fetchLatestBackdrops();
            }
            updateFavoritesVisibility();
        });
    });
    updateFavoritesVisibility();
}

if (bgOrderRadios.length > 0) {
    const currentOrder = localStorage.getItem('backdrop-order') || 'default';
    bgOrderRadios.forEach(radio => {
        if (radio.value === currentOrder) {
            radio.checked = true;
        }
        radio.addEventListener('change', (e) => {
            localStorage.setItem('backdrop-order', e.target.value);
            applyBackdropOrdering();
            initCarousel();
        });
    });
}

if (bgSpeedRadios.length > 0) {
	// Tiempos preestablecidos (15/30/45s) o uno personalizado, guardado siempre en ms
	const SPEED_PRESETS = ['15000', '30000', '45000'];
	const SPEED_MIN_S = 3;
	const SPEED_MAX_S = 3600;
	const customRow = document.getElementById('backdrop-speed-custom');
	const currentSpeed = localStorage.getItem('backdrop-speed') || '30000';
	const isCustom = !SPEED_PRESETS.includes(currentSpeed);

	const setCustomVisible = (visible) => {
		if (customRow) customRow.hidden = !visible;
	};

	// --- Scroll Wheel Picker ---
	const PICKER_VALUES = [
		3, 5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 180, 240, 300, 360, 420, 480, 540,
		600, 900, 1200, 1500, 1800, 2400, 3000, 3600
	];
	const ITEM_H = 48; // px, matches CSS --picker-item-h
	const picker = document.getElementById('speed-scroll-picker');
	const track = document.getElementById('speed-scroll-track');
	let pickerIndex = 0;
	let isDragging = false;
	let dragStartY = 0;
	let dragStartOffset = 0;
	let currentOffset = 0;
	let velocity = 0;
	let lastDragY = 0;
	let lastDragTime = 0;
	let momentumRaf = null;

	function buildPickerItems() {
		if (!track) return;
		track.innerHTML = PICKER_VALUES.map((v, i) =>
			`<div class="scroll-picker__item" data-index="${i}" role="option">${v}</div>`
		).join('');
	}

	function setPickerIndex(idx, animate = true) {
		idx = Math.max(0, Math.min(PICKER_VALUES.length - 1, idx));
		pickerIndex = idx;
		currentOffset = -idx * ITEM_H;
		if (track) {
			track.style.transition = animate
				? 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)'
				: 'none';
			track.style.transform = `translateY(${ITEM_H + currentOffset}px)`;
		}
		// Update selected class
		track?.querySelectorAll('.scroll-picker__item').forEach((el, i) => {
			el.classList.toggle('is-selected', i === idx);
			el.setAttribute('aria-selected', i === idx ? 'true' : 'false');
		});
	}

	function applyPickerValue() {
		const seconds = PICKER_VALUES[pickerIndex];
		const ms = String(seconds * 1000);
		if (localStorage.getItem('backdrop-speed') !== ms) {
			localStorage.setItem('backdrop-speed', ms);
			initCarousel();
		}
	}

	function snapToNearest() {
		const nearest = Math.round(-currentOffset / ITEM_H);
		setPickerIndex(nearest);
		applyPickerValue();
	}

	function findClosestIndex(seconds) {
		let closest = 0;
		let minDiff = Infinity;
		PICKER_VALUES.forEach((v, i) => {
			const diff = Math.abs(v - seconds);
			if (diff < minDiff) { minDiff = diff; closest = i; }
		});
		return closest;
	}

	// Build items and set initial value
	buildPickerItems();
	if (isCustom) {
		const savedSeconds = Math.round(parseInt(currentSpeed, 10) / 1000) || 60;
		setPickerIndex(findClosestIndex(savedSeconds), false);
	} else {
		setPickerIndex(findClosestIndex(30), false);
	}
	setCustomVisible(isCustom);

	// --- Touch / Mouse drag ---
	function onDragStart(y) {
		if (momentumRaf) { cancelAnimationFrame(momentumRaf); momentumRaf = null; }
		isDragging = true;
		dragStartY = y;
		dragStartOffset = currentOffset;
		velocity = 0;
		lastDragY = y;
		lastDragTime = performance.now();
		picker?.classList.add('is-dragging');
	}

	function onDragMove(y) {
		if (!isDragging) return;
		const delta = y - dragStartY;
		const now = performance.now();
		const dt = now - lastDragTime;
		if (dt > 0) velocity = (y - lastDragY) / dt;
		lastDragY = y;
		lastDragTime = now;
		currentOffset = dragStartOffset + delta;
		// Clamp with rubber-band effect
		const minOff = -(PICKER_VALUES.length - 1) * ITEM_H;
		if (currentOffset > 0) currentOffset *= 0.3;
		else if (currentOffset < minOff) currentOffset = minOff + (currentOffset - minOff) * 0.3;
		if (track) {
			track.style.transition = 'none';
			track.style.transform = `translateY(${ITEM_H + currentOffset}px)`;
		}
	}

	function onDragEnd() {
		if (!isDragging) return;
		isDragging = false;
		picker?.classList.remove('is-dragging');
		// Momentum fling
		if (Math.abs(velocity) > 0.3) {
			const fling = velocity * 120; // momentum distance
			currentOffset += fling;
		}
		snapToNearest();
	}

	if (picker) {
		// Mouse events
		picker.addEventListener('mousedown', (e) => { e.preventDefault(); onDragStart(e.clientY); });
		window.addEventListener('mousemove', (e) => { if (isDragging) { e.preventDefault(); onDragMove(e.clientY); } });
		window.addEventListener('mouseup', () => onDragEnd());

		// Touch events
		picker.addEventListener('touchstart', (e) => { onDragStart(e.touches[0].clientY); }, { passive: true });
		picker.addEventListener('touchmove', (e) => { e.preventDefault(); onDragMove(e.touches[0].clientY); }, { passive: false });
		picker.addEventListener('touchend', () => onDragEnd());

		// Mouse wheel
		picker.addEventListener('wheel', (e) => {
			e.preventDefault();
			const direction = e.deltaY > 0 ? 1 : -1;
			setPickerIndex(pickerIndex + direction);
			applyPickerValue();
		}, { passive: false });

		// Keyboard
		picker.addEventListener('keydown', (e) => {
			if (e.key === 'ArrowUp') { e.preventDefault(); setPickerIndex(pickerIndex - 1); applyPickerValue(); }
			else if (e.key === 'ArrowDown') { e.preventDefault(); setPickerIndex(pickerIndex + 1); applyPickerValue(); }
		});
	}

	bgSpeedRadios.forEach(radio => {
		radio.checked = isCustom ? radio.value === 'custom' : radio.value === currentSpeed;
		radio.addEventListener('change', (e) => {
			if (e.target.value === 'custom') {
				setCustomVisible(true);
				applyPickerValue();
				picker?.focus({ preventScroll: true });
				return;
			}
			setCustomVisible(false);
			localStorage.setItem('backdrop-speed', e.target.value);
			initCarousel();
		});
	});
}

// ---------- Por ver (lista para ver más tarde; se sincroniza con la cuenta y llega a Stremio) ----------
const WATCH_KEY = 'pcPorVer';

function readWatchlist() {
    try { return JSON.parse(localStorage.getItem(WATCH_KEY) || '[]') || []; } catch { return []; }
}

function isInWatchlist(id, mediaType) {
    return readWatchlist().some(w => w.id == id && (w.media_type || 'movie') === (mediaType || 'movie'));
}

function setWatchBtnState(btn, on) {
    if (!btn) return;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    const label = on ? 'Quitar de Por ver' : 'Agregar a Por ver';
    btn.title = label;
    btn.setAttribute('aria-label', label);
}

function toggleWatchlist(item, btnEl) {
    const list = readWatchlist();
    const type = item.media_type || 'movie';
    const i = list.findIndex(w => w.id == item.id && (w.media_type || 'movie') === type);
    if (i >= 0) list.splice(i, 1);
    else list.push({ id: item.id, title: item.title, poster_path: item.poster_path || null, media_type: type });
    localStorage.setItem(WATCH_KEY, JSON.stringify(list));
    setWatchBtnState(btnEl, i < 0);
}

// Si la cuenta trae cambios mientras la ficha está abierta
window.addEventListener('pc-watchlist-change', () => {
    const btn = document.getElementById('watch-btn');
    if (btn) setWatchBtnState(btn, isInWatchlist(btn.dataset.id, btn.dataset.type));
});

function isFavorite(id) {
    let favs = JSON.parse(localStorage.getItem('postCreditsFavs') || '[]');
    return favs.some(f => f.id == id);
}

function toggleFavorite(movieData, btnEl) {
    let favs = JSON.parse(localStorage.getItem('postCreditsFavs') || '[]');
    const index = favs.findIndex(f => f.id == movieData.id);
    if (index >= 0) {
        favs.splice(index, 1);
        if (btnEl) btnEl.classList.remove('active');
    } else {
        favs.push(movieData);
        if (btnEl) btnEl.classList.add('active');
    }
    localStorage.setItem('postCreditsFavs', JSON.stringify(favs));

    // If currently showing favorites on the dashboard (tabs-active), refresh backdrops
    if (localStorage.getItem('bg-source') === 'favorites' && document.body.classList.contains('tabs-active')) {
        fetchLatestBackdrops();
    }
}

function makeFavoritesReorderable(container) {
    if (container.dataset.reorderableAttached === 'true') return;
    container.dataset.reorderableAttached = 'true';

    let draggingElement = null;
    let dragTimeout = null;
    let startX = 0;
    let startY = 0;
    let isDragActive = false;
    let wasDragged = false;

    // Prevent default browser image dragging ghosts (crucial for desktop mouse dragging)
    container.addEventListener('dragstart', (e) => {
        if (e.target.closest('.fav-drag-item')) {
            e.preventDefault();
        }
    });

    // Prevent browser context menu (long press options) on mobile/desktop
    container.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.fav-drag-item')) {
            e.preventDefault();
        }
    });

    // Click listener to load clicked movie title into search input
    container.addEventListener('click', (e) => {
        const item = e.target.closest('.fav-drag-item');
        if (!item) return;

        if (wasDragged) {
            wasDragged = false;
            return;
        }

        const title = item.getAttribute('title');
        const searchInput = document.getElementById('search-query');
        if (searchInput && title) {
            searchInput.value = title;
            searchInput.dispatchEvent(new Event('input'));

            setSettingsMenuOpen(false);
        }
    });

    // 1. DESKTOP/MOUSE DRAG LOGIC (via MouseEvents)
    const onMouseMove = (e) => {
        if (!draggingElement) return;

        if (!isDragActive) {
            const deltaX = Math.abs(e.clientX - startX);
            const deltaY = Math.abs(e.clientY - startY);
            if (deltaX > 5 || deltaY > 5) {
                isDragActive = true;
                wasDragged = true;
                draggingElement.classList.add('dragging');
            }
            return;
        }

        const clientX = e.clientX;
        const siblings = [...container.querySelectorAll('.fav-drag-item:not(.dragging)')];
        const nextSibling = siblings.find(sibling => {
            const rect = sibling.getBoundingClientRect();
            return clientX < rect.left + rect.width / 2;
        });

        if (nextSibling) {
            container.insertBefore(draggingElement, nextSibling);
        } else {
            container.appendChild(draggingElement);
        }

        const containerRect = container.getBoundingClientRect();
        if (clientX < containerRect.left + 40) {
            container.scrollLeft -= 8;
        } else if (clientX > containerRect.right - 40) {
            container.scrollLeft += 8;
        }
    };

    const onMouseUp = () => {
        if (draggingElement && isDragActive) {
            draggingElement.classList.remove('dragging');
            saveNewFavoritesOrder();
        }
        draggingElement = null;
        isDragActive = false;
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
    };

    container.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const item = e.target.closest('.fav-drag-item');
        if (!item) return;

        draggingElement = item;
        startX = e.clientX;
        startY = e.clientY;
        isDragActive = false;
        wasDragged = false;

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    });

    // 2. MOBILE/TOUCH DRAG LOGIC (via TouchEvents to bypass PointerEvent bugs)
    container.addEventListener('touchstart', (e) => {
        const item = e.target.closest('.fav-drag-item');
        if (!item) return;

        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        draggingElement = item;
        isDragActive = false;
        wasDragged = false;

        dragTimeout = setTimeout(() => {
            isDragActive = true;
            wasDragged = true;
            item.classList.add('dragging');
            if (navigator.vibrate) {
                navigator.vibrate(30);
            }
        }, 250);
    });

    container.addEventListener('touchmove', (e) => {
        if (!draggingElement) return;

        const touch = e.touches[0];
        const clientX = touch.clientX;
        const clientY = touch.clientY;

        if (!isDragActive) {
            const deltaX = Math.abs(clientX - startX);
            const deltaY = Math.abs(clientY - startY);
            if (deltaX > 15 || deltaY > 15) {
                clearTimeout(dragTimeout);
                draggingElement = null;
            }
            return;
        }

        // Prevent container scrolling/panning while dragging is active
        e.preventDefault();

        const siblings = [...container.querySelectorAll('.fav-drag-item:not(.dragging)')];
        const nextSibling = siblings.find(sibling => {
            const rect = sibling.getBoundingClientRect();
            return clientX < rect.left + rect.width / 2;
        });

        if (nextSibling) {
            container.insertBefore(draggingElement, nextSibling);
        } else {
            container.appendChild(draggingElement);
        }

        const containerRect = container.getBoundingClientRect();
        if (clientX < containerRect.left + 40) {
            container.scrollLeft -= 8;
        } else if (clientX > containerRect.right - 40) {
            container.scrollLeft += 8;
        }
    }, { passive: false });

    const endTouchDrag = () => {
        clearTimeout(dragTimeout);
        if (draggingElement && isDragActive) {
            draggingElement.classList.remove('dragging');
            saveNewFavoritesOrder();
        }
        draggingElement = null;
        isDragActive = false;
    };

    container.addEventListener('touchend', endTouchDrag);
    container.addEventListener('touchcancel', endTouchDrag);
}

function saveNewFavoritesOrder() {
    const container = document.getElementById('settings-favorites-list');
    if (!container) return;

    const items = [...container.querySelectorAll('.fav-drag-item')];
    const newOrderIds = items.map(item => item.dataset.id);

    let favs = JSON.parse(localStorage.getItem('postCreditsFavs') || '[]');

    const reorderedFavs = [];
    newOrderIds.forEach(id => {
        const found = favs.find(f => f.id == id);
        if (found) reorderedFavs.push(found);
    });

    localStorage.setItem('postCreditsFavs', JSON.stringify(reorderedFavs));

    if (localStorage.getItem('bg-source') === 'favorites' && document.body.classList.contains('tabs-active')) {
        fetchLatestBackdrops();
    }
}

function renderSettingsFavorites() {
    const favList = document.getElementById('settings-favorites-list');
    if (!favList) return;
    const favs = JSON.parse(localStorage.getItem('postCreditsFavs') || '[]');

    if (favs.length === 0) {
        favList.innerHTML = '<p class="settings-favorites-empty">Todavía no tenés favoritos. Buscá arriba para agregar.</p>';
        return;
    }

    favList.innerHTML = favs.map(f => {
        const poster = f.poster_path ? `https://image.tmdb.org/t/p/w200${f.poster_path}` : (f.backdrop_path ? `https://image.tmdb.org/t/p/w200${f.backdrop_path}` : 'https://via.placeholder.com/150x225?text=No+Poster');
        return `<img src="${poster}" title="${f.title}" alt="${f.title}" data-id="${f.id}" class="fav-drag-item" draggable="false">`;
    }).join('');

    makeFavoritesReorderable(favList);
}

let miniSearchTimeout;
let miniSearchResults = [];
const miniSearchInput = document.getElementById('settings-mini-search');
if (miniSearchInput) {
    miniSearchInput.addEventListener('input', (e) => {
        const query = e.target.value.trim();
        clearTimeout(miniSearchTimeout);
        const resultsContainer = document.getElementById('settings-mini-results');

        if (!query) {
            resultsContainer.innerHTML = '';
            return;
        }

        miniSearchTimeout = setTimeout(async () => {
            try {
                const lang = PC_LANG;
                const searchRes = await fetch(`https://api.themoviedb.org/3/search/multi?api_key=${TMDB_API_KEY}&language=${lang}&query=${encodeURIComponent(query)}&page=1`);
                const searchData = await searchRes.json();

                if (searchData.results && searchData.results.length > 0) {
                    miniSearchResults = searchData.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv');

                    resultsContainer.innerHTML = miniSearchResults.map(item => {
                        const title = item.title || item.name;
                        const poster = item.poster_path ? `https://image.tmdb.org/t/p/w200${item.poster_path}` : 'https://via.placeholder.com/40x60?text=?';
                        const isFav = isFavorite(item.id);

                        return `
                            <div class="fav-search-row">
                                <img src="${poster}" alt="" class="fav-search-row__poster" loading="lazy">
                                <div class="fav-search-row__info">
                                    <p class="fav-search-row__title" title="${title}">${title}</p>
                                    <p class="fav-search-row__type">${item.media_type === 'movie' ? 'Movie' : 'TV Show'}${(item.release_date || item.first_air_date) ? ` · ${(item.release_date || item.first_air_date).split('-')[0]}` : ''}</p>
                                </div>
                                <button class="mini-fav-btn fav-btn ${isFav ? 'active' : ''}" data-id="${item.id}" aria-label="${isFav ? 'Remove from' : 'Add to'} favorites">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
                                </button>
                            </div>
                        `;
                    }).join('');

                    resultsContainer.querySelectorAll('.mini-fav-btn').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const id = btn.dataset.id;
                            const movie = miniSearchResults.find(m => m.id == id);
                            if (movie) {
                                const movieData = {
                                    id: movie.id,
                                    title: movie.title || movie.name,
                                    backdrop_path: movie.backdrop_path,
                                    poster_path: movie.poster_path,
                                    media_type: movie.media_type
                                };
                                toggleFavorite(movieData, btn);
                                renderSettingsFavorites();
                                const mainFavBtn = document.getElementById('fav-btn');
                                if (mainFavBtn && mainFavBtn.dataset.id == id) {
                                    isFavorite(id) ? mainFavBtn.classList.add('active') : mainFavBtn.classList.remove('active');
                                }
                            }
                        });
                    });
                } else {
                    resultsContainer.innerHTML = '<p class="fav-search-empty">No results found.</p>';
                }
            } catch (err) {
                console.error(err);
            }
        }, 400);
    });
}

// --- Dynamic Main Content ---
// --- Slideshow de imágenes en las tarjetas de Películas & Series ---
// Póster principal, luego pósters alternativos y fotogramas (backdrops) de la película.
const CARD_SLIDES_MAX = 5;

function buildCardSlides(item, posterPath, featured = false) {
    const images = item.details?.images || {};
    const mainBackdrop = item.details?.backdrop_path || item.backdrop_path;

    // Galería de fotogramas de la película (no solo la portada)
    const stills = [];
    const addStill = (path) => {
        if (path && !stills.includes(path)) stills.push(path);
    };
    (images.backdrops || []).forEach(img => addStill(img.file_path));
    addStill(mainBackdrop);

    if (featured && stills.length) {
        return stills.slice(0, CARD_SLIDES_MAX).map(path => `https://image.tmdb.org/t/p/w1280${path}`);
    }

    // Tarjeta normal: arranca con el póster (para reconocerla) y luego recorre la galería;
    // si no hay fotogramas, usa pósters alternativos.
    const slides = [];
    if (posterPath) slides.push(`https://image.tmdb.org/t/p/w342${posterPath}`);
    stills.slice(0, CARD_SLIDES_MAX - slides.length).forEach(path => {
        slides.push(`https://image.tmdb.org/t/p/w780${path}`);
    });
    if (slides.length < 2) {
        (images.posters || []).forEach(img => {
            const url = `https://image.tmdb.org/t/p/w342${img.file_path}`;
            if (slides.length < CARD_SLIDES_MAX && !slides.includes(url)) slides.push(url);
        });
    }
    return slides;
}

function advanceCardSlideshow(wrapper) {
    const slides = wrapper.querySelectorAll('.card-slide');
    if (slides.length < 2) return;
    const current = [...slides].findIndex(s => s.classList.contains('is-active'));
    const nextIndex = (current + 1) % slides.length;
    const next = slides[nextIndex];

    const show = () => {
        slides[current].classList.remove('is-active');
        next.classList.add('is-active');
        wrapper.querySelectorAll('.card-slide-dots span').forEach((dot, i) => {
            dot.classList.toggle('is-active', i === nextIndex);
        });
        // Precarga la siguiente para que el próximo cambio no parpadee
        const after = slides[(nextIndex + 1) % slides.length];
        if (after.dataset.src && !after.src) after.src = after.dataset.src;
    };

    if (next.dataset.src && !next.src) {
        next.src = next.dataset.src;
        next.decode ? next.decode().then(show, show) : next.addEventListener('load', show, { once: true });
    } else {
        show();
    }
}

(function startCardSlideshows() {

    const TICK_MS = 1200; // cada tarjeta cambia cada 3 ticks, escalonadas en tres oleadas
    let tick = 0;

    setInterval(() => {
        if (document.hidden || document.body.classList.contains('backdrop-view-mode')) return;
        if ((document.body.dataset.activeTab || 'home') !== 'media') return;

        tick++;
        const vh = window.innerHeight;
        document.querySelectorAll('#tab-panel-media [data-slideshow]').forEach((wrapper, i) => {
            if ((tick + i) % 3 !== 0) return;
            if (wrapper.matches(':hover')) return;
            const rect = wrapper.getBoundingClientRect();
            if (rect.bottom < 0 || rect.top > vh) return;
            advanceCardSlideshow(wrapper);
        });
    }, TICK_MS);
})();

async function renderSection(endpoint, containerId, params = '') {
    const container = document.getElementById(containerId);
    if (!container) return;

    try {
        const lang = PC_LANG;
        const response = await fetch(`https://api.themoviedb.org/3/${endpoint}?api_key=${TMDB_API_KEY}&language=${lang}${params}`);
        const data = await response.json();

        if (data.results) {
            const validItems = data.results.filter(item => item.poster_path || item.profile_path).slice(0, 12);

            const isHorizontal = containerId !== 'trending-people-list';

            // Parallel details fetch for every card — no more "Show More" defer/pagination
            let detailedInitialItems = [];
            if (isHorizontal) {
                detailedInitialItems = await Promise.all(validItems.map(async (item) => {
                    const type = item.media_type || (endpoint.includes('tv') ? 'tv' : 'movie');
                    try {
                        // images (sin idioma o en inglés) alimenta el slideshow del póster de la tarjeta
                        const res = await fetch(`https://api.themoviedb.org/3/${type}/${item.id}?api_key=${TMDB_API_KEY}&language=en-US&append_to_response=credits,images&include_image_language=null,en,es`);
                        const details = await res.json();
                        return { ...item, details, type };
                    } catch (err) {
                        console.error("Error fetching detailed info", err);
                        return { ...item, type };
                    }
                }));
            } else {
                detailedInitialItems = validItems.map(item => ({ ...item, type: 'person' }));
            }

            const generateCardHTML = (item, index) => {
                const title = item.title || item.name;
                const posterPath = item.poster_path || item.profile_path;
                const poster = posterPath ? `https://image.tmdb.org/t/p/w342${posterPath}` : '';
                const type = item.type;

                if (isHorizontal) {
                    const overview = item.details?.overview || item.overview || 'No description available.';
                    const backdropPath = item.details?.backdrop_path || item.backdrop_path || '';
                    const rating = item.details?.vote_average || item.vote_average || 0;
                    const ratingPercent = Math.round(rating * 10);
                    const ratingText = rating > 0 ? rating.toFixed(1) : 'NR';

                    let metaLine = '';
                    if (type === 'movie') {
                        const director = item.details?.credits?.crew?.find(person => person.job === 'Director');
                        if (director) {
                            metaLine = `Directed by: ${director.name}`;
                        } else {
                            const date = item.release_date || item.first_air_date;
                            const year = date ? date.split('-')[0] : '';
                            metaLine = year ? `Released: ${year}` : '';
                        }
                    } else if (type === 'tv') {
                        const creators = item.details?.created_by;
                        if (creators && creators.length > 0) {
                            metaLine = `Created by: ${creators.map(c => c.name).join(', ')}`;
                        } else {
                            const date = item.first_air_date || item.release_date;
                            const year = date ? date.split('-')[0] : '';
                            metaLine = year ? `First Aired: ${year}` : '';
                        }
                    }

                    let genreTags = '';
                    if (item.details?.genres) {
                        genreTags = item.details.genres.slice(0, 2).map(g => `
                            <span class="genre-badge">${g.name}</span>
                        `).join('');
                    }

                    const backdropUrl = backdropPath ? `https://image.tmdb.org/t/p/w780${backdropPath}` : '';
                    // La primera tarjeta es el destacado horizontal: prioriza fotogramas
                    const slides = buildCardSlides(item, posterPath, index === 0);

                    return `
                        <div class="media-card-horizontal" data-id="${item.id}" data-type="${type}" data-title="${title.replace(/"/g, '&quot;')}">
                            <div class="card-backdrop" style="background-image: url(${backdropUrl});"></div>
                            <div class="card-overlay"></div>
                            
                            <div class="card-poster-wrapper"${slides.length > 1 ? ' data-slideshow' : ''}>
                                <img src="${slides[0] || poster}" alt="${title}" class="card-poster card-slide is-active" loading="lazy">
                                ${slides.slice(1).map(url => `<img data-src="${url}" alt="" aria-hidden="true" class="card-poster card-slide" decoding="async">`).join('')}
                                ${slides.length > 1 ? `<div class="card-slide-dots" aria-hidden="true">${slides.map((_, i) => `<span${i === 0 ? ' class="is-active"' : ''}></span>`).join('')}</div>` : ''}
                            </div>
                            
                            <div class="card-content">
                                <h3 class="card-title">${title}</h3>
                                ${metaLine ? `<p class="card-meta-line">${metaLine}</p>` : ''}
                                <p class="card-overview">${overview}</p>
                                <div class="card-genres">
                                    ${genreTags}
                                </div>
                            </div>
                            
                            <div class="card-rating-wrapper">
                                <div class="rating-circle-container">
                                    <svg class="rating-svg" viewBox="0 0 36 36">
                                        <path class="rating-circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                                        <path class="rating-circle" stroke-dasharray="${ratingPercent}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                                    </svg>
                                    <div class="rating-number">${ratingText}</div>
                                </div>
                                <span class="rating-source" title="Nota de los usuarios de TMDB">TMDB</span>
                            </div>
                        </div>
                    `;
                } else {
                    let extraInfo = '';
                    const knownFor = item.known_for_department ? item.known_for_department : 'Acting';
                    extraInfo = `<p class="media-card-extra">${knownFor}</p>`;

                    return `
                        <div class="media-card" data-id="${item.id}" data-type="${type}" data-title="${title.replace(/"/g, '&quot;')}">
                            <img src="${poster}" alt="${title}" loading="lazy">
                            <div class="title-overlay">
                                <span class="media-card-title">${title}</span>
                                ${extraInfo}
                            </div>
                        </div>
                    `;
                }
            };

            container.innerHTML = detailedInitialItems.map(generateCardHTML).join('');

            const attachListenerToCard = (card) => {
                card.addEventListener('click', async () => {
                    const id = card.dataset.id;
                    const type = card.dataset.type;
                    const title = card.dataset.title;

                    if (searchInput) {
                        searchInput.value = title;
                    }

                    saveCurrentState();
                    window.scrollTo({ top: 30, behavior: 'smooth' });

                    try {
                        const lang = PC_LANG;
                        if (type === 'person') {
                            const detailsRes = await fetch(`https://api.themoviedb.org/3/person/${id}?api_key=${TMDB_API_KEY}&language=${lang}&append_to_response=combined_credits,external_ids`);
                            const details = await detailsRes.json();
                            renderPersonDetails(details);
                        } else {
                            const detailsRes = await fetch(`https://api.themoviedb.org/3/${type}/${id}?api_key=${TMDB_API_KEY}&language=${lang}&append_to_response=credits,external_ids,videos,images,watch/providers`);
                            const details = await detailsRes.json();
                            renderMovieDetails(details, type);
                        }
                    } catch (err) {
                        console.error(err);
                    }
                });
            };

            const cardsSelector = isHorizontal ? '.media-card-horizontal' : '.media-card';
            container.querySelectorAll(cardsSelector).forEach(attachListenerToCard);
        }
    } catch (error) {
        console.error("Error al cargar la sección " + containerId, error);
    }
}

const industryNewsData = [
    {
        category: "Production",
        date: "June 9, 2026",
        title: "Spider-Man 4 Begins Production: Tom Holland Returns",
        description: "Sony Pictures and Marvel Studios have officially kicked off filming for Spider-Man 4. Tom Holland and Zendaya are back, with Destin Daniel Cretton stepping in as director for this new trilogy opener.",
        image: "https://images.unsplash.com/photo-1635805737707-575885ab0820?q=80&w=600&auto=format&fit=crop",
        link: "https://www.themoviedb.org/movie/939243-spider-man-4"
    },
    {
        category: "Release Date",
        date: "June 8, 2026",
        title: "Dune: Messiah Target Release Set for December 2026",
        description: "Warner Bros. has added a Denis Villeneuve event film to its December 2026 release calendar. Insiders confirm this is Dune: Messiah, which will wrap up Paul Atreides' story.",
        image: "https://images.unsplash.com/photo-1534447677768-be436bb09401?q=80&w=600&auto=format&fit=crop",
        link: "https://www.themoviedb.org/search?query=dune"
    },
    {
        category: "Streaming",
        date: "June 6, 2026",
        title: "Wednesday Season 2 Teaser: Jenna Ortega Returns to Nevermore",
        description: "Netflix has dropped the first teaser trailer for Wednesday Season 2. Jenna Ortega returns as Wednesday Addams, dealing with new mysteries, new teachers, and more gothic mayhem.",
        image: "https://images.unsplash.com/photo-1509248961158-e54f6934749c?q=80&w=600&auto=format&fit=crop",
        link: "https://www.themoviedb.org/tv/119051-wednesday"
    },
    {
        category: "Casting",
        date: "June 4, 2026",
        title: "Christopher Nolan's Next Epic Adds Robert Pattinson and Lupita Nyong'o",
        description: "Universal Pictures is rounding out the stellar cast of Christopher Nolan's top-secret next feature film. Robert Pattinson and Lupita Nyong'o are the latest to join alongside Matt Damon.",
        image: "https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?q=80&w=600&auto=format&fit=crop",
        link: "https://www.themoviedb.org/person/11288-christopher-nolan"
    }
];

// Placeholder cards shown while a section is still fetching.
function renderSkeletons(container, count, variant) {
    if (!container) return;
    container.innerHTML = Array.from({ length: count }).map(() => `
        <div class="skeleton-card skeleton-card--${variant}">
            <div class="skeleton-block skeleton-card__media"></div>
            <div class="skeleton-card__body">
                <div class="skeleton-block skeleton-line skeleton-line--meta"></div>
                <div class="skeleton-block skeleton-line skeleton-line--title"></div>
                <div class="skeleton-block skeleton-line"></div>
                <div class="skeleton-block skeleton-line"></div>
                <div class="skeleton-block skeleton-line skeleton-line--short"></div>
            </div>
        </div>
    `).join('');
}

function estimateReadingTime(text) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 200));
}

async function loadIndustryNews() {
    const container = document.getElementById('industry-news-list');
    if (!container) return;

    container.className = "news-grid-home";
    renderSkeletons(container, 6, 'news');

    let newsList = industryNewsData;

    try {
        const res = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=https%3A%2F%2Fvariety.com%2Fv%2Ffilm%2Ffeed%2F`);
        if (res.ok) {
            const feedData = await res.json();
            if (feedData.items && feedData.items.length > 0) {
                newsList = feedData.items.slice(0, 10).map(item => {
                    const category = item.categories && item.categories.length > 0 ? item.categories[0] : "Cinema";

                    let formattedDate = item.pubDate;
                    try {
                        const dateObj = new Date(item.pubDate);
                        formattedDate = dateObj.toLocaleDateString(PC_LANG, {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric'
                        });
                    } catch (e) {
                        console.error(e);
                    }

                    let cleanDesc = item.description || "";
                    cleanDesc = cleanDesc.replace(/<[^>]*>/g, '');
                    cleanDesc = cleanDesc.replace(/\[\u2026\]/g, '...');

                    return {
                        category: category,
                        date: formattedDate,
                        title: item.title,
                        description: cleanDesc,
                        image: item.thumbnail || item.enclosure?.link || 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=600&auto=format&fit=crop',
                        link: item.link,
                        author: item.author || '',
                        source: feedData.feed?.title || 'Variety',
                        tags: (item.categories || []).slice(0, 3)
                    };
                });
            }
        }
    } catch (err) {
        console.warn("Failed to fetch external news feed, falling back to local news", err);
    }

    container.className = "news-grid-home";
    currentNewsList = newsList;
    container.innerHTML = newsList.map((news, index) => {
        const tags = (news.tags || []).filter(t => t && t !== news.category);
        const readMins = estimateReadingTime(news.description);
        return `
        <article class="news-card-home" data-news-index="${index}" tabindex="0" role="button" aria-label="Read article: ${escapeAttr(news.title)}">
            <div class="news-card-image" style="background-image: url('${news.image}')">
                <span class="news-card-category">${news.category}</span>
            </div>
            <div class="news-card-content">
                <div class="news-card-meta">
                    <span class="news-card-source">${news.source || 'PostCredits'}</span>
                    <span class="news-card-dot">•</span>
                    <span class="news-card-date">${news.date}</span>
                    <span class="news-card-dot">•</span>
                    <span class="news-card-read">${readMins} min de lectura</span>
                </div>
                <h3 class="news-card-title">${news.title}</h3>
                <p class="news-card-description">${news.description}</p>
                ${tags.length ? `<div class="news-card-tags">${tags.map(t => `<span class="news-tag">${t}</span>`).join('')}</div>` : ''}
                <div class="news-card-footer">
                    ${news.author ? `<span class="news-card-author">Por ${news.author}</span>` : '<span class="news-card-author"></span>'}
                    <span class="news-card-readmore">Leer nota →</span>
                </div>
            </div>
        </article>
    `;
    }).join('');

    container.querySelectorAll('.news-card-home[data-news-index]').forEach(card => {
        const open = () => openNewsReader(currentNewsList[Number(card.dataset.newsIndex)]);
        card.addEventListener('click', open);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                open();
            }
        });
    });

    const nextEl = container.nextElementSibling;
    if (nextEl && nextEl.classList.contains('expand-btn-container')) {
        nextEl.remove();
    }
}

// --- Lector de noticias dentro de la web ---
// El RSS solo trae un extracto; el texto completo sale de la API REST de WordPress del
// medio (Variety la expone con CORS abierto). El HTML recibido se reconstruye con una
// lista blanca de etiquetas antes de insertarlo.
let currentNewsList = [];
let newsReaderRequest = 0;

function escapeAttr(value) {
    return String(value || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHTML(value) {
    return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function getWordPressPostApi(link) {
    try {
        const url = new URL(link);
        const match = url.pathname.match(/-(\d{6,})\/?$/);
        if (!match) return null;
        return `${url.origin}/wp-json/wp/v2/posts/${match[1]}?_fields=content,title`;
    } catch (e) {
        return null;
    }
}

function sanitizeArticleHTML(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ALLOWED = new Set(['P', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'STRONG', 'EM', 'B', 'I', 'A', 'IMG', 'FIGURE', 'FIGCAPTION', 'BR']);
    const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'NOSCRIPT', 'FORM', 'BUTTON', 'SVG', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'INPUT', 'SELECT', 'TEXTAREA']);
    const out = document.createElement('div');

    const toSafeUrl = (value) => {
        try {
            const url = new URL(value, baseUrl);
            return (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
        } catch (e) {
            return null;
        }
    };

    const walk = (node, parent) => {
        node.childNodes.forEach(child => {
            if (child.nodeType === Node.TEXT_NODE) {
                parent.appendChild(document.createTextNode(child.textContent));
                return;
            }
            if (child.nodeType !== Node.ELEMENT_NODE || DROP.has(child.tagName)) return;
            if (!ALLOWED.has(child.tagName)) {
                walk(child, parent); // desenvuelve contenedores (div, span, section...)
                return;
            }

            const el = document.createElement(child.tagName.toLowerCase());
            if (child.tagName === 'A') {
                const href = toSafeUrl(child.getAttribute('href') || '');
                if (href) {
                    el.href = href;
                    el.target = '_blank';
                    el.rel = 'noopener noreferrer';
                }
            } else if (child.tagName === 'IMG') {
                const src = toSafeUrl(child.getAttribute('data-lazy-src') || child.getAttribute('src') || '');
                if (!src) return;
                el.src = src;
                el.alt = child.getAttribute('alt') || '';
                el.loading = 'lazy';
                el.decoding = 'async';
                parent.appendChild(el);
                return;
            }

            walk(child, el);
            if (child.tagName !== 'BR' && !el.textContent.trim() && !el.querySelector('img')) return;
            parent.appendChild(el);
        });
    };

    walk(doc.body, out);
    return out;
}

function renderNewsReaderShell(news) {
    const scroll = document.getElementById('news-reader-scroll');
    const readMins = estimateReadingTime(news.description);
    const tags = (news.tags || []).filter(t => t && t !== news.category);
    document.getElementById('news-reader-source').textContent = news.source || 'PostCredits';
    document.getElementById('news-reader-category').textContent = news.category || 'News';

    scroll.innerHTML = `
        <div class="news-reader__hero">
            <img src="${escapeAttr(news.image)}" alt="" class="news-reader__hero-img">
            <span class="news-reader__chip">${escapeHTML(news.category)}</span>
        </div>
        <div class="news-reader__inner">
            <h1 class="news-reader__title" id="news-reader-title">${escapeHTML(news.title)}</h1>
            <div class="news-reader__meta">
                ${news.author ? `<span>Por <strong>${escapeHTML(news.author)}</strong></span><span class="news-card-dot">•</span>` : ''}
                <span>${escapeHTML(news.date)}</span>
                <span class="news-card-dot">•</span>
                <span id="news-reader-readtime">${readMins} min de lectura</span>
            </div>
            <p class="news-reader__lead">${escapeHTML(news.description)}</p>
            <div class="news-reader__body" id="news-reader-body" aria-busy="true">
                <div class="skeleton-block skeleton-line"></div>
                <div class="skeleton-block skeleton-line"></div>
                <div class="skeleton-block skeleton-line skeleton-line--short"></div>
                <div class="skeleton-block skeleton-line"></div>
                <div class="skeleton-block skeleton-line skeleton-line--short"></div>
            </div>
            ${tags.length ? `<div class="news-card-tags news-reader__tags">${tags.map(t => `<span class="news-tag">${escapeHTML(t)}</span>`).join('')}</div>` : ''}
            <div class="news-reader__footer">
                <span class="news-reader__credit">Fuente: ${escapeHTML(news.source || 'PostCredits')}</span>
                ${news.link ? `<a class="news-reader__source-btn" href="${escapeAttr(news.link)}" target="_blank" rel="noopener noreferrer">Ver en ${escapeHTML(news.source || 'la fuente')} ↗</a>` : ''}
            </div>
        </div>
    `;
    scroll.scrollTop = 0;
}

async function openNewsReader(news) {
    const reader = document.getElementById('news-reader');
    if (!reader || !news) return;

    renderNewsReaderShell(news);
    reader.classList.add('active');
    reader.setAttribute('aria-hidden', 'false');
    document.body.classList.add('news-reader-open');
    setTimeout(() => reader.querySelector('.news-reader__panel')?.focus({ preventScroll: true }), 50);

    const requestId = ++newsReaderRequest;
    const body = document.getElementById('news-reader-body');
    const api = news.link ? getWordPressPostApi(news.link) : null;

    const showExcerptOnly = () => {
        if (requestId !== newsReaderRequest || !body) return;
        body.removeAttribute('aria-busy');
        body.innerHTML = '<p class="news-reader__notice">No pudimos traer el texto completo de esta nota. Podés leerla en la fuente original.</p>';
    };

    if (!api) {
        showExcerptOnly();
        return;
    }

    try {
        const res = await fetch(api);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const post = await res.json();
        if (requestId !== newsReaderRequest) return;

        const article = sanitizeArticleHTML(post?.content?.rendered || '', news.link);
        if (!article.textContent.trim()) {
            showExcerptOnly();
            return;
        }

        body.removeAttribute('aria-busy');
        body.innerHTML = '';
        body.append(...article.childNodes);

        // El extracto del RSS suele ser el primer párrafo: no mostrarlo dos veces
        const lead = document.querySelector('.news-reader__lead');
        const firstP = body.querySelector('p');
        const norm = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 60);
        if (lead && firstP && norm(firstP.textContent) === norm(lead.textContent)) {
            lead.remove();
        }
        const readTime = document.getElementById('news-reader-readtime');
        if (readTime) readTime.textContent = `${estimateReadingTime(body.textContent)} min de lectura`;
    } catch (err) {
        console.warn('Could not load full article', err);
        showExcerptOnly();
    }
}

function closeNewsReader() {
    const reader = document.getElementById('news-reader');
    if (!reader || !reader.classList.contains('active')) return;
    newsReaderRequest++;
    reader.classList.remove('active');
    reader.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('news-reader-open');
}

(function initNewsReader() {
    const reader = document.getElementById('news-reader');
    if (!reader) return;
    reader.addEventListener('click', (e) => {
        if (e.target.closest('[data-news-close]')) closeNewsReader();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeNewsReader();
    });
    enableSheetSwipe(reader.querySelector('.news-reader__panel'), closeNewsReader);
})();

async function loadPopularTrailers() {
    const container = document.getElementById('popular-trailers-list');
    if (!container) return;

    container.className = "media-grid-trailers";
    renderSkeletons(container, 6, 'trailer');

    try {
        const lang = PC_LANG;
        const response = await fetch(`https://api.themoviedb.org/3/movie/popular?api_key=${TMDB_API_KEY}&language=${lang}&page=1`);
        const data = await response.json();

        if (data.results) {
            const movies = data.results.filter(m => m.backdrop_path).slice(0, 15);

            const trailers = await Promise.all(movies.map(async (movie) => {
                try {
                    const videoRes = await fetch(`https://api.themoviedb.org/3/movie/${movie.id}/videos?api_key=${TMDB_API_KEY}&language=en-US`);
                    const videoData = await videoRes.json();
                    const ytVideos = (videoData.results || []).filter(v => v.site === 'YouTube');
                    const trailer = ytVideos.find(v => v.type === 'Trailer' || v.type === 'Teaser');
                    if (trailer) {
                        return {
                            movieTitle: movie.title,
                            trailerName: trailer.name,
                            key: trailer.key,
                            type: trailer.type,
                            publishedAt: trailer.published_at || '',
                            videoCount: ytVideos.length,
                            overview: movie.overview || '',
                            year: (movie.release_date || '').split('-')[0],
                            rating: movie.vote_average || 0,
                            backdrop: `https://image.tmdb.org/t/p/w780${movie.backdrop_path}`
                        };
                    }
                } catch (err) {
                    console.error("Error fetching video for movie " + movie.id, err);
                }
                return null;
            }));

            const validTrailers = trailers.filter(t => t !== null).slice(0, 12);

            if (validTrailers.length > 0) {
                container.className = "media-grid-trailers";
                container.innerHTML = validTrailers.map(t => {
                    let publishedStr = '';
                    if (t.publishedAt) {
                        try {
                            publishedStr = new Date(t.publishedAt).toLocaleDateString(PC_LANG, {
                                year: 'numeric', month: 'short', day: 'numeric'
                            });
                        } catch (e) {
                            publishedStr = '';
                        }
                    }
                    const ratingStr = t.rating > 0 ? t.rating.toFixed(1) : 'NR';
                    return `
                        <article class="trailer-card" tabindex="0" role="button" aria-label="Play trailer: ${t.movieTitle.replace(/"/g, '&quot;')}"
                            data-video-key="${t.key}"
                            data-video-title="${t.movieTitle.replace(/"/g, '&quot;')}"
                            data-video-sub="${t.trailerName.replace(/"/g, '&quot;')}"
                            data-video-overview="${(t.overview || '').replace(/"/g, '&quot;')}"
                            data-video-year="${t.year || ''}"
                            data-video-rating="${ratingStr}">
                            <div class="trailer-card-thumb">
                                <img src="${t.backdrop}" alt="${t.movieTitle.replace(/"/g, '&quot;')}" loading="lazy">
                                <span class="trailer-card-type">${(t.type || 'Trailer').toUpperCase()}</span>
                                <div class="trailer-card-play-btn">
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                                </div>
                            </div>
                            <div class="trailer-card-body">
                                <h3 class="trailer-card-title">${t.movieTitle}</h3>
                                <p class="trailer-card-subtitle">${t.trailerName}</p>
                                <div class="trailer-card-meta">
                                    ${t.year ? `<span>${t.year}</span><span class="trailer-card-dot">•</span>` : ''}
                                    <span class="trailer-card-rating">★ ${ratingStr}</span>
                                    ${publishedStr ? `<span class="trailer-card-dot">•</span><span>${publishedStr}</span>` : ''}
                                </div>
                                ${t.overview ? `<p class="trailer-card-overview">${t.overview}</p>` : ''}
                                <div class="trailer-card-footer">
                                    <span class="trailer-card-count">${t.videoCount} video${t.videoCount === 1 ? '' : 's'} en YouTube</span>
                                    <span class="trailer-card-cta">Ver trailer →</span>
                                </div>
                            </div>
                        </article>
                    `;
                }).join('');

                container.querySelectorAll('.trailer-card[data-video-key]').forEach(card => {
                    card.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            card.click();
                        }
                    });
                    card.addEventListener('click', () => {
                        playVideoInline(card.querySelector('.trailer-card-thumb'), card.dataset.videoKey, {
                            card,
                            title: card.dataset.videoTitle || ''
                        });
                    });
                });

                const nextEl = container.nextElementSibling;
                if (nextEl && nextEl.classList.contains('expand-btn-container')) {
                    nextEl.remove();
                }
            } else {
                container.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: rgba(255,255,255,0.4);">No trailers found.</p>';
            }
        }
    } catch (error) {
        console.error("Error loading popular trailers", error);
        container.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: rgba(255,255,255,0.4);">Error loading trailers.</p>';
    }
}

// =====================================================================================
// Secciones rediseñadas: Inicio, Películas y Series, Tráileres
// -------------------------------------------------------------------------------------
// El estado usa `var` a propósito: initCarousel() puede llamar a renderHomeNow() mientras
// Main.js todavía se está ejecutando (fondos de Favoritos), y un `let/const` declarado más
// abajo daría ReferenceError (zona muerta temporal).
// =====================================================================================

var TMDB_LANG = PC_LANG;
var TMDB_LANG_SHORT = PC_LANG_SHORT;
var TMDB_REGION = PC_REGION;
// Géneros que no son ficción: noticias, reality, telenovela, talk show
var NON_SCRIPTED_TV = [10763, 10764, 10766, 10767];

var genreMaps = null;
var genreMapsPromise = null;

function loadGenreMaps() {
    if (!genreMapsPromise) {
        const one = (type) => fetch(`https://api.themoviedb.org/3/genre/${type}/list?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}`)
            .then(r => r.json())
            .then(d => new Map((d.genres || []).map(g => [g.id, g.name])))
            .catch(() => new Map());
        genreMapsPromise = Promise.all([one('movie'), one('tv')]).then(([movie, tv]) => {
            genreMaps = { movie, tv };
            return genreMaps;
        });
    }
    return genreMapsPromise;
}

function genreNames(type, ids) {
    if (!genreMaps) return [];
    const map = genreMaps[type === 'tv' ? 'tv' : 'movie'];
    return (ids || []).map(id => map.get(id)).filter(Boolean);
}

function fmtRating(v) {
    return Number(v || 0).toLocaleString(TMDB_LANG, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function kindLabel(type) {
    return type === 'tv' ? 'Serie' : 'Película';
}

// Resultado de TMDB → objeto común para todas las secciones
function toItem(r, fallbackType) {
    const type = r.media_type === 'tv' || r.media_type === 'movie' ? r.media_type : fallbackType;
    return {
        id: r.id,
        type,
        title: r.title || r.name || r.original_title || r.original_name || '',
        poster: r.poster_path || '',
        backdrop: r.backdrop_path || '',
        rating: r.vote_average || 0,
        date: r.release_date || r.first_air_date || '',
        genreIds: r.genre_ids || (r.genres || []).map(g => g.id),
        overview: r.overview || ''
    };
}

function isScripted(item) {
    return item.type !== 'tv' || !item.genreIds.some(id => NON_SCRIPTED_TV.includes(id));
}

async function tmdbList(path, params = '') {
    const res = await fetch(`https://api.themoviedb.org/3/${path}?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}${params}`);
    const data = await res.json();
    return data.results || [];
}

function ratingMetaHTML(item, max = 2) {
    const parts = [];
    if (item.rating > 0) {
        parts.push(`<span class="pc-star">★ ${fmtRating(item.rating)}</span><span class="pc-src">TMDB</span>`);
    }
    const genres = genreNames(item.type, item.genreIds).slice(0, max);
    const rest = [];
    if (genres.length) rest.push(escapeHTML(genres.join(', ')));
    if (item.date) rest.push(formatCreditDate(item.date));
    if (rest.length) parts.push(`<span>${parts.length ? '· ' : ''}${rest.join(' · ')}</span>`);
    return parts.join(' ');
}

// Abre la ficha de una película o serie (lo mismo que hacían las tarjetas viejas)
async function openMediaDetail(id, type, title = '') {
    if (!id) return;
    if (searchInput && title) searchInput.value = title;
    saveCurrentState();
    window.scrollTo({ top: 30, behavior: 'smooth' });
    try {
        const res = await fetch(`https://api.themoviedb.org/3/${type}/${id}?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&append_to_response=credits,external_ids,videos,images,watch/providers`);
        renderMovieDetails(await res.json(), type);
    } catch (err) {
        console.error(err);
    }
}

// El mejor video de YouTube de una obra: tráiler antes que teaser, en el idioma del
// navegador si existe, y el más reciente.
var videoCache = new Map();

function bestVideoFor(type, id) {
    const cacheKey = `${type}-${id}`;
    if (!videoCache.has(cacheKey)) {
        const p = fetch(`https://api.themoviedb.org/3/${type}/${id}/videos?api_key=${TMDB_API_KEY}&language=${TMDB_LANG}&include_video_language=${TMDB_LANG_SHORT},en,null`)
            .then(r => r.json())
            .then(d => {
                const vids = (d.results || []).filter(v => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'));
                if (!vids.length) return null;
                const score = (v) => (v.iso_639_1 === TMDB_LANG_SHORT ? 4 : 0) + (v.type === 'Trailer' ? 2 : 0) + (v.official ? 1 : 0);
                vids.sort((a, b) => score(b) - score(a) || (b.published_at || '').localeCompare(a.published_at || ''));
                const v = vids[0];
                return { key: v.key, type: v.type, name: v.name, publishedAt: v.published_at || '' };
            })
            .catch(() => null);
        videoCache.set(cacheKey, p);
    }
    return videoCache.get(cacheKey);
}

// Visor de tráiler (Inicio): panel de vidrio propio, con datos y acceso a la ficha
var trailerModalReturnFocus = null;

function closeTrailerModal() {
    const modal = document.getElementById('pc-trailer-modal');
    if (!modal) return;
    modal.classList.remove('is-open');
    document.removeEventListener('keydown', trailerModalKeys);
    setTimeout(() => modal.remove(), 220); // quitar el iframe detiene el video
    if (trailerModalReturnFocus) trailerModalReturnFocus.focus?.({ preventScroll: true });
    trailerModalReturnFocus = null;
}

function trailerModalKeys(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeTrailerModal();
    }
}

async function playTrailerInLightbox(item) {
    if (!item || !item.id) return;
    const video = await bestVideoFor(item.type, item.id);
    if (!video) {
        openMediaDetail(item.id, item.type, item.title);
        return;
    }
    document.getElementById('pc-trailer-modal')?.remove();
    stopInlinePlayer();
    trailerModalReturnFocus = document.activeElement;

    const kind = `${video.type === 'Teaser' ? 'Teaser' : 'Tráiler'} · ${kindLabel(item.type)}`;
    const modal = document.createElement('div');
    modal.id = 'pc-trailer-modal';
    modal.className = 'pctm';
    modal.innerHTML = `
        <div class="pctm__panel" role="dialog" aria-modal="true" aria-labelledby="pctm-title">
            <div class="pctm__video">
                <iframe src="${buildYouTubeEmbedUrl(video.key)}" title="${escapeAttr(video.name || 'Tráiler')}: ${escapeAttr(item.title)}"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
            </div>
            <div class="pctm__body">
                <div class="pctm__text">
                    <p class="pct-kind${item.type === 'tv' ? ' pct-kind--tv' : ''}">${kind}</p>
                    <h2 class="pctm__title" id="pctm-title">${escapeHTML(item.title)}</h2>
                    <p class="pctm__meta">${ratingMetaHTML(item, 3)}</p>
                    ${item.overview ? `<p class="pctm__overview">${escapeHTML(item.overview)}</p>` : ''}
                </div>
                <div class="pctm__actions">
                    <button type="button" class="pch-cta" data-pctm="detail">Ver ficha</button>
                    <button type="button" class="pcs-pill" data-pctm="close">Cerrar</button>
                </div>
            </div>
        </div>
        <button type="button" class="pctm__close" data-pctm="close" aria-label="Cerrar tráiler">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg>
        </button>
    `;
    modal.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pctm]');
        if (btn && btn.dataset.pctm === 'detail') {
            closeTrailerModal();
            openMediaDetail(item.id, item.type, item.title);
        } else if (btn || e.target === modal) {
            closeTrailerModal();
        }
    });
    document.body.appendChild(modal);
    document.addEventListener('keydown', trailerModalKeys);
    requestAnimationFrame(() => {
        modal.classList.add('is-open');
        modal.querySelector('.pctm__close').focus({ preventScroll: true });
    });
}

// Desplaza un panel de pestaña hasta un elemento suyo
function scrollPanelTo(panel, el) {
    if (!panel || !el) return;
    const top = el.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 100;
    panel.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

// -------------------------------------------------------------------------------------
// Inicio
// -------------------------------------------------------------------------------------

function renderHomeNow(b, index) {
    const now = document.getElementById('hero-now');
    if (!now || !b) return;

    const labelSource = document.getElementById('backdrop-label');
    const labelEl = document.getElementById('hero-now-label');
    if (labelEl && labelSource) labelEl.textContent = labelSource.textContent;

    const titleEl = document.getElementById('hero-now-title');
    if (titleEl) titleEl.textContent = b.title || '';

    const item = { type: b.type || 'movie', rating: b.rating || 0, genreIds: b.genreIds || [], date: b.date || '' };
    const metaEl = document.getElementById('hero-now-meta');
    if (metaEl) {
        metaEl.innerHTML = ratingMetaHTML(item) || (b.type ? kindLabel(b.type) : '');
        if (!genreMaps && item.genreIds.length) {
            loadGenreMaps().then(() => {
                if (backdrops[currentBackdropIndex] === b) metaEl.innerHTML = ratingMetaHTML(item);
            });
        }
    }
    const overviewEl = document.getElementById('hero-now-overview');
    if (overviewEl) overviewEl.textContent = b.overview || '';

    now.classList.toggle('has-item', !!b.id);
    now.querySelectorAll('[data-home-action="detail"], [data-home-action="trailer"]').forEach(btn => {
        btn.disabled = !b.id;
    });

    renderHomeDots(index);
    now.classList.remove('is-swapping');
}

function renderHomeDots(index) {
    const dotsEl = document.getElementById('hero-dots');
    if (!dotsEl) return;
    const total = backdrops.length;
    const pager = dotsEl.closest('.pch-pager');
    if (pager) pager.hidden = total < 2;
    if (total > 12) {
        dotsEl.innerHTML = `<span class="pch-count">${index + 1} / ${total}</span>`;
        dotsEl.setAttribute('aria-label', `Fondo ${index + 1} de ${total}`);
        return;
    }
    dotsEl.setAttribute('aria-label', 'Fondos');
    dotsEl.innerHTML = backdrops.map((bd, i) => `
        <button type="button" class="pch-dot${i === index ? ' is-active' : ''}" data-home-dot="${i}"
            aria-label="Fondo ${i + 1}: ${escapeAttr(bd.title || '')}"${i === index ? ' aria-current="true"' : ''}></button>
    `).join('');
}

function setShortcut(name, titles, posterPath) {
    const sub = document.getElementById(`shortcut-sub-${name}`);
    if (sub) sub.textContent = titles.length ? titles.join(', ') + (titles.length > 1 ? ' y más' : '') : '';
    const thumb = document.getElementById(`shortcut-thumb-${name}`);
    if (thumb && posterPath) thumb.innerHTML = `<img src="https://image.tmdb.org/t/p/w92${posterPath}" alt="" loading="lazy">`;
}

document.addEventListener('click', (e) => {
    const action = e.target.closest('[data-home-action]');
    if (action) {
        const b = backdrops[currentBackdropIndex];
        switch (action.dataset.homeAction) {
            case 'detail':
                if (b && b.id) openMediaDetail(b.id, b.type || 'movie', b.title);
                break;
            case 'trailer':
                if (b && b.id) playTrailerInLightbox({ ...b, type: b.type || 'movie' });
                break;
            case 'prev':
                if (carouselGoTo) carouselGoTo(currentBackdropIndex - 1);
                break;
            case 'next':
                if (carouselGoTo) carouselGoTo(currentBackdropIndex + 1);
                break;
        }
        return;
    }

    const dot = e.target.closest('[data-home-dot]');
    if (dot && carouselGoTo) {
        carouselGoTo(Number(dot.dataset.homeDot));
        return;
    }

    const shortcut = e.target.closest('[data-shortcut]');
    if (shortcut) {
        const target = shortcut.dataset.shortcut;
        if (target === 'trailers') {
            setActiveTab('trailers');
            return;
        }
        setMediaKind(target === 'series' ? 'tv' : 'all');
        setActiveTab('media');
        const panel = document.getElementById('tab-panel-media');
        if (panel) {
            const shelf = panel.querySelector(`[data-shelf="${target === 'series' ? 'trend-tv' : 'now'}"]`);
            setTimeout(() => scrollPanelTo(panel, shelf), 50);
        }
    }
});

// -------------------------------------------------------------------------------------
// Películas y Series
// -------------------------------------------------------------------------------------

var PCS_SHELVES = [
    { id: 'now', title: 'En cines', kind: 'movie', path: 'movie/now_playing', params: () => `&region=${TMDB_REGION}&page=1`, sub: () => regionName() },
    { id: 'trend-movie', title: 'Tendencias de la semana', kind: 'movie', path: 'trending/movie/week', sub: () => 'Películas', ranked: true },
    { id: 'trend-tv', title: 'Series de la semana', kind: 'tv', path: 'trending/tv/week', sub: () => 'Sin talk shows, realities ni telenovelas' },
    { id: 'top-movie', title: 'Mejor valoradas', kind: 'movie', only: true, path: 'movie/top_rated', sub: () => 'Películas' },
    { id: 'top-tv', title: 'Mejor valoradas', kind: 'tv', only: true, path: 'tv/top_rated', sub: () => 'Series' }
];

var pcsState = { kind: 'all', genre: '', data: {}, pending: {}, expanded: new Set(), featured: [], featIndex: 0, featTimer: null };

function regionName() {
    try {
        return new Intl.DisplayNames([TMDB_LANG], { type: 'region' }).of(TMDB_REGION) || TMDB_REGION;
    } catch (e) {
        return TMDB_REGION;
    }
}

function loadShelfData(shelf) {
    if (pcsState.data[shelf.id]) return Promise.resolve(pcsState.data[shelf.id]);
    if (!pcsState.pending[shelf.id]) {
        pcsState.pending[shelf.id] = tmdbList(shelf.path, shelf.params ? shelf.params() : '')
            .then(results => {
                const items = results.filter(r => r.poster_path).map(r => toItem(r, shelf.kind)).filter(isScripted);
                pcsState.data[shelf.id] = items;
                return items;
            })
            .catch(err => {
                console.error('Error al cargar ' + shelf.id, err);
                pcsState.data[shelf.id] = [];
                return [];
            })
            .finally(() => { delete pcsState.pending[shelf.id]; });
    }
    return pcsState.pending[shelf.id];
}

function visibleShelves() {
    return PCS_SHELVES.filter(s => (pcsState.kind === 'all' ? !s.only : s.kind === pcsState.kind));
}

function matchesGenre(item) {
    if (!pcsState.genre) return true;
    const names = genreNames(item.type, item.genreIds);
    // Las series agrupan géneros ("Acción y Aventura"): se acepta si contiene el elegido
    return names.some(n => n === pcsState.genre || n.toLowerCase().includes(pcsState.genre.toLowerCase()));
}

function matchesKind(item) {
    return pcsState.kind === 'all' || item.type === pcsState.kind;
}

function cardHTML(item, rank) {
    const genre = genreNames(item.type, item.genreIds)[0];
    const year = (item.date || '').slice(0, 4);
    const meta = [genre || kindLabel(item.type), year].filter(Boolean).join(' · ');
    return `
        <button type="button" class="pcs-card" data-open-id="${item.id}" data-open-type="${item.type}" data-open-title="${escapeAttr(item.title)}">
            <span class="pcs-card__poster">
                <img src="https://image.tmdb.org/t/p/w342${item.poster}" alt="" loading="lazy">
                ${rank ? `<span class="pcs-card__rank" aria-hidden="true">${rank}</span>` : ''}
                ${item.rating > 0 ? `<span class="pcs-card__rating"><span class="pc-star">★</span> ${fmtRating(item.rating)}</span>` : ''}
            </span>
            <span class="pcs-card__title">${rank ? `<span class="visually-hidden">${rank}. </span>` : ''}${escapeHTML(item.title)}</span>
            <span class="pcs-card__meta">${escapeHTML(meta)}</span>
        </button>
    `;
}

function skeletonCards(n) {
    return Array.from({ length: n }, () => `
        <span class="pcs-card pcs-card--skeleton" aria-hidden="true">
            <span class="pcs-card__poster"></span>
            <span class="pcs-skel-line"></span>
            <span class="pcs-skel-line pcs-skel-line--short"></span>
        </span>
    `).join('');
}

function renderShelves() {
    const container = document.getElementById('pcs-shelves');
    if (!container) return;

    const arrow = (dir) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="${dir === 'prev' ? '15 18 9 12 15 6' : '9 18 15 12 9 6'}"></polyline></svg>`;

    container.innerHTML = visibleShelves().map(shelf => {
        const data = pcsState.data[shelf.id];
        const expanded = pcsState.expanded.has(shelf.id);
        let body;
        if (!data) {
            body = skeletonCards(6);
        } else {
            const items = data.filter(matchesGenre);
            body = items.length
                ? items.map((it, i) => cardHTML(it, shelf.ranked && !pcsState.genre ? i + 1 : 0)).join('')
                : `<p class="pcs-empty">No hay títulos de este género en esta lista.</p>`;
        }
        return `
            <section class="pcs-shelf${expanded ? ' is-expanded' : ''}" data-shelf="${shelf.id}" aria-labelledby="pcs-shelf-${shelf.id}">
                <div class="pcs-shelf__head">
                    <h3 class="pcs-shelf__title" id="pcs-shelf-${shelf.id}">${shelf.title} <span class="pcs-shelf__sub">${escapeHTML(shelf.sub())}</span></h3>
                    <div class="pcs-shelf__nav">
                        <button type="button" class="pcs-link" data-shelf-action="toggle" aria-expanded="${expanded}">${expanded ? 'Ver menos' : 'Ver todo'}</button>
                        <button type="button" class="pcs-round" data-shelf-action="prev" aria-label="Anterior">${arrow('prev')}</button>
                        <button type="button" class="pcs-round" data-shelf-action="next" aria-label="Siguiente">${arrow('next')}</button>
                    </div>
                </div>
                <div class="pcs-row">${body}</div>
            </section>
        `;
    }).join('');

    trimExpandedGrids();
}

// En "Ver todo" la fila pasa a grilla: se muestran solo filas completas
function trimExpandedGrids() {
    document.querySelectorAll('.pcs-shelf').forEach(section => {
        const row = section.querySelector('.pcs-row');
        const cards = [...row.querySelectorAll('.pcs-card')];
        cards.forEach(c => { c.hidden = false; });
        if (!section.classList.contains('is-expanded')) return;
        const cols = getComputedStyle(row).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
        if (cards.length <= cols) return;
        const keep = Math.floor(cards.length / cols) * cols;
        cards.slice(keep).forEach(c => { c.hidden = true; });
    });
}

function renderFeatured() {
    const host = document.getElementById('pcs-featured');
    if (!host) return;
    const list = pcsState.featured.filter(matchesKind).filter(matchesGenre).slice(0, 5);
    if (!list.length) {
        host.innerHTML = pcsState.featuredLoaded ? '' : `<div class="pcs-feat pcs-feat--skeleton" aria-hidden="true"></div>`;
        host.hidden = !!pcsState.featuredLoaded;
        return;
    }
    host.hidden = false;
    if (pcsState.featIndex >= list.length) pcsState.featIndex = 0;
    const item = list[pcsState.featIndex];
    const future = item.date && item.date > todayISO();
    const kicker = future
        ? `Destacado · Estreno ${formatCreditDate(item.date)}`
        : `Destacado · ${kindLabel(item.type)}${item.date ? ' · ' + item.date.slice(0, 4) : ''}`;

    host.innerHTML = `
        <div class="pcs-feat">
            <div class="pcs-feat__media" id="pcs-feat-media">
                <img src="https://image.tmdb.org/t/p/w1280${item.backdrop}" alt="">
            </div>
            <div class="pcs-feat__body">
                <p class="pcs-feat__kicker">${kicker}</p>
                <h3 class="pcs-feat__title">${escapeHTML(item.title)}</h3>
                <p class="pcs-feat__meta">${ratingMetaHTML({ ...item, date: '' })}</p>
                ${item.overview ? `<p class="pcs-feat__overview">${escapeHTML(item.overview)}</p>` : ''}
                <div class="pcs-feat__actions">
                    <button type="button" class="pch-cta" data-feat-action="detail">Ver ficha</button>
                    <button type="button" class="pcs-pill" data-feat-action="trailer">
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>
                        Tráiler
                    </button>
                </div>
                ${list.length > 1 ? `
                <div class="pch-dots pcs-feat__dots" role="group" aria-label="Destacados">
                    ${list.map((it, i) => `<button type="button" class="pch-dot${i === pcsState.featIndex ? ' is-active' : ''}" data-feat-index="${i}" aria-label="Destacado ${i + 1}: ${escapeAttr(it.title)}"${i === pcsState.featIndex ? ' aria-current="true"' : ''}></button>`).join('')}
                </div>` : ''}
            </div>
        </div>
    `;
}

function currentFeatured() {
    const list = pcsState.featured.filter(matchesKind).filter(matchesGenre).slice(0, 5);
    return list[pcsState.featIndex] || null;
}

function startFeaturedTimer() {
    clearInterval(pcsState.featTimer);
    pcsState.featTimer = setInterval(() => {
        if (document.hidden || document.body.dataset.activeTab !== 'media') return;
        const host = document.getElementById('pcs-featured');
        if (!host || host.matches(':hover') || host.contains(document.activeElement)) return;
        if (host.querySelector('.is-playing')) return;
        const count = pcsState.featured.filter(matchesKind).filter(matchesGenre).slice(0, 5).length;
        if (count < 2) return;
        pcsState.featIndex = (pcsState.featIndex + 1) % count;
        renderFeatured();
    }, 9000);
}

function fillGenreSelect() {
    const select = document.getElementById('pcs-genre');
    if (!select || !genreMaps) return;
    const names = new Set();
    const add = (map) => map.forEach(name => {
        // "Acción y Aventura" (series) ya queda cubierto por "Acción" y "Aventura"
        if (!/ (y|&) /.test(name)) names.add(name);
    });
    if (pcsState.kind !== 'tv') add(genreMaps.movie);
    if (pcsState.kind !== 'movie') add(genreMaps.tv);
    const sorted = [...names].sort((a, b) => a.localeCompare(b, TMDB_LANG));
    if (pcsState.genre && !names.has(pcsState.genre)) pcsState.genre = '';
    select.innerHTML = `<option value="">Género: todos</option>` +
        sorted.map(n => `<option value="${escapeAttr(n)}"${n === pcsState.genre ? ' selected' : ''}>${escapeHTML(n)}</option>`).join('');
}

function setMediaKind(kind) {
    pcsState.kind = kind;
    pcsState.featIndex = 0;
    document.querySelectorAll('#pcs-kind [data-kind]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    });
    fillGenreSelect();
    renderFeatured();
    renderShelves();
    visibleShelves().filter(s => !pcsState.data[s.id]).forEach(s => loadShelfData(s).then(renderShelves));
}

async function loadMediaSections() {
    // Reconstruido por restoreHome(): reflejar el estado actual de los filtros
    document.querySelectorAll('#pcs-kind [data-kind]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.kind === pcsState.kind));
    });
    renderFeatured();
    renderShelves();

    await loadGenreMaps();
    fillGenreSelect();

    if (!pcsState.featuredLoaded) {
        try {
            const results = await tmdbList('trending/all/week');
            pcsState.featured = results
                .filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && r.backdrop_path)
                .map(r => toItem(r, r.media_type))
                .filter(isScripted);
        } catch (err) {
            console.error('Error al cargar destacados', err);
        }
        pcsState.featuredLoaded = true;
    }
    renderFeatured();
    startFeaturedTimer();

    await Promise.all(visibleShelves().map(s => loadShelfData(s)));
    renderShelves();

    const now = pcsState.data.now || [];
    setShortcut('now', now.slice(0, 2).map(i => i.title), now[0] && now[0].poster);
    const series = pcsState.data['trend-tv'] || [];
    setShortcut('series', series.slice(0, 2).map(i => i.title), series[0] && series[0].poster);
}

document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-id]');
    if (open) {
        openMediaDetail(open.dataset.openId, open.dataset.openType, open.dataset.openTitle);
        return;
    }

    const kindBtn = e.target.closest('#pcs-kind [data-kind]');
    if (kindBtn) {
        setMediaKind(kindBtn.dataset.kind);
        return;
    }

    const shelfBtn = e.target.closest('[data-shelf-action]');
    if (shelfBtn) {
        const section = shelfBtn.closest('.pcs-shelf');
        const row = section.querySelector('.pcs-row');
        const action = shelfBtn.dataset.shelfAction;
        if (action === 'toggle') {
            const id = section.dataset.shelf;
            if (pcsState.expanded.has(id)) pcsState.expanded.delete(id);
            else pcsState.expanded.add(id);
            const expanded = pcsState.expanded.has(id);
            section.classList.toggle('is-expanded', expanded);
            shelfBtn.setAttribute('aria-expanded', String(expanded));
            shelfBtn.textContent = expanded ? 'Ver menos' : 'Ver todo';
            row.scrollLeft = 0;
            trimExpandedGrids();
            if (!expanded) scrollPanelTo(document.getElementById('tab-panel-media'), section);
        } else {
            const dir = action === 'next' ? 1 : -1;
            row.scrollBy({ left: dir * row.clientWidth * 0.9, behavior: 'smooth' });
        }
        return;
    }

    const featDot = e.target.closest('[data-feat-index]');
    if (featDot) {
        pcsState.featIndex = Number(featDot.dataset.featIndex);
        renderFeatured();
        startFeaturedTimer();
        return;
    }

    const featAction = e.target.closest('[data-feat-action]');
    if (featAction) {
        const item = currentFeatured();
        if (!item) return;
        if (featAction.dataset.featAction === 'detail') {
            openMediaDetail(item.id, item.type, item.title);
        } else {
            bestVideoFor(item.type, item.id).then(video => {
                const media = document.getElementById('pcs-feat-media');
                if (video && media) playVideoInline(media, video.key, { card: media.closest('.pcs-feat'), title: item.title });
                else openMediaDetail(item.id, item.type, item.title);
            });
        }
    }
});

document.addEventListener('change', (e) => {
    if (e.target.id !== 'pcs-genre') return;
    pcsState.genre = e.target.value;
    pcsState.featIndex = 0;
    renderFeatured();
    renderShelves();
});

var pcsResizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(pcsResizeTimer);
    pcsResizeTimer = setTimeout(() => {
        trimExpandedGrids();
        renderTrailerLists();
    }, 150);
});

// -------------------------------------------------------------------------------------
// Tráileres
// -------------------------------------------------------------------------------------

var pctState = { all: null, pending: null, filter: 'all', current: null, shown: 8 };
var PCT_PAGE = 8;
var pctWideQuery = window.matchMedia('(min-width: 1025px)');

function trailerKind(t) {
    return `${t.video.type === 'Teaser' ? 'Teaser' : 'Tráiler'} · ${kindLabel(t.type)}`;
}

function trailerDate(t) {
    if (!t.date) return kindLabel(t.type);
    const d = formatCreditDate(t.date);
    if (t.type === 'tv') return `Desde ${d}`;
    return t.date > todayISO() ? `Estreno ${d}` : `Estrenada ${d}`;
}

function trailerUid(t) {
    return `${t.type}-${t.id}`;
}

function loadTrailerData() {
    if (pctState.all) return Promise.resolve(pctState.all);
    if (!pctState.pending) {
        pctState.pending = (async () => {
            const sources = await Promise.all([
                tmdbList('movie/now_playing', `&region=${TMDB_REGION}`).then(r => r.map(x => toItem(x, 'movie'))).catch(() => []),
                tmdbList('movie/upcoming', `&region=${TMDB_REGION}`).then(r => r.map(x => toItem(x, 'movie'))).catch(() => []),
                tmdbList('trending/tv/week').then(r => r.map(x => toItem(x, 'tv')).filter(isScripted)).catch(() => [])
            ]);
            // Hasta 16 de cada fuente, para que las series no queden afuera
            const seen = new Set();
            const candidates = sources.flatMap(list => list.filter(it => {
                const k = trailerUid(it);
                if (!it.backdrop || seen.has(k)) return false;
                seen.add(k);
                return true;
            }).slice(0, 16));

            const withVideo = await Promise.all(candidates.map(async it => {
                const video = await bestVideoFor(it.type, it.id);
                return video ? { ...it, video } : null;
            }));
            pctState.all = withVideo.filter(Boolean)
                .sort((a, b) => (b.video.publishedAt || '').localeCompare(a.video.publishedAt || ''));
            return pctState.all;
        })().catch(err => {
            console.error('Error al cargar tráileres', err);
            pctState.all = [];
            return [];
        });
    }
    return pctState.pending;
}

function filteredTrailers() {
    const f = pctState.filter;
    return (pctState.all || []).filter(t => {
        if (f === 'all') return true;
        if (f === 'movie' || f === 'tv') return t.type === f;
        return t.video.type === f;
    });
}

function renderTrailerPlayer() {
    const host = document.getElementById('pct-player');
    if (!host) return;
    const t = pctState.current;
    if (!t) {
        host.innerHTML = pctState.all
            ? `<p class="pcs-empty">No hay tráileres con este filtro.</p>`
            : `<div class="pct-player__media pct-skel" aria-hidden="true"></div><div class="pct-player__body"><span class="pcs-skel-line"></span><span class="pcs-skel-line pcs-skel-line--short"></span></div>`;
        return;
    }
    host.innerHTML = `
        <div class="pct-player__media" id="pct-player-media">
            <img src="https://image.tmdb.org/t/p/w1280${t.backdrop}" alt="">
            <button type="button" class="pct-play" data-trailer-action="play" aria-label="Reproducir ${escapeAttr(t.video.name || 'tráiler')}">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>
            </button>
        </div>
        <div class="pct-player__body">
            <div class="pct-player__text">
                <p class="pct-kind${t.type === 'tv' ? ' pct-kind--tv' : ''}">${trailerKind(t)}</p>
                <h3 class="pct-player__title">${escapeHTML(t.title)}</h3>
                <p class="pct-player__meta">${trailerDate(t)}${t.rating > 0 ? ` · <span class="pc-star">★ ${fmtRating(t.rating)}</span> <span class="pc-src">TMDB</span>` : ''}</p>
            </div>
            <div class="pct-player__actions">
                <button type="button" class="pch-cta" data-trailer-action="play">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>
                    Reproducir
                </button>
                <button type="button" class="pcs-pill" data-trailer-action="detail">Ficha</button>
            </div>
        </div>
    `;
}

function trailerItemHTML(t, variant) {
    const kindClass = t.type === 'tv' ? ' pct-kind--tv' : '';
    if (variant === 'queue') {
        return `
            <button type="button" class="pct-qitem" data-trailer-pick="${trailerUid(t)}">
                <span class="pct-qitem__thumb"><img src="https://image.tmdb.org/t/p/w300${t.backdrop}" alt="" loading="lazy"></span>
                <span class="pct-qitem__text">
                    <span class="pct-kind${kindClass}">${trailerKind(t)}</span>
                    <span class="pct-qitem__title">${escapeHTML(t.title)}</span>
                    <span class="pct-qitem__date">${trailerDate(t)}</span>
                </span>
            </button>
        `;
    }
    return `
        <button type="button" class="pct-card" data-trailer-pick="${trailerUid(t)}">
            <span class="pct-card__thumb">
                <img src="https://image.tmdb.org/t/p/w780${t.backdrop}" alt="" loading="lazy">
                <span class="pct-card__badge${kindClass}">${t.video.type === 'Teaser' ? 'Teaser' : 'Tráiler'}</span>
                <span class="pct-card__play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"></path></svg></span>
            </span>
            <span class="pct-card__text">
                <span class="pct-kind pct-card__kind${kindClass}">${trailerKind(t)}</span>
                <span class="pct-card__title">${escapeHTML(t.title)}</span>
                <span class="pct-card__date">${kindLabel(t.type)} · ${t.date ? formatCreditDate(t.date) : ''}</span>
            </span>
        </button>
    `;
}

function renderTrailerLists() {
    const queueEl = document.getElementById('pct-queue');
    const gridEl = document.getElementById('pct-grid');
    const moreBtn = document.getElementById('pct-more-btn');
    if (!queueEl || !gridEl) return;

    if (!pctState.all) {
        queueEl.innerHTML = '';
        gridEl.innerHTML = skeletonCards(4).replace(/pcs-card/g, 'pct-card');
        if (moreBtn) moreBtn.hidden = true;
        return;
    }

    const rest = filteredTrailers().filter(t => t !== pctState.current);
    const wide = pctWideQuery.matches;
    const queue = wide ? rest.slice(0, 4) : [];
    queueEl.innerHTML = queue.map(t => trailerItemHTML(t, 'queue')).join('');

    const pool = rest.slice(queue.length);
    let count = Math.min(pctState.shown, pool.length);
    gridEl.innerHTML = pool.length
        ? pool.slice(0, count).map(t => trailerItemHTML(t, 'grid')).join('')
        : `<p class="pcs-empty">No hay más tráileres con este filtro.</p>`;

    // Solo filas completas en la grilla (en móvil es una lista: 1 columna)
    const cols = getComputedStyle(gridEl).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    if (cols > 1 && count > cols) {
        const keep = Math.floor(count / cols) * cols;
        [...gridEl.querySelectorAll('.pct-card')].slice(keep).forEach(c => c.remove());
        count = keep;
    }
    if (moreBtn) moreBtn.hidden = count >= pool.length;
}

function renderTrailers() {
    const list = filteredTrailers();
    if (!pctState.current || !list.includes(pctState.current)) pctState.current = list[0] || null;
    renderTrailerPlayer();
    renderTrailerLists();
}

async function loadTrailersPage() {
    document.querySelectorAll('#pct-filters [data-filter]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.filter === pctState.filter));
    });
    renderTrailers();
    await loadTrailerData();
    renderTrailers();
    const titles = (pctState.all || []).slice(0, 3).map(t => t.title);
    setShortcut('trailers', titles, pctState.all && pctState.all[0] && pctState.all[0].poster);
}

function playCurrentTrailer() {
    const t = pctState.current;
    const media = document.getElementById('pct-player-media');
    if (!t || !media) return;
    playVideoInline(media, t.video.key, { card: document.getElementById('pct-player'), title: t.title });
}

document.addEventListener('click', (e) => {
    const filterBtn = e.target.closest('#pct-filters [data-filter]');
    if (filterBtn) {
        pctState.filter = filterBtn.dataset.filter;
        pctState.shown = PCT_PAGE;
        pctState.current = null;
        stopInlinePlayer();
        document.querySelectorAll('#pct-filters [data-filter]').forEach(b => {
            b.setAttribute('aria-pressed', String(b === filterBtn));
        });
        renderTrailers();
        return;
    }

    const pick = e.target.closest('[data-trailer-pick]');
    if (pick) {
        const t = (pctState.all || []).find(x => trailerUid(x) === pick.dataset.trailerPick);
        if (!t) return;
        stopInlinePlayer();
        pctState.current = t;
        renderTrailers();
        playCurrentTrailer();
        return;
    }

    const action = e.target.closest('[data-trailer-action]');
    if (action) {
        if (action.dataset.trailerAction === 'play') playCurrentTrailer();
        else if (pctState.current) openMediaDetail(pctState.current.id, pctState.current.type, pctState.current.title);
        return;
    }

    if (e.target.closest('#pct-more-btn')) {
        pctState.shown += PCT_PAGE;
        renderTrailerLists();
    }
});

pctWideQuery.addEventListener('change', () => renderTrailerLists());

async function loadDefaultContent() {
    // Cada sección carga por su cuenta; los datos quedan en memoria para restoreHome()
    loadMediaSections();
    loadTrailersPage();
    loadIndustryNews();
}

// Iniciar la carga del contenido principal
loadDefaultContent();

// --- Search Functionality (Dynamic) ---
if (searchForm) {
    searchForm.addEventListener('submit', (e) => e.preventDefault());
}

let searchTimeout;

// --- Navigation History ---
let appHistory = [];
let savedState = null;

// --- Transiciones entre páginas: deslizamiento + desenfoque ---
// Las páginas (Inicio, fichas, persona, resultados) reemplazan el contenido de #main-content.
// Quien navega marca la dirección ('fwd' al entrar, 'back' al volver) y un observador anima
// lo nuevo cuando aparece: entra desde la derecha al avanzar y desde la izquierda al volver.
let pcNavDir = null;
const pcReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function pcAnimatePage(dir) {
    const main = document.getElementById('main-content');
    if (!main || pcReducedMotion.matches) return;
    const cls = dir === 'back' ? 'pc-in-back' : 'pc-in-fwd';
    const targets = [];
    [...main.children].forEach(el => {
        // En las fichas, la barra de arriba es fija: se anima aparte (sin mover el contenedor,
        // que si no arrastraría la barra durante la animación)
        if (el.classList.contains('pcd')) targets.push(...el.children);
        else targets.push(el);
    });
    targets.forEach(t => {
        if (t.tagName === 'SCRIPT') return;
        t.classList.remove('pc-in-fwd', 'pc-in-back', 'pc-in-fade');
        void t.offsetWidth;
        const anim = getComputedStyle(t).position === 'fixed' ? 'pc-in-fade' : cls;
        t.classList.add(anim);
    });
    // Se limpian al terminar (por tiempo: animationend no llega si la pestaña está en segundo plano)
    clearTimeout(pcAnimatePage.cleanTimer);
    pcAnimatePage.cleanTimer = setTimeout(() => {
        targets.forEach(t => t.classList.remove('pc-in-fwd', 'pc-in-back', 'pc-in-fade'));
    }, 900);
    // El fondo también se desenfoca un instante, como un corte de cámara
    const bg = document.getElementById('backdrop-container');
    if (bg) {
        bg.classList.remove('pc-bg-blur');
        void bg.offsetWidth;
        bg.classList.add('pc-bg-blur');
        clearTimeout(pcAnimatePage.bgTimer);
        pcAnimatePage.bgTimer = setTimeout(() => bg.classList.remove('pc-bg-blur'), 700);
    }
}

(function watchPageChanges() {
    const main = document.getElementById('main-content');
    if (!main) return;
    new MutationObserver(() => {
        if (!pcNavDir || !main.children.length) return;
        const dir = pcNavDir;
        pcNavDir = null;
        pcAnimatePage(dir);
    }).observe(main, { childList: true });
})();

window.saveCurrentState = function () {
    savedState = {
        scrollY: window.scrollY,
        searchValue: searchInput ? searchInput.value : ''
    };
};

window.pushNavState = function () {
    pcNavDir = 'fwd';
    if (!savedState) return;
    const main = document.getElementById('main-content');
    const isHome = !!main.querySelector('#tab-viewport');
    const container = document.createElement('div');
    while (main.firstChild) {
        container.appendChild(main.firstChild);
    }

    const settingsBtn = document.getElementById('settings-backdrop-btn');
    const labelEl = document.getElementById('backdrop-label');

    appHistory.push({
        node: container,
        scrollY: savedState.scrollY,
        searchValue: savedState.searchValue,
        isHome: isHome,
        activeTab: document.body.dataset.activeTab || 'home',
        searchActive: document.body.classList.contains('search-active'),
        backdrops: typeof backdrops !== 'undefined' ? [...backdrops] : [],
        originalBackdrops: typeof originalBackdrops !== 'undefined' ? [...originalBackdrops] : [],
        settingsBtnDisplay: settingsBtn ? settingsBtn.style.display : '',
        labelContent: labelEl ? labelEl.textContent : ''
    });
    savedState = null;
};

window.goBack = function () {
    pcNavDir = 'back';
    if (appHistory.length > 0) {
        const prevState = appHistory.pop();
        const main = document.getElementById('main-content');
        main.innerHTML = '';
        while (prevState.node.firstChild) {
            main.appendChild(prevState.node.firstChild);
        }

        if (prevState.isHome) {
            enterHomeMode();
            bindTabViewport(prevState.activeTab || 'home');
            if (searchInput) {
                searchInput.value = '';
                searchInput.blur();
            }
            pcqClose();
            fetchLatestBackdrops();
        } else {
            enterDetailMode();
            if (prevState.searchActive) {
                document.body.classList.add('search-active');
            }
            if (searchInput) {
                searchInput.value = prevState.searchValue;
            }
            if (prevState.backdrops && prevState.backdrops.length > 0) {
                backdrops = prevState.backdrops;
                originalBackdrops = prevState.originalBackdrops || [...prevState.backdrops];
                updateOrderControlsVisibility();
                initCarousel();
                const settingsBtn = document.getElementById('settings-backdrop-btn');
                if (settingsBtn) settingsBtn.style.display = prevState.settingsBtnDisplay;
                const labelEl = document.getElementById('backdrop-label');
                if (labelEl) labelEl.textContent = prevState.labelContent;
            }
            // Detail pages use normal document scroll; the tabbed home layout doesn't (each
            // tab panel scrolls on its own), so only restore document scrollY for detail pages.
            window.scrollTo({ top: prevState.scrollY, behavior: 'instant' });
        }
    } else {
        restoreHome();
    }
};

window.restoreHome = function () {
    pcNavDir = 'back';
    appHistory = [];
    const main = document.getElementById('main-content');
    if (searchInput) {
        searchInput.value = '';
        searchInput.blur();
    }
    pcqClose();
    main.innerHTML = INITIAL_MAIN_HTML;
    renderBackdropControls();
    enterHomeMode();
    bindTabViewport();
    loadDefaultContent();
    fetchLatestBackdrops();
}

// =========================================
//  Abrir en Stremio
//  Stremio identifica películas y series por su ID de IMDb. Se intenta abrir la app instalada
//  (stremio://); si a los 1,6 s la página sigue al frente, se ofrece Stremio Web en un aviso
//  (un enlace tocado por el usuario, para que el navegador no lo bloquee como ventana emergente).
// =========================================
function openInStremio(type, imdbId, title = '') {
    if (!/^tt\d+$/.test(imdbId || '')) return;
    const kind = type === 'series' ? 'series' : 'movie';
    const path = kind === 'movie' ? `detail/movie/${imdbId}/${imdbId}` : `detail/series/${imdbId}`;
    const appUrl = `stremio:///${path}`;
    const webUrl = `https://web.stremio.com/#/${path}`;

    let left = false;
    const onLeave = () => { left = true; };
    window.addEventListener('blur', onLeave, { once: true });
    document.addEventListener('visibilitychange', onLeave, { once: true });

    window.location.href = appUrl;

    setTimeout(() => {
        window.removeEventListener('blur', onLeave);
        document.removeEventListener('visibilitychange', onLeave);
        if (!left) showStremioFallback(webUrl, title);
    }, 1600);
}

function showStremioFallback(webUrl, title) {
    document.getElementById('pc-stremio-toast')?.remove();
    const toast = document.createElement('div');
    toast.id = 'pc-stremio-toast';
    toast.className = 'pc-stremio-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
        <span class="pc-stremio-toast__text">¿No se abrió Stremio? Si no tenés la app, podés verla en la web.</span>
        <a class="pc-stremio-toast__go" href="${escapeHTML(webUrl)}" target="_blank" rel="noopener noreferrer">Abrir Stremio Web</a>
        <button type="button" class="pc-stremio-toast__close" aria-label="Cerrar aviso">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>
        </button>`;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    const close = () => {
        toast.classList.remove('is-visible');
        setTimeout(() => toast.remove(), 300);
    };
    toast.querySelector('.pc-stremio-toast__close').addEventListener('click', close);
    toast.querySelector('.pc-stremio-toast__go').addEventListener('click', () => setTimeout(close, 100));
    setTimeout(() => { if (toast.isConnected) close(); }, 9000);
}

// =========================================
//  Noticias de cada película o serie (ficha)
//  Se buscan en Google News por el título, en el idioma de los datos. En Netlify las trae la
//  función /noticias; en local (sin funciones) se usa rss2json, como la pestaña Noticias.
// =========================================
const NEWS_LANG = {
    'es-MX': { hl: 'es-419', movie: 'película', tv: 'serie' },
    'es-ES': { hl: 'es', gl: 'ES', movie: 'película', tv: 'serie' },
    'pt-BR': { hl: 'pt-BR', gl: 'BR', movie: 'filme', tv: 'série' },
    'pt-PT': { hl: 'pt-PT', gl: 'PT', movie: 'filme', tv: 'série' },
    'fr-FR': { hl: 'fr', gl: 'FR', movie: 'film', tv: 'série' },
    'it-IT': { hl: 'it', gl: 'IT', movie: 'film', tv: 'serie' },
    'de-DE': { hl: 'de', gl: 'DE', movie: 'Film', tv: 'Serie' },
    'en-US': { hl: 'en-US', gl: 'US', movie: 'movie', tv: 'series' }
};
const titleNewsCache = new Map();

const foldText = (str = '') => str.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();

async function fetchTitleNews(details) {
    const type = details.title ? 'movie' : 'tv';
    const lang = window.PC_LANG || 'es-MX';
    const cfg = NEWS_LANG[lang] || NEWS_LANG[lang.split('-')[0] === 'es' ? 'es-MX' : 'en-US'];
    const hl = cfg.hl;
    const gl = cfg.gl || (/^[A-Z]{2}$/.test(window.PC_REGION || '') ? window.PC_REGION : 'AR');
    const title = details.title || details.name || '';
    const original = details.original_title || details.original_name || '';
    const names = [...new Set([title, original].filter(Boolean))];
    const q = `(${names.map(n => `"${n.replace(/"/g, '')}"`).join(' OR ')}) ${cfg[type]}`;
    const key = `${hl}|${gl}|${q}`;
    if (titleNewsCache.has(key)) return titleNewsCache.get(key);

    const feedUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
    const searchUrl = `https://news.google.com/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
    let items = null;

    try {
        const res = await fetch(`/noticias?q=${encodeURIComponent(q)}&hl=${encodeURIComponent(hl)}&gl=${gl}`);
        if (res.ok && (res.headers.get('content-type') || '').includes('json')) items = (await res.json()).items || [];
    } catch { /* sin función: se prueba el plan B */ }

    if (!items) {
        try {
            const res = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feedUrl)}`);
            const data = res.ok ? await res.json() : null;
            items = (data?.items || []).map(it => {
                const m = (it.title || '').match(/^(.*) - ([^-]+)$/);
                return { title: m ? m[1] : it.title, source: m ? m[2].trim() : '', link: it.link, date: it.pubDate };
            });
        } catch { items = []; }
    }

    // Solo titulares que nombran la obra (los títulos genéricos traen mucho ruido), sin repetidos
    const wanted = names.map(foldText).filter(n => n.length > 1);
    const seen = new Set();
    const result = items.filter(it => {
        // Fichas de catálogo que Google News mezcla con las noticias ("Título (2003) ⭐ 7.0 | Drama")
        if (/⭐|\(\d{4}\)\s*[|⭐★-]|\|\s*(IMDb|TMDB)\b/i.test(it.title)) return false;
        const t = foldText(it.title);
        if (!t || seen.has(t)) return false;
        seen.add(t);
        return wanted.some(n => t.includes(n));
    }).sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)).slice(0, 6);

    const out = { items: result, searchUrl };
    titleNewsCache.set(key, out);
    return out;
}

function newsAgo(dateStr) {
    const t = Date.parse(dateStr);
    if (!t) return '';
    const rtf = new Intl.RelativeTimeFormat(window.PC_LANG || 'es', { numeric: 'auto' });
    const diff = (t - Date.now()) / 1000;
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, secs] of units) {
        if (Math.abs(diff) >= secs || unit === 'minute') return rtf.format(Math.round(diff / secs), unit);
    }
    return '';
}

// Carga perezosa: recién cuando la sección se acerca a la pantalla
function initTitleNews(section, details) {
    if (!section) return;
    const list = section.querySelector('.pcd-news__list');
    const more = section.querySelector('.pcd-news__more');

    const load = async () => {
        section.dataset.state = 'loading';
        list.innerHTML = Array.from({ length: 3 }, () => '<div class="pcd-news__skel"><span></span><span></span></div>').join('');
        const { items, searchUrl } = await fetchTitleNews(details);
        if (!section.isConnected) return;
        if (!items.length) { section.remove(); return; }
        section.dataset.state = 'ready';
        more.href = searchUrl;
        more.hidden = false;
        list.innerHTML = items.map(it => `
            <a class="pcd-news__item" href="${escapeHTML(it.link)}" target="_blank" rel="noopener noreferrer">
                <span class="pcd-news__badge" aria-hidden="true">${escapeHTML((it.source || '?').trim().charAt(0).toUpperCase())}</span>
                <span class="pcd-news__body">
                    <span class="pcd-news__meta">${escapeHTML(it.source || '')}${it.date ? ` · ${escapeHTML(newsAgo(it.date))}` : ''}</span>
                    <span class="pcd-news__title">${escapeHTML(it.title)}</span>
                </span>
                <svg class="pcd-news__go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"></path><path d="M8 7h9v9"></path></svg>
            </a>`).join('');
    };

    if (!('IntersectionObserver' in window)) { load(); return; }
    const io = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) { io.disconnect(); load(); }
    }, { rootMargin: '600px 0px' });
    io.observe(section);
}

function renderMovieDetails(details, mediaType) {
    pushNavState();
    enterDetailMode();
    const main = document.getElementById('main-content');

    const title = details.title || details.name;
    const year = (details.release_date || details.first_air_date || '').split('-')[0];
    const poster = details.poster_path ? `https://image.tmdb.org/t/p/w500${details.poster_path}` : 'https://via.placeholder.com/300x450?text=No+Poster';

    // Establecer inmediatamente de forma exclusiva el fondo de esta película o serie
    const initialBackdropPath = details.backdrop_path || details.poster_path;
    if (initialBackdropPath) {
        setBackdrops([{
            url: `https://image.tmdb.org/t/p/original${initialBackdropPath}`,
            title: title
        }]);
        initCarousel();
    }
    const settingsBtn = document.getElementById('settings-backdrop-btn');
    if (settingsBtn) settingsBtn.style.display = 'none';
    const labelEl = document.getElementById('backdrop-label');
    if (labelEl) labelEl.textContent = (mediaType === 'tv') ? 'Serie' : 'Película';

    // Meta data
    const runtimeStr = details.runtime ? `${Math.floor(details.runtime / 60)}h ${details.runtime % 60}m` : (details.episode_run_time && details.episode_run_time[0] ? `${details.episode_run_time[0]}m` : '');
    const language = details.spoken_languages && details.spoken_languages.length > 0 ? details.spoken_languages[0].english_name : (details.original_language ? details.original_language.toUpperCase() : '');

    let directorText = '';
    if (mediaType === 'tv' && details.created_by && details.created_by.length > 0) {
        const creatorsHTML = details.created_by.map(c => `<span class="clickable-person" data-id="${c.id}">${c.name}</span>`).join(', ');
        directorText = `Created by ${creatorsHTML}`;
    } else if (details.credits && details.credits.crew) {
        const dirObj = details.credits.crew.find(c => c.job === 'Director' || c.job === 'Executive Producer' || c.job === 'Series Director');
        if (dirObj) {
            directorText = `Director by <span class="clickable-person" data-id="${dirObj.id}">${dirObj.name}</span>`;
        }
    }

    const ratingRaw = details.vote_average || 0;
    const ratingStr = ratingRaw > 0 ? ratingRaw.toFixed(1) : 'NR';

    // ─── Rediseño del detalle (bocetos "PostCredits — bocetos de detalle") ───
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const isTv = mediaType === 'tv';
    const lang = PC_LANG;

    // Dónde ver (proveedores del país del usuario, o EE. UU.)
    let providers = [];
    let watchLink = `https://www.justwatch.com/search?q=${encodeURIComponent(title)}`;
    if (details['watch/providers'] && details['watch/providers'].results) {
        const provs = details['watch/providers'].results;
        const userCountry = (lang.split('-')[1] || 'US').toUpperCase();
        const data = provs[userCountry] || provs['US'] || Object.values(provs).find(p => p.flatrate || p.buy || p.rent);
        if (data) {
            watchLink = data.link || watchLink;
            const seen = new Set();
            providers = (data.flatrate || data.buy || data.rent || [])
                .filter(p => !seen.has(p.provider_id) && seen.add(p.provider_id))
                .slice(0, 6);
        }
    }

    // Videos de YouTube: tráileres primero
    const ytVideos = (details.videos && details.videos.results ? details.videos.results : [])
        .filter(v => v.site === 'YouTube')
        .sort((a, b) => (b.type === 'Trailer') - (a.type === 'Trailer'))
        .slice(0, 6);
    const heroTrailer = ytVideos.find(v => v.type === 'Trailer') || ytVideos[0] || null;
    const heroTrailerKey = heroTrailer ? heroTrailer.key : '';

    const videoTypeLabel = { Trailer: 'Tráiler', Teaser: 'Teaser', Clip: 'Clip', Featurette: 'Detrás de escena', 'Behind the Scenes': 'Detrás de escena', Bloopers: 'Tomas falsas' };
    const videosHTML = ytVideos.map(v => `
        <article class="pcd-video">
            <div class="media-capture-card pcd-video__thumb" data-video-key="${v.key}" role="button" tabindex="0" aria-label="Reproducir ${esc(v.name)}">
                <img src="https://img.youtube.com/vi/${v.key}/mqdefault.jpg" alt="" loading="lazy">
                <div class="play-overlay">
                    <svg class="play-icon-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
                </div>
            </div>
            <div class="pcd-video__meta">
                <span class="pcd-video__title">${esc(v.name)}</span>
                <span class="pcd-video__type">${videoTypeLabel[v.type] || v.type}</span>
            </div>
        </article>`).join('');

    const backdropImgs = (details.images && details.images.backdrops ? details.images.backdrops : []).slice(0, 12);
    if (backdropImgs.length === 0 && details.backdrop_path) backdropImgs.push({ file_path: details.backdrop_path });
    const imagesHTML = backdropImgs.map((b, i) => `
        <button type="button" class="pcd-shot" data-full="https://image.tmdb.org/t/p/w1280${b.file_path}" aria-label="Ver imagen ${i + 1}">
            <img src="https://image.tmdb.org/t/p/w780${b.file_path}" alt="" loading="lazy">
        </button>`).join('');

    // Reparto
    const castAll = details.credits && details.credits.cast ? details.credits.cast : [];
    const personHTML = (actor) => {
        const initials = actor.name ? actor.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : '?';
        const img = actor.profile_path
            ? `<img src="https://image.tmdb.org/t/p/w185${actor.profile_path}" alt="" loading="lazy">`
            : `<span class="pcd-person__initials">${esc(initials)}</span>`;
        return `
            <button type="button" class="pcd-person clickable-person" data-id="${actor.id}">
                <span class="pcd-person__avatar">${img}</span>
                <span class="pcd-person__name">${esc(actor.name)}</span>
                ${actor.character ? `<span class="pcd-person__role">${esc(actor.character)}</span>` : ''}
            </button>`;
    };

    // Ficha
    let directorHTML = '';
    if (isTv && details.created_by && details.created_by.length > 0) {
        directorHTML = details.created_by.map(c => `<span class="clickable-person" data-id="${c.id}">${esc(c.name)}</span>`).join(', ');
    } else if (details.credits && details.credits.crew) {
        const dirs = details.credits.crew.filter(c => c.job === 'Director');
        directorHTML = dirs.slice(0, 2).map(d => `<span class="clickable-person" data-id="${d.id}">${esc(d.name)}</span>`).join(', ');
    }

    const releaseDateRaw = details.release_date || details.first_air_date || '';
    const longDate = (iso) => {
        const [y, m, d] = (iso || '').split('-').map(Number);
        if (!y || !m || !d) return iso || '';
        return new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
    };
    const releaseStr = longDate(releaseDateRaw);

    const runtimeMin = details.runtime || (details.episode_run_time && details.episode_run_time[0]) || 0;
    const runtimeLabel = runtimeMin
        ? (runtimeMin >= 60 ? `${Math.floor(runtimeMin / 60)} h ${runtimeMin % 60 ? `${runtimeMin % 60} min` : ''}`.trim() : `${runtimeMin} min`)
        : '';
    const seasonsLabel = isTv && details.number_of_seasons
        ? `${details.number_of_seasons} ${details.number_of_seasons === 1 ? 'temporada' : 'temporadas'}`
        : '';

    const originalLanguage = (() => {
        try {
            const name = details.original_language && new Intl.DisplayNames([lang], { type: 'language' }).of(details.original_language);
            return name ? name.charAt(0).toUpperCase() + name.slice(1) : language;
        } catch (e) {
            return language;
        }
    })();
    const statusLabel = {
        Released: 'Estrenada', 'Returning Series': 'En emisión', Ended: 'Finalizada', Canceled: 'Cancelada',
        'In Production': 'En producción', 'Post Production': 'Posproducción', Planned: 'Anunciada',
        Rumored: 'Rumor', Pilot: 'Piloto'
    };

    const kicker = [isTv ? 'Serie' : 'Película', year, isTv ? seasonsLabel : runtimeLabel].filter(Boolean).join(' · ');
    const filledStars = Math.round((ratingRaw || 0) / 2);
    const starsHTML = Array.from({ length: 5 }).map((_, i) => `<span class="${i < filledStars ? 'is-on' : ''}">★</span>`).join('');
    const genres = (details.genres || []).slice(0, 3);

    const factRows = [
        directorHTML && [isTv ? 'Creación' : 'Dirección', directorHTML, 'is-accent'],
        [isTv ? 'Primera emisión' : 'Estreno', esc(releaseStr || year || '—')],
        isTv && details.last_air_date && ['Última emisión', esc(longDate(details.last_air_date))],
        isTv && details.number_of_episodes && ['Episodios', `${details.number_of_episodes}${seasonsLabel ? ` · ${seasonsLabel}` : ''}`],
        runtimeLabel && [isTv ? 'Duración (ep.)' : 'Duración', runtimeLabel],
        originalLanguage && ['Idioma original', esc(originalLanguage)],
        details.status && ['Estado', esc(statusLabel[details.status] || details.status)]
    ].filter(Boolean);

    const isBackButton = appHistory.length > 0;
    const btnAction = isBackButton ? 'goBack()' : 'restoreHome()';
    const btnTitle = isBackButton ? 'Volver atrás' : 'Volver al inicio';
    const btnIcon = isBackButton
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>`;

    const heartSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`;
    const playSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>`;
    const bookmarkSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
    const stremioSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="17" height="17" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="13" rx="3"></rect><path d="M10 8.5v5l4.2-2.5z" fill="currentColor"></path><path d="M8 21h8"></path></svg>`;

    const linkChips = [
        !isTv && `<a class="pcd-chip pcd-chip--link is-letterboxd" href="https://letterboxd.com/tmdb/${details.id}" target="_blank" rel="noopener noreferrer">Letterboxd</a>`,
        details.external_ids && details.external_ids.imdb_id && `<a class="pcd-chip pcd-chip--link is-imdb" href="https://www.imdb.com/title/${details.external_ids.imdb_id}" target="_blank" rel="noopener noreferrer">IMDb</a>`,
        `<a class="pcd-chip pcd-chip--link is-tmdb" href="https://www.themoviedb.org/${mediaType}/${details.id}" target="_blank" rel="noopener noreferrer">TMDB</a>`
    ].filter(Boolean).join('');

    const tabs = [
        ytVideos.length && ['videos', 'Videos'],
        backdropImgs.length && ['images', 'Imágenes'],
        castAll.length && ['cast', 'Reparto'],
        ['similar', 'Similares']
    ].filter(Boolean);

    const backdropPath = details.backdrop_path || details.poster_path;
    const portraitPath = details.poster_path || details.backdrop_path;

    const html = `
        <div class="movie-details-container pcd" data-media="${mediaType}">
            <div class="pcd-bar">
                <button class="pcd-bar__btn" onclick="${btnAction}" title="${btnTitle}" aria-label="${btnTitle}">${btnIcon}</button>
                <span class="pcd-bar__label" title="${esc(title)}">${esc(title)}</span>
                <button class="pcd-bar__btn" onclick="toggleBackdropView()" title="Ver el fondo a pantalla completa" aria-label="Ver el fondo a pantalla completa">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></svg>
                </button>
            </div>

            <section class="pcd-hero" style="${portraitPath ? `--pcd-portrait: url('https://image.tmdb.org/t/p/w780${portraitPath}');` : ''}">
                <div class="pcd-hero__inner">
                    <div class="pcd-poster">
                        <img src="${poster}" alt="Póster de ${esc(title)}">
                        ${heroTrailerKey ? `<button class="pcd-play" data-video-key="${heroTrailerKey}" aria-label="Reproducir tráiler">${playSVG}</button>` : ''}
                    </div>

                    <div class="pcd-lead">
                        <p class="pcd-kicker">${esc(kicker)}</p>
                        <h1 class="pcd-title cinematic-title-logan-new">${esc(title)}</h1>
                        ${details.tagline ? `<p class="pcd-tagline">${esc(details.tagline)}</p>` : ''}
                        <div class="pcd-tags">
                            ${genres.map(g => `<span class="pcd-chip">${esc(g.name)}</span>`).join('')}
                            <span class="pcd-rating">
                                <span class="pcd-stars" aria-hidden="true">${starsHTML}</span>
                                <strong>${ratingStr}</strong>
                                ${details.vote_count ? `<span class="pcd-votes">${details.vote_count.toLocaleString(lang)} votos</span>` : ''}
                            </span>
                        </div>
                        <p class="pcd-synopsis">${esc(details.overview || 'Sin descripción disponible.')}</p>
                        <div class="pcd-actions">
                            ${heroTrailerKey
            ? `<button class="pcd-cta" data-video-key="${heroTrailerKey}">${playSVG}<span>Ver trailer</span></button>`
            : ''}
                            <button class="pcd-icon-btn fav-btn ${isFavorite(details.id) ? 'active' : ''}" id="fav-btn" data-id="${details.id}" title="Agregar a favoritos" aria-label="Agregar a favoritos">${heartSVG}</button>
                            <button type="button" class="pcd-icon-btn watch-btn ${isInWatchlist(details.id, mediaType) ? 'active' : ''}" id="watch-btn" data-id="${details.id}" data-type="${mediaType}" aria-pressed="${isInWatchlist(details.id, mediaType)}" title="${isInWatchlist(details.id, mediaType) ? 'Quitar de Por ver' : 'Agregar a Por ver'}" aria-label="${isInWatchlist(details.id, mediaType) ? 'Quitar de Por ver' : 'Agregar a Por ver'}">${bookmarkSVG}</button>
                            <button class="pcd-pill-btn trivia-btn" id="trivia-btn" title="Jugar Cine-Trivia">Trivia</button>
                            ${details.external_ids && details.external_ids.imdb_id ? `<button type="button" class="pcd-pill-btn pcd-stremio-btn" data-stremio-type="${isTv ? 'series' : 'movie'}" data-stremio-id="${details.external_ids.imdb_id}" title="Abrir en la app de Stremio">${stremioSVG}<span>Stremio</span></button>` : ''}
                            <span class="pcd-actions__sep" aria-hidden="true"></span>
                            ${linkChips}
                        </div>
                    </div>
                </div>
            </section>

            <div class="pcd-main">
                <div class="pcd-col">
                    <div class="pcd-tabs" role="tablist" aria-label="Contenido">
                        ${tabs.map(([id, label], i) => `<button type="button" role="tab" class="pcd-tab" id="pcd-tab-${id}" data-tab="${id}" aria-controls="pcd-panel-${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`).join('')}
                    </div>

                    ${ytVideos.length ? `<div class="pcd-panel" role="tabpanel" id="pcd-panel-videos" aria-labelledby="pcd-tab-videos" ${tabs[0][0] === 'videos' ? '' : 'hidden'}><div class="pcd-videos">${videosHTML}</div></div>` : ''}
                    ${backdropImgs.length ? `<div class="pcd-panel" role="tabpanel" id="pcd-panel-images" aria-labelledby="pcd-tab-images" ${tabs[0][0] === 'images' ? '' : 'hidden'}><div class="pcd-shots">${imagesHTML}</div></div>` : ''}
                    ${castAll.length ? `<div class="pcd-panel" role="tabpanel" id="pcd-panel-cast" aria-labelledby="pcd-tab-cast" hidden><div class="pcd-card"><div class="pcd-people pcd-people--all">${castAll.slice(0, 40).map(personHTML).join('')}</div></div></div>` : ''}
                    <div class="pcd-panel" role="tabpanel" id="pcd-panel-similar" aria-labelledby="pcd-tab-similar" ${tabs[0][0] === 'similar' ? '' : 'hidden'}><div class="pcd-similar" data-state="idle"></div></div>

                    ${castAll.length ? `
                    <section class="pcd-card pcd-cast-top">
                        <div class="pcd-card__head">
                            <h2 class="pcd-label">Reparto principal</h2>
                            ${castAll.length > 6 ? `<button type="button" class="pcd-link" data-goto-tab="cast">Ver todo</button>` : ''}
                        </div>
                        <div class="pcd-people">${castAll.slice(0, 6).map(personHTML).join('')}</div>
                    </section>` : ''}

                    <section class="pcd-card pcd-news" data-state="idle" aria-labelledby="pcd-news-title">
                        <div class="pcd-card__head">
                            <h2 class="pcd-label" id="pcd-news-title">Noticias</h2>
                            <a class="pcd-link pcd-news__more" href="#" target="_blank" rel="noopener noreferrer" hidden>Ver más</a>
                        </div>
                        <div class="pcd-news__list" aria-live="polite"></div>
                    </section>
                </div>

                <aside class="pcd-card pcd-facts">
                    <div class="pcd-facts__links">${linkChips}</div>
                    <h2 class="pcd-label">Ficha</h2>
                    <dl class="pcd-dl">
                        ${factRows.map(([k, v, cls]) => `<dt>${k}</dt><dd class="${cls || ''}">${v}</dd>`).join('')}
                    </dl>
                    <div class="pcd-divider"></div>
                    <h3 class="pcd-label">Dónde ver</h3>
                    ${providers.length ? `
                    <div class="pcd-providers">
                        ${providers.map(p => `<a href="${watchLink}" target="_blank" rel="noopener noreferrer" title="Ver en ${esc(p.provider_name)}"><img src="https://image.tmdb.org/t/p/w92${p.logo_path}" alt="${esc(p.provider_name)}"></a>`).join('')}
                    </div>
                    <p class="pcd-fine">Según tu país, desde TMDB y JustWatch.</p>` : `<p class="pcd-fine">Sin datos de plataformas para tu país. <a href="${watchLink}" target="_blank" rel="noopener noreferrer">Buscar en JustWatch</a></p>`}
                </aside>
            </div>

            <footer class="site-credits footer-credits">
                Desarrollado por <a href="https://www.diegogarcia-dev.com.ar" target="_blank">Diego Garcia</a>
            </footer>
        </div>
    `;

    main.innerHTML = html;
    const root = main.querySelector('.pcd');
    initTitleNews(root.querySelector('.pcd-news'), details);
    root.querySelector('.pcd-stremio-btn')?.addEventListener('click', (e) => {
        const b = e.currentTarget;
        openInStremio(b.dataset.stremioType, b.dataset.stremioId, title);
    });

    // Pestañas (con flechas del teclado, como pide el patrón ARIA de tabs)
    const tabBtns = [...root.querySelectorAll('.pcd-tab')];
    const selectTab = (id, focus = false) => {
        tabBtns.forEach(b => {
            const on = b.dataset.tab === id;
            b.setAttribute('aria-selected', on);
            b.tabIndex = on ? 0 : -1;
            if (on && focus) b.focus();
        });
        root.querySelectorAll('.pcd-panel').forEach(p => { p.hidden = p.id !== `pcd-panel-${id}`; });
        if (id !== 'videos') stopInlinePlayer();
        if (id === 'similar') loadSimilar();
        if (id === 'images') loadMoreImages();
    };
    tabBtns.forEach((b, i) => {
        b.addEventListener('click', () => selectTab(b.dataset.tab));
        b.addEventListener('keydown', (e) => {
            const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            selectTab(tabBtns[(i + step + tabBtns.length) % tabBtns.length].dataset.tab, true);
        });
    });
    root.querySelectorAll('[data-goto-tab]').forEach(b => b.addEventListener('click', () => {
        selectTab(b.dataset.gotoTab);
        root.querySelector('.pcd-tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));

    // Similares: se piden recién al abrir la pestaña
    const similarEl = root.querySelector('.pcd-similar');
    async function loadSimilar() {
        if (!similarEl || similarEl.dataset.state !== 'idle') return;
        similarEl.dataset.state = 'loading';
        similarEl.innerHTML = `<p class="pcd-fine">Cargando…</p>`;
        try {
            const base = `https://api.themoviedb.org/3/${mediaType}/${details.id}`;
            let res = await (await fetch(`${base}/recommendations?api_key=${TMDB_API_KEY}&language=${lang}`)).json();
            let list = (res.results || []).filter(r => r.poster_path);
            if (list.length < 4) {
                res = await (await fetch(`${base}/similar?api_key=${TMDB_API_KEY}&language=${lang}`)).json();
                list = list.concat((res.results || []).filter(r => r.poster_path && !list.some(l => l.id === r.id)));
            }
            list = list.slice(0, 12);
            similarEl.dataset.state = 'done';
            if (!list.length) {
                similarEl.innerHTML = `<p class="pcd-fine">No encontramos títulos parecidos.</p>`;
                return;
            }
            similarEl.innerHTML = list.map(r => `
                <button type="button" class="pcd-similar__item" data-id="${r.id}" data-type="${r.media_type || mediaType}" data-title="${esc(r.title || r.name)}">
                    <img src="https://image.tmdb.org/t/p/w342${r.poster_path}" alt="" loading="lazy">
                    <span class="pcd-similar__title">${esc(r.title || r.name)}</span>
                    <span class="pcd-similar__year">${(r.release_date || r.first_air_date || '').slice(0, 4)}${r.vote_average ? ` · ★ ${r.vote_average.toFixed(1)}` : ''}</span>
                </button>`).join('');
            similarEl.querySelectorAll('.pcd-similar__item').forEach(item => {
                item.addEventListener('click', async () => {
                    const s = document.getElementById('search-query');
                    if (s) s.value = item.dataset.title;
                    saveCurrentState();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    try {
                        const r = await fetch(`https://api.themoviedb.org/3/${item.dataset.type}/${item.dataset.id}?api_key=${TMDB_API_KEY}&language=${lang}&append_to_response=credits,external_ids,videos,images,watch/providers`);
                        renderMovieDetails(await r.json(), item.dataset.type);
                    } catch (err) {
                        console.error(err);
                    }
                });
            });
        } catch (err) {
            console.error(err);
            similarEl.dataset.state = 'idle';
            similarEl.innerHTML = `<p class="pcd-fine">No se pudieron cargar los títulos similares.</p>`;
        }
    }
    if (tabs[0][0] === 'similar') loadSimilar();

    // Vídeos: suenan dentro de su miniatura. El play del póster y "Ver trailer" llevan a la
    // pestaña Videos y reproducen ese mismo vídeo ahí.
    root.querySelectorAll('.pcd-video__thumb').forEach(card => {
        const play = () => playVideoInline(card, card.dataset.videoKey, { card, title });
        card.addEventListener('click', play);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); }
        });
    });
    root.querySelectorAll('.pcd-play, .pcd-cta').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const key = btn.dataset.videoKey;
            const card = [...root.querySelectorAll('.pcd-video__thumb')].find(c => c.dataset.videoKey === key);
            if (!card) return;
            selectTab('videos');
            playVideoInline(card, key, { card, title });
        });
    });

    // Imágenes en el visor. La ficha llega con las imágenes de un solo idioma (a veces una sola):
    // al abrir la pestaña se piden también las neutras y las en inglés.
    const shotsEl = root.querySelector('.pcd-shots');
    if (shotsEl) {
        shotsEl.addEventListener('click', (e) => {
            const shot = e.target.closest('.pcd-shot');
            if (shot) openLightbox(`<img src="${shot.dataset.full}" alt="${esc(title)}">`, title, details.overview || '', year, ratingStr);
        });
    }
    let imagesLoaded = backdropImgs.length >= 9;
    async function loadMoreImages() {
        if (imagesLoaded || !shotsEl) return;
        imagesLoaded = true;
        try {
            const res = await (await fetch(`https://api.themoviedb.org/3/${mediaType}/${details.id}/images?api_key=${TMDB_API_KEY}&include_image_language=null,en,${lang.split('-')[0]}`)).json();
            const seen = new Set(backdropImgs.map(b => b.file_path));
            const extra = (res.backdrops || []).filter(b => !seen.has(b.file_path)).slice(0, 12 - backdropImgs.length);
            shotsEl.insertAdjacentHTML('beforeend', extra.map((b, i) => `
                <button type="button" class="pcd-shot" data-full="https://image.tmdb.org/t/p/w1280${b.file_path}" aria-label="Ver imagen ${backdropImgs.length + i + 1}">
                    <img src="https://image.tmdb.org/t/p/w780${b.file_path}" alt="" loading="lazy">
                </button>`).join(''));
        } catch (err) {
            console.error(err);
        }
    }
    if (tabs[0][0] === 'images') loadMoreImages();

    // Color del título tomado del póster
    if (details.poster_path) {
        extractColorFromUrl(`https://image.tmdb.org/t/p/w300${details.poster_path}`).then(color => {
            const lift = (v) => Math.min(255, v + 40);
            root.style.setProperty('--pcd-title', `rgb(${lift(color.r)}, ${lift(color.g)}, ${lift(color.b)})`);
        });
    }

    const favBtnEl = document.getElementById('fav-btn');
    if (favBtnEl) {
        favBtnEl.addEventListener('click', () => {
            toggleFavorite({
                id: details.id,
                title: title,
                backdrop_path: details.backdrop_path,
                poster_path: details.poster_path,
                media_type: mediaType
            }, favBtnEl);
            if (document.getElementById('backdrop-settings-menu').classList.contains('active')) {
                renderSettingsFavorites();
            }
        });
    }

    document.getElementById('watch-btn')?.addEventListener('click', (e) => {
        toggleWatchlist({
            id: details.id,
            title: title,
            poster_path: details.poster_path,
            media_type: mediaType
        }, e.currentTarget);
    });

    const triviaBtnEl = document.getElementById('trivia-btn');
    if (triviaBtnEl) triviaBtnEl.addEventListener('click', () => initCineTrivia(details));

    // Personas: abren el panel del actor
    root.querySelectorAll('.clickable-person').forEach(el => {
        el.addEventListener('click', async () => {
            try {
                const res = await fetch(`https://api.themoviedb.org/3/person/${el.dataset.id}?api_key=${TMDB_API_KEY}&language=${lang}&append_to_response=combined_credits,external_ids`);
                openActorDrawer(await res.json());
            } catch (err) {
                console.error(err);
            }
        });
    });

    // Cargar backdrops específicos de la película
    loadMovieBackdrops(details.id, mediaType, title);
}

function renderPersonDetails(details) {
    pushNavState();
    enterDetailMode();
    const main = document.getElementById('main-content');
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const settingsBtn = document.getElementById('settings-backdrop-btn');
    if (settingsBtn) settingsBtn.style.display = 'none';
    const labelEl = document.getElementById('backdrop-label');
    if (labelEl) labelEl.textContent = 'Persona';

    const isBackButton = appHistory.length > 0;
    const btnAction = isBackButton ? 'goBack()' : 'restoreHome()';
    const btnTitle = isBackButton ? 'Volver atrás' : 'Volver al inicio';
    const btnIcon = isBackButton
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>`;

    main.innerHTML = `
        <div class="movie-details-container pcd pcp">
            <div class="pcd-bar">
                <button class="pcd-bar__btn" onclick="${btnAction}" title="${btnTitle}" aria-label="${btnTitle}">${btnIcon}</button>
                <span class="pcd-bar__label" title="${esc(details.name)}">${esc(details.name)}</span>
                <button class="pcd-bar__btn" onclick="toggleBackdropView()" title="Ver el fondo a pantalla completa" aria-label="Ver el fondo a pantalla completa">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></svg>
                </button>
            </div>
            <div class="pcp-body"></div>
            <footer class="site-credits footer-credits">
                Desarrollado por <a href="https://www.diegogarcia-dev.com.ar" target="_blank">Diego Garcia</a>
            </footer>
        </div>
    `;

    const { known } = buildPersonPanel(details, main.querySelector('.pcp-body'), { page: true });

    // De fondo, una escena de su obra más conocida (o su foto si no hay)
    const bgPath = (known && known.backdrop) || details.profile_path;
    if (bgPath) {
        setBackdrops([{
            url: `https://image.tmdb.org/t/p/original${bgPath}`,
            title: known && known.backdrop ? known.title : details.name,
            id: known && known.backdrop ? known.id : undefined,
            type: known && known.backdrop ? known.type : undefined,
            poster: known && known.backdrop ? (known.poster || '') : ''
        }]);
        initCarousel();
    }
}

// --- Back to top functionality ---
// While the tabbed layout is active, the document itself doesn't scroll — each tab
// panel scrolls independently — so track whichever panel is currently active instead.
const backToTopBtn = document.getElementById('back-to-top-btn');
if (backToTopBtn) {
    function getActiveTabPanel() {
        if (!document.body.classList.contains('tabs-active')) return null;
        const activeName = document.body.dataset.activeTab || 'home';
        const viewport = document.getElementById('tab-viewport');
        return viewport ? viewport.querySelector(`.tab-panel[data-tab="${activeName}"]`) : null;
    }

    function checkBackToTop() {
        const panel = getActiveTabPanel();
        const y = panel ? panel.scrollTop : window.scrollY;
        backToTopBtn.classList.toggle('visible', y > 400);
    }

    document.addEventListener('scroll', checkBackToTop, { capture: true, passive: true });

    backToTopBtn.addEventListener('click', () => {
        const panel = getActiveTabPanel();
        if (panel) {
            panel.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });
}

// --- Cine-Roulette Feature ---
// Azar sin sesgo: crypto cuando está disponible, con rechazo del resto que desbalancea
// el módulo (Math.random es el respaldo).
function randomInt(max) {
    if (max <= 0) return 0;
    const crypto = window.crypto || window.msCrypto;
    if (crypto && crypto.getRandomValues) {
        const limit = Math.floor(0xFFFFFFFF / max) * max;
        const buf = new Uint32Array(1);
        do {
            crypto.getRandomValues(buf);
        } while (buf[0] >= limit);
        return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
}

function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// Nº de páginas por género (para sortear sobre todo el catálogo sin repetir la petición sonda)
const roulettePageCache = new Map();
let lastRouletteWinnerId = null;

// La abre el botón de la barra de Inicio (delegación); queda como no-op si falta el modal.
let openCineRoulette = () => { };
window.closeCineRoulette = function () {
    const modal = document.getElementById('roulette-modal');
    if (modal) modal.classList.remove('active');
    document.body.classList.remove('roulette-active');
    document.documentElement.classList.remove('roulette-active');
};

function initCineRoulette() {
    const modal = document.getElementById('roulette-modal');
    const closeBtn = document.getElementById('roulette-close-btn');
    const spinBtn = document.getElementById('roulette-spin-btn');
    const genreSelect = document.getElementById('roulette-genre-select');
    const track = document.getElementById('roulette-track');
    const winnerCard = document.getElementById('roulette-winner-card');

    if (!modal || !closeBtn || !spinBtn || !genreSelect || !track || !winnerCard) return;

    const spinLabel = spinBtn.querySelector('.roulette-spin-label');
    const chipsEl = document.getElementById('roulette-genre-chips');

    // Chips de género: el <select> oculto sigue siendo la fuente del valor
    const renderGenreChips = () => {
        if (!chipsEl) return;
        chipsEl.innerHTML = [...genreSelect.options].map(o => `
            <button type="button" class="pcm-chip" role="radio" data-genre="${escapeAttr(o.value)}"
                aria-checked="${o.value === genreSelect.value}">${escapeHTML(o.textContent)}</button>`).join('');
    };
    if (chipsEl) {
        chipsEl.addEventListener('click', (e) => {
            const chip = e.target.closest('[data-genre]');
            if (!chip || spinBtn.disabled) return;
            genreSelect.value = chip.dataset.genre;
            genreSelect.dispatchEvent(new Event('change', { bubbles: true }));
            chipsEl.querySelectorAll('[data-genre]').forEach(c => c.setAttribute('aria-checked', String(c === chip)));
        });
    }
    renderGenreChips();

    // Antes de girar, el rodillo muestra pósters de la cartelera (o tarjetas vacías)
    const fillPreviewReel = () => {
        const now = (typeof pcsState !== 'undefined' && pcsState.data && pcsState.data.now) || [];
        const posters = now.filter(m => m.poster).slice(0, 11).map(m => `https://image.tmdb.org/t/p/w185${m.poster}`);
        const items = posters.length ? posters : new Array(9).fill('');
        track.innerHTML = items.map(src => `
            <div class="roulette-item roulette-item--preview">${src ? `<img src="${src}" alt="" loading="lazy">` : ''}</div>`).join('');
        track.style.transition = 'none';
        // Centra el rodillo de muestra bajo el puntero
        requestAnimationFrame(() => {
            const wheel = track.parentElement;
            const offset = Math.max(0, (track.scrollWidth - wheel.clientWidth) / 2);
            track.style.transform = `translateX(-${offset}px)`;
        });
    };

    openCineRoulette = () => {
        if (typeof window.toggleChat === 'function') window.toggleChat(false);
        if (typeof window.closeSettingsMenu === 'function') window.closeSettingsMenu();
        modal.classList.add('active');
        document.body.classList.add('roulette-active');
        document.documentElement.classList.add('roulette-active');
        winnerCard.classList.remove('active');
        winnerCard.innerHTML = '';
        fillPreviewReel();
        spinBtn.disabled = false;
        if (spinLabel) spinLabel.textContent = 'Girar la ruleta';
        requestAnimationFrame(() => closeBtn.focus({ preventScroll: true }));
    };

    const closeRouletteModal = () => {
        modal.classList.remove('active');
        document.body.classList.remove('roulette-active');
        document.documentElement.classList.remove('roulette-active');
    };
    window.closeCineRoulette = closeRouletteModal;

    closeBtn.addEventListener('click', closeRouletteModal);
    enableSheetSwipe(modal.querySelector('.roulette-modal-content'), closeRouletteModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('active')) closeRouletteModal();
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeRouletteModal();
        }
    });

    spinBtn.addEventListener('click', async () => {
        spinBtn.disabled = true;
        winnerCard.classList.remove('active');
        if (spinLabel) spinLabel.textContent = 'Girando…';
        track.innerHTML = '';
        track.style.transition = 'none';
        track.style.transform = 'translateX(0)';

        const genre = genreSelect.value;
        const lang = PC_LANG;

        try {
            const discover = (page) => `https://api.themoviedb.org/3/discover/movie?api_key=${TMDB_API_KEY}&with_genres=${genre}&page=${page}&vote_average.gte=6.2&vote_count.gte=200&sort_by=popularity.desc&language=${lang}&include_adult=false`;

            // Antes se pedía siempre una de las 5 primeras páginas y el ganador era el índice
            // fijo 23 del carril (= el 4º resultado de esa página), así que solo había 5
            // películas posibles. Ahora se sortea una página de todo el catálogo del género…
            let pageCount = roulettePageCache.get(genre);
            if (!pageCount) {
                const probe = await fetch(discover(1));
                const probeData = await probe.json();
                pageCount = Math.min(probeData.total_pages || 1, 500);
                roulettePageCache.set(genre, pageCount);
            }

            const res = await fetch(discover(randomInt(pageCount) + 1));
            const data = await res.json();

            if (!data.results || data.results.length < 10) {
                alert("No se encontraron suficientes películas para esta selección. Intenta con otro género.");
                spinBtn.disabled = false;
                if (spinLabel) spinLabel.textContent = 'Girar la ruleta';
                return;
            }

            // …y el carril se baraja, así que el ganador no depende de la posición en TMDB.
            let pool = shuffleArray(data.results.filter(m => m.poster_path));
            if (pool.length < 6) pool = shuffleArray([...data.results]);
            if (pool.length > 1 && pool[0].id === lastRouletteWinnerId) {
                pool.push(pool.shift());
            }

            const movies = [];
            while (movies.length < 36) {
                movies.push(...shuffleArray([...pool]));
            }
            movies.length = 36;

            // …y hasta el punto de parada se sortea dentro del tramo final del carril.
            const winningIndex = 26 + randomInt(6);
            const winner = movies[winningIndex];
            lastRouletteWinnerId = winner.id;

            track.innerHTML = movies.map((m, idx) => {
                const poster = m.poster_path ? `https://image.tmdb.org/t/p/w185${m.poster_path}` : 'https://via.placeholder.com/120x180?text=No+Poster';
                return `
                    <div class="roulette-item" id="roulette-item-${idx}">
                        <img src="${poster}" alt="${m.title}">
                    </div>
                `;
            }).join('');

            // El paso se mide del DOM (las tarjetas cambian de tamaño en móvil).
            const firstItem = track.querySelector('.roulette-item');
            const gap = parseFloat(getComputedStyle(track).columnGap || '16') || 16;
            const cardWidth = (firstItem ? firstItem.offsetWidth : 120) + gap;
            // Parada ligeramente descentrada dentro de la tarjeta ganadora: más natural
            // y deja claro que el punto de frenado no está prefijado.
            const jitter = randomInt(Math.round(cardWidth * 0.5)) - Math.round(cardWidth * 0.25);
            const spinTranslation = winningIndex * cardWidth + jitter;
            const spinDuration = 3.6 + randomInt(1200) / 1000;

            modal.classList.add('spinning');

            setTimeout(() => {
                track.style.transition = `transform ${spinDuration}s cubic-bezier(0.15, 0.85, 0.35, 1)`;
                track.style.transform = `translateX(-${spinTranslation}px)`;
            }, 50);

            setTimeout(() => {
                modal.classList.remove('spinning');
                const winElement = document.getElementById(`roulette-item-${winningIndex}`);
                if (winElement) winElement.classList.add('active');

                const winnerItem = toItem(winner, 'movie');
                const winnerPoster = winner.poster_path ? `https://image.tmdb.org/t/p/w185${winner.poster_path}` : '';
                winnerCard.innerHTML = `
                    <div class="roulette-winner-poster">
                        ${winnerPoster ? `<img src="${winnerPoster}" alt="">` : ''}
                    </div>
                    <div class="roulette-winner-info">
                        <p class="roulette-winner-kicker">Te tocó · Película</p>
                        <h3 class="roulette-winner-title">${escapeHTML(winner.title)}</h3>
                        <p class="roulette-winner-rating">${ratingMetaHTML(winnerItem, 2)}</p>
                        <p class="roulette-winner-synopsis">${escapeHTML(winner.overview || 'Sin sinopsis disponible.')}</p>
                        <div class="roulette-winner-actions">
                            <button type="button" class="pch-cta roulette-winner-btn" id="roulette-view-winner-btn" data-id="${winner.id}">Ver ficha</button>
                            <button type="button" class="pcs-pill roulette-winner-trailer" id="roulette-winner-trailer">
                                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>Tráiler
                            </button>
                        </div>
                    </div>
                `;
                winnerCard.classList.add('active');
                spinBtn.disabled = false;
                if (spinLabel) spinLabel.textContent = 'Girar de nuevo';
                winnerCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

                document.getElementById('roulette-winner-trailer').addEventListener('click', () => {
                    closeRouletteModal();
                    playTrailerInLightbox(winnerItem);
                });

                document.getElementById('roulette-view-winner-btn').addEventListener('click', async () => {
                    const id = winner.id;
                    if (searchInput) {
                        searchInput.value = winner.title;
                    }
                    closeRouletteModal();
                    saveCurrentState();
                    window.scrollTo({ top: 30, behavior: 'smooth' });
                    try {
                        const detailsRes = await fetch(`https://api.themoviedb.org/3/movie/${id}?api_key=${TMDB_API_KEY}&language=${lang}&append_to_response=credits,external_ids,videos,images,watch/providers`);
                        const details = await detailsRes.json();
                        renderMovieDetails(details, 'movie');
                    } catch (err) {
                        console.error(err);
                    }
                });

            }, spinDuration * 1000 + 120);

        } catch (err) {
            console.error(err);
            alert("Error al girar la ruleta. Por favor reintenta.");
            spinBtn.disabled = false;
            if (spinLabel) spinLabel.textContent = 'Girar la ruleta';
        }
    });
}

initCineRoulette();

// --- Actor Drawer ---
// Fecha en la que la persona participó en un crédito (no la del estreno de la obra).
// En series, first_air_date es el estreno de la serie: alguien que fue invitado en 2022 a un
// programa que arrancó en 1988 aparecía en 1988. TMDB trae la fecha real de su primer
// episodio en first_credit_air_date. El año se lee del texto: new Date('2019-01-01') es
// UTC y en Argentina (UTC-3) getFullYear() devolvía 2018.
function creditDate(c) {
    if (!c) return '';
    if (c.media_type === 'tv') return c.first_credit_air_date || c.first_air_date || '';
    return c.release_date || c.first_air_date || '';
}

// "2022-02-18" → "18 feb 2022" (sin pasar por Date, para no correr el día por zona horaria)
function formatCreditDate(iso) {
    const [y, m, d] = (iso || '').split('-').map(Number);
    if (!y) return '';
    if (!m) return String(y);
    const month = new Intl.DateTimeFormat(PC_LANG, { month: 'short', timeZone: 'UTC' })
        .format(Date.UTC(y, m - 1, 1)).replace('.', '');
    return d ? `${d} ${month} ${y}` : `${month} ${y}`;
}

function creditYear(c) {
    const y = parseInt(creditDate(c).slice(0, 4), 10);
    return Number.isFinite(y) ? y : null;
}

// Apariciones como sí mismo (entrevistas, talk shows, galas): no son papeles actuados.
const SELF_GENRES = [10763, 10764, 10767]; // News, Reality, Talk
function isSelfAppearance(c) {
    const role = (c.character || '').trim().toLowerCase();
    if (/^(self|himself|herself|themselves|él mismo|ella misma)\b/.test(role)) return true;
    return c.media_type === 'tv' && (c.genre_ids || []).some(g => SELF_GENRES.includes(g));
}

// Contenido de una persona (foto, datos, trayectoria y biografía). Lo usan el panel lateral
// del actor y la página de persona que se abre desde la búsqueda; opts.page agrega
// "Más conocido por" y la cabecera grande.
function buildPersonPanel(details, body, opts = {}) {
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    // ─── Créditos: uno por obra, fechado cuando la persona actuó ───
    const byWork = new Map();
    (details.combined_credits && details.combined_credits.cast ? details.combined_credits.cast : []).forEach(c => {
        const date = creditDate(c);
        if (!creditYear(c)) return;
        const key = `${c.media_type}-${c.id}`;
        const prev = byWork.get(key);
        if (prev) {
            // La misma obra con varios personajes: se queda la fecha más temprana y se suman los papeles
            if (c.character && !prev.roles.includes(c.character)) prev.roles.push(c.character);
            if (date < prev.date) prev.date = date;
            return;
        }
        byWork.set(key, {
            id: c.id,
            type: c.media_type,
            title: c.title || c.name,
            roles: c.character ? [c.character] : [],
            date,
            year: creditYear(c),
            episodes: c.episode_count || 0,
            self: isSelfAppearance(c),
            poster: c.poster_path,
            backdrop: c.backdrop_path,
            votes: c.vote_count || 0,
            popularity: c.popularity || 0
        });
    });
    const today = new Date().toISOString().slice(0, 10);
    // Fuera quedan los créditos sin póster y los que casi nadie votó (cortos, proyectos sin datos);
    // los que todavía no se estrenaron se muestran igual.
    const works = [...byWork.values()]
        .filter(w => w.poster && (w.votes >= 5 || w.date > today))
        .sort((a, b) => a.date.localeCompare(b.date));
    const acted = works.filter(w => !w.self);
    const selfCount = works.length - acted.length;

    // Escena de fondo: la obra con más votos que tenga imagen, sin cameos en series
    // (antes ganaba la más popular del momento, y con Mel Gibson salía Los Simpson).
    const known = acted.filter(w => w.backdrop && (w.type !== 'tv' || w.episodes >= 3))
        .sort((a, b) => b.votes - a.votes)[0]
        || [...acted].sort((a, b) => b.popularity - a.popularity)[0];
    const heroBg = known && known.backdrop ? `https://image.tmdb.org/t/p/w780${known.backdrop}` : '';

    const avatar = details.profile_path ? `https://image.tmdb.org/t/p/w300${details.profile_path}` : '';
    const dept = { Acting: 'Actuación', Directing: 'Dirección', Writing: 'Guion', Production: 'Producción', Sound: 'Música', Camera: 'Fotografía', Editing: 'Montaje' }[details.known_for_department] || details.known_for_department || 'Actuación';

    const chips = [
        details.birthday && `<span class="pca-chip">Nació el ${esc(formatCreditDate(details.birthday))}</span>`,
        details.deathday && `<span class="pca-chip">Falleció el ${esc(formatCreditDate(details.deathday))}</span>`,
        details.place_of_birth && `<span class="pca-chip">${esc(details.place_of_birth)}</span>`,
        acted.length && `<span class="pca-chip">Debut: ${acted[0].year}</span>`,
        acted.length && `<span class="pca-chip">${acted.length} ${acted.length === 1 ? 'papel' : 'papeles'}</span>`
    ].filter(Boolean).join('');
    const links = [
        details.external_ids && details.external_ids.imdb_id && `<a class="pca-chip is-imdb" href="https://www.imdb.com/name/${details.external_ids.imdb_id}" target="_blank" rel="noopener noreferrer">IMDb</a>`,
        `<a class="pca-chip is-tmdb" href="https://www.themoviedb.org/person/${details.id}" target="_blank" rel="noopener noreferrer">TMDB</a>`
    ].filter(Boolean).join('');

    const bio = (details.biography || '').trim();

    // Series con 1 o 2 episodios (cameos, voces invitadas) no cuentan como "más conocido por"
    const knownFor = opts.page ? acted.filter(w => w.type !== 'tv' || w.episodes >= 3)
        .sort((a, b) => b.votes - a.votes).slice(0, 6) : [];
    const knownHTML = knownFor.length ? `
            <section class="pca-section pca-section--pad pca-known" aria-labelledby="pca-conocido">
                <h4 class="pca-label" id="pca-conocido">Más conocido por</h4>
                <div class="pca-known__row">
                    ${knownFor.map(w => `
                    <button type="button" class="pca-known__item pca-work-link" data-id="${w.id}" data-type="${w.type}" data-title="${esc(w.title)}">
                        <img src="https://image.tmdb.org/t/p/w342${w.poster}" alt="" loading="lazy">
                        <span class="pca-known__title">${esc(w.title)}</span>
                        <span class="pca-known__meta">${w.year}${w.roles.length ? ` · ${esc(w.roles[0])}` : ''}</span>
                    </button>`).join('')}
                </div>
            </section>` : '';

    body.innerHTML = `
        <div class="pca ${opts.page ? 'pca--page' : ''}">
            <header class="pca-hero" style="${heroBg && !opts.page ? `--pca-bg: url('${heroBg}')` : ''}">
                ${avatar ? `<img class="pca-photo" src="${avatar}" alt="${esc(details.name)}">` : `<div class="pca-photo" aria-hidden="true"></div>`}
                <div class="pca-head">
                    <p class="pca-kicker">${esc(dept)}</p>
                    ${opts.page ? `<h1 class="pca-name">${esc(details.name)}</h1>` : `<h3 class="pca-name">${esc(details.name)}</h3>`}
                    <div class="pca-chips">${chips}${links}</div>
                </div>
            </header>
            ${knownHTML}
            <section class="pca-section" aria-labelledby="pca-trayectoria">
                <div class="pca-section__head">
                    <div>
                        <h4 class="pca-h2" id="pca-trayectoria">Trayectoria</h4>
                        <p class="pca-sub">Cada obra está en la fecha en que actuó. En series, su primer episodio.</p>
                    </div>
                    <div class="pca-controls">
                        <div class="pca-seg" role="group" aria-label="Tipo de obra">
                            <button type="button" data-kind="all" aria-pressed="true">Todo</button>
                            <button type="button" data-kind="movie" aria-pressed="false">Cine</button>
                            <button type="button" data-kind="tv" aria-pressed="false">Series</button>
                        </div>
                        ${selfCount ? `<label class="pca-toggle"><input type="checkbox" class="pca-self"> Como sí mismo (${selfCount})</label>` : ''}
                    </div>
                </div>
                <div class="pca-track"><div class="pca-line"></div></div>
            </section>

            <section class="pca-section pca-section--pad">
                <h4 class="pca-label">Biografía</h4>
                <p class="pca-bio ${bio.length > 420 ? 'is-clamped' : ''}">${esc(bio || 'No hay biografía disponible en tu idioma.')}</p>
                ${bio.length > 420 ? `<button type="button" class="pca-more" aria-expanded="false">Leer más</button>` : ''}
            </section>
        </div>
    `;

    const line = body.querySelector('.pca-line');
    const track = body.querySelector('.pca-track');
    const state = { kind: 'all', self: false };

    const workHTML = (w) => {
        const kind = w.self ? 'Como sí mismo' : w.type === 'tv' ? `Serie${w.episodes ? ` · ${w.episodes} ep.` : ''}` : 'Cine';
        const dateLabel = `${w.type === 'tv' ? 'Primer episodio' : 'Estreno'}: ${formatCreditDate(w.date)}${w.date > today ? ' (próximo)' : ''}`;
        return `
            <button type="button" class="pca-work ${w.type === 'tv' ? 'is-tv' : ''}" data-id="${w.id}" data-type="${w.type}" data-title="${esc(w.title)}">
                <img class="pca-work__poster" src="https://image.tmdb.org/t/p/w185${w.poster}" alt="" loading="lazy">
                <span class="pca-work__text">
                    <span class="pca-work__kind">${kind}</span>
                    <span class="pca-work__title">${esc(w.title)}</span>
                    ${w.roles.length ? `<span class="pca-work__role">${esc(w.roles.join(' / '))}</span>` : ''}
                    <span class="pca-work__date">${dateLabel}</span>
                </span>
            </button>`;
    };

    const renderTimeline = () => {
        const list = works.filter(w => (state.self || !w.self) && (state.kind === 'all' || w.type === state.kind));
        if (!list.length) {
            line.innerHTML = `<p class="pca-empty">No hay obras para este filtro.</p>`;
            return;
        }
        const groups = [];
        list.forEach(w => {
            const last = groups[groups.length - 1];
            if (last && last.year === w.year) last.items.push(w);
            else groups.push({ year: w.year, items: [w] });
        });
        line.innerHTML = groups.map((g, i) => {
            const skipped = i ? g.year - groups[i - 1].year - 1 : 0;
            const gap = skipped > 0 ? `
                <div class="pca-gap" aria-hidden="true">
                    <div class="pca-gap__rail"></div>
                    <p class="pca-gap__label">${skipped} ${skipped === 1 ? 'año' : 'años'}</p>
                </div>` : '';
            return `${gap}
                <div class="pca-year">
                    <div class="pca-year__head">
                        <div class="pca-year__label">${g.year}</div>
                        <div class="pca-year__rail"><span class="pca-dot"></span></div>
                    </div>
                    <div class="pca-year__items">${g.items.map(workHTML).join('')}</div>
                </div>`;
        }).join('');
        // Arranca mostrando lo más reciente en la línea horizontal
        track.scrollLeft = track.scrollWidth;
    };

    body.querySelectorAll('.pca-seg button').forEach(btn => {
        btn.addEventListener('click', () => {
            state.kind = btn.dataset.kind;
            body.querySelectorAll('.pca-seg button').forEach(b => b.setAttribute('aria-pressed', b === btn));
            renderTimeline();
        });
    });
    const selfToggle = body.querySelector('.pca-self');
    if (selfToggle) selfToggle.addEventListener('change', () => { state.self = selfToggle.checked; renderTimeline(); });

    const more = body.querySelector('.pca-more');
    if (more) {
        more.addEventListener('click', () => {
            const bioEl = body.querySelector('.pca-bio');
            const open = bioEl.classList.toggle('is-clamped') === false;
            more.textContent = open ? 'Leer menos' : 'Leer más';
            more.setAttribute('aria-expanded', open);
        });
    }

    // Tocar una obra abre su ficha
    body.querySelector('.pca').addEventListener('click', (e) => {
        const card = e.target.closest('.pca-work, .pca-work-link');
        if (!card) return;
        if (typeof opts.onOpenWork === 'function') opts.onOpenWork();
        openWorkDetail(card.dataset.id, card.dataset.type, card.dataset.title);
    });

    renderTimeline();
    return { known, heroBg };
}

// Abre la ficha de una obra desde la trayectoria de una persona
async function openWorkDetail(id, type, title) {
    const searchInput = document.getElementById('search-query');
    if (searchInput) searchInput.value = title;
    saveCurrentState();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
        const res = await fetch(`https://api.themoviedb.org/3/${type}/${id}?api_key=${TMDB_API_KEY}&language=${PC_LANG}&append_to_response=credits,external_ids,videos,images,watch/providers`);
        renderMovieDetails(await res.json(), type);
    } catch (err) {
        console.error(err);
    }
}

function openActorDrawer(details) {
    const drawer = document.getElementById('actor-drawer');
    const backdrop = document.getElementById('drawer-backdrop');
    const body = document.getElementById('actor-drawer-body');
    if (!drawer || !backdrop || !body) return;
    drawer.classList.add('is-redesign');
    buildPersonPanel(details, body, {
        onOpenWork: () => {
            drawer.classList.remove('active');
            backdrop.classList.remove('active');
        }
    });
    drawer.classList.add('active');
    backdrop.classList.add('active');
    body.parentElement.scrollTop = 0;
    // La línea horizontal arranca en lo más reciente (recién ahora el panel tiene medidas)
    requestAnimationFrame(() => {
        const track = body.querySelector('.pca-track');
        if (track) track.scrollLeft = track.scrollWidth;
    });
}

function initActorDrawerEvents() {
    const drawer = document.getElementById('actor-drawer');
    const backdrop = document.getElementById('drawer-backdrop');
    const closeBtn = document.getElementById('actor-drawer-close');

    if (!drawer || !backdrop || !closeBtn) return;

    const closeDrawer = () => {
        drawer.classList.remove('active');
        backdrop.classList.remove('active');
    };

    closeBtn.addEventListener('click', closeDrawer);
    backdrop.addEventListener('click', closeDrawer);
}

initActorDrawerEvents();

/* ── Cine-Trivia & Theme Store Minigame ────────────────────────── */
function generateTriviaQuestions(details) {
    const qs = [];

    // Question 1: Year of release
    const year = (details.release_date || details.first_air_date || '').split('-')[0];
    if (year) {
        const yr = parseInt(year);
        const incorrectYears = [yr - 2, yr + 1, yr - 4, yr + 3].filter(y => y !== yr);
        const options = [yr.toString(), ...incorrectYears.map(y => y.toString())].slice(0, 4);
        qs.push({
            text: `¿En qué año se estrenó "${details.title || details.name}"?`,
            options: shuffleArray(options),
            correctAnswer: yr.toString()
        });
    }

    // Question 2: Director
    let directorName = '';
    if (details.credits && details.credits.crew) {
        const dirObj = details.credits.crew.find(c => c.job === 'Director' || c.job === 'Executive Producer' || c.job === 'Series Director');
        if (dirObj) directorName = dirObj.name;
    }
    if (directorName) {
        const famousDirectors = ['Christopher Nolan', 'Steven Spielberg', 'Quentin Tarantino', 'Martin Scorsese', 'James Cameron', 'Guillermo del Toro', 'Denis Villeneuve', 'Greta Gerwig'];
        const incorrectDirs = famousDirectors.filter(d => d.toLowerCase() !== directorName.toLowerCase()).slice(0, 3);
        const options = [directorName, ...incorrectDirs];
        qs.push({
            text: `¿Quién dirigió la producción "${details.title || details.name}"?`,
            options: shuffleArray(options),
            correctAnswer: directorName
        });
    }

    // Question 3: Cast
    let characterName = '';
    let actorName = '';
    if (details.credits && details.credits.cast && details.credits.cast.length > 0) {
        const validCast = details.credits.cast.filter(c => c.character && c.name);
        if (validCast.length > 0) {
            const selected = validCast[0];
            actorName = selected.name;
            characterName = selected.character;
        }
    }
    if (characterName && actorName) {
        const famousActors = ['Leonardo DiCaprio', 'Brad Pitt', 'Scarlett Johansson', 'Morgan Freeman', 'Robert Downey Jr.', 'Meryl Streep', 'Tom Hanks', 'Jennifer Lawrence'];
        const incorrectActors = famousActors.filter(a => a.toLowerCase() !== actorName.toLowerCase()).slice(0, 3);
        const options = [actorName, ...incorrectActors];
        qs.push({
            text: `¿Qué actor interpretó al personaje "${characterName}" en esta producción?`,
            options: shuffleArray(options),
            correctAnswer: actorName
        });
    }

    // Fallback genre question
    if (qs.length < 3 && details.genres && details.genres.length > 0) {
        const mainGenre = details.genres[0].name;
        const genericGenres = ['Acción', 'Comedia', 'Terror', 'Drama', 'Documental', 'Ciencia Ficción', 'Aventura', 'Romance'];
        const incorrectGenres = genericGenres.filter(g => g.toLowerCase() !== mainGenre.toLowerCase()).slice(0, 3);
        const options = [mainGenre, ...incorrectGenres];
        qs.push({
            text: `¿A qué género principal pertenece "${details.title || details.name}"?`,
            options: shuffleArray(options),
            correctAnswer: mainGenre
        });
    }

    // Absolute fallback
    while (qs.length < 3) {
        qs.push({
            text: `¿Cuál es el sitio oficial de base de datos de películas utilizado en esta app?`,
            options: shuffleArray(['TMDB (The Movie Database)', 'IMDb', 'Wikipedia', 'Metacritic']),
            correctAnswer: 'TMDB (The Movie Database)'
        });
    }

    return qs.slice(0, 3);
}

function shuffleArray(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// Preguntas generales de cine (Trivia abierta fuera de una ficha): salen de las mejor
// valoradas de TMDB, en el idioma de los datos.
async function generateGeneralTriviaQuestions() {
    const page = 1 + Math.floor(Math.random() * 8);
    const res = await fetch(`https://api.themoviedb.org/3/movie/top_rated?api_key=${TMDB_API_KEY}&language=${PC_LANG}&page=${page}`);
    const data = await res.json();
    const pool = shuffleArray((data.results || []).filter(m => m.title && m.overview && m.release_date && m.overview.length > 60));
    if (pool.length < 8) throw new Error('trivia: pocas películas');
    const pick = (n, exclude = []) => pool.filter(m => !exclude.includes(m)).slice(0, n);
    const qs = [];

    // 1 y 2: ¿A qué película corresponde esta sinopsis?
    for (let k = 0; k < 2; k++) {
        const answer = pool[k];
        const others = pick(3, [answer]).filter(m => m.title !== answer.title);
        // Saca el título de la sinopsis para no regalar la respuesta
        const cut = answer.overview.length > 260 ? answer.overview.slice(0, 257).replace(/\s+\S*$/, '') + '…' : answer.overview;
        const quote = cut.split(answer.title).join('…');
        qs.push({
            text: '¿A qué película corresponde esta sinopsis?',
            quote,
            options: shuffleArray([answer.title, ...others.slice(0, 3).map(m => m.title)]),
            correctAnswer: answer.title
        });
        pool.push(pool.shift());
    }

    // 3: año de estreno
    const yMovie = pool[2];
    const year = parseInt(yMovie.release_date.slice(0, 4), 10);
    const years = new Set([year]);
    while (years.size < 4) {
        const delta = (1 + Math.floor(Math.random() * 6)) * (Math.random() < 0.5 ? -1 : 1);
        if (year + delta <= new Date().getFullYear()) years.add(year + delta);
    }
    qs.push({
        text: `¿En qué año se estrenó "${yMovie.title}"?`,
        options: shuffleArray([...years].map(String)),
        correctAnswer: String(year)
    });

    // 4: mejor nota entre cuatro
    const four = [];
    for (const m of pool.slice(3)) {
        if (four.every(f => Math.abs(f.vote_average - m.vote_average) >= 0.15)) four.push(m);
        if (four.length === 4) break;
    }
    if (four.length === 4) {
        const best = four.reduce((a, b) => (b.vote_average > a.vote_average ? b : a));
        qs.push({
            text: '¿Cuál de estas películas tiene la mejor nota en TMDB?',
            options: shuffleArray(four.map(m => m.title)),
            correctAnswer: best.title
        });
    }

    // 5: director
    try {
        const dMovie = pool[pool.length - 1];
        const credits = await (await fetch(`https://api.themoviedb.org/3/movie/${dMovie.id}/credits?api_key=${TMDB_API_KEY}`)).json();
        const director = (credits.crew || []).find(c => c.job === 'Director');
        if (director) {
            const famous = ['Christopher Nolan', 'Steven Spielberg', 'Quentin Tarantino', 'Martin Scorsese', 'Hayao Miyazaki', 'Stanley Kubrick', 'Alfred Hitchcock', 'Akira Kurosawa', 'Francis Ford Coppola', 'Guillermo del Toro', 'Denis Villeneuve', 'David Fincher'];
            const wrong = shuffleArray(famous.filter(n => n !== director.name)).slice(0, 3);
            qs.push({
                text: `¿Quién dirigió "${dMovie.title}"?`,
                options: shuffleArray([director.name, ...wrong]),
                correctAnswer: director.name
            });
        }
    } catch (e) { /* sin la de director quedan 4 */ }

    return qs.slice(0, 5);
}

var triviaReturnFocus = null;

async function initCineTrivia(movieDetails) {
    const modal = document.getElementById('trivia-modal');
    if (!modal) return;

    if (!modal.classList.contains('active')) triviaReturnFocus = document.activeElement;
    modal.classList.add('active');
    document.body.classList.add('pcm-modal-open');

    const tabQuiz = document.getElementById('trivia-tab-quiz');
    const tabStore = document.getElementById('trivia-tab-store');
    const subtitle = document.getElementById('trivia-subtitle');
    const body = document.getElementById('trivia-body');
    const title = movieDetails ? (movieDetails.title || movieDetails.name || '') : '';
    if (subtitle) subtitle.textContent = title ? `Sobre ${title}` : 'Cine en general';

    const setTab = (quiz) => {
        tabQuiz.classList.toggle('active', quiz);
        tabStore.classList.toggle('active', !quiz);
        tabQuiz.setAttribute('aria-selected', String(quiz));
        tabStore.setAttribute('aria-selected', String(!quiz));
    };
    setTab(true);

    document.getElementById('trivia-credits-value').textContent = parseInt(localStorage.getItem('trivia_credits') || '0');
    requestAnimationFrame(() => document.getElementById('trivia-close-btn')?.focus({ preventScroll: true }));

    let questions = null;
    const showQuizTab = async () => {
        setTab(true);
        if (!questions) {
            body.innerHTML = '<p class="trivia-loading">Armando las preguntas…</p>';
            try {
                questions = movieDetails ? generateTriviaQuestions(movieDetails) : await generateGeneralTriviaQuestions();
            } catch (err) {
                console.error(err);
                body.innerHTML = '<p class="trivia-loading">No se pudieron cargar las preguntas. Probá de nuevo en un rato.</p>';
                return;
            }
        }
        renderQuizQuestion(questions, 0, 0, movieDetails);
    };

    const showStoreTab = () => {
        setTab(false);
        renderStore();
    };

    tabQuiz.onclick = showQuizTab;
    tabStore.onclick = showStoreTab;

    showQuizTab();
}

function closeTriviaModal() {
    const modal = document.getElementById('trivia-modal');
    if (!modal || !modal.classList.contains('active')) return;
    modal.classList.remove('active');
    document.body.classList.remove('pcm-modal-open');
    if (triviaReturnFocus) triviaReturnFocus.focus?.({ preventScroll: true });
    triviaReturnFocus = null;
}

function renderQuizQuestion(questions, index, correctCount, movieDetails) {
    const body = document.getElementById('trivia-body');
    if (!body) return;

    if (index >= questions.length) {
        const creditsEarned = correctCount * 10;
        let credits = parseInt(localStorage.getItem('trivia_credits') || '0');
        credits += creditsEarned;
        localStorage.setItem('trivia_credits', credits.toString());
        document.getElementById('trivia-credits-value').textContent = credits;

        body.innerHTML = `
            <div class="trivia-result">
                <p class="trivia-result__kicker">Trivia terminada</p>
                <h3 class="trivia-result__score">${correctCount} <span>de ${questions.length}</span></h3>
                <p class="trivia-result__text">Ganaste <strong>${creditsEarned} créditos</strong>. Usalos en Temas para cambiar los colores de la app.</p>
                <div class="trivia-result__actions">
                    <button type="button" class="pch-cta" id="trivia-replay-btn">Jugar de nuevo</button>
                    <button type="button" class="pcs-pill" id="trivia-close-modal-btn">Cerrar</button>
                </div>
            </div>
        `;
        document.getElementById('trivia-replay-btn').onclick = () => initCineTrivia(movieDetails);
        document.getElementById('trivia-close-modal-btn').onclick = closeTriviaModal;
        return;
    }

    const q = questions[index];
    const letters = 'ABCD';
    body.innerHTML = `
        <div class="trivia-progress">
            <div class="trivia-progress__meta"><span>Pregunta ${index + 1} de ${questions.length}</span><span>Aciertos: ${correctCount}</span></div>
            <div class="trivia-progress__bar">${questions.map((_, i) => `<span class="${i < index ? 'is-done' : i === index ? 'is-current' : ''}"></span>`).join('')}</div>
        </div>
        <div class="trivia-question-box">
            <h3 class="trivia-question">${escapeHTML(q.text)}</h3>
            ${q.quote ? `<blockquote class="trivia-quote">${escapeHTML(q.quote)}</blockquote>` : ''}
        </div>
        <div class="trivia-answers-grid">
            ${q.options.map((opt, i) => `
                <button type="button" class="trivia-answer-btn" data-value="${escapeAttr(opt)}">
                    <span class="trivia-answer-letter">${letters[i] || ''}</span>
                    <span class="trivia-answer-text">${escapeHTML(opt)}</span>
                    <span class="trivia-answer-note" aria-live="polite"></span>
                </button>
            `).join('')}
        </div>
    `;

    const btns = body.querySelectorAll('.trivia-answer-btn');
    let answered = false;

    btns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (answered) return;
            answered = true;
            const isCorrect = btn.dataset.value === q.correctAnswer;
            btns.forEach(b => { b.disabled = true; });

            if (isCorrect) {
                btn.classList.add('correct');
                btn.querySelector('.trivia-answer-note').textContent = 'Correcta · +10';
                correctCount++;
            } else {
                btn.classList.add('wrong');
                btn.querySelector('.trivia-answer-note').textContent = 'Incorrecta';
                btns.forEach(b => {
                    if (b.dataset.value === q.correctAnswer) {
                        b.classList.add('correct');
                        b.querySelector('.trivia-answer-note').textContent = 'Era esta';
                    }
                });
            }

            setTimeout(() => {
                renderQuizQuestion(questions, index + 1, correctCount, movieDetails);
            }, 1500);
        });
    });
}

// Tema de color de la app: cambia solo su clase en <html> (antes pisaba todas las demás)
function applyAppTheme(th) {
    const root = document.documentElement;
    [...root.classList].filter(c => c.startsWith('theme-')).forEach(c => root.classList.remove(c));
    if (th && th !== 'default') root.classList.add(`theme-${th}`);
}

function renderStore() {
    const body = document.getElementById('trivia-body');
    if (!body) return;

    const themesList = [
        { id: 'default', name: 'Neon Cyber Classic', cost: 0, colors: ['#fff', 'rgba(255, 122, 224, 0.7)', 'rgba(122, 95, 255, 0.5)'] },
        { id: 'matrix', name: 'Matrix Green', cost: 40, colors: ['#00ff66', 'rgba(0, 255, 102, 0.8)', 'rgba(0, 255, 102, 0.15)'] },
        { id: 'interstellar', name: 'Interstellar Blue', cost: 60, colors: ['#00d2ff', 'rgba(0, 210, 255, 0.8)', 'rgba(0, 100, 255, 0.15)'] },
        { id: 'barbie', name: 'Barbie Pink', cost: 80, colors: ['#ff007f', 'rgba(255, 0, 127, 0.8)', 'rgba(255, 0, 127, 0.15)'] },
        { id: 'cyberpunk', name: 'Cyberpunk Gold', cost: 100, colors: ['#ffb703', 'rgba(255, 183, 3, 0.8)', 'rgba(255, 183, 3, 0.15)'] }
    ];

    let unlocked = [];
    try {
        unlocked = JSON.parse(localStorage.getItem('unlocked_themes') || '["default"]');
    } catch (e) {
        unlocked = ['default'];
    }

    let activeTheme = localStorage.getItem('active_theme') || 'default';
    let credits = parseInt(localStorage.getItem('trivia_credits') || '0');

    body.innerHTML = `
        <div class="trivia-store-list">
            ${themesList.map(theme => {
        const isUnlocked = unlocked.includes(theme.id);
        const isActive = activeTheme === theme.id;

        let btnHTML = '';
        if (isActive) {
            btnHTML = `<button class="store-item-action active-theme">Equipado</button>`;
        } else if (isUnlocked) {
            btnHTML = `<button class="store-item-action equip-theme-btn" data-theme="${theme.id}">Equipar</button>`;
        } else {
            btnHTML = `<button class="store-item-action buy-theme-btn" data-theme="${theme.id}" data-cost="${theme.cost}">★ ${theme.cost}</button>`;
        }

        return `
                    <div class="trivia-store-item">
                        <div class="store-item-info">
                            <span class="store-item-name">${theme.name}</span>
                            <div class="store-item-colors">
                                ${theme.colors.map(c => `
                                    <div class="store-color-dot" style="background: ${c};"></div>
                                `).join('')}
                            </div>
                        </div>
                        ${btnHTML}
                    </div>
                `;
    }).join('')}
        </div>
    `;

    body.querySelectorAll('.equip-theme-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const th = btn.dataset.theme;
            localStorage.setItem('active_theme', th);
            applyAppTheme(th);
            renderStore();
        });
    });

    body.querySelectorAll('.buy-theme-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const th = btn.dataset.theme;
            const cost = parseInt(btn.dataset.cost);

            if (credits >= cost) {
                credits -= cost;
                localStorage.setItem('trivia_credits', credits.toString());
                document.getElementById('trivia-credits-value').textContent = credits;

                unlocked.push(th);
                localStorage.setItem('unlocked_themes', JSON.stringify(unlocked));
                localStorage.setItem('active_theme', th);
                applyAppTheme(th);

                renderStore();
            } else {
                btn.textContent = `Faltan ${cost - credits}`;
                setTimeout(() => { btn.textContent = `★ ${cost}`; }, 1600);
            }
        });
    });
}

function initTriviaModalEvents() {
    const modal = document.getElementById('trivia-modal');
    const closeBtn = document.getElementById('trivia-close-btn');
    if (!modal || !closeBtn) return;

    closeBtn.addEventListener('click', closeTriviaModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeTriviaModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('active')) closeTriviaModal();
    });
    enableSheetSwipe(modal.querySelector('.trivia-modal-content'), closeTriviaModal);
}
initTriviaModalEvents();


// -------------------------------------------------------------------------------------
// Ver fondo (pantalla completa): barra de controles, progreso, atajos, gestos y modo
// inmersivo. Todo usa `var` y funciones declaradas: el carrusel puede llamar a
// renderBackdropView() mientras este archivo todavía se está evaluando.
// -------------------------------------------------------------------------------------

var PCF_IDLE_MS = 3000;
var pcfView = { idleTimer: null, raf: 0, touch: null, lastLeft: '' };

function pcfActive() {
    return document.body.classList.contains('backdrop-view-mode');
}

function pcfCurrent() {
    return (typeof backdrops !== 'undefined' && backdrops[currentBackdropIndex]) || null;
}

function renderBackdropView() {
    if (!pcfActive()) return;
    const b = pcfCurrent();
    const total = backdrops.length;
    const label = document.getElementById('backdrop-label')?.textContent || '';

    const kicker = document.getElementById('pcf-kicker');
    if (kicker) kicker.textContent = [label, total > 1 ? `${currentBackdropIndex + 1} de ${total}` : ''].filter(Boolean).join(' · ');
    const title = b ? (b.title || '') : '';
    const titleEl = document.getElementById('pcf-title');
    if (titleEl) titleEl.textContent = title;
    const mini = document.getElementById('pcf-mini-title');
    if (mini) mini.textContent = title;

    const metaEl = document.getElementById('pcf-meta');
    if (metaEl) {
        const item = b ? { type: b.type || 'movie', rating: b.rating || 0, genreIds: b.genreIds || [], date: b.date || '' } : null;
        metaEl.innerHTML = item && (item.rating || item.genreIds.length || item.date) ? ratingMetaHTML(item) : '';
        metaEl.hidden = !metaEl.innerHTML;
    }

    const hasId = !!(b && b.id);
    const pcf = document.getElementById('pcf');
    if (pcf) {
        pcf.classList.toggle('is-single', total < 2);
        pcf.classList.toggle('is-paused', carouselClock.paused);
        pcf.classList.toggle('no-item', !hasId);
        pcf.classList.toggle('from-detail', !!(b && b.fromDetail));
    }
    const pauseBtn = document.getElementById('pcf-pause');
    if (pauseBtn) {
        const t = carouselClock.paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)';
        pauseBtn.setAttribute('aria-label', t);
        pauseBtn.title = t;
    }
    const fav = document.getElementById('pcf-fav');
    if (fav) {
        const on = hasId && isFavorite(b.id);
        fav.classList.toggle('is-on', on);
        fav.setAttribute('aria-pressed', String(on));
        const t = on ? 'Quitar de Mis favoritos' : 'Agregar a Mis favoritos';
        fav.setAttribute('aria-label', t);
        fav.title = t;
        fav.disabled = !hasId;
    }
    pcfUpdateProgress();
}

function pcfUpdateProgress() {
    const c = carouselClock;
    const left = c.paused ? c.remaining : Math.max(0, c.nextAt - Date.now());
    const pct = c.speed ? Math.min(100, Math.max(0, 100 - (left / c.speed) * 100)) : 0;
    const w = `${pct}%`;
    const fill = document.getElementById('pcf-bar-fill');
    if (fill) fill.style.width = w;
    const line = document.getElementById('pcf-line-fill');
    if (line) line.style.width = w;
    const txt = (backdrops.length < 2) ? '' : c.paused ? 'En pausa' : `Cambia en ${Math.max(1, Math.ceil(left / 1000))} s`;
    if (txt !== pcfView.lastLeft) {
        pcfView.lastLeft = txt;
        const el = document.getElementById('pcf-left');
        if (el) el.textContent = txt;
    }
}

function pcfLoop() {
    if (!pcfActive()) { pcfView.raf = 0; return; }
    pcfUpdateProgress();
    pcfView.raf = requestAnimationFrame(pcfLoop);
}

function pcfSetIdle(idle) {
    if (idle && document.getElementById('pcf')?.classList.contains('is-more-open')) return;
    document.body.classList.toggle('pcf-idle', idle);
}

function pcfWake() {
    if (!pcfActive()) return;
    pcfSetIdle(false);
    clearTimeout(pcfView.idleTimer);
    pcfView.idleTimer = setTimeout(() => {
        const pcf = document.getElementById('pcf');
        // Con el puntero o el foco sobre los controles no se ocultan
        if (pcf && (pcf.matches(':hover') || pcf.contains(document.activeElement))) { pcfWake(); return; }
        pcfSetIdle(true);
    }, PCF_IDLE_MS);
}

function pcfSetMore(open) {
    const pcf = document.getElementById('pcf');
    const btn = document.getElementById('pcf-more');
    if (!pcf || !btn) return;
    pcf.classList.toggle('is-more-open', open);
    btn.setAttribute('aria-expanded', String(open));
}

function onBackdropViewToggle(active) {
    clearTimeout(pcfView.idleTimer);
    document.body.classList.remove('pcf-idle');
    pcfSetMore(false);
    if (active) {
        renderBackdropView();
        if (!pcfView.raf) pcfView.raf = requestAnimationFrame(pcfLoop);
        pcfWake();
        setTimeout(() => document.getElementById('fullscreen-exit-btn')?.focus({ preventScroll: true }), 50);
    } else {
        // Al salir, el fondo sigue cambiando solo
        if (carouselClock.paused) setCarouselPaused(false);
    }
}

function pcfAction(action) {
    const b = pcfCurrent();
    switch (action) {
        case 'prev':
            if (carouselGoTo) carouselGoTo(currentBackdropIndex - 1);
            break;
        case 'next':
            if (carouselGoTo) carouselGoTo(currentBackdropIndex + 1);
            break;
        case 'pause':
            setCarouselPaused(!carouselClock.paused);
            break;
        case 'fav':
            if (!b || !b.id) break;
            toggleFavorite({
                id: b.id,
                title: b.title,
                backdrop_path: (b.url.split('/original')[1] || ''),
                poster_path: b.poster || '',
                media_type: b.type || 'movie'
            });
            if (document.getElementById('backdrop-settings-menu')?.classList.contains('active')) renderSettingsFavorites();
            renderBackdropView();
            break;
        case 'download':
            document.getElementById('download-backdrop-btn')?.click();
            break;
        case 'trailer':
            if (b && b.id) {
                pcfSetMore(false);
                playTrailerInLightbox({ ...b, type: b.type || 'movie' });
            }
            break;
        case 'detail':
            if (b && b.id) {
                window.toggleBackdropView(false);
                openMediaDetail(b.id, b.type || 'movie', b.title);
            }
            break;
        case 'more':
            pcfSetMore(!document.getElementById('pcf')?.classList.contains('is-more-open'));
            break;
    }
}

document.getElementById('pcf')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pcf]');
    if (!btn || btn.disabled) return;
    pcfAction(btn.dataset.pcf);
    pcfWake();
});

// Teclado: ← → cambian, Espacio pausa, Esc sale (si no hay un tráiler abierto encima)
document.addEventListener('keydown', (e) => {
    if (!pcfActive()) return;
    if (document.getElementById('media-lightbox')?.classList.contains('active')) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (typing) return;
    const onButton = document.activeElement?.tagName === 'BUTTON';
    switch (e.key) {
        case 'Escape':
            e.preventDefault();
            if (document.getElementById('pcf')?.classList.contains('is-more-open')) pcfSetMore(false);
            else window.toggleBackdropView(false);
            return;
        case 'ArrowLeft':
            e.preventDefault();
            pcfAction('prev');
            break;
        case 'ArrowRight':
            e.preventDefault();
            pcfAction('next');
            break;
        case ' ':
            if (onButton) break; // Espacio sobre un botón lo activa
            e.preventDefault();
            pcfAction('pause');
            break;
    }
    pcfWake();
});

// Mouse: cualquier movimiento muestra los controles
// (los toques generan un mousemove simulado: se ignora justo después de tocar)
['mousemove', 'wheel'].forEach(type => document.addEventListener(type, () => {
    if (pcfActive() && Date.now() - (pcfView.lastTouch || 0) > 800) pcfWake();
}, { passive: true }));

// Táctil: deslizar cambia de fondo; tocar la imagen oculta o muestra todo
document.addEventListener('touchstart', (e) => {
    if (!pcfActive() || e.touches.length !== 1) return;
    const t = e.touches[0];
    pcfView.touch = { x: t.clientX, y: t.clientY, at: Date.now(), onUi: !!e.target.closest('#pcf, .fullscreen-exit-btn, .media-lightbox') };
}, { passive: true });

document.addEventListener('touchend', (e) => {
    const start = pcfView.touch;
    pcfView.touch = null;
    pcfView.lastTouch = Date.now();
    if (!start || !pcfActive()) return;
    if (start.onUi) { pcfWake(); return; }
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        pcfAction(dx < 0 ? 'next' : 'prev');
        pcfWake();
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - start.at < 400) {
        if (document.body.classList.contains('pcf-idle')) pcfWake();
        else { pcfSetMore(false); clearTimeout(pcfView.idleTimer); pcfSetIdle(true); }
    }
});

// Clic en la imagen (fuera de los controles) con mouse: cierra el menú "…"
document.addEventListener('click', (e) => {
    if (!pcfActive()) return;
    if (!e.target.closest('#pcf')) pcfSetMore(false);
});

// --- Botón "atrás" del sistema (Android, gestos, Alt+←) ---
// La app es una sola página: sin esto, "atrás" salía de la web. Se mantiene una entrada de
// historial "de guardia" encima de la actual; cada "atrás" la consume y la app cierra lo que
// esté arriba de todo (ventana, panel, ficha, sección). Si no queda nada para cerrar, avisa y
// el siguiente "atrás" sí sale.
(function initSystemBack() {
    let armed = false;
    let exitHintUntil = 0;

    // Chrome ignora las entradas agregadas sin que la persona haya tocado la página,
    // por eso la guardia se arma con el primer toque o tecla (y de nuevo tras cada "atrás").
    const arm = () => {
        if (armed) return;
        armed = true;
        history.pushState({ pcBack: true }, '');
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach(type =>
        window.addEventListener(type, arm, { capture: true, passive: true }));

    const isOpen = (sel) => !!document.querySelector(sel);
    const click = (sel) => { const el = document.querySelector(sel); if (el) el.click(); return !!el; };

    // De lo que está más arriba a lo que está más abajo; cada paso devuelve true si cerró algo
    const steps = [
        () => typeof window.pcCloseLoginPrompt === 'function' && window.pcCloseLoginPrompt(),
        () => isOpen('#media-lightbox.active') && click('#lightbox-close'),
        () => isOpen('#pc-trailer-modal') && (closeTrailerModal(), true),
        () => {
            if (!pcfActive()) return false;
            if (document.getElementById('pcf')?.classList.contains('is-more-open')) pcfSetMore(false);
            else window.toggleBackdropView(false);
            return true;
        },
        () => isOpen('#addon-sheet.active') && (window.pcAddonSheet.close(), true),
        () => isOpen('#fav-search-sheet.active') && (setFavSearchOpen(false), true),
        () => isOpen('.trivia-modal.active') && (closeTriviaModal(), true),
        () => isOpen('.roulette-modal.active') && (window.closeCineRoulette(), true),
        () => isOpen('.news-reader[aria-hidden="false"]') && (closeNewsReader(), true),
        () => isOpen('#actor-drawer.active') && click('#actor-drawer-close'),
        () => isOpen('#chat-window.visible') && typeof window.toggleChat === 'function' && (window.toggleChat(false), true),
        () => isOpen('#backdrop-settings-menu.active') && (setSettingsMenuOpen(false), true),
        () => isToolsMenuOpen() && (setToolsMenuOpen(false), true),
        () => document.body.classList.contains('pcq-open') && (pcqClose(), searchInput && searchInput.blur(), true),
        () => !!tabFooterNav && !tabFooterNav.classList.contains('is-collapsed') && (setFooterNavExpanded(false), true),
        // Ficha, persona o resultados de búsqueda: la página anterior
        () => !document.querySelector('#main-content #tab-viewport') && (window.goBack(), true),
        // Otra sección de Inicio: volver a la principal
        () => {
            const tab = document.body.dataset.activeTab || 'home';
            if (tab === 'home') return false;
            setActiveTab('home');
            return true;
        }
    ];

    const showExitHint = () => {
        let toast = document.getElementById('pc-exit-hint');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'pc-exit-hint';
            toast.className = 'pc-exit-hint';
            toast.setAttribute('role', 'status');
            toast.textContent = 'Tocá atrás otra vez para salir';
            document.body.appendChild(toast);
        }
        requestAnimationFrame(() => toast.classList.add('is-visible'));
        clearTimeout(showExitHint.t);
        showExitHint.t = setTimeout(() => toast.classList.remove('is-visible'), 2200);
    };

    window.addEventListener('popstate', () => {
        if (!armed) return;
        armed = false;
        let handled = false;
        for (const step of steps) {
            try {
                if (step()) { handled = true; break; }
            } catch (err) {
                console.error('PostCredits: no se pudo cerrar con "atrás"', err);
            }
        }
        if (handled) {
            arm();
        } else if (Date.now() < exitHintUntil) {
            history.back();          // segundo "atrás" seguido: salir de verdad
        } else {
            exitHintUntil = Date.now() + 2200;
            showExitHint();
            arm();                   // si no vuelve a tocar atrás a tiempo, queda protegido
        }
    });
})();

// --- Videos dentro de paneles de vidrio ---
// Chrome en Android dibuja mal los iframes (YouTube) que quedan dentro de un elemento con
// backdrop-filter o filter: el video queda negro y los controles salen a otra escala.
// Mientras hay un video, esos contenedores pierden el desenfoque y pasan a un fondo opaco.
(function guardVideoGlass() {
    // Sólo videos (no el iframe del anuncio del encabezado)
    const PC_VIDEO_FRAME = 'iframe[src*="youtube"]';
    const mark = () => {
        document.querySelectorAll('.pc-has-video').forEach(el => {
            if (!el.querySelector(PC_VIDEO_FRAME)) el.classList.remove('pc-has-video');
        });
        document.querySelectorAll(PC_VIDEO_FRAME).forEach(frame => {
            let el = frame.parentElement;
            while (el && el !== document.body) {
                const cs = getComputedStyle(el);
                // Sólo el vidrio fijo (backdrop-filter): los filtros de las animaciones de
                // navegación duran medio segundo y no deben dejar marcado al contenedor
                if ((cs.backdropFilter && cs.backdropFilter !== 'none') ||
                    (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none')) {
                    el.classList.add('pc-has-video');
                }
                el = el.parentElement;
            }
        });
    };
    let queued = false;
    new MutationObserver((records) => {
        if (queued) return;
        const touchesFrames = records.some(r =>
            [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && (n.tagName === 'IFRAME' || n.querySelector?.('iframe'))));
        if (!touchesFrames) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; mark(); });
    }).observe(document.body, { childList: true, subtree: true });
})();
