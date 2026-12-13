import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ref, uploadBytes, deleteObject } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, query, limit } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { storage, functions, db } from '../../firebase';
import CrmContabilita from './CrmContabilita';
import { estraiDatiDelFile, nomiArchivi, scriviDati, svuotaArchivio } from './archivioDati';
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

// Il CRM salva su Firebase solo se usa l'archivio che l'app gli passa: direttamente (window.parent.NS_CRM)
// oppure, se è la versione modificata come pagina Claude, tramite window.claude.use('db'), che l'app
// collega a NS_CRM all'apertura (CrmContabilita.jsx). Un file senza nessuno dei due salverebbe solo nel browser.
// Alcune pagine prendono prima window.claude e poi chiamano .use("db") (es. var c=window.claude; c.use("db")).
const usaArchivioApp = (testo) => testo.includes('NS_CRM') || /claude\s*\.\s*use\s*\(/.test(testo)
  || (testo.includes('window.claude') && /\.use\(\s*["']db["']\s*\)/.test(testo));

// Archivi della contabilità (collezioni crm_<società>_<nome>), come in COLS di public/crm-contabilita.html.
// I dati stanno su Firestore, non nel file: una nuova versione li ritrova solo se legge gli stessi archivi.
const ARCHIVI = ['clienti', 'fornitori', 'fatture', 'movimenti', 'visite', 'registri', 'ddt', 'preventivi'];

// archivi che il nuovo file legge (const COLS = [...]); null se il file non li dichiara in quel modo
const archiviDelFile = (testo) => {
  const m = testo.match(/COLS\s*=\s*\[([^\]]*)\]/);
  return m ? [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]) : null;
};

// Copia dei dati della società prima di cambiare versione, nello stesso formato del «Backup» del CRM,
// così si può ricaricare dal CRM stesso con «Ripristina».
// Oltre agli archivi standard si copiano quelli in più letti dalla versione attuale e dalla nuova
// (es. agenti, dipendenti, piani…).
async function copiaDati(azienda, stampo, utente, altri = []) {
  const copia = { versione: 1, esportato: new Date().toISOString() };
  const nomi = [...new Set([...ARCHIVI, ...altri])].filter((n) => /^[\w-]+$/.test(n));
  await Promise.all(nomi.map(async (nome) => {
    const snap = await getDocs(collection(db, `crm_${azienda}_${nome}`));
    copia[nome] = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }));
  const blob = new Blob([JSON.stringify(copia)], { type: 'application/json' });
  await uploadBytes(ref(storage, `crm_programma/${azienda}/backup-dati/${stampo}.json`), blob,
    { contentType: 'application/json', customMetadata: { caricatoDa: utente || '' } });
  return copia;
}

export default function ContabilitaGruppo({ utente, puoAggiornare = false }) {
  // Nessuna azienda aperta all'ingresso: prima si sceglie quale contabilità vedere
  const [scelta, setScelta] = useState(null);
  // versione del CRM: { stato: 'caricamento' | 'pronto', html, aggiornato, caricatoDa }
  const [crm, setCrm] = useState({ stato: 'caricamento' });
  // la versione vale solo per la società per cui è stata letta (al cambio di società si attende la nuova)
  const crmPronto = crm.stato === 'pronto' && crm.azienda === scelta?.id;
  const [giro, setGiro] = useState(0);
  const [lavoro, setLavoro] = useState(false);
  const [avanzamento, setAvanzamento] = useState(''); // operazioni sull'archivio dei dati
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
      toast.error('Questo file salva i dati solo nel browser, non nell\'archivio online: caricamento annullato. Parti dalla versione attuale («Scarica versione attuale»), modificala e ricaricala.', { duration: 10000 });
      return;
    }
    const archivi = archiviDelFile(testo);
    if (archivi) {
      const mancanti = ARCHIVI.filter((a) => !archivi.includes(a));
      // un archivio che il file non legge è un problema solo se contiene già dei dati
      let conDati = [];
      try {
        conDati = (await Promise.all(mancanti.map(async (nome) => {
          const snap = await getDocs(query(collection(db, `crm_${aziendaId}_${nome}`), limit(1)));
          return snap.empty ? null : nome;
        }))).filter(Boolean);
      } catch (err) {
        console.error('Verifica archivi CRM:', err);
        conDati = mancanti;
      }
      // si può caricare comunque: i dati restano su Firebase (e se ne salva una copia prima del cambio),
      // non vengono cancellati; tornano visibili ricaricando una versione che legge quegli archivi
      if (conDati.length) {
        if (!window.confirm(`ATTENZIONE: questo file non legge gli archivi: ${conDati.join(', ')}, che contengono dati già salvati.\n\nCon questa versione quei dati NON compariranno nel CRM. Non vengono cancellati: restano nell'archivio online (e prima del cambio ne salvo una copia) e ricompaiono ricaricando una versione che li legge.\n\nCaricare comunque?`)) {
          return;
        }
      } else if (mancanti.length && !window.confirm(`Questo file non gestisce: ${mancanti.join(', ')} (al momento vuoti). Dopo il cambio quelle sezioni non ci saranno più. Continuare?`)) {
        return;
      }
    } else if (!window.confirm('Non riesco a verificare che questo file legga gli stessi archivi della versione attuale (clienti, fatture, movimenti…). Se li chiama in un altro modo, i dati già salvati non comparirebbero. Caricarlo comunque?')) {
      return;
    }
    if (!window.confirm(`Sostituire il CRM contabilità di ${scelta.nome} con questo file? Le altre società non cambiano. I dati restano su Firebase e prima del cambio ne salvo comunque una copia.`)) return;
    setLavoro(true);
    try {
      const stampo = new Date().toISOString().replace(/[:.]/g, '-');
      // prima la copia dei dati: se non riesce, la versione non si cambia
      try {
        await copiaDati(aziendaId, stampo, utente,
          [...(archivi || []), ...((crm.html && archiviDelFile(crm.html)) || [])]);
      } catch (err) {
        console.error('Copia dati CRM:', err);
        toast.error('Non sono riuscito a salvare una copia dei dati: versione non cambiata.');
        return;
      }
      const blob = new Blob([testo], { type: 'text/html' });
      const meta = { contentType: 'text/html', customMetadata: { caricatoDa: utente || '' } };
      await uploadBytes(ref(storage, percorsoCrm(aziendaId)), blob, meta);
      // copia d'archivio di ogni versione caricata, per poter tornare indietro
      await uploadBytes(ref(storage, `crm_programma/${aziendaId}/versioni/${stampo}.html`), blob, meta).catch(() => {});
      toast.success(`CRM contabilità di ${scelta.nome} aggiornato: i dati sono quelli di prima`);
      setGiro((g) => g + 1);
    } catch (err) {
      console.error('Caricamento CRM:', err);
      toast.error('Caricamento non riuscito');
    } finally {
      setLavoro(false);
    }
  };

  // il file da cui partire per le modifiche: quello in uso per questa società (caricato o del sito)
  const scaricaAttuale = async () => {
    try {
      const testo = crm.html || await (await fetch('/crm-contabilita.html', { cache: 'no-store' })).text();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([testo], { type: 'text/html' }));
      a.download = `crm-contabilita-${aziendaId}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (err) {
      console.error('Download CRM:', err);
      toast.error('Download non riuscito');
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

  // copia dei dati scaricata anche sul computer (oltre a quella su Storage fatta da copiaDati)
  const scaricaCopia = (copia, stampo) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(copia)], { type: 'application/json' }));
    a.download = `copia-contabilita-${aziendaId}-${stampo}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  // svuota l'archivio online della società, dopo averne salvato una copia (Storage + computer)
  const svuota = async () => {
    const conferma = window.prompt(`Stai per CANCELLARE tutti i dati della contabilità di ${scelta.nome} (clienti, fatture, prima nota, allegati…).\n\n`
      + 'Prima ne salvo una copia (online e sul tuo computer), che puoi ricaricare con «Ripristina da backup».\n\nScrivi SVUOTA per confermare:');
    if (conferma?.trim().toUpperCase() !== 'SVUOTA') { if (conferma != null) toast.error('Non confermato: nessun dato cancellato'); return; }
    setLavoro(true);
    try {
      const nomi = await nomiArchivi(aziendaId, crm.html);
      const stampo = new Date().toISOString().replace(/[:.]/g, '-');
      setAvanzamento('Salvo una copia dei dati…');
      let copia;
      try {
        copia = await copiaDati(aziendaId, stampo, utente, nomi);
      } catch (err) {
        console.error('Copia dati CRM:', err);
        toast.error('Non sono riuscito a salvare una copia dei dati: nessun dato cancellato.');
        return;
      }
      scaricaCopia(copia, stampo);
      const tolti = await svuotaArchivio(aziendaId, nomi, setAvanzamento);
      toast.success(`Archivio di ${scelta.nome} svuotato (${tolti} elementi). Copia salvata.`, { duration: 6000 });
      setGiro((g) => g + 1);
    } catch (err) {
      console.error('Svuotamento archivio:', err);
      toast.error(`Svuotamento non riuscito: ${err.message}`);
    } finally {
      setLavoro(false);
      setAvanzamento('');
    }
  };

  // riempie l'archivio con i dati incorporati nel file del CRM (quelli che mostra aperto dal disco)
  const caricaDatiDelFile = async () => {
    setLavoro(true);
    try {
      const html = crm.html || await (await fetch('/crm-contabilita.html', { cache: 'no-store' })).text();
      const nomi = await nomiArchivi(aziendaId, html);
      setAvanzamento('Leggo i dati contenuti nel file…');
      const dati = await estraiDatiDelFile(html, nomi);
      const conteggi = Object.entries(dati).filter(([, l]) => l?.length).map(([c, l]) => `${c}: ${l.length}`);
      const tot = Object.values(dati).reduce((t, l) => t + (l?.length || 0), 0);
      if (!tot) { toast.error('Il file non contiene dati da caricare'); return; }
      if (!window.confirm(`Caricare nell'archivio di ${scelta.nome} i dati contenuti nel file?\n\n${conteggi.join('\n')}\n\n`
        + 'Le schede con lo stesso codice già presenti vengono sostituite. Per partire solo da questi dati, prima usa «Svuota archivio».')) return;
      const scritti = await scriviDati(aziendaId, dati, setAvanzamento);
      toast.success(`Caricati ${scritti} record dal file`);
      setGiro((g) => g + 1);
    } catch (err) {
      console.error('Dati del file:', err);
      toast.error(`Caricamento dei dati non riuscito: ${err.message}`);
    } finally {
      setLavoro(false);
      setAvanzamento('');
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
            <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={scaricaAttuale} disabled={!crmPronto}>
              Scarica versione attuale
            </button>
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

      {puoAggiornare && crmPronto && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12, padding: '8px 12px', border: '1px solid var(--line)', borderRadius: 10, background: '#fff', fontSize: 13, color: 'var(--ink-muted)' }}>
          <span style={{ color: avanzamento ? 'var(--warning)' : undefined, fontWeight: avanzamento ? 600 : undefined }}>
            {avanzamento || 'Dati: partire da zero (Svuota), dai dati del file, o da un backup («Ripristina da backup» dentro la pagina).'}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={caricaDatiDelFile} disabled={lavoro}>
              Carica i dati del file
            </button>
            <button type="button" className="ns-btn ns-btn--sm" onClick={svuota} disabled={lavoro}
              style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: '1px solid #fecaca' }}>
              Svuota archivio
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
