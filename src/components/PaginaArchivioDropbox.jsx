import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import Icona from './Icona';
import ConfirmModal from './ConfirmModal';
import * as dbx from '../utils/dropbox';
import './PaginaArchivioDropbox.css';

// Archivio Dropbox (solo amministratori): sfoglia, cerca, apre, carica, rinomina, sposta ed elimina
// file e cartelle direttamente nel Dropbox collegato. Vedi utils/dropbox.js per il collegamento.

const dimensione = (b) => {
  if (b == null) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
};
const dataOra = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '');
const isCartella = (v) => v['.tag'] === 'folder';
const genitore = (path) => path.slice(0, path.lastIndexOf('/'));
const unisci = (cartella, nome) => `${cartella}/${nome}`;
const nomeValido = (n) => n && !/[\\/:*?"<>|]/.test(n) && n !== '.' && n !== '..';

const ordina = (voci) => [...voci].sort((a, b) =>
  (isCartella(b) - isCartella(a)) || a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' }));

/* ───────── configurazione e collegamento ───────── */

function Configurazione({ collegamento, utente, onCollegato }) {
  const [appKey, setAppKey] = useState(collegamento.appKey || '');
  const [occupato, setOccupato] = useState(false);
  const redirect = dbx.redirectUri();

  const avvia = async () => {
    const chiave = appKey.trim();
    if (!chiave) { toast.error('Incolla la App key'); return; }
    setOccupato(true);
    try {
      await dbx.salvaAppKey(chiave);
      const account = await dbx.collega(chiave, utente);
      toast.success(`Collegato a ${account.name?.display_name || 'Dropbox'}`);
      onCollegato();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setOccupato(false);
    }
  };

  const copia = (testo) => navigator.clipboard?.writeText(testo).then(() => toast.success('Copiato'));

  return (
    <div className="ns-card dbx-setup">
      <h3>Collega il tuo Dropbox</h3>
      <p className="ns-muted">Si fa una volta sola: il collegamento vale per tutti gli amministratori. I file restano su Dropbox.</p>
      <ol>
        <li>
          Apri <a href="https://www.dropbox.com/developers/apps/create" target="_blank" rel="noreferrer">dropbox.com/developers/apps/create</a>{' '}
          con il tuo account Dropbox e scegli <b>Scoped access</b> → <b>Full Dropbox</b>. Dai un nome all'app (es. «NSGroup CRM») e premi <b>Create app</b>.
        </li>
        <li>
          Nella scheda <b>Permissions</b> spunta <code>files.metadata.read</code>, <code>files.metadata.write</code>,{' '}
          <code>files.content.read</code>, <code>files.content.write</code> e premi <b>Submit</b> in basso.
        </li>
        <li>
          Nella scheda <b>Settings</b>, alla voce <b>OAuth 2 → Redirect URIs</b>, aggiungi questo indirizzo e premi <b>Add</b>:
          <div className="dbx-copia">
            <code>{redirect}</code>
            <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => copia(redirect)}>Copia</button>
          </div>
        </li>
        <li>
          Sempre in <b>Settings</b>, copia la <b>App key</b> e incollala qui sotto:
          <div className="dbx-copia">
            <input className="ns-input" value={appKey} onChange={(e) => setAppKey(e.target.value)} placeholder="App key" />
            <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" onClick={avvia} disabled={occupato}>
              {occupato ? 'Collegamento…' : 'Collega Dropbox'}
            </button>
          </div>
          <span className="ns-muted dbx-nota">Si apre una finestra di Dropbox: premi «Consenti». Se non si apre, consenti i popup per questo sito.</span>
        </li>
      </ol>
    </div>
  );
}

Configurazione.propTypes = { collegamento: PropTypes.object.isRequired, utente: PropTypes.string, onCollegato: PropTypes.func.isRequired };

/* ───────── finestra per un nome o un percorso ───────── */

function FinestraTesto({ titolo, etichetta, iniziale, conferma, onConferma, onAnnulla }) {
  const [valore, setValore] = useState(iniziale);
  const invia = (e) => { e.preventDefault(); onConferma(valore.trim()); };
  return (
    <div className="dbx-overlay" onClick={onAnnulla}>
      <form className="dbx-finestra" onClick={(e) => e.stopPropagation()} onSubmit={invia}>
        <h3>{titolo}</h3>
        <label className="ns-label">{etichetta}
          <input className="ns-input" autoFocus value={valore} onChange={(e) => setValore(e.target.value)} />
        </label>
        <div className="dbx-finestra__azioni">
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onAnnulla}>Annulla</button>
          <button type="submit" className="ns-btn ns-btn--primary ns-btn--sm" disabled={!valore.trim()}>{conferma}</button>
        </div>
      </form>
    </div>
  );
}

