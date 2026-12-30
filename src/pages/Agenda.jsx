import React from 'react';

export default function Agenda() {
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '16px' }}>
      <h1 style={{ fontSize: '1.8rem', margin: '8px 0 12px', color: '#1f2a37' }}>Agenda deportiva</h1>
      <p style={{ margin: '0 0 14px', color: '#4b5563' }}>Horarios y canales de los partidos de hoy.</p>
      <div style={{ width: '100%', minHeight: '75vh', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
        <iframe
          src="/agenda.html?embed=1"
          title="Agenda deportiva y canales de TV"
          style={{ width: '100%', minHeight: '75vh', border: 0, display: 'block' }}
          loading="lazy"
        />
      </div>
    </main>
  );
}
