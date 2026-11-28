import { useState } from 'react';
import PropTypes from 'prop-types';
import CrmContabilita from './CrmContabilita';
import { Orbita } from '../Login';
import '../Login.css';
import './ContabilitaGruppo.css';

// Aziende del gruppo: ognuna ha la sua contabilità (collezioni crm_<id>_*); senza «pronta» è in preparazione.
// NS Group ha una contabilità a sé: aziende e preventivi dell'app non vi vengono copiati (functions/contabilita.js).
const AZIENDE = [
  { id: 'nsgroup', nome: 'NS Group', descrizione: 'Servizi alle imprese', logo: '/logo-nsgroup.jpeg', pronta: true },
  { id: 'consulting', nome: 'NS Consulting', descrizione: 'Ente formativo accreditato Regione Campania', logo: '/logo-nsconsulting.jpeg', pronta: true },
  { id: 'safety', nome: 'NS Safety Solutions', descrizione: 'Ente paritetico provinciale formativo', logo: '/logo-nssafety.jpeg', pronta: true },
  { id: 'academy', nome: 'NS Academy', descrizione: 'Ente formativo accreditato Regione Campania', logo: '/logo-nsacademy.jpeg', pronta: true },
];

const ALTEZZA = 'calc(100vh - 200px)';

export default function ContabilitaGruppo({ utente }) {
  // Nessuna azienda aperta all'ingresso: prima si sceglie quale contabilità vedere
  const [scelta, setScelta] = useState(null);

  if (!scelta) {
    return (
      <div className="login contab-scelta">
        <section className="login-brand">
          <Orbita />
          <img
            className="login-logo"
            src="/logo-nsgroup-completo-bianco.png"
            alt="NS Group – Servizi alle imprese: NS Consulting, NS Safety Solutions e NS Academy"
            width="1200"
            height="583"
          />
          <p className="login-claim">Consulenza · Formazione · Igiene · Antincendio · Medicina del lavoro</p>
        </section>

        <main className="login-main">
          <div className="contab-scelta__pannello">
            <div className="contab-scelta__testa">
              <span className="contab-scelta__occhiello">Area amministrazione</span>
              <h1>Contabilità</h1>
              <p>Scegli la società del gruppo da gestire. Ogni società ha la sua prima nota, i suoi clienti e i suoi documenti.</p>
            </div>
            <ul className="contab-scelta__elenco">
              {AZIENDE.map((az, i) => (
                <li key={az.id} style={{ '--i': i }}>
                  <button
                    type="button"
                    className="contab-scelta__voce"
                    onClick={() => setScelta(az)}
                    title={az.pronta ? `Apri la contabilità di ${az.nome}` : `${az.nome} — in preparazione`}
                  >
                    <span className="contab-scelta__logo"><img src={az.logo} alt="" /></span>
                    <span className="contab-scelta__testo">
                      <strong>{az.nome}</strong>
                      <small>{az.pronta ? az.descrizione : 'In preparazione'}</small>
                    </span>
                    <span className="contab-scelta__freccia" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="contab-scelta__nota">Puoi passare da una società all'altra anche dopo, dai loghi in alto.</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setScelta(null)}>← Cambia azienda</button>
          <h2 style={{ margin: 0, fontSize: 18, color: 'var(--ink)' }}>Contabilità {scelta.nome}</h2>
        </div>
        <div role="tablist" aria-label="Azienda" style={{ display: 'flex', gap: 8 }}>
          {AZIENDE.map((az) => {
            const attiva = az.id === scelta.id;
            return (
              <button
                key={az.id}
                type="button"
                role="tab"
                aria-selected={attiva}
                title={az.pronta ? az.nome : `${az.nome} — in preparazione`}
                onClick={() => setScelta(az)}
                style={{
                  padding: 4, background: '#fff', cursor: 'pointer', borderRadius: 8, lineHeight: 0,
                  border: attiva ? '2px solid var(--primary)' : '1px solid var(--line)',
                  boxShadow: attiva ? '0 0 0 3px rgba(99,102,241,0.15)' : 'none',
                  opacity: attiva ? 1 : 0.55,
                }}
              >
                <img src={az.logo} alt={az.nome} style={{ display: 'block', height: 34, width: 'auto' }} />
              </button>
            );
          })}
        </div>
      </div>

      {scelta.pronta ? (
        <CrmContabilita
          key={scelta.id}
          azienda={scelta.id}
          nomeAzienda={scelta.nome}
          utente={utente}
          style={{ display: 'block', width: '100%', height: ALTEZZA, minHeight: 560, border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }}
        />
      ) : (
        <div style={{ height: ALTEZZA, minHeight: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--line)', borderRadius: 12, background: '#fff', color: 'var(--ink-muted)', fontSize: 15 }}>
          Contabilità {scelta.nome} in preparazione
        </div>
      )}
    </div>
  );
}

ContabilitaGruppo.propTypes = {
  utente: PropTypes.string,
};
