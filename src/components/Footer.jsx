import { Link } from 'react-router-dom';
import './Footer.css';

const Footer = () => {
  return (
    <footer className="site-footer">
      <div className="container footer__grid">
        <div className="footer__brand">
          <strong>UltimoLive</strong>
          <p className="footer__eyebrow">Noticias, películas y series en un solo lugar</p>
          <p className="footer__tagline">Lo que pasa hoy, para leer y ver sin enredos</p>
          <p className="footer__desc">
            Actualidad, guías prácticas y catálogo de películas y series en español.
            Este sitio no aloja ni transmite contenido: los reproductores enlazan a servicios externos.
          </p>
          <span className="footer__legal">© {new Date().getFullYear()} UltimoLive · Contenido informativo.</span>
        </div>
        <div className="footer__side">
          <p className="hero__aside-label">Secciones</p>
          <ul className="hero__topics">
            <li>Actualidad</li><li>Salud</li><li>Trucos para ganar</li><li>Películas</li><li>Series</li><li>Estrenos</li>
          </ul>
          <p className="hero__count"><strong>{new Date().getFullYear()}</strong> UltimoLive</p>
          <nav aria-label="Pie de página" className="footer__nav">
            <Link to="/inicio">Inicio</Link>
            <Link to="/gana">Gana</Link>
            <Link to="/salud">Salud</Link>
            <a href="/pelis/">Catálogo de películas</a>
            <Link to="/privacy-policy">Privacidad</Link>
            <Link to="/terms">Términos</Link>
            <Link to="/contact">Contacto</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
