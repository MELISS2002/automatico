import React, { useState, useEffect } from 'react';
import DOMPurify from 'dompurify';
import ShareButtons from '../components/ShareButtons';
import './NewsGridsalud.css';

// Limpia el HTML de los posts: quita head/style/script/footer y el bloque hero
// para que el articulo use el design system del sitio (claro/oscuro) en lugar
// del CSS propio del post, que fuerza colores claros.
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

const SITE_TITLE = 'UltimoLive - Noticias deportivas, resultados y transmisiones en vivo';

const NewsGrid = () => {
  const [articles, setArticles] = useState([]);
  const [selectedArticle, setSelectedArticle] = useState(null);
  const [articleContent, setArticleContent] = useState('');

  useEffect(() => {
    const loadArticles = async () => {
      try {
        // Asegurar que la ruta del manifiesto es correcta
        const response = await fetch('/posts/salud.json');
        if (!response.ok) throw new Error('HTTP error ' + response.status);
        const data = await response.json();
        setArticles(data);
      } catch (error) {
        console.error('Error cargando artículos:', error);
      }
    };
    
    loadArticles();
  }, []);

  const loadHTMLContent = async (path) => {
    try {
      const response = await fetch(path);
      if (!response.ok) throw new Error('HTTP error ' + response.status);
      const raw = await response.text();
      // El HTML del post ya trae su propio bloque de compartir; en la app se usa
      // el componente ShareButtons, asi que se quita aqui para no duplicarlo.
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
    setSelectedArticle(article);
    document.title = article.title;
  };

  const handleCloseArticle = () => {
    setSelectedArticle(null);
    setArticleContent('');
    document.title = SITE_TITLE;
  };

  const formatDate = (dateString) => {
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    return new Date(dateString).toLocaleDateString('es-ES', options);
  };

  return (
    <div className="news-container">
      {!selectedArticle ? (
        <div className="news-grid">
          {articles.map((article) => (
            <article key={article.slug} className="news-card">
              <div className="card-image">
                <img
                  src={article.thumbnail}
                  alt={article.title}
                  className="article-thumbnail"
                  loading="lazy"
                />
              </div>
              <div className="card-content">
                <div className="meta-info">
                  <span className="author">{article.author}</span>
                  <time className="date">{formatDate(article.date)}</time>
                </div>
                <h2 className="card-title">{article.title}</h2>
                <p className="excerpt">{article.excerpt}</p>
                <button
                  className="read-more"
                  onClick={() => handleReadArticle(article)}
                >
                  Leer artículo completo
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="article-viewer">
          <button className="back-button" onClick={handleCloseArticle}>
            &larr; Volver al listado
          </button>
          <div className="article-header">
            <h1>{selectedArticle.title}</h1>
            <div className="article-meta">
              <span className="author">Por {selectedArticle.author}</span>
              <time className="date">{formatDate(selectedArticle.date)}</time>
            </div>
          </div>
          <div 
            className="html-content"
            dangerouslySetInnerHTML={{ __html: articleContent }}
          />
          <ShareButtons
            slug={selectedArticle.slug}
            title={selectedArticle.title}
          />
        </div>
      )}
    </div>
  );
};

export default NewsGrid;