// =========================================
//  PostCredits – Instalar (tarjeta de Ajustes)
//  1. La web como app (PWA): registra el service worker y usa el aviso de instalación del
//     navegador cuando lo ofrece; en iPhone/iPad y otros navegadores explica cómo hacerlo.
//  2. El addon de Stremio (netlify/edge-functions/stremio.js), en el idioma de los datos.
// =========================================
(() => {
    const ADDON_HOST_FALLBACK = 'postcredits.netlify.app';
    const ADDON_LANGS = ['es-MX', 'es-ES', 'en-US', 'pt-BR', 'pt-PT', 'fr-FR', 'it-IT', 'de-DE'];

    // ---------- PWA ----------
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch(() => { /* sin SW la app funciona igual */ });
        });
    }

    let deferredPrompt = null;
    const appBtn = document.getElementById('pci-app-btn');
    const appHint = document.getElementById('pci-app-hint');
    const appSteps = document.getElementById('pci-app-steps');

    const isStandalone = () =>
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches ||
        window.navigator.standalone === true;
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    const isFirefox = /Firefox\//.test(ua);
    const isSafariMac = /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua) && !isIOS;

    function manualSteps() {
        if (isIOS) return 'En Safari, tocá Compartir (el cuadrado con la flecha) y después "Agregar a inicio".';
        if (isSafariMac) return 'En Safari, abrí el menú Archivo y elegí "Agregar al Dock".';
        if (isFirefox && isAndroid) return 'En el menú de Firefox (⋮), elegí "Instalar" o "Agregar a la pantalla de inicio".';
        if (isFirefox) return 'Firefox para computadora no instala apps web: abrí PostCredits en Chrome o Edge para instalarla.';
        if (isAndroid) return 'En el menú del navegador (⋮), elegí "Instalar app" o "Agregar a la pantalla de inicio".';
        return 'En la barra de direcciones, tocá el ícono de instalar (una pantalla con una flecha) o buscá "Instalar PostCredits" en el menú del navegador.';
    }

    function renderApp() {
        if (!appBtn) return;
        if (isStandalone()) {
            appBtn.textContent = 'Instalada';
            appBtn.disabled = true;
            appBtn.classList.add('is-done');
            appHint.textContent = 'Ya la estás usando como app.';
            appSteps.hidden = true;
            return;
        }
        appBtn.disabled = false;
        appBtn.classList.remove('is-done');
        appBtn.textContent = deferredPrompt ? 'Instalar' : 'Cómo instalar';
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault(); // la instalación la ofrece el botón de Ajustes, no la barra del navegador
        deferredPrompt = e;
        renderApp();
    });

    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        appBtn.textContent = 'Instalada';
        appBtn.disabled = true;
        appBtn.classList.add('is-done');
        appHint.textContent = 'Listo: la vas a encontrar junto a tus otras apps.';
        appSteps.hidden = true;
    });

    appBtn?.addEventListener('click', async () => {
        if (deferredPrompt) {
            const prompt = deferredPrompt;
            deferredPrompt = null;
            prompt.prompt();
            try { await prompt.userChoice; } catch { /* cerrado */ }
            renderApp();
            return;
        }
        appSteps.textContent = manualSteps();
        appSteps.hidden = !appSteps.hidden;
    });

    renderApp();

    // ---------- Addon de Stremio ----------
    const stBtn = document.getElementById('pci-stremio-btn');
    const stWeb = document.getElementById('pci-stremio-web');
    const stCopy = document.getElementById('pci-stremio-copy');

    // Con sesión y clave (Scripts/addon.js), el enlace es el personal: suma tu biblioteca y tus filtros
    function addonManifestUrl(token = window.pcAddonToken) {
        // En el servidor local no hay funciones de Netlify: se usa el sitio publicado
        const local = /^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(location.hostname);
        const host = local ? ADDON_HOST_FALLBACK : location.host;
        const lang = ADDON_LANGS.includes(window.PC_LANG) ? window.PC_LANG : 'es-MX';
        const region = /^[A-Z]{2}$/.test(window.PC_REGION || '') ? window.PC_REGION : 'AR';
        const key = /^[a-f0-9]{32}$/.test(token || '') ? `.${token}` : '';
        const cfg = (ADDON_LANGS.includes(window.PC_LANG) || key) ? `${lang}.${region}${key}/` : '';
        return `https://${host}/stremio/${cfg}manifest.json`;
    }
    window.pcAddonManifestUrl = addonManifestUrl;

    function renderStremio() {
        if (!stBtn) return;
        const https = addonManifestUrl();
        stBtn.href = https.replace(/^https:\/\//, 'stremio://');
        stWeb.href = `https://web.stremio.com/#/addons?addon=${encodeURIComponent(https)}`;
        stCopy.dataset.url = https;
    }

    async function copyText(url) {
        let ok = false;
        try { await navigator.clipboard.writeText(url); ok = true; } catch { /* sin permiso */ }
        if (!ok) {
            // Plan B: copiar desde un campo temporal (navegadores sin acceso al portapapeles)
            const field = document.createElement('textarea');
            field.value = url;
            field.setAttribute('readonly', '');
            field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
            document.body.appendChild(field);
            field.select();
            try { ok = document.execCommand('copy'); } catch { ok = false; }
            field.remove();
        }
        if (!ok) window.prompt('Copiá este enlace y pegalo en el buscador de addons de Stremio:', url);
        return ok;
    }
    window.pcCopyText = copyText;

    stCopy?.addEventListener('click', async () => {
        const url = stCopy.dataset.url || addonManifestUrl();
        if (!(await copyText(url))) return;
        const prev = 'Copiar enlace del addon';
        stCopy.textContent = 'Enlace copiado';
        stCopy.classList.add('is-done');
        setTimeout(() => { stCopy.textContent = prev; stCopy.classList.remove('is-done'); }, 2200);
    });

    renderStremio();
    window.pcRenderStremioInstall = renderStremio;
    // El país puede confirmarse después de cargar (locale.js): se recalcula justo antes de usarlo
    [stBtn, stWeb, stCopy].forEach(el => {
        el?.addEventListener('pointerdown', renderStremio);
        el?.addEventListener('focus', renderStremio);
    });
})();
