/*
 * app-banner.js — Banner de descarga de la app para las paginas ESTATICAS
 * (articulos de /posts/..., catalogo de /pelis/..., agenda, etc.).
 *
 * Las paginas del SPA de noticias ya muestran el banner desde React
 * (src/components/AppBanner.jsx), por eso `dist/index.html` no lleva este script.
 *
 * Se inyecta como primer elemento del <body>, con estilos propios aislados bajo
 * .ul-app-banner para no tocar el CSS de cada pagina. Idempotente: si ya existe
 * el banner no lo duplica.
 */
(function () {
  if (window.__ulAppBannerLoaded) return;
  window.__ulAppBannerLoaded = true;

  var APK = "https://raw.githubusercontent.com/belkaperu/json/main/app.apk";

  var CSS =
    ".ul-app-banner{background:linear-gradient(135deg,#111827 0%,#1f2937 100%);padding:.85rem 1rem;box-sizing:border-box;}" +
    ".ul-app-banner-in{max-width:1100px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem;}" +
    ".ul-app-banner-t{display:flex;flex-direction:column;min-width:0;}" +
    ".ul-app-banner-t strong{display:block;color:#fff;font-size:1rem;font-weight:700;line-height:1.25;font-family:'Archivo','Segoe UI',Arial,sans-serif;}" +
    ".ul-app-banner-t span{display:block;color:#9CA3AF;font-size:.82rem;line-height:1.35;}" +
    ".ul-app-banner-btn{display:inline-block;background:#F87171;color:#fff;font-weight:600;font-size:.85rem;padding:.55rem 1.2rem;border-radius:999px;text-decoration:none;white-space:nowrap;font-family:'Archivo','Segoe UI',Arial,sans-serif;}" +
    ".ul-app-banner-btn:hover{background:#ef4444;}" +
    "@media(max-width:520px){.ul-app-banner-btn{width:100%;text-align:center;}}";

  function render() {
    if (!document.body || document.querySelector(".ul-app-banner")) return;

    var style = document.createElement("style");
    style.setAttribute("data-ul-app-banner", "1");
    style.textContent = CSS;
    document.head.appendChild(style);

    var wrap = document.createElement("div");
    wrap.className = "ul-app-banner";
    wrap.innerHTML =
      '<div class="ul-app-banner-in">' +
        '<div class="ul-app-banner-t">' +
          "<strong>Descarga nuestra App</strong>" +
          "<span>Disfruta de todos los partidos en HD, sin cortes y con la mejor calidad. Más películas, series y animes.</span>" +
        "</div>" +
        '<a class="ul-app-banner-btn" href="' + APK + '" target="_blank" rel="noopener noreferrer">Descargar ahora</a>' +
      "</div>";

    document.body.insertBefore(wrap, document.body.firstChild);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", render);
  } else {
    render();
  }
})();
