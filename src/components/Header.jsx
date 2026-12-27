import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import './Header.css';

function Header() {
  const [theme, setTheme] = useState(() => {
    return document.documentElement.getAttribute('data-theme') || 'light';
  });

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch (e) { /* sin storage */ }
    setTheme(next);
  };

  return (
    <header className="site-header">
      <div className="container">
        <NavLink to="/inicio" className="brand">
          <span className="brand__logo brand__logo--ul" aria-hidden="true">UL</span>
          UltimoLive
        </NavLink>
        <nav className="nav" aria-label="Principal">
          <NavLink to="/inicio" end>Inicio</NavLink>
          <NavLink to="/gana">Gana</NavLink>
          <NavLink to="/salud">Salud</NavLink>
          <a href="/pelis/peliculas/">Películas</a>
          <a href="/pelis/series/">Series</a>
          <a href="/pelis/estrenos/">Estrenos</a>
          <button
            className="theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          >
            ◐
          </button>
        </nav>
      </div>
    </header>
  );
}

export default Header;
