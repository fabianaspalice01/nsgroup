import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import Icona from './Icona';

// Il Google Calendar vero e proprio, incorporato nell'Agenda (calendari collegati in config/googleCalendar).
// L'incorporamento è in sola lettura: per creare o modificare eventi si apre Google Calendar.
// I calendari privati si vedono se nel browser si è entrati in Google con un account che può vederli.

const MODI = [
  { id: 'WEEK', label: 'Settimana' },
  { id: 'MONTH', label: 'Mese' },
  { id: 'AGENDA', label: 'Elenco' },
];

export default function VistaGoogleCalendar({ calendari, isMobile, onCollega }) {
  const [modo, setModo] = useState(isMobile ? 'AGENDA' : 'WEEK');
  const [nascosti, setNascosti] = useState([]); // id dei calendari tolti dalla vista

  const visibili = calendari.filter((c) => !nascosti.includes(c.id));

  const src = useMemo(() => {
    const q = new URLSearchParams({ ctz: 'Europe/Rome', hl: 'it', mode: modo, wkst: '2', showTitle: '0', showPrint: '0', showTz: '0', showCalendars: '0' });
    visibili.forEach((c) => { q.append('src', c.id); q.append('color', c.colore); });
    return `https://calendar.google.com/calendar/embed?${q}`;
  }, [modo, visibili]);

  if (!calendari.length) {
    return (
      <div className="ns-card" style={{ padding: 32, textAlign: 'center', color: 'var(--ink-muted)' }}>
        <p style={{ margin: '0 0 14px' }}>Nessun calendario Google collegato.</p>
        {onCollega && <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" onClick={onCollega}>Collega Google Calendar</button>}
      </div>
    );
  }

  const pulsante = (attivo) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 20, cursor: 'pointer', fontSize: 13, fontWeight: 600,
    border: `1.5px solid ${attivo ? 'var(--primary)' : 'var(--line)'}`, background: attivo ? 'var(--primary)' : '#fff', color: attivo ? '#fff' : 'var(--ink-muted)',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {MODI.map((m) => (
            <button key={m.id} type="button" onClick={() => setModo(m.id)} aria-pressed={modo === m.id} style={pulsante(modo === m.id)}>{m.label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a className="ns-btn ns-btn--secondary ns-btn--sm" href="https://calendar.google.com/calendar/r/eventedit" target="_blank" rel="noreferrer">
            <Icona nome="piu" testo />Nuovo evento su Google
          </a>
          <a className="ns-btn ns-btn--ghost ns-btn--sm" href="https://calendar.google.com/calendar/r" target="_blank" rel="noreferrer">
            <Icona nome="portale" testo />Apri Google Calendar
          </a>
        </div>
      </div>

      {calendari.length > 1 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: isMobile ? 'nowrap' : 'wrap', overflowX: isMobile ? 'auto' : 'visible' }}>
          {calendari.map((c) => {
            const acceso = !nascosti.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={acceso}
                title={acceso ? 'Nascondi questo calendario' : 'Mostra questo calendario'}
                onClick={() => setNascosti((n) => (acceso ? [...n, c.id] : n.filter((x) => x !== c.id)))}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', flexShrink: 0, borderRadius: 20, cursor: 'pointer', fontSize: 13, fontWeight: 600,
                  border: `1.5px solid ${acceso ? c.colore : 'var(--line)'}`, background: acceso ? `${c.colore}1f` : '#fff', color: acceso ? c.colore : 'var(--ink-muted)',
                  textDecoration: acceso ? 'none' : 'line-through',
                }}
              >
                <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: acceso ? c.colore : 'var(--line)' }} />
                {c.nome}
              </button>
            );
          })}
        </div>
      )}

      {visibili.length === 0 ? (
        <div className="ns-card" style={{ padding: 32, textAlign: 'center', color: 'var(--ink-muted)' }}>Tutti i calendari sono nascosti: riattivane almeno uno.</div>
      ) : (
        <iframe
          key={src}
          title="Google Calendar"
          src={src}
          className="ns-card"
          style={{ width: '100%', height: isMobile ? 'calc(100vh - 260px)' : 'calc(100vh - 250px)', minHeight: 520, padding: 0, border: '1px solid var(--line)' }}
        />
      )}

      <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
        Vista in sola lettura: per creare o modificare un evento usa «Nuovo evento su Google» o «Apri Google Calendar».
        Se compare un avviso di autorizzazione, entra in Google in questo browser con l'account del calendario.
      </p>
    </div>
  );
}

VistaGoogleCalendar.propTypes = {
  calendari: PropTypes.array.isRequired,
  isMobile: PropTypes.bool,
  onCollega: PropTypes.func,
};
