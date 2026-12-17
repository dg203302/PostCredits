// =========================================
//  PostCredits – Cuenta (Supabase + Google) y sincronización
//  Mismo proyecto e inicio de sesión que HabitX; los datos viven en el schema "PostCred".
//  La app sigue guardando todo en localStorage como siempre; este módulo copia esos datos
//  a la cuenta (y los trae al iniciar sesión en otro dispositivo).
// =========================================
const SUPABASE_URL = 'https://mypinjltofzmlscantol.supabase.co';
// Clave pública (anon): la misma que usa el frontend de HabitX. Los datos los protege RLS.
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im15cGluamx0b2Z6bWxzY2FudG9sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjIxOTg5MzIsImV4cCI6MjA3Nzc3NDkzMn0.uCuim1q0Id86pBR0BIj2IwBcQyd4TznT5G6n727kVtw';
const SCHEMA = 'PostCred';

// Ajustes que viajan con la cuenta. Glass e idioma se aplican al cargar la página.
const SETTINGS_KEYS = ['pc-glass', 'pc-lang', 'bg-source', 'backdrop-order', 'backdrop-speed', 'active_theme'];
const RELOAD_KEYS = ['pc-glass', 'pc-lang', 'active_theme'];
const FAV_KEY = 'postCreditsFavs';
const WATCH_KEY = 'pcPorVer';
const TRIVIA_KEYS = ['trivia_credits', 'unlocked_themes'];

const GOOGLE_ICON = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

let client = null;
let user = null;
let status = 'idle';        // idle | syncing | ok | error | offline
let lastError = '';
let applying = false;       // true mientras escribimos en localStorage datos que vienen de la nube
let pushTimer = null;
const dirty = new Set();
let cloudFavKeys = new Set();
let cloudWatchKeys = new Set();

const $card = () => document.getElementById('pc-cuenta');

// ---------- localStorage ----------
function readJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || '') ?? fallback; } catch { return fallback; }
}

function writeLocal(key, value) {
    applying = true;
    try {
        if (value === null || value === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } finally {
        applying = false;
    }
}

// Cualquier cambio de la app en estas claves se sube solo (con una pequeña espera)
const rawSetItem = Storage.prototype.setItem;
Storage.prototype.setItem = function (key, value) {
    rawSetItem.call(this, key, value);
    if (this !== window.localStorage || applying || !user) return;
    if (SETTINGS_KEYS.includes(key)) markDirty('ajustes');
    else if (key === FAV_KEY) markDirty('favoritos');
    else if (key === WATCH_KEY) markDirty('por_ver');
    else if (TRIVIA_KEYS.includes(key)) markDirty('trivia');
};

function markDirty(what) {
    dirty.add(what);
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushDirty, 1200);
}

// ---------- Supabase ----------
function loadSupabaseLib() {
    if (window.supabase) return Promise.resolve(window.supabase);
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
        s.async = true;
        s.onload = () => resolve(window.supabase);
        s.onerror = () => reject(new Error('No se pudo cargar Supabase'));
        document.head.appendChild(s);
    });
}

async function getClient() {
    if (client) return client;
    const lib = await loadSupabaseLib();
    client = lib.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: localStorage }
    });
    return client;
}

const db = (table) => client.schema(SCHEMA).from(table);

// ---------- Sincronización ----------
function localSettings() {
    const out = {};
    SETTINGS_KEYS.forEach(k => {
        const v = localStorage.getItem(k);
        if (v !== null) out[k] = v;
    });
    return out;
}

function favKey(f) {
    return `${f.media_type || 'movie'}-${f.id}`;
}

function favToRow(f, i) {
    return {
        tmdb_id: Number(f.id),
        tipo: f.media_type === 'tv' ? 'tv' : 'movie',
        titulo: f.title || f.name || '',
        poster: f.poster_path || null,
        backdrop: f.backdrop_path || null,
        orden: i
    };
}

function rowToFav(r) {
    return { id: r.tmdb_id, title: r.titulo, poster_path: r.poster, backdrop_path: r.backdrop, media_type: r.tipo };
}

