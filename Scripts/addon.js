// =========================================
//  Panel "Addon de Stremio" (Ajustes → Instalar → Personalizar el addon)
//
//  - Enlace personal del addon: suma a Stremio tus Favoritos, tu lista Por ver y tus filtros.
//    Lleva una clave privada (tabla "PostCred".addon) que se puede cambiar si se filtra.
//  - Editor de filtros: cada filtro guardado es un catálogo propio dentro de Stremio.
//    Se arma igual que en netlify/edge-functions/stremio.js (filterParams), con vista previa.
// =========================================
(function () {
    const sheet = document.getElementById('addon-sheet');
    const body = document.getElementById('addon-sheet-body');
    const statusEl = document.getElementById('addon-sheet-status');
    const openBtn = document.getElementById('pci-stremio-config');
    const openHint = document.getElementById('pci-stremio-config-hint');
    if (!sheet || !body) return;

    const KEY = (typeof TMDB_API_KEY !== 'undefined') ? TMDB_API_KEY : 'ece12ff481fd8f23e34255eadfae14f0';
    const MAX_FILTERS = 20;
    const TV_EXCLUDED = [10763, 10764, 10766, 10767];
    const LANGS = [
        ['', 'Cualquiera'], ['es', 'Español'], ['en', 'Inglés'], ['ko', 'Coreano'], ['ja', 'Japonés'],
        ['fr', 'Francés'], ['it', 'Italiano'], ['de', 'Alemán'], ['pt', 'Portugués'], ['hi', 'Hindi'],
        ['zh', 'Chino'], ['sv', 'Sueco'], ['da', 'Danés'], ['tr', 'Turco']
    ];
    const VOTES = [[0, 'Cualquiera'], [50, '50+'], [200, '200+'], [1000, '1.000+'], [5000, '5.000+']];
    const RUNTIMES = [[0, 'Cualquiera'], [90, 'Hasta 1 h 30'], [120, 'Hasta 2 h'], [150, 'Hasta 2 h 30']];
    const ORDERS = [['populares', 'Populares'], ['valoradas', 'Mejor valoradas'], ['recientes', 'Recientes']];

    let state = {
        view: 'main',          // main | edit
        loading: false,
        error: '',
        token: null,
        filtros: [],
        draft: null,           // filtro en edición
        draftIndex: -1,        // -1 = nuevo
        saving: false,
        copied: false
    };
    const cache = { genres: {}, providers: {} };
    let previewTimer = null;
    let previewSeq = 0;

    // ---------- utilidades ----------
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const region = () => (/^[A-Z]{2}$/.test(window.PC_REGION || '') ? window.PC_REGION : 'AR');
    const lang = () => window.PC_LANG || 'es-MX';
    const kindOf = (tipo) => (tipo === 'series' ? 'tv' : 'movie');
    const readList = (key) => { try { return JSON.parse(localStorage.getItem(key) || '[]') || []; } catch { return []; } };
    const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
    const fmt = (n) => new Intl.NumberFormat('es-AR').format(n);

    async function tmdb(path, params = {}) {
        const qs = new URLSearchParams({ api_key: KEY, ...params });
        const r = await fetch(`https://api.themoviedb.org/3/${path}?${qs}`);
        if (!r.ok) throw new Error('TMDB ' + r.status);
        return r.json();
    }

    async function genres(tipo) {
        const kind = kindOf(tipo);
        if (!cache.genres[kind]) {
            const d = await tmdb(`genre/${kind}/list`, { language: lang() });
            cache.genres[kind] = (d.genres || []).filter(g => !(kind === 'tv' && TV_EXCLUDED.includes(g.id)));
        }
        return cache.genres[kind];
    }

    async function providers(tipo) {
        const kind = kindOf(tipo);
        const k = `${kind}-${region()}`;
        if (!cache.providers[k]) {
            const d = await tmdb(`watch/providers/${kind}`, { watch_region: region(), language: lang() });
            // Sin tiendas de alquiler o compra: el filtro solo cuenta suscripción, gratis o con anuncios
            const STORES = /store|amazon video|google play|youtube$|microsoft|justwatch|rakuten tv|itunes|channel$/i;
            // Las conocidas primero (TMDB deja a HBO Max o Crunchyroll muy abajo en algunos países)
            const KNOWN = ['Netflix', 'Amazon Prime Video', 'HBO Max', 'Max', 'Disney Plus', 'Apple TV', 'Apple TV Plus',
                'Paramount Plus', 'Crunchyroll', 'MUBI', 'Pluto TV', 'Mercado Play', 'Claro video', 'VIX', 'Peacock', 'Hulu',
                'Movistar Plus+', 'Filmin', 'SkyShowtime', 'Globoplay', 'Canal+', 'RaiPlay', 'Rakuten Viki'];
            const rank = (p) => {
                const i = KNOWN.findIndex(n => n.toLowerCase() === p.provider_name.trim().toLowerCase());
                return i >= 0 ? i : 100 + (p.display_priorities?.[region()] ?? p.display_priority ?? 99);
            };
            cache.providers[k] = (d.results || [])
                .filter(p => !STORES.test(p.provider_name))
                .sort((a, b) => rank(a) - rank(b))
                .slice(0, 20)
                .map(p => ({ id: p.provider_id, name: p.provider_name.trim(), logo: p.logo_path }));
        }
        return cache.providers[k];
    }

    function blankFilter() {
        return {
            id: newId(), nombre: '', tipo: 'movie', generos: [], excluir: [], desde: null, hasta: null,
            nota: 0, votos: 50, proveedores: [], idioma: '', duracion: null, orden: 'populares'
        };
    }

    // Igual que filterParams() del addon: lo que ves en la vista previa es lo que llega a Stremio
    function discoverParams(f, page = 1) {
        const tv = f.tipo === 'series';
        const dateKey = tv ? 'first_air_date' : 'primary_release_date';
        const p = { language: lang(), page: String(page), include_adult: 'false' };
        if (f.generos.length) p.with_genres = f.generos.join('|');
        const excluir = [...new Set([...f.excluir, ...(tv ? TV_EXCLUDED : [])])];
        if (excluir.length) p.without_genres = excluir.join('|');
        if (f.desde) p[`${dateKey}.gte`] = `${f.desde}-01-01`;
        p[`${dateKey}.lte`] = f.hasta ? `${f.hasta}-12-31` : new Date().toISOString().slice(0, 10);
        if (f.nota) p['vote_average.gte'] = String(f.nota);
        p['vote_count.gte'] = String(Math.max(f.votos || 0, f.orden === 'valoradas' ? 200 : 0));
        if (f.proveedores.length) {
            p.with_watch_providers = f.proveedores.join('|');
            p.watch_region = region();
            p.with_watch_monetization_types = 'flatrate|free|ads';
        }
        if (f.idioma) p.with_original_language = f.idioma;
        if (f.duracion && !tv) p['with_runtime.lte'] = String(f.duracion);
        p.sort_by = f.orden === 'valoradas' ? 'vote_average.desc' : f.orden === 'recientes' ? `${dateKey}.desc` : 'popularity.desc';
        return [tv ? 'discover/tv' : 'discover/movie', p];
    }

    function summary(f) {
        const g = cache.genres[kindOf(f.tipo)] || [];
        const name = (id) => g.find(x => x.id === id)?.name;
        const parts = [f.tipo === 'series' ? 'Series' : 'Películas'];
        const inc = f.generos.map(name).filter(Boolean);
        if (inc.length) parts.push(inc.join(' o '));
        const exc = f.excluir.map(name).filter(Boolean);
        if (exc.length) parts.push('sin ' + exc.join(', '));
        if (f.desde || f.hasta) parts.push(f.desde && f.hasta ? `${f.desde}–${f.hasta}` : f.desde ? `desde ${f.desde}` : `hasta ${f.hasta}`);
        if (f.nota) parts.push(`★ ${String(f.nota).replace('.', ',')}+`);
        if (f.proveedores.length) {
            const prov = cache.providers[`${kindOf(f.tipo)}-${region()}`] || [];
            const names = f.proveedores.map(id => prov.find(p => p.id === id)?.name).filter(Boolean);
            parts.push(names.length ? 'en ' + names.join(', ') : `${f.proveedores.length} plataformas`);
        }
        if (f.idioma) parts.push(LANGS.find(l => l[0] === f.idioma)?.[1] || f.idioma);
        parts.push(ORDERS.find(o => o[0] === f.orden)?.[1].toLowerCase());
        return parts.join(' · ');
    }

    // ---------- abrir / cerrar ----------
    function isOpen() { return sheet.classList.contains('active'); }

    function setOpen(open) {
        sheet.classList.toggle('active', open);
        sheet.setAttribute('aria-hidden', String(!open));
        openBtn?.setAttribute('aria-expanded', String(open));
        if (open) {
            state.view = 'main';
            state.draft = null;
            load();
        } else {
            clearTimeout(previewTimer);
        }
    }

    window.pcAddonSheet = { open: () => setOpen(true), close: () => setOpen(false), isOpen };

    openBtn?.addEventListener('click', (e) => { e.stopPropagation(); setOpen(!isOpen()); });
    document.getElementById('addon-back-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.view === 'edit') { state.view = 'main'; state.draft = null; render(); }
        else setOpen(false);
    });
    document.getElementById('addon-close-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setOpen(false);
        window.setSettingsMenuOpen?.(false);
    });

    // ---------- datos de la cuenta ----------
    async function load() {
        const acc = window.pcAccount;
        if (!acc || !acc.isSignedIn()) { render(); return; }
        state.loading = true;
        state.error = '';
        render();
        try {
            const data = await acc.addonGet(true);
            state.token = data.token;
            state.filtros = Array.isArray(data.filtros) ? data.filtros : [];
            setToken(data.token);
            // Para que los resúmenes muestren nombres de géneros y plataformas
            await Promise.all([genres('movie'), genres('series')]).catch(() => {});
            await Promise.all(state.filtros.filter(f => f.proveedores?.length).map(f => providers(f.tipo))).catch(() => {});
        } catch (err) {
            console.error('PostCredits: no se pudo cargar el addon', err);
            state.error = 'No se pudo cargar tu configuración. Revisá la conexión e intentá de nuevo.';
        }
        state.loading = false;
        render();
    }

    function setToken(token) {
        window.pcAddonToken = token || null;
        window.pcRenderStremioInstall?.();
        if (openHint) openHint.textContent = token
            ? 'Personalizado: Instalar ya incluye tu biblioteca y tus filtros'
            : 'Tus favoritos, Por ver y filtros propios en Stremio';
    }

    async function saveFilters(next) {
        state.saving = true;
        render();
        try {
            const data = await window.pcAccount.addonSaveFilters(next);
            state.filtros = data.filtros;
            state.error = '';
            return true;
        } catch (err) {
            console.error('PostCredits: no se pudieron guardar los filtros', err);
            state.error = 'No se pudo guardar. Intentá de nuevo.';
            return false;
        } finally {
            state.saving = false;
            render();
        }
    }

    // ---------- vistas ----------
    function render() {
        if (statusEl) statusEl.textContent = state.view === 'edit'
            ? (state.draftIndex < 0 ? 'Nuevo filtro' : 'Editar filtro')
            : 'Tu biblioteca y tus filtros';
        const acc = window.pcAccount;
        if (!acc || !acc.isSignedIn()) { body.innerHTML = signedOutView(); return; }
        if (state.loading) { body.innerHTML = `<div class="pca-loading" role="status">Cargando tu configuración…</div>`; return; }
        body.innerHTML = state.view === 'edit' ? editView() : mainView();
        if (state.view === 'edit') schedulePreview(0);
    }

    function signedOutView() {
        return `<section class="pcm-card pca-intro">
            <h3 class="pcm-card__title">Tu PostCredits dentro de Stremio</h3>
            <p class="pca-p">Iniciá sesión para sumar al addon:</p>
            <ul class="pca-list">
                <li><strong>Mis favoritos</strong> y tu lista <strong>Por ver</strong>, separadas en películas y series.</li>
                <li><strong>Filtros propios</strong>: géneros, época, nota mínima, en qué plataforma está, idioma original y más. Cada uno es una fila en Stremio.</li>
            </ul>
            <p class="pca-p pca-muted">Sin cuenta podés seguir usando el addon general desde Ajustes → Instalar.</p>
            <button type="button" class="pcc-google" data-pca="login">
                <span class="pcc-google__g"><svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg></span>
                <span class="pcc-google__label">Continuar con Google</span>
                <svg class="pcc-google__chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"></polyline></svg>
            </button>
        </section>`;
    }

    function mainView() {
        const favs = readList('postCreditsFavs');
        const watch = readList('pcPorVer');
        const count = (list, t) => list.filter(x => (x.media_type || 'movie') === t).length;
        const url = window.pcAddonManifestUrl ? window.pcAddonManifestUrl(state.token) : '';
        const lib = [
            ['Mis favoritos · Películas', count(favs, 'movie')],
            ['Mis favoritos · Series', count(favs, 'tv')],
            ['Por ver · Películas', count(watch, 'movie')],
            ['Por ver · Series', count(watch, 'tv')]
        ];
        const filters = state.filtros.map((f, i) => `
            <li class="pca-filter">
                <button type="button" class="pca-filter__main" data-pca="edit" data-i="${i}">
                    <strong>${esc(f.nombre)}</strong>
                    <span>${esc(summary(f))}</span>
                </button>
                <button type="button" class="pca-icon-btn" data-pca="delete" data-i="${i}" aria-label="Borrar el filtro ${esc(f.nombre)}" title="Borrar">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>
                </button>
            </li>`).join('');

        return `
        ${state.error ? `<p class="pca-error" role="alert">${esc(state.error)}</p>` : ''}
        <section class="pcm-card pca-install">
            <h3 class="pcm-card__title">Tu addon personal</h3>
            <p class="pca-p">Instalalo una vez: lo que cambies acá (favoritos, Por ver o filtros) aparece solo en Stremio en un minuto.</p>
            <div class="pca-actions">
                <a class="pci-btn pci-btn--stremio" href="${esc(url.replace(/^https:\/\//, 'stremio://'))}">Instalar en Stremio</a>
                <a class="pca-ghost" href="https://web.stremio.com/#/addons?addon=${encodeURIComponent(url)}" target="_blank" rel="noopener noreferrer">Stremio Web</a>
                <button type="button" class="pca-ghost ${state.copied ? 'is-done' : ''}" data-pca="copy">${state.copied ? 'Copiado' : 'Copiar enlace'}</button>
            </div>
            <p class="pca-note">Si ya tenías el addon general instalado, desinstalalo en Stremio para no ver las filas repetidas. El enlace es privado: si lo compartiste por error, <button type="button" class="pca-inline" data-pca="newtoken">generá uno nuevo</button>.</p>
        </section>

        <section class="pcm-card">
            <h3 class="pcm-card__title">Tu biblioteca en Stremio</h3>
            <ul class="pca-lib">
                ${lib.map(([n, c]) => `<li class="${c ? '' : 'is-empty'}"><span>${n}</span><b>${c ? fmt(c) : 'vacía'}</b></li>`).join('')}
            </ul>
            <p class="pca-note">Las filas vacías no aparecen en Stremio. Agregá títulos a <strong>Por ver</strong> con el marcador de cada ficha.</p>
        </section>

        <section class="pcm-card">
            <div class="pca-head">
                <h3 class="pcm-card__title">Tus filtros</h3>
                <span class="pca-count">${state.filtros.length}/${MAX_FILTERS}</span>
            </div>
            ${state.filtros.length
                ? `<ul class="pca-filters">${filters}</ul>`
                : `<p class="pca-p pca-muted">Todavía no armaste ninguno. Por ejemplo: "Terror de los 80 con nota 7+", "Comedias en Netflix" o "Cine coreano reciente".</p>`}
            <button type="button" class="pca-add" data-pca="new" ${state.filtros.length >= MAX_FILTERS ? 'disabled' : ''}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                Nuevo filtro
            </button>
        </section>`;
    }

    function chipGroup(name, options, selected, extraClass = '') {
        return options.map(([v, label]) => `<button type="button" class="pca-chip ${extraClass} ${selected === v ? 'is-on' : ''}" data-pca-set="${name}" data-v="${esc(v)}" aria-pressed="${selected === v}">${esc(label)}</button>`).join('');
    }

    function editView() {
        const f = state.draft;
        const g = cache.genres[kindOf(f.tipo)];
        const prov = cache.providers[`${kindOf(f.tipo)}-${region()}`];
        const year = new Date().getFullYear();
        const genreChips = g
            ? g.map(x => {
                const st = f.generos.includes(x.id) ? 'inc' : f.excluir.includes(x.id) ? 'exc' : '';
                const label = st === 'inc' ? 'incluido' : st === 'exc' ? 'excluido' : 'sin usar';
                return `<button type="button" class="pca-chip pca-genre ${st ? 'is-' + st : ''}" data-pca="genre" data-id="${x.id}" aria-label="${esc(x.name)}: ${label}">${st === 'exc' ? '<span aria-hidden="true">−</span>' : st === 'inc' ? '<span aria-hidden="true">+</span>' : ''}${esc(x.name)}</button>`;
            }).join('')
            : '<span class="pca-muted">Cargando géneros…</span>';
        const provChips = prov
            ? prov.map(p => `<button type="button" class="pca-prov ${f.proveedores.includes(p.id) ? 'is-on' : ''}" data-pca="prov" data-id="${p.id}" aria-pressed="${f.proveedores.includes(p.id)}" title="${esc(p.name)}">
                    <img src="https://image.tmdb.org/t/p/w92${esc(p.logo)}" alt="" loading="lazy" width="36" height="36"><span>${esc(p.name)}</span></button>`).join('')
            : '<span class="pca-muted">Cargando plataformas…</span>';
        const nota = Number(f.nota) || 0;

        return `
        ${state.error ? `<p class="pca-error" role="alert">${esc(state.error)}</p>` : ''}
        <form class="pca-form" id="pca-form" novalidate>
            <section class="pcm-card">
                <label class="pca-label" for="pca-name">Nombre de la fila en Stremio</label>
                <input class="pca-input" id="pca-name" name="nombre" maxlength="40" autocomplete="off" placeholder="Ej. Terror de los 80 con nota 7+" value="${esc(f.nombre)}">
                <span class="pca-label">Tipo</span>
                <div class="pca-seg">${chipGroup('tipo', [['movie', 'Películas'], ['series', 'Series']], f.tipo)}</div>
            </section>

            <section class="pcm-card">
                <div class="pca-head"><h3 class="pcm-card__title">Géneros</h3><span class="pca-hint">Tocá una vez para incluir, otra para excluir</span></div>
                <div class="pca-chips">${genreChips}</div>
            </section>

            <section class="pcm-card">
                <h3 class="pcm-card__title">Dónde ver en ${esc(region())}</h3>
                <p class="pca-note">Solo títulos incluidos en alguna de estas plataformas (suscripción o gratis).</p>
                <div class="pca-provs">${provChips}</div>
            </section>

            <section class="pcm-card pca-grid">
                <div>
                    <span class="pca-label">Época</span>
                    <div class="pca-years">
                        <input class="pca-input" type="number" inputmode="numeric" name="desde" min="1900" max="${year + 2}" placeholder="Desde" aria-label="Desde el año" value="${f.desde || ''}">
                        <span aria-hidden="true">–</span>
                        <input class="pca-input" type="number" inputmode="numeric" name="hasta" min="1900" max="${year + 2}" placeholder="Hasta" aria-label="Hasta el año" value="${f.hasta || ''}">
                    </div>
                    <div class="pca-chips pca-chips--sm">
                        ${[1970, 1980, 1990, 2000, 2010, 2020].map(d => `<button type="button" class="pca-chip ${f.desde === d && f.hasta === d + 9 ? 'is-on' : ''}" data-pca="decade" data-v="${d}">${String(d).slice(2)}s</button>`).join('')}
                    </div>
                </div>
                <div>
                    <label class="pca-label" for="pca-nota">Nota mínima <b id="pca-nota-out">${nota ? '★ ' + String(nota).replace('.', ',') : 'Cualquiera'}</b></label>
                    <input class="pca-range" id="pca-nota" type="range" name="nota" min="0" max="9" step="0.5" value="${nota}">
                    <span class="pca-label">Votos mínimos</span>
                    <div class="pca-chips pca-chips--sm">${chipGroup('votos', VOTES, f.votos || 0)}</div>
                </div>
                <div>
                    <label class="pca-label" for="pca-lang">Idioma original</label>
                    <select class="pca-input" id="pca-lang" name="idioma">${LANGS.map(([v, l]) => `<option value="${v}" ${f.idioma === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
                </div>
                <div ${f.tipo === 'series' ? 'hidden' : ''}>
                    <label class="pca-label" for="pca-dur">Duración</label>
                    <select class="pca-input" id="pca-dur" name="duracion">${RUNTIMES.map(([v, l]) => `<option value="${v}" ${(f.duracion || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
                </div>
            </section>

            <section class="pcm-card">
                <span class="pca-label">Ordenar por</span>
                <div class="pca-seg">${chipGroup('orden', ORDERS, f.orden)}</div>
            </section>

            <section class="pcm-card pca-preview" aria-live="polite">
                <div class="pca-head"><h3 class="pcm-card__title">Vista previa</h3><span class="pca-hint" id="pca-total"></span></div>
                <div class="pca-posters" id="pca-posters"></div>
            </section>

            <div class="pca-footer">
                <button type="button" class="pca-ghost" data-pca="cancel">Cancelar</button>
                <button type="submit" class="pci-btn pci-btn--stremio" ${state.saving ? 'disabled' : ''}>${state.saving ? 'Guardando…' : (state.draftIndex < 0 ? 'Crear filtro' : 'Guardar cambios')}</button>
            </div>
        </form>`;
    }

    // ---------- vista previa ----------
    function schedulePreview(delay = 350) {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(runPreview, delay);
    }

    async function runPreview() {
        if (state.view !== 'edit' || !state.draft) return;
        const seq = ++previewSeq;
        const posters = document.getElementById('pca-posters');
        const total = document.getElementById('pca-total');
        if (!posters) return;
        posters.classList.add('is-loading');
        try {
            const [path, params] = discoverParams(state.draft);
            const d = await tmdb(path, params);
            if (seq !== previewSeq) return;
            const items = (d.results || []).filter(r => r.poster_path).slice(0, 8);
            total.textContent = d.total_results ? `${fmt(d.total_results)} títulos` : '';
            posters.innerHTML = items.length
                ? items.map(r => `<figure class="pca-poster"><img src="https://image.tmdb.org/t/p/w185${r.poster_path}" alt="" loading="lazy" width="92" height="138"><figcaption>${esc(r.title || r.name)}<small>${(r.release_date || r.first_air_date || '').slice(0, 4)}${r.vote_average ? ' · ★ ' + r.vote_average.toFixed(1).replace('.', ',') : ''}</small></figcaption></figure>`).join('')
                : `<p class="pca-muted">Con estos filtros no hay resultados. Probá aflojar alguno.</p>`;
        } catch {
            if (seq === previewSeq) posters.innerHTML = `<p class="pca-muted">No se pudo cargar la vista previa.</p>`;
        } finally {
            if (seq === previewSeq) posters.classList.remove('is-loading');
        }
    }

    // ---------- edición ----------
    function startEdit(index) {
        state.draftIndex = index;
        state.draft = index < 0 ? blankFilter() : JSON.parse(JSON.stringify({ ...blankFilter(), ...state.filtros[index] }));
        state.view = 'edit';
        state.error = '';
        render();
        body.scrollTop = 0;
        sheet.querySelector('.sheet-body')?.scrollTo?.({ top: 0 });
        ensureLists(state.draft.tipo);
        if (index < 0) setTimeout(() => document.getElementById('pca-name')?.focus({ preventScroll: true }), 50);
    }

    async function ensureLists(tipo) {
        const need = !cache.genres[kindOf(tipo)] || !cache.providers[`${kindOf(tipo)}-${region()}`];
        if (!need) return;
        await Promise.all([genres(tipo), providers(tipo)]).catch(() => {});
        if (state.view === 'edit' && state.draft?.tipo === tipo) rerenderEdit();
    }

    // Re-render manteniendo el scroll y el foco del campo de nombre
    function rerenderEdit() {
        const scroller = sheet.querySelector('.sheet-body');
        const top = scroller ? scroller.scrollTop : 0;
        const focusName = document.activeElement?.id;
        render();
        if (scroller) scroller.scrollTop = top;
        if (focusName) document.getElementById(focusName)?.focus({ preventScroll: true });
    }

    function readForm() {
        const form = document.getElementById('pca-form');
        if (!form || !state.draft) return;
        const f = state.draft;
        const y = (v) => { const n = parseInt(v, 10); return n >= 1900 && n <= 2100 ? n : null; };
        f.nombre = form.nombre.value.trim().slice(0, 40);
        f.desde = y(form.desde.value);
        f.hasta = y(form.hasta.value);
        f.nota = Number(form.nota.value) || 0;
        f.idioma = form.idioma.value;
        f.duracion = Number(form.duracion?.value) || null;
    }

    body.addEventListener('input', (e) => {
        if (state.view !== 'edit') return;
        readForm();
        if (e.target.name === 'nota') {
            const out = document.getElementById('pca-nota-out');
            if (out) out.textContent = state.draft.nota ? '★ ' + String(state.draft.nota).replace('.', ',') : 'Cualquiera';
        }
        if (e.target.name !== 'nombre') schedulePreview();
    });

    body.addEventListener('submit', async (e) => {
        e.preventDefault();
        readForm();
        const f = state.draft;
        if (!f.nombre) {
            state.error = 'Ponele un nombre: es el título de la fila en Stremio.';
            rerenderEdit();
            document.getElementById('pca-name')?.focus();
            return;
        }
        if (f.desde && f.hasta && f.desde > f.hasta) [f.desde, f.hasta] = [f.hasta, f.desde];
        const next = [...state.filtros];
        if (state.draftIndex < 0) next.push(f); else next[state.draftIndex] = f;
        if (await saveFilters(next)) {
            state.view = 'main';
            state.draft = null;
            render();
        }
    });

    body.addEventListener('click', async (e) => {
        const set = e.target.closest('[data-pca-set]');
        if (set && state.draft) {
            readForm();
            const key = set.dataset.pcaSet;
            const raw = set.dataset.v;
            const val = key === 'votos' ? Number(raw) : raw;
            if (key === 'tipo' && val !== state.draft.tipo) {
                // Los géneros y plataformas son distintos para series
                state.draft.generos = [];
                state.draft.excluir = [];
                state.draft.proveedores = [];
                if (val === 'series') state.draft.duracion = null;
            }
            state.draft[key] = val;
            rerenderEdit();
            if (key === 'tipo') ensureLists(val);
            return;
        }

        const btn = e.target.closest('[data-pca]');
        if (!btn) return;
        const act = btn.dataset.pca;
        const f = state.draft;

        if (act === 'login') { window.pcAccount?.login(); return; }
        if (act === 'new') { startEdit(-1); return; }
        if (act === 'edit') { startEdit(Number(btn.dataset.i)); return; }
        if (act === 'cancel') { state.view = 'main'; state.draft = null; state.error = ''; render(); return; }

        if (act === 'delete') {
            const i = Number(btn.dataset.i);
            const name = state.filtros[i]?.nombre || 'este filtro';
            if (!window.confirm(`¿Borrar "${name}"? La fila desaparece de Stremio.`)) return;
            await saveFilters(state.filtros.filter((_, j) => j !== i));
            return;
        }

        if (act === 'copy') {
            const url = window.pcAddonManifestUrl(state.token);
            if (await window.pcCopyText?.(url)) {
                state.copied = true;
                render();
                setTimeout(() => { state.copied = false; if (state.view === 'main' && isOpen()) render(); }, 2200);
            }
            return;
        }

        if (act === 'newtoken') {
            if (!window.confirm('Se genera un enlace nuevo y el anterior deja de funcionar. Después vas a tener que reinstalar el addon en Stremio. ¿Seguir?')) return;
            try {
                const data = await window.pcAccount.addonNewToken();
                state.token = data.token;
                setToken(data.token);
                state.error = '';
            } catch (err) {
                console.error(err);
                state.error = 'No se pudo generar el enlace nuevo.';
            }
            render();
            return;
        }

        if (!f) return;
        readForm();
        if (act === 'genre') {
            const id = Number(btn.dataset.id);
            if (f.generos.includes(id)) { f.generos = f.generos.filter(x => x !== id); f.excluir.push(id); }
            else if (f.excluir.includes(id)) f.excluir = f.excluir.filter(x => x !== id);
            else f.generos.push(id);
            rerenderEdit();
        } else if (act === 'prov') {
            const id = Number(btn.dataset.id);
            f.proveedores = f.proveedores.includes(id) ? f.proveedores.filter(x => x !== id) : [...f.proveedores, id];
            rerenderEdit();
        } else if (act === 'decade') {
            const d = Number(btn.dataset.v);
            const on = f.desde === d && f.hasta === d + 9;
            f.desde = on ? null : d;
            f.hasta = on ? null : d + 9;
            rerenderEdit();
        }
    });

    // Al entrar o salir de la cuenta, el panel y el botón Instalar se ponen al día
    let lastSigned = null;
    window.addEventListener('pc-account-change', async (e) => {
        const signed = !!e.detail?.signedIn;
        if (signed === lastSigned) return;
        lastSigned = signed;
        if (!signed) {
            state.token = null;
            state.filtros = [];
            setToken(null);
            if (isOpen()) render();
            return;
        }
        // Si ya tenía addon personal, Instalar pasa a usar su enlace (sin crear nada si no lo tenía)
        try {
            const data = await window.pcAccount.addonGet(false);
            if (data) { state.token = data.token; state.filtros = data.filtros || []; setToken(data.token); }
        } catch { /* se reintenta al abrir el panel */ }
        if (isOpen()) load();
    });
})();
