import { useState, useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import DOMPurify from 'dompurify';
import NewsGrid from './components/NewsGrid';
import ShareButtons from './components/ShareButtons';
import AdSlot from './components/AdSlot';
import './App.css';

const SITE_TITLE = 'UltimoLive - Noticias, películas y series en español';

// Limpia el HTML de los posts: sanitiza y conserva solo etiquetas editoriales
// para que el artículo use el design system del sitio.
const cleanArticleHTML = (raw) => {
  try {
    return DOMPurify.sanitize(raw, {
      ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'u', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'a', 'img', 'blockquote', 'pre', 'code', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span', 'section', 'article', 'header', 'footer', 'nav', 'main', 'aside', 'figure', 'figcaption', 'mark', 'small', 'sub', 'sup', 'time'],
      ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'id', 'style', 'target', 'rel', 'width', 'height', 'loading', 'role', 'aria-label']
    });
  } catch (e) {
    return raw;
  }
};

const estimateReadTime = (html) => {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text ? text.split(' ').length : 0;
  return Math.max(1, Math.round(words / 200));
};

const norm = (v) => (v || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '');

const formatDate = (dateString) => {
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });
};

// Mezcla artículos y películas/series en un solo feed (2 artículos por título)
function interleave(articles, pelis) {
  const out = [];
  const count = Math.max(articles.length, pelis.length);
  for (let i = 0; i < count; i++) {
    if (articles[2 * i]) out.push(articles[2 * i]);
    if (pelis[i]) out.push(pelis[i]);
    if (articles[2 * i + 1]) out.push(articles[2 * i + 1]);
  }
  return out;
}

function FeedCard({ item, featured }) {
  const inner = (
    <>
      {item.image && (
        <img className="post-card__cover" src={item.image} alt="" loading="lazy" />
      )}
      <div className="post-card__body">
        <div className="post-card__meta">
          <span className={`post-card__badge ${item.kind === 'peli' ? 'post-card__badge--peli' : item.kind === 'serie' ? 'post-card__badge--serie' : ''}`}>
            {item.badge}
          </span>
          {item.meta.filter(Boolean).map((m, idx) => (
            <span key={idx} aria-hidden={idx === 0 ? undefined : 'true'}>{m}</span>
          ))}
        </div>
        <h3>{item.title}</h3>
        {item.synopsis && <p>{item.synopsis}</p>}
        {item.tags.length > 0 && (
          <div className="post-card__meta">
            {item.tags.slice(0, 4).map((t) => <span className="tag" key={t}>{t}</span>)}
          </div>
        )}
        <span className="post-card__more">{item.url ? 'Ver ahora →' : 'Leer artículo →'}</span>
      </div>
    </>
  );

  return (
    <li
      className={`post-card ${featured ? 'post-card--featured' : ''}`}
      data-kind={item.kind}
      data-search={item.search}
      data-tags={item.tags.join('|')}
    >
      {item.url ? (
        <a className="post-card__link" href={item.url}>{inner}</a>
      ) : (
        <button type="button" className="post-card__link post-card__link--btn" onClick={item.onRead}>
          {inner}
        </button>
      )}
    </li>
  );
}