async function syncPerfil() {
    const meta = user.user_metadata || {};
    const nombre = (meta.full_name || meta.name || '').slice(0, 60) || null;
    const avatar = meta.avatar_url || meta.picture || null;
    const { data: perfil, error } = await db('perfiles').select('ajustes').eq('id', user.id).maybeSingle();
    if (error) throw error;

    const local = localSettings();
    const cloud = (perfil && perfil.ajustes) || {};
    let needsReload = false;
    // La nube manda: si la cuenta ya tenía ajustes, se aplican en este dispositivo
    Object.entries(cloud).forEach(([k, v]) => {
        if (!SETTINGS_KEYS.includes(k) || local[k] === v) return;
        writeLocal(k, v);
        if (RELOAD_KEYS.includes(k)) needsReload = true;
    });
    const merged = { ...local, ...cloud };
    const { error: upErr } = await db('perfiles').upsert({ id: user.id, nombre, avatar, ajustes: merged });
    if (upErr) throw upErr;
    return needsReload;
}

async function syncFavoritos() {
    const { data, error } = await db('favoritos').select('tmdb_id,tipo,titulo,poster,backdrop,orden').order('orden');
    if (error) throw error;
    const cloud = (data || []).map(rowToFav);
    const local = readJSON(FAV_KEY, []);
    const seen = new Set(cloud.map(favKey));
    const merged = [...cloud, ...local.filter(f => !seen.has(favKey(f)))];
    cloudFavKeys = new Set(cloud.map(favKey));

    if (JSON.stringify(merged.map(favKey)) !== JSON.stringify(local.map(favKey))) {
        writeLocal(FAV_KEY, JSON.stringify(merged));
        refreshFavoritesUI();
    }
    if (merged.length !== cloud.length) await pushFavoritos();
}

async function pushFavoritos() {
    const favs = readJSON(FAV_KEY, []);
    const rows = favs.map(favToRow);
    if (rows.length) {
        const { error } = await db('favoritos').upsert(rows, { onConflict: 'usuario,tmdb_id,tipo' });
        if (error) throw error;
    }
    const now = new Set(favs.map(favKey));
    const removed = [...cloudFavKeys].filter(k => !now.has(k));
    for (const k of removed) {
        const [tipo, id] = k.split('-');
        const { error } = await db('favoritos').delete().eq('tmdb_id', Number(id)).eq('tipo', tipo);
        if (error) throw error;
    }
    cloudFavKeys = now;
}

// ---------- Por ver ----------
function watchToRow(w) {
    return {
        tmdb_id: Number(w.id),
        tipo: w.media_type === 'tv' ? 'tv' : 'movie',
        titulo: w.title || w.name || '',
        poster: w.poster_path || null
    };
}

async function syncPorVer() {
    const { data, error } = await db('por_ver').select('tmdb_id,tipo,titulo,poster').order('creado');
    if (error) throw error;
    const cloud = (data || []).map(r => ({ id: r.tmdb_id, title: r.titulo, poster_path: r.poster, media_type: r.tipo }));
    const local = readJSON(WATCH_KEY, []);
    const seen = new Set(cloud.map(favKey));
    const merged = [...cloud, ...local.filter(w => !seen.has(favKey(w)))];
    cloudWatchKeys = new Set(cloud.map(favKey));
    if (JSON.stringify(merged.map(favKey)) !== JSON.stringify(local.map(favKey))) {
        writeLocal(WATCH_KEY, JSON.stringify(merged));
        window.dispatchEvent(new CustomEvent('pc-watchlist-change'));
    }
    if (merged.length !== cloud.length) await pushPorVer();
}

async function pushPorVer() {
    const list = readJSON(WATCH_KEY, []);
    const now = new Set(list.map(favKey));
    const fresh = list.filter(w => !cloudWatchKeys.has(favKey(w))).map(watchToRow);
    if (fresh.length) {
        const { error } = await db('por_ver').upsert(fresh, { onConflict: 'usuario,tmdb_id,tipo' });
        if (error) throw error;
    }
    const removed = [...cloudWatchKeys].filter(k => !now.has(k));
    for (const k of removed) {
        const [tipo, id] = k.split('-');
        const { error } = await db('por_ver').delete().eq('tmdb_id', Number(id)).eq('tipo', tipo);
        if (error) throw error;
    }
    cloudWatchKeys = now;
}

async function syncTrivia() {
    const { data, error } = await db('trivia').select('creditos,temas').maybeSingle();
    if (error) throw error;
    const localCred = parseInt(localStorage.getItem('trivia_credits') || '0', 10) || 0;
    const localTemas = readJSON('unlocked_themes', []);
    const creditos = Math.max(localCred, data ? data.creditos : 0);
    const temas = [...new Set([...(data ? data.temas : []), ...localTemas])];
    if (creditos !== localCred) writeLocal('trivia_credits', String(creditos));
    if (temas.length !== localTemas.length) writeLocal('unlocked_themes', JSON.stringify(temas));
    if (!data || data.creditos !== creditos || data.temas.length !== temas.length) {
        const { error: upErr } = await db('trivia').upsert({ usuario: user.id, creditos, temas });
        if (upErr) throw upErr;
    }
}

