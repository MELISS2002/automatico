// src/components/AppBanner.jsx
// Banner de descarga de la app. Vive en el Layout, asi que sale en TODAS las
// paginas del sitio (portada, articulos, gana, salud, viral, legales...).
import './AppBanner.css';

function AppBanner() {
  return (
    <div className="app-banner">
      <div className="download-banner">
        <div className="banner-content">
          <div className="banner-text">
            <div>
              <h3>Descarga nuestra App</h3>
              <p>Disfruta de todos los partidos en HD, sin cortes y con la mejor calidad. M&aacute;s pel&iacute;culas, series y animes.</p>
            </div>
          </div>
          <a
            href="https://raw.githubusercontent.com/belkaperu/json/main/app.apk"
            className="download-button"
            target="_blank"
            rel="noopener noreferrer"
          >
            Descargar ahora
          </a>
        </div>
      </div>
    </div>
  );
}

export default AppBanner;
