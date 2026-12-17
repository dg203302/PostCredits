/* Banner del header (mismo anuncio que TrAIner). El banner viene en 728x90: se escala para
   ocupar el ancho de su hueco y el alto sale de esa escala. También publica el borde inferior
   del header en --app-header-h, para que el contenido de las pestañas arranque debajo.
   No mueve el nodo en el DOM ni recarga el anuncio: solo cambia su escala. */
(() => {
	"use strict";

	const BANNER_W = 728;
	const BANNER_H = 90;

	const init = () => {
		const root = document.documentElement;
		const card = document.getElementById("app-header-card");
		const box = document.querySelector(".pt-ad-container");
		const wrap = box?.querySelector(".pt-ad-slot-wrapper");
		if (!card || !box || !wrap) return;

		const update = () => {
			const w = wrap.clientWidth || 320;
			const scale = Math.min(1, w / BANNER_W);
			box.style.setProperty("--pt-ad-scale", scale.toFixed(4));
			box.style.setProperty("--pt-ad-slot-h", Math.round(BANNER_H * scale) + "px");
			const r = card.getBoundingClientRect();
			// Si el header está oculto (páginas de detalle) se deja el último valor medido.
			if (r.height > 0) root.style.setProperty("--app-header-h", Math.ceil(r.bottom) + "px");
		};

		let raf = 0;
		const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };

		update();
		if (typeof ResizeObserver === "function") {
			const ro = new ResizeObserver(schedule);
			ro.observe(wrap);
			ro.observe(card);
		}
		if (document.fonts?.ready) document.fonts.ready.then(schedule).catch(() => {});
		// Si la red de anuncios no entrega nada (pasa en escritorio), el hueco vacío se cierra
		// y la búsqueda ocupa todo el ancho. Si el anuncio llega más tarde, vuelve a mostrarse.
		const hasAd = () => !!wrap.querySelector("iframe, img, ins, a");
		const syncEmpty = () => {
			box.classList.toggle("is-empty", !hasAd());
			schedule();
		};
		if (typeof MutationObserver === "function") {
			new MutationObserver(() => { if (hasAd()) syncEmpty(); }).observe(wrap, { childList: true, subtree: true });
		}
		setTimeout(syncEmpty, 8000);

		window.addEventListener("resize", schedule, { passive: true });
		window.addEventListener("orientationchange", schedule, { passive: true });
	};

	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
	else init();
})();