async function pushDirty() {
    if (!user || !dirty.size) return;
    const todo = [...dirty];
    dirty.clear();
    setStatus('syncing');
    try {
        for (const what of todo) {
            if (what === 'ajustes') {
                const { error } = await db('perfiles').update({ ajustes: localSettings() }).eq('id', user.id);
                if (error) throw error;
            } else if (what === 'favoritos') {
                await pushFavoritos();
            } else if (what === 'por_ver') {
                await pushPorVer();
            } else if (what === 'trivia') {
                const creditos = parseInt(localStorage.getItem('trivia_credits') || '0', 10) || 0;
                const temas = readJSON('unlocked_themes', []);
                const { error } = await db('trivia').upsert({ usuario: user.id, creditos, temas });
                if (error) throw error;
            }
        }
        setStatus('ok');
    } catch (err) {
        console.error('PostCredits: no se pudo guardar en la cuenta', err);
        todo.forEach(w => dirty.add(w));   // se reintenta en el próximo cambio o al volver la conexión
        setStatus(navigator.onLine ? 'error' : 'offline', err.message);
    }
}

async function fullSync() {
    setStatus('syncing');
    try {
        const needsReload = await syncPerfil();
        await syncFavoritos();
        await syncPorVer();
        await syncTrivia();
        setStatus('ok');
        // Glass, idioma y tema se leen al cargar: si la cuenta trajo otros, se recarga una vez
        if (needsReload && !sessionStorage.getItem('pc-cuenta-reloaded')) {
            sessionStorage.setItem('pc-cuenta-reloaded', '1');
            location.reload();
        }
    } catch (err) {
        console.error('PostCredits: no se pudo sincronizar la cuenta', err);
        setStatus(navigator.onLine ? 'error' : 'offline', err.message);
    }
}

function refreshFavoritesUI() {
    try {
        if (typeof window.renderSettingsFavorites === 'function') window.renderSettingsFavorites();
        if (localStorage.getItem('bg-source') === 'favorites' && document.body.classList.contains('tabs-active')
            && typeof window.fetchLatestBackdrops === 'function') window.fetchLatestBackdrops();
    } catch (e) { /* la UI se pone al día la próxima vez que se abre */ }
}

// ---------- Interfaz (tarjeta "Cuenta" en Ajustes) ----------
function setStatus(s, msg) {
    status = s;
    lastError = msg || '';
    render();
    window.dispatchEvent(new CustomEvent('pc-account-change', { detail: { signedIn: !!user, status } }));
}

function escapeText(v) {
    return String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function statusText() {
    if (status === 'syncing') return 'Sincronizando…';
    if (status === 'error') return 'No se pudo sincronizar. Se reintenta con el próximo cambio.';
    if (status === 'offline') return 'Sin conexión. Se guarda cuando vuelva.';
    return 'Favoritos, Por ver, ajustes y Trivia sincronizados';
}

function render() {
    const card = $card();
    const sheetStatus = document.querySelector('#backdrop-settings-menu .sheet-status');
    if (sheetStatus) sheetStatus.textContent = user ? 'Se guardan en tu cuenta' : 'Se guardan en este navegador';
    if (!card) return;

    if (status === 'loading') {
        card.innerHTML = '<h3 class="pcm-card__title">Cuenta</h3><p class="pcc-text">Cargando…</p>';
        return;
    }
    if (!user) {
        card.innerHTML = `
            <h3 class="pcm-card__title">Cuenta</h3>
            <p class="pcc-text">Iniciá sesión para guardar tus favoritos, ajustes y la Trivia, y tenerlos en cualquier dispositivo. Es opcional: sin cuenta todo sigue funcionando en este navegador.</p>
            ${googleButton()}
            ${lastError ? `<p class="pcc-error" role="alert">${escapeText(lastError)}</p>` : ''}`;
        return;
    }
    const meta = user.user_metadata || {};
    const name = meta.full_name || meta.name || user.email || 'Tu cuenta';
    const photo = meta.avatar_url || meta.picture || '';
    card.innerHTML = `
        <h3 class="pcm-card__title">Cuenta</h3>
        <div class="pcc-user">
            <span class="pcc-avatar">${photo ? `<img src="${escapeText(photo)}" alt="" referrerpolicy="no-referrer">` : escapeText(name.slice(0, 1))}</span>
            <span class="pcc-who">
                <span class="pcc-name">${escapeText(name)}</span>
                ${user.email ? `<span class="pcc-mail">${escapeText(user.email)}</span>` : ''}
            </span>
            <button type="button" class="pcs-pill pcc-out" data-pcc="logout">Cerrar sesión</button>
        </div>
        <p class="pcc-status pcc-status--${status}"><span class="pcc-dot" aria-hidden="true"></span>${escapeText(statusText())}</p>`;
}

function googleButton() {
    return `<button type="button" class="pcc-google" data-pcc="login">
        <span class="pcc-google__g">${GOOGLE_ICON}</span>
        <span class="pcc-google__label">Continuar con Google</span>
        <svg class="pcc-google__chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"></polyline></svg>
    </button>`;
}

async function login(btn) {
    lastError = '';
    document.querySelectorAll('.pcc-google').forEach(b => {
        b.disabled = true;
        b.querySelector('.pcc-google__label').textContent = 'Conectando con Google…';
    });
    try {
        await getClient();
        const { error } = await client.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin + window.location.pathname,
                queryParams: { prompt: 'select_account' }
            }
        });
        if (error) throw error;
        // Sin error: el navegador ya va camino a Google
    } catch (err) {
        console.error('PostCredits: error al iniciar sesión', err);
        setStatus('idle', 'No se pudo conectar con Google: ' + (err.message || 'intentá de nuevo.'));
    }
}

