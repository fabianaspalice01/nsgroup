import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ref, uploadBytes, deleteObject } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import toast from 'react-hot-toast';
import { storage, functions } from '../../firebase';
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

// Versione del CRM caricata dagli amministratori, separata per ogni società: storage.rules e functions/crmProgramma.js
const percorsoCrm = (azienda) => `crm_programma/${azienda}/crm-contabilita.html`;
const fmtData = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '');

// Il CRM salva su Firebase solo se usa l'archivio che l'app gli passa (window.parent.NS_CRM):
// un file senza quel collegamento salverebbe i dati solo nel browser, quindi non si accetta.
const usaArchivioApp = (testo) => testo.includes('NS_CRM');

export default function ContabilitaGruppo({ utente, puoAggiornare = false }) {
  // Nessuna azienda aperta all'ingresso: prima si sceglie quale contabilità vedere
  const [scelta, setScelta] = useState(null);
  // versione del CRM: { stato: 'caricamento' | 'pronto', html, aggiornato, caricatoDa }
  const [crm, setCrm] = useState({ stato: 'caricamento' });
  // la versione vale solo per la società per cui è stata letta (al cambio di società si attende la nuova)
  const crmPronto = crm.stato === 'pronto' && crm.azienda === scelta?.id;
  const [giro, setGiro] = useState(0);
  const [lavoro, setLavoro] = useState(false);
  const inputRef = useRef(null);

  const aziendaId = scelta?.id;

  // ogni società ha la sua versione: si ricarica quando si cambia società
  useEffect(() => {
    if (!aziendaId) return undefined;
    let annullato = false;
    setCrm({ stato: 'caricamento' });
    httpsCallable(functions, 'scaricaCrmContabilita', { timeout: 120000 })({ azienda: aziendaId })
      .then(({ data }) => { if (!annullato) setCrm({ stato: 'pronto', azienda: aziendaId, ...data }); })
      .catch((err) => {
        // senza la versione caricata si apre comunque quella del sito
        console.error('CRM contabilità:', err);
        if (!annullato) setCrm({ stato: 'pronto', azienda: aziendaId, html: null });
      });
    return () => { annullato = true; };
  }, [aziendaId, giro]);

  const caricaVersione = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.html?$/i.test(file.name)) {
      toast.error('Scegli il file HTML del CRM contabilità');
      return;
    }
    const testo = await file.text();
    if (!usaArchivioApp(testo)) {
      toast.error('Questo file non è collegato all\'app (manca NS_CRM): i dati non verrebbero salvati su Firebase. Caricamento annullato.', { duration: 8000 });
      return;
    }
    if (!window.confirm(`Sostituire il CRM contabilità di ${scelta.nome} con questo file? Le altre società non cambiano e i dati già salvati restano invariati.`)) return;
    setLavoro(true);
    try {
      const blob = new Blob([testo], { type: 'text/html' });
      const meta = { contentType: 'text/html', customMetadata: { caricatoDa: utente || '' } };
      await uploadBytes(ref(storage, percorsoCrm(aziendaId)), blob, meta);
      // copia d'archivio di ogni versione caricata, per poter tornare indietro
      const stampo = new Date().toISOString().replace(/[:.]/g, '-');
      await uploadBytes(ref(storage, `crm_programma/${aziendaId}/versioni/${stampo}.html`), blob, meta).catch(() => {});
      toast.success(`CRM contabilità di ${scelta.nome} aggiornato`);
      setGiro((g) => g + 1);
    } catch (err) {
      console.error('Caricamento CRM:', err);
      toast.error('Caricamento non riuscito');
    } finally {
      setLavoro(false);
    }
  };

  const ripristina = async () => {
    if (!window.confirm(`Riportare il CRM di ${scelta.nome} alla versione pubblicata con il sito? I dati già salvati restano invariati.`)) return;
    setLavoro(true);
    try {
      await deleteObject(ref(storage, percorsoCrm(aziendaId)));
      toast.success('Ripristinata la versione del sito');
      setGiro((g) => g + 1);
    } catch (err) {
      console.error('Ripristino CRM:', err);
      toast.error('Ripristino non riuscito');
    } finally {
      setLavoro(false);
    }
  };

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

      {puoAggiornare && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12, padding: '8px 12px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff', fontSize: 13, color: 'var(--ink-muted)' }}>
          <span>
            {!crmPronto && 'Controllo la versione del CRM…'}
            {crmPronto && (crm.html
              ? `Versione caricata dal sito${crm.caricatoDa ? ` da ${crm.caricatoDa}` : ''}${crm.aggiornato ? ` il ${fmtData(crm.aggiornato)}` : ''}`
              : 'Versione del CRM pubblicata con il sito')}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <input ref={inputRef} type="file" accept=".html,.htm,text/html" hidden onChange={caricaVersione} />
            {crmPronto && crm.html && (
              <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={ripristina} disabled={lavoro}>
                Torna alla versione del sito
              </button>
            )}
            <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => inputRef.current?.click()} disabled={lavoro || !crmPronto}>
              {lavoro ? 'Attendi…' : `Carica nuova versione per ${scelta.nome}`}
            </button>
          </span>
        </div>
      )}

      {scelta.pronta && !crmPronto ? (
        <div style={{ height: ALTEZZA, minHeight: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--line)', borderRadius: 12, background: '#fff', color: 'var(--ink-muted)', fontSize: 15 }}>
          Caricamento della contabilità…
        </div>
      ) : scelta.pronta ? (
        <CrmContabilita
          key={scelta.id}
          azienda={scelta.id}
          nomeAzienda={scelta.nome}
          utente={utente}
          html={crm.html || null}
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
  puoAggiornare: PropTypes.bool,
};