FinestraTesto.propTypes = {
  titolo: PropTypes.string.isRequired, etichetta: PropTypes.string.isRequired, iniziale: PropTypes.string,
  conferma: PropTypes.string.isRequired, onConferma: PropTypes.func.isRequired, onAnnulla: PropTypes.func.isRequired,
};

/* ───────── esplora file ───────── */

function Esplora({ account, onScollega }) {
  const [cartella, setCartella] = useState('');
  const [voci, setVoci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState('');
  const [testoRicerca, setTestoRicerca] = useState('');
  const [risultati, setRisultati] = useState(null); // null = nessuna ricerca attiva
  const [cercando, setCercando] = useState(false);
  const [finestra, setFinestra] = useState(null); // { tipo: 'cartella' | 'rinomina' | 'sposta', voce }
  const [daEliminare, setDaEliminare] = useState(null);
  const [caricamenti, setCaricamenti] = useState([]); // [{ id, nome, fatti, totale, errore }]
  const [trascina, setTrascina] = useState(false);
  const inputFile = useRef(null);
  const inputCartella = useRef(null);

  // cartella aperta adesso: un caricamento finito dopo un cambio di cartella non deve sovrascrivere l'elenco
  const cartellaAttuale = useRef(cartella);
  cartellaAttuale.current = cartella;

  const aggiorna = useCallback(async () => {
    const path = cartellaAttuale.current;
    setCaricamento(true);
    setErrore('');
    try {
      const elenco = ordina(await dbx.elenca(path));
      if (cartellaAttuale.current === path) setVoci(elenco);
    } catch (err) {
      if (cartellaAttuale.current === path) setErrore(err.message);
    } finally {
      if (cartellaAttuale.current === path) setCaricamento(false);
    }
  }, []);

  useEffect(() => { aggiorna(); }, [cartella, aggiorna]);

  const apriCartella = (path) => { setRisultati(null); setTestoRicerca(''); setCartella(path); };

  const briciole = useMemo(() => {
    const parti = cartella.split('/').filter(Boolean);
    return parti.map((nome, i) => ({ nome, path: '/' + parti.slice(0, i + 1).join('/') }));
  }, [cartella]);

  const cerca = async (e) => {
    e.preventDefault();
    const q = testoRicerca.trim();
    if (!q) { setRisultati(null); return; }
    setCercando(true);
    try {
      setRisultati(ordina(await dbx.cerca(q, cartella)));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCercando(false);
    }
  };

  const apri = async (voce) => {
    // la finestra si apre subito (click dell'utente) per non essere bloccata, poi riceve il link
    const w = window.open('', '_blank');
    try {
      const link = await dbx.linkTemporaneo(voce.path_lower);
      if (w) w.location.href = link; else window.location.href = link;
    } catch (err) {
      w?.close();
      toast.error(err.message);
    }
  };

  const esegui = async (azione, messaggio) => {
    try {
      await azione();
      if (messaggio) toast.success(messaggio);
      setRisultati(null);
      await aggiorna();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confermaFinestra = async (valore) => {
    const { tipo, voce } = finestra;
    if (tipo !== 'sposta' && !nomeValido(valore)) { toast.error('Nome non valido: evita i caratteri \\ / : * ? " < > |'); return; }
    setFinestra(null);
    if (tipo === 'cartella') await esegui(() => dbx.creaCartella(unisci(cartella, valore)), 'Cartella creata');
    if (tipo === 'rinomina' && valore !== voce.name) {
      await esegui(() => dbx.sposta(voce.path_lower, unisci(genitore(voce.path_display), valore)), 'Rinominato');
    }
    if (tipo === 'sposta') {
      const dest = ('/' + valore.replace(/^\/+|\/+$/g, '')).replace(/^\/$/, '');
      await esegui(() => dbx.sposta(voce.path_lower, unisci(dest, voce.name)), `Spostato in ${dest || 'Dropbox'}`);
    }
  };

  // file: [{ file, relativo }] — relativo è il percorso dentro la cartella scelta (caricamento di cartelle)
  const caricaFile = async (lista) => {
    if (!lista.length) return;
    const destinazione = cartella;
    const nuovi = lista.map(({ file, relativo }) => ({ id: crypto.randomUUID(), nome: relativo || file.name, fatti: 0, totale: file.size, file }));
    setCaricamenti((c) => [...c, ...nuovi.map((v) => ({ id: v.id, nome: v.nome, fatti: 0, totale: v.totale }))]);
    let ok = 0;
    for (const voce of nuovi) {
      try {
        await dbx.carica(unisci(destinazione, voce.nome), voce.file, (fatti) =>
          setCaricamenti((c) => c.map((x) => (x.id === voce.id ? { ...x, fatti } : x))));
        ok += 1;
        setCaricamenti((c) => c.filter((x) => x.id !== voce.id));
      } catch (err) {
        setCaricamenti((c) => c.map((x) => (x.id === voce.id ? { ...x, errore: err.message } : x)));
      }
    }
    if (ok) toast.success(`${ok} file caricat${ok === 1 ? 'o' : 'i'}`);
    if (destinazione === cartellaAttuale.current) aggiorna();
  };

  const daInput = (e) => {
    const lista = [...(e.target.files || [])].map((file) => ({ file, relativo: file.webkitRelativePath || '' }));
    e.target.value = '';
    caricaFile(lista);
  };

  // trascinamento di file e cartelle dal computer
  const leggiVoce = async (entry, base = '') => {
    if (entry.isFile) {
      const file = await new Promise((ok, ko) => entry.file(ok, ko));
      return [{ file, relativo: base + file.name }];
    }
    const lettore = entry.createReader();
    const figli = [];
    for (;;) {
      const blocco = await new Promise((ok, ko) => lettore.readEntries(ok, ko));
      if (!blocco.length) break;
      figli.push(...blocco);
    }
    return (await Promise.all(figli.map((f) => leggiVoce(f, `${base}${entry.name}/`)))).flat();
  };

  const rilascia = async (e) => {
    e.preventDefault();
    setTrascina(false);
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const lista = entries.length
      ? (await Promise.all(entries.map((en) => leggiVoce(en)))).flat()
      : [...e.dataTransfer.files].map((file) => ({ file, relativo: '' }));
    caricaFile(lista);
  };

  const elenco = risultati ?? voci;

  return (
    <div
      className={`dbx${trascina ? ' dbx--trascina' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setTrascina(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTrascina(false); }}
      onDrop={rilascia}
    >
      <div className="dbx-head">
        <h2 className="ns-page-title">Archivio Dropbox</h2>
        <div className="dbx-account">
          <span className="ns-muted"><Icona nome="utente" testo />{account?.nome || account?.email || 'Dropbox'}</span>
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onScollega}>Scollega</button>
        </div>
      </div>

      <div className="dbx-toolbar">
        <form className="dbx-cerca" onSubmit={cerca}>
          <input className="ns-input" value={testoRicerca} onChange={(e) => { setTestoRicerca(e.target.value); if (!e.target.value) setRisultati(null); }}
            placeholder={cartella ? 'Cerca in questa cartella' : 'Cerca in tutto Dropbox'} />
          <button type="submit" className="ns-btn ns-btn--secondary ns-btn--sm" disabled={cercando}><Icona nome="cerca" testo />{cercando ? 'Ricerca…' : 'Cerca'}</button>
        </form>
        <div className="dbx-azioni">
          <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => setFinestra({ tipo: 'cartella' })}><Icona nome="piu" testo />Nuova cartella</button>
          <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => inputCartella.current?.click()}><Icona nome="cartella" testo />Carica cartella</button>
          <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" onClick={() => inputFile.current?.click()}><Icona nome="carica" testo />Carica file</button>
          <input ref={inputFile} type="file" multiple hidden onChange={daInput} />
          <input ref={inputCartella} type="file" hidden webkitdirectory="" directory="" onChange={daInput} />
        </div>
      </div>

      <nav className="dbx-briciole" aria-label="Percorso">
        <button type="button" onClick={() => apriCartella('')}>Dropbox</button>
        {briciole.map((b) => (
          <span key={b.path}>
            <span aria-hidden="true">›</span>
            <button type="button" onClick={() => apriCartella(b.path)}>{b.nome}</button>
          </span>
        ))}
        <button type="button" className="dbx-ricarica" onClick={() => aggiorna()} title="Aggiorna"><Icona nome="ripristina" /></button>
      </nav>

      {caricamenti.length > 0 && (
        <ul className="ns-card dbx-caricamenti">
          {caricamenti.map((c) => (
            <li key={c.id}>
              <span className="dbx-caricamenti__nome">{c.nome}</span>
              {c.errore
                ? <span className="dbx-errore">{c.errore} <button type="button" onClick={() => setCaricamenti((l) => l.filter((x) => x.id !== c.id))}>✕</button></span>
                : <progress max={c.totale || 1} value={c.fatti} />}
            </li>
          ))}
        </ul>
      )}

      <div className="ns-card dbx-lista">
        {risultati && <div className="dbx-info">{risultati.length} risultat{risultati.length === 1 ? 'o' : 'i'} per «{testoRicerca}» · <button type="button" onClick={() => { setRisultati(null); setTestoRicerca(''); }}>Torna alla cartella</button></div>}
        {caricamento && !risultati ? (
          <div className="dbx-vuoto">Caricamento…</div>
        ) : errore && !risultati ? (
          <div className="dbx-vuoto dbx-errore">{errore}</div>
        ) : elenco.length === 0 ? (
          <div className="dbx-vuoto">{risultati ? 'Nessun risultato.' : 'Cartella vuota. Trascina qui file o cartelle per caricarli.'}</div>
        ) : elenco.map((v) => (
          <div key={v.id || v.path_lower} className="dbx-riga">
            <button type="button" className="dbx-riga__nome" onClick={() => (isCartella(v) ? apriCartella(v.path_display) : apri(v))} title={v.path_display}>
              <Icona nome={isCartella(v) ? 'cartella' : 'documento'} testo />
              <span>{v.name}</span>
              {risultati && <small className="ns-muted">{genitore(v.path_display) || '/'}</small>}
            </button>
            <span className="dbx-riga__meta">{isCartella(v) ? 'Cartella' : `${dimensione(v.size)} · ${dataOra(v.server_modified)}`}</span>
            <span className="dbx-riga__azioni">
              {!isCartella(v) && <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => apri(v)} title="Apri / scarica"><Icona nome="scarica" /></button>}
              <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setFinestra({ tipo: 'rinomina', voce: v })} title="Rinomina"><Icona nome="modifica" /></button>
              <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setFinestra({ tipo: 'sposta', voce: v })} title="Sposta"><Icona nome="portale" /></button>
              <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setDaEliminare(v)} title="Elimina"><Icona nome="cestino" /></button>
            </span>
          </div>
        ))}
      </div>

      {finestra && (
        <FinestraTesto
          key={finestra.tipo + (finestra.voce?.id || '')}
          titolo={{ cartella: 'Nuova cartella', rinomina: 'Rinomina', sposta: `Sposta «${finestra.voce?.name}»` }[finestra.tipo]}
          etichetta={finestra.tipo === 'sposta' ? 'Cartella di destinazione (es. /CLIENTI/2026)' : 'Nome'}
          iniziale={finestra.tipo === 'rinomina' ? finestra.voce.name : finestra.tipo === 'sposta' ? (genitore(finestra.voce.path_display) || '/') : ''}
          conferma={finestra.tipo === 'sposta' ? 'Sposta' : finestra.tipo === 'rinomina' ? 'Rinomina' : 'Crea'}
          onConferma={confermaFinestra}
          onAnnulla={() => setFinestra(null)}
        />
      )}

      {daEliminare && (
        <ConfirmModal
          danger
          confirmLabel="Elimina"
          message={`Eliminare ${isCartella(daEliminare) ? 'la cartella' : 'il file'} «${daEliminare.name}»${isCartella(daEliminare) ? ' con tutto il suo contenuto' : ''}? Resta recuperabile dal cestino di Dropbox per 30 giorni.`}
          onCancel={() => setDaEliminare(null)}
          onConfirm={() => { const v = daEliminare; setDaEliminare(null); esegui(() => dbx.elimina(v.path_lower), 'Eliminato'); }}
        />
      )}

      {trascina && <div className="dbx-rilascia">Rilascia per caricare in «{briciole.at(-1)?.nome || 'Dropbox'}»</div>}
    </div>
  );
}

Esplora.propTypes = { account: PropTypes.object, onScollega: PropTypes.func.isRequired };

/* ───────── pagina ───────── */

export default function PaginaArchivioDropbox({ utente }) {
  const [collegamento, setCollegamento] = useState(null);
  const [chiediScollega, setChiediScollega] = useState(false);

  const leggi = useCallback(() => {
    dbx.leggiCollegamento()
      .then(setCollegamento)
      .catch((err) => { toast.error(`Impossibile leggere il collegamento Dropbox: ${err.message}`); setCollegamento({}); });
  }, []);

  useEffect(leggi, [leggi]);

  const onScollega = useCallback(() => setChiediScollega(true), []);

  if (!collegamento) return <p className="ns-muted">Caricamento…</p>;

  return (
    <>
      {collegamento.refreshToken ? (
        <Esplora account={collegamento.account} onScollega={onScollega} />
      ) : (
        <>
          <h2 className="ns-page-title" style={{ marginBottom: 16 }}>Archivio Dropbox</h2>
          <Configurazione collegamento={collegamento} utente={utente} onCollegato={leggi} />
        </>
      )}
      {chiediScollega && (
        <ConfirmModal
          danger
          confirmLabel="Scollega"
          message="Scollegare Dropbox dal CRM? I file restano su Dropbox; per riaprirli dal CRM bisognerà ricollegare l'account."
          onCancel={() => setChiediScollega(false)}
          onConfirm={async () => {
            setChiediScollega(false);
            try { await dbx.scollega(); toast.success('Dropbox scollegato'); } catch (err) { toast.error(err.message); }
            leggi();
          }}
        />
      )}
    </>
  );
}

PaginaArchivioDropbox.propTypes = { utente: PropTypes.string };