async function logout() {
    try {
        await getClient();
        await client.auth.signOut();
    } catch (err) {
        console.error(err);
    }
    // Los datos quedan en este navegador; solo se deja de sincronizar
    user = null;
    dirty.clear();
    setStatus('idle');
}

// ---------- Aviso de inicio de sesión al entrar ----------
// Sale en Inicio, a los pocos segundos, si no hay sesión. "Ahora no" lo vuelve a mostrar en
// una semana; "No volver a mostrar" lo apaga en este navegador.
const PROMPT_KEY = 'pc-login-prompt';
const PROMPT_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;
let promptReturnFocus = null;

function promptAllowed() {
    if (user) return false;
    const v = localStorage.getItem(PROMPT_KEY);
    if (v === 'never') return false;
    const t = Number(v);
    return !t || Date.now() - t > PROMPT_AGAIN_MS;
}

function somethingElseOpen() {
    return !!document.querySelector('.app-sheet.active, .pcm-dialog-wrap.active, .roulette-modal.active, .trivia-modal.active, #media-lightbox.active, #pc-trailer-modal, .news-reader[aria-hidden="false"], #chat-window.visible')
        || document.body.classList.contains('backdrop-view-mode')
        || document.body.classList.contains('pcq-open');
}

function schedulePrompt(delay = 2500) {
    setTimeout(() => {
        if (!promptAllowed()) return;
        // Solo en Inicio y sin otra ventana encima; si no, se reintenta un rato después
        if (!document.body.classList.contains('tabs-active') || somethingElseOpen()
            || (document.body.dataset.activeTab && document.body.dataset.activeTab !== 'home')) {
            schedulePrompt(6000);
            return;
        }
        openPrompt();
    }, delay);
}

function openPrompt() {
    if (document.getElementById('pcc-modal')) return;
    promptReturnFocus = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'pcc-modal';
    wrap.id = 'pcc-modal';
    wrap.innerHTML = `
        <div class="pcc-modal__scrim" data-pcc="later"></div>
        <section class="pcc-modal__panel" role="dialog" aria-modal="true" aria-labelledby="pcc-modal-title" aria-describedby="pcc-modal-text">
            <button type="button" class="pcc-modal__close" data-pcc="later" aria-label="Cerrar"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"></line><line x1="18" y1="6" x2="6" y2="18"></line></svg></button>
            <span class="pcc-modal__ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg></span>
            <h2 class="pcc-modal__title" id="pcc-modal-title">Llevá tu cine a todos lados</h2>
            <p class="pcc-modal__text" id="pcc-modal-text">Iniciá sesión con Google y tus cosas te siguen en el celular, la compu o donde abras PostCredits.</p>
            <ul class="pcc-perks">
                <li><span aria-hidden="true">♥</span>Tus favoritos y el orden del fondo</li>
                <li><span aria-hidden="true">◐</span>Vidrio, idioma y ajustes del fondo</li>
                <li><span aria-hidden="true">★</span>Créditos y temas de la Trivia</li>
            </ul>
            ${googleButton()}
            <button type="button" class="pcc-later" data-pcc="later">Ahora no</button>
            <p class="pcc-fine">Es opcional: sin cuenta todo se sigue guardando en este navegador. <button type="button" class="pcc-never" data-pcc="never">No volver a mostrar</button></p>
        </section>`;
    document.body.appendChild(wrap);
    document.body.classList.add('pcc-modal-open');
    requestAnimationFrame(() => wrap.classList.add('is-open'));
    wrap.querySelector('.pcc-google').focus({ preventScroll: true });
    wrap.addEventListener('keydown', promptKeys);
}

