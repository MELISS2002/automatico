import React from 'react';
import './NewsGrid.css';

const NewsGrid = ({ articles = [], onRead }) => {
  const formatDate = (dateString) => {
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    return new Date(dateString).toLocaleDateString('es-ES', options);
  };

  return (
    <ul className="post-grid">
      {articles.map((article) => (
        <li className="post-card" key={article.slug}>
          <button
            type="button"
            className="post-card__link"
            style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
            onClick={() => onRead && onRead(article)}
          >
            {article.thumbnail && (
              <img className="post-card__cover" src={article.thumbnail} alt="" loading="lazy" />
            )}
            <div className="post-card__body">
              <div className="post-card__meta">
                <time dateTime={article.date}>{formatDate(article.date)}</time>
                <span aria-hidden="true">·</span>
                <span>{article.author}</span>
              </div>
              <h3>{article.title}</h3>
              <p>{article.excerpt}</p>
              <span className="post-card__more">Leer artículo →</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
};

export default NewsGrid;