function App() {
  const [news, setNews] = useState([]);
  const [pelisData, setPelisData] = useState({ genres: [], items: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedArticle, setSelectedArticle] = useState(null);
  const [articleContent, setArticleContent] = useState('');
  const [readTime, setReadTime] = useState(0);
  const [readingProgress, setReadingProgress] = useState(0);
  const [showTopBtn, setShowTopBtn] = useState(false);
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  const pageTitle = selectedArticle ? `${selectedArticle.title} | UltimoLive` : SITE_TITLE;
  const pageDescription = selectedArticle?.excerpt || 'Noticias de actualidad, guías prácticas y catálogo de películas y series en español.';
  const pageImage = selectedArticle?.thumbnail || selectedArticle?.image || '/dd.webp';
  const pageUrl = typeof window !== 'undefined' ? window.location.href : 'https://automatico.pages.dev/inicio';

  useEffect(() => {
    const load = async () => {
      try {
        const [newsRes, pelisRes] = await Promise.all([
          fetch('/posts/home.json'),
          fetch('/feed/pelis-destacadas.json').catch(() => null),
        ]);
        setNews(await newsRes.json());
        if (pelisRes && pelisRes.ok) setPelisData(await pelisRes.json());
      } catch (err) {
        console.error('Error loading feed:', err);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const doc = document.documentElement;
      const total = doc.scrollHeight - window.innerHeight;
      setReadingProgress(total > 0 ? (window.scrollY / total) * 100 : 0);
      setShowTopBtn(window.scrollY > 600);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [selectedArticle]);

  const loadHTMLContent = async (path) => {
    try {
      const response = await fetch(path);
      if (!response.ok) throw new Error('HTTP error ' + response.status);
      const raw = await response.text();
      const sinShare = raw.replace(/<p class="share-label">Comparte este articulo<\/p>\s*<div class="share-row">[\s\S]*?<\/div>/gi, '');
      return cleanArticleHTML(sinShare);
    } catch (error) {
      console.error('Error cargando contenido:', error);
      return '<p>Error al cargar el artículo</p>';
    }
  };

  const handleReadArticle = async (article) => {
    const content = await loadHTMLContent(article.htmlPath);
    setArticleContent(content);
    setReadTime(estimateReadTime(content));
    setSelectedArticle(article);
    document.title = article.title;
    window.scrollTo(0, 0);
  };

  const handleCloseArticle = () => {
    setSelectedArticle(null);
    setArticleContent('');
    document.title = SITE_TITLE;
    window.scrollTo(0, 0);
  };

  const related = selectedArticle
    ? news
        .filter((a) => a.slug !== selectedArticle.slug)
        .sort((a, b) => {
          const sameA = a.category === selectedArticle.category ? 0 : 1;
          const sameB = b.category === selectedArticle.category ? 0 : 1;
          return sameA - sameB;
        })
        .slice(0, 3)
    : [];

  const categoryName = (cat) => {
    const map = { home: 'Inicio', gana: 'Gana', salud: 'Salud' };
    return map[cat] || cat || 'Actualidad';
  };

  const feed = useMemo(() => {
    const articleItems = news.map((a) => ({
      kind: 'articulo',
      badge: 'Artículo',
      slug: a.slug,
      title: a.title,
      synopsis: (a.excerpt || '').slice(0, 200) + ((a.excerpt || '').length > 200 ? '…' : ''),
      image: a.thumbnail,
      meta: [formatDate(a.date), a.author].filter(Boolean),
      tags: [a.category || 'actualidad'],
      search: `${a.title} ${a.excerpt || ''} ${a.author || ''} ${a.category || ''} artículo noticia`,
      url: null,
      onRead: () => handleReadArticle(a),
    }));

    const peliItems = (pelisData.items || []).map((p) => ({
      kind: p.type === 'series' ? 'serie' : 'peli',
      badge: p.type === 'series' ? 'Serie' : 'Película',
      slug: `${p.type}-${p.slug}`,
      title: p.title,
      synopsis: (p.synopsis || '').slice(0, 180) + ((p.synopsis || '').length > 180 ? '…' : ''),
      image: p.image,
      meta: [p.year ? String(p.year) : '', p.rating > 0 ? `★ ${Number(p.rating).toFixed(1)}` : ''].filter(Boolean),
      tags: p.genres || [],
      search: `${p.title} ${p.synopsis || ''} ${(p.genres || []).join(' ')} ${p.year || ''} ${p.type === 'series' ? 'serie' : 'película'}`,
      url: p.url,
    }));

    return interleave(articleItems, peliItems);
  }, [news, pelisData]);

  const pills = useMemo(() => {
    const genres = (pelisData.genres || []).slice(0, 8);
    return [
      { key: 'all', label: 'Todos' },
      { key: 'articulos', label: 'Artículos' },
      { key: 'peliculas', label: 'Películas' },
      { key: 'series', label: 'Series' },
      { key: 'estrenos', label: 'Estrenos' },
      ...genres.map((g) => ({ key: `genero:${norm(g)}`, label: g })),
    ];
  }, [pelisData.genres]);

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    return feed.filter((item) => {
      const hay = norm(item.search);
      const tags = norm(item.tags.join(' '));
      const matchQ = !q || hay.includes(q);
      let matchPill = true;
      if (activeFilter === 'articulos') matchPill = item.kind === 'articulo';
      else if (activeFilter === 'peliculas') matchPill = item.kind === 'peli';
      else if (activeFilter === 'series') matchPill = item.kind === 'serie';
      else if (activeFilter === 'estrenos') matchPill = (item.kind === 'peli' || item.kind === 'serie') && Number(item.meta[0]) >= new Date().getFullYear() - 1;
      else if (activeFilter.startsWith('genero:')) matchPill = tags.includes(norm(activeFilter.slice(7)));
      return matchQ && matchPill;
    });
  }, [feed, query, activeFilter]);

  return (
    <div className="app">
      <Helmet>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDescription} />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={pageDescription} />
        <meta property="og:image" content={pageImage} />
        <meta property="og:url" content={pageUrl} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="UltimoLive" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={pageDescription} />
        <meta name="twitter:image" content={pageImage} />
        <link rel="canonical" href={pageUrl} />
      </Helmet>

      <div className="reading-progress" style={{ width: `${readingProgress}%` }} aria-hidden="true"></div>

      <main className="main-content">
        {selectedArticle ? (
          <div className="article-viewer">
            <nav className="breadcrumbs" aria-label="Ruta de navegación">
              <button className="crumb-link" onClick={handleCloseArticle}>Inicio</button>
              <span className="crumb-sep">/</span>
              <span className="crumb-current">{categoryName(selectedArticle.category)}</span>
            </nav>
            <button className="back-button" onClick={handleCloseArticle}>
              &larr; Volver al inicio
            </button>
            <div className="article-header">
              <h1>{selectedArticle.title}</h1>
              <div className="article-meta">
                <span className="author">Por {selectedArticle.author}</span>
                <time className="date">{formatDate(selectedArticle.date)}</time>
                {readTime > 0 && <span className="read-time">{readTime} min de lectura</span>}
              </div>
            </div>
            <div className="html-content" dangerouslySetInnerHTML={{ __html: articleContent }} />
            <AdSlot slot="5101762757" className="article-ad" />
            <ShareButtons slug={selectedArticle.slug} title={selectedArticle.title} />
            {related.length > 0 && (
              <section className="related-section">
                <h2 className="section-title">Sigue leyendo</h2>
                <NewsGrid articles={related} onRead={handleReadArticle} />
              </section>
            )}
          </div>
        ) : (
          <>
            <section className="hero">
              <div className="container">
                <p className="hero__eyebrow">UltimoLive · Actualidad y entretenimiento</p>
                <h1>Noticias, películas y series, <em>sin enredos.</em></h1>
                <p className="hero__lead">
                  Artículos de actualidad, guías prácticas y estrenos de cine y televisión en un solo lugar.
                  Busca, filtra y elige qué leer o ver hoy.
                </p>
              </div>
            </section>

            <section className="section container home-articles" id="home-articles">
              <div className="filters">
                <div className="filters__top">
                  <label className="search" aria-label="Buscar artículos, películas y series">
                    <svg className="search__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
                    </svg>
                    <input
                      id="article-search"
                      className="search__input"
                      type="search"
                      placeholder="Buscar artículos, películas y series..."
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      autoComplete="off"
                      spellCheck="false"
                    />
                  </label>
                  <p className="filters__count"><span>{filtered.length}</span> publicaciones</p>
                </div>
                <div className="filters__tags" aria-label="Filtrar por sección o género">
                  {pills.map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      className={`filter-pill ${activeFilter === pill.key ? 'is-active' : ''}`}
                      aria-pressed={activeFilter === pill.key}
                      onClick={() => setActiveFilter(pill.key)}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {isLoading ? (
                <p className="no-results">Cargando publicaciones…</p>
              ) : (
                <ul className="post-grid" id="posts-grid">
                  {filtered.map((item, idx) => (
                    <FeedCard key={item.kind + item.slug} item={item} featured={idx === 0 && !query && activeFilter === 'all'} />
                  ))}
                </ul>
              )}
              {!isLoading && filtered.length === 0 && (
                <p className="no-results" id="no-results">No se encontraron publicaciones para esa búsqueda.</p>
              )}
              <p style={{ marginTop: '2.2rem', textAlign: 'center' }}>
                <a className="button" href="/pelis/">Explorar el catálogo completo de películas y series →</a>
              </p>
            </section>
          </>
        )}
      </main>

      {showTopBtn && (
        <button
          className="back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Volver arriba"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      )}
    </div>
  );
}

export default App;
// trigger cloudflare rebuild