function promptKeys(e) {
    if (e.key === 'Escape') { e.preventDefault(); closePrompt('later'); return; }
    if (e.key !== 'Tab') return;
    const items = [...e.currentTarget.querySelectorAll('button:not([disabled])')];
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// Para el botón "atrás" del sistema (Main.js): cierra el aviso como "Ahora no"
window.pcCloseLoginPrompt = () => {
    if (!document.getElementById('pcc-modal')?.classList.contains('is-open')) return false;
    closePrompt('later');
    return true;
};

function closePrompt(how) {
    const wrap = document.getElementById('pcc-modal');
    if (!wrap) return;
    localStorage.setItem(PROMPT_KEY, how === 'never' ? 'never' : String(Date.now()));
    wrap.classList.remove('is-open');
    document.body.classList.remove('pcc-modal-open');
    const done = () => wrap.remove();
    wrap.addEventListener('transitionend', done, { once: true });
    setTimeout(done, 400);
    if (promptReturnFocus && promptReturnFocus.focus) promptReturnFocus.focus({ preventScroll: true });
}

// Error que devuelve Google/Supabase al volver (?error=... o #error=...)
function readOAuthError() {
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const desc = q.get('error_description') || h.get('error_description');
    if (!desc && !q.get('error') && !h.get('error')) return '';
    history.replaceState(null, '', location.pathname);
    return 'No se pudo iniciar sesión: ' + (desc || 'intentá de nuevo.');
}

document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pcc]');
    if (!btn) return;
    const act = btn.dataset.pcc;
    if (act === 'login') login(btn);
    else if (act === 'logout') logout();
    else if (act === 'later') closePrompt('later');
    else if (act === 'never') closePrompt('never');
});

window.addEventListener('online', () => { if (user && dirty.size) pushDirty(); });

async function init() {
    const oauthError = readOAuthError();
    // Sin sesión guardada no hace falta cargar Supabase hasta que toquen "Continuar con Google"
    const hasStored = Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const returning = /access_token|[?&]code=/.test(location.hash + location.search);
    if (!hasStored && !returning) {
        setStatus('idle', oauthError);
        schedulePrompt();
        return;
    }
    setStatus('loading');
    try {
        await getClient();
        const { data: { session } } = await client.auth.getSession();
        user = session ? session.user : null;
        client.auth.onAuthStateChange((event, s) => {
            const next = s ? s.user : null;
            if (event === 'SIGNED_OUT') { user = null; setStatus('idle'); }
            else if (next && (!user || next.id !== user.id)) { user = next; fullSync(); }
        });
        if (user) await fullSync();
        else { setStatus('idle', oauthError); schedulePrompt(); }
    } catch (err) {
        console.error('PostCredits: no se pudo cargar la cuenta', err);
        user = null;
        setStatus('idle', oauthError || 'No se pudo conectar con el servidor de cuentas.');
    }
}

// ---------- Para otros scripts (panel del addon de Stremio) ----------
// Filtros y clave del addon (tabla "PostCred".addon). La clave la genera la base.
window.pcAccount = {
    isSignedIn: () => !!user,
    status: () => status,
    login: () => login(),
    async addonGet(create = true) {
        if (!user) throw new Error('Sin sesión');
        await getClient();
        let { data, error } = await db('addon').select('token,filtros').maybeSingle();
        if (error) throw error;
        if (!data && !create) return null;
        if (!data) {
            ({ data, error } = await db('addon').insert({ usuario: user.id }).select('token,filtros').single());
            if (error) throw error;
        }
        return data;
    },
    async addonSaveFilters(filtros) {
        if (!user) throw new Error('Sin sesión');
        await getClient();
        const { data, error } = await db('addon')
            .update({ filtros, actualizado: new Date().toISOString() })
            .eq('usuario', user.id).select('token,filtros').single();
        if (error) throw error;
        return data;
    },
    async addonNewToken() {
        if (!user) throw new Error('Sin sesión');
        await getClient();
        const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
        const { data, error } = await db('addon').update({ token }).eq('usuario', user.id).select('token,filtros').single();
        if (error) throw error;
        return data;
    }
};

render();
init();
