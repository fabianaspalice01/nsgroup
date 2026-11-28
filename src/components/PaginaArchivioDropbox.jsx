import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import Icona from './Icona';
import ConfirmModal from './ConfirmModal';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import * as dbx from '../utils/dropbox';
import * as dbxUtente from '../utils/dropboxUtente';
import './PaginaArchivioDropbox.css';

// Archivio Dropbox: sfoglia, cerca, apre, carica, rinomina, sposta ed elimina file e cartelle.
// - Amministratori: tutto il Dropbox, direttamente dal browser (utils/dropbox.js), e scelgono con chi
//   condividere ogni cartella dalla pagina Utenti (ModaleCartelleDropbox, dropbox_permessi/<email>).
// - Operatori e consulenti: solo le cartelle condivise con loro, tramite la funzione dropboxUtente
//   (utils/dropboxUtente.js); modificano solo dove hanno il permesso di modifica.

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

/* ───────── cosa può fare l'utente ───────── */

// accesso di chi non è amministratore: le cartelle condivise con lui (radici). null = amministratore.
function creaAccesso(radici) {
  if (!radici) return null;
  const elenco = radici.map((r) => ({ ...r, lower: r.path.toLowerCase() }));
  const contiene = (lower) => elenco.filter((r) => lower === r.lower || lower.startsWith(r.lower + '/'));
  return {
    radici: elenco,
    // la cartella condivisa più vicina che contiene il percorso
    radiceDi: (lower) => contiene(lower).sort((a, b) => b.lower.length - a.lower.length)[0] || null,
    puoScrivere: (lower) => contiene(lower).some((r) => r.scrittura),
    eRadice: (lower) => elenco.some((r) => r.lower === lower),
    comeVoci: () => elenco.map((r) => ({ '.tag': 'folder', id: r.id, name: r.nome, path_display: r.path, path_lower: r.lower })),
  };
}
const puoScrivere = (accesso, path) => !accesso || accesso.puoScrivere(path.toLowerCase());
// la cartella condivisa in sé la modifica solo un amministratore
const puoModificare = (accesso, voce) => !accesso || (accesso.puoScrivere(voce.path_lower) && !accesso.eRadice(voce.path_lower));
// per chi non è amministratore la cima è l'elenco delle sue cartelle condivise
const elencaIn = (api, accesso, path) => (accesso && !path ? Promise.resolve(accesso.comeVoci()) : api.elenca(path));
const nomeCima = (accesso) => (accesso ? 'Le mie cartelle' : 'Dropbox');

// percorso a briciole; per chi non è amministratore parte dalla cartella condivisa
function briciolePer(cartella, accesso) {
  const parti = cartella.split('/').filter(Boolean);
  const tutte = parti.map((nome, i) => ({ nome, path: '/' + parti.slice(0, i + 1).join('/') }));
  const radice = accesso && cartella ? accesso.radiceDi(cartella.toLowerCase()) : null;
  if (!radice) return tutte;
  return [{ nome: radice.nome, path: radice.path }, ...tutte.slice(radice.lower.split('/').filter(Boolean).length)];
}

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

/* ───────── visualizzatore ───────── */

function Visualizzatore({ api, voce, onChiudi, onScarica }) {
  const [contenuto, setContenuto] = useState(null);
  const [errore, setErrore] = useState('');

  useEffect(() => {
    let annullato = false;
    let url = null;
    api.leggi(voce)
      .then((c) => { url = c.url; if (annullato) { if (url) URL.revokeObjectURL(url); } else setContenuto(c); })
      .catch((err) => { if (!annullato) setErrore(err.message); });
    const esc = (e) => { if (e.key === 'Escape') onChiudi(); };
    window.addEventListener('keydown', esc);
    return () => { annullato = true; if (url) URL.revokeObjectURL(url); window.removeEventListener('keydown', esc); };
  }, [api, voce, onChiudi]);

  return (
    <div className="dbx-overlay" onClick={onChiudi}>
      <div className="dbx-viewer" onClick={(e) => e.stopPropagation()}>
        <div className="dbx-viewer__head">
          <strong title={voce.path_display}>{voce.name}</strong>
          <span className="dbx-viewer__azioni">
            {contenuto?.url && contenuto.tipo === 'pdf' && (
              <a className="ns-btn ns-btn--ghost ns-btn--sm" href={contenuto.url} target="_blank" rel="noreferrer"><Icona nome="portale" testo />Nuova scheda</a>
            )}
            <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => onScarica(voce)}><Icona nome="scarica" testo />Scarica</button>
            <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onChiudi} aria-label="Chiudi">✕</button>
          </span>
        </div>
        <div className="dbx-viewer__corpo">
          {errore ? <div className="dbx-vuoto dbx-errore">{errore}</div>
            : !contenuto ? <div className="dbx-vuoto">Apertura in corso…</div>
            : contenuto.tipo === 'pdf' ? <iframe title={voce.name} src={contenuto.url} />
            : contenuto.tipo === 'image' ? <img src={contenuto.url} alt={voce.name} />
            : contenuto.tipo === 'video' ? <video src={contenuto.url} controls autoPlay />
            : contenuto.tipo === 'audio' ? <audio src={contenuto.url} controls autoPlay />
            : contenuto.tipo === 'foglio' ? <iframe title={voce.name} sandbox="" srcDoc={contenuto.testo} />
            : <pre>{contenuto.testo}</pre>}
        </div>
      </div>
    </div>
  );
}

Visualizzatore.propTypes = { api: PropTypes.object.isRequired, voce: PropTypes.object.isRequired, onChiudi: PropTypes.func.isRequired, onScarica: PropTypes.func.isRequired };

/* ───────── scelta della cartella di destinazione ───────── */

// una cartella non può finire dentro se stessa o in una sua sottocartella
const dentroA = (cartellaLower, voce) => isCartella(voce)
  && (cartellaLower === voce.path_lower || cartellaLower.startsWith(voce.path_lower + '/'));

function SceltaCartella({ api, accesso, voci, partenza, onConferma, onAnnulla }) {
  const [path, setPath] = useState(partenza);
  const [cartelle, setCartelle] = useState(null);
  const [errore, setErrore] = useState('');
  const [nuova, setNuova] = useState(null); // nome della cartella da creare, null = campo chiuso
  const [versione, setVersione] = useState(0);

  useEffect(() => {
    let annullato = false;
    elencaIn(api, accesso, path)
      // in cima, chi non è amministratore vede solo le cartelle dove può scrivere
      .then((v) => { if (!annullato) setCartelle(ordina(v.filter((c) => isCartella(c) && (path || puoScrivere(accesso, c.path_lower))))); })
      .catch((err) => { if (!annullato) setErrore(err.message); });
    return () => { annullato = true; };
  }, [api, accesso, path, versione]);

  // cambio cartella: l'elenco si svuota subito, poi arriva quello nuovo
  const vai = (nuovo) => { setCartelle(null); setErrore(''); setPath(nuovo); };

  const parti = briciolePer(path, accesso);
  const qui = path.toLowerCase();
  const scrivibile = puoScrivere(accesso, qui) && !(accesso && !path);
  const vietata = !scrivibile || voci.some((v) => dentroA(qui, v));
  const giaQui = voci.every((v) => genitore(v.path_lower) === qui);

  const creaQui = async (e) => {
    e.preventDefault();
    if (!nomeValido(nuova?.trim())) { toast.error('Nome non valido'); return; }
    try {
      await api.creaCartella(unisci(path, nuova.trim()));
      setNuova(null);
      setCartelle(null);
      setVersione((x) => x + 1);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="dbx-overlay" onClick={onAnnulla}>
      <div className="dbx-finestra dbx-scelta" onClick={(e) => e.stopPropagation()}>
        <h3>Sposta {voci.length === 1 ? `«${voci[0].name}»` : `${voci.length} elementi`}</h3>
        <nav className="dbx-briciole" aria-label="Destinazione">
          <button type="button" onClick={() => vai('')}>{nomeCima(accesso)}</button>
          {parti.map((b) => (
            <span key={b.path}>
              <span aria-hidden="true">›</span>
              <button type="button" onClick={() => vai(b.path)}>{b.nome}</button>
            </span>
          ))}
        </nav>
        <div className="dbx-scelta__lista">
          {errore ? <div className="dbx-vuoto dbx-errore">{errore}</div>
            : !cartelle ? <div className="dbx-vuoto">Caricamento…</div>
            : cartelle.length === 0 ? <div className="dbx-vuoto">Nessuna sottocartella</div>
            : cartelle.map((c) => {
              const bloccata = voci.some((v) => dentroA(c.path_lower, v));
              return (
                <button key={c.id} type="button" disabled={bloccata} onClick={() => vai(c.path_display)}
                  title={bloccata ? 'Non puoi spostare una cartella dentro se stessa' : c.path_display}>
                  <Icona nome="cartella" testo /><span>{c.name}</span><span aria-hidden="true">›</span>
                </button>
              );
            })}
        </div>
        {nuova === null ? (
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm dbx-scelta__nuova" onClick={() => setNuova('')} disabled={!scrivibile}><Icona nome="piu" testo />Nuova cartella qui</button>
        ) : (
          <form className="dbx-copia" onSubmit={creaQui}>
            <input className="ns-input" autoFocus value={nuova} onChange={(e) => setNuova(e.target.value)} placeholder="Nome della nuova cartella" />
            <button type="submit" className="ns-btn ns-btn--secondary ns-btn--sm" disabled={!nuova.trim()}>Crea</button>
            <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setNuova(null)}>Annulla</button>
          </form>
        )}
        <div className="dbx-finestra__azioni">
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onAnnulla}>Annulla</button>
          <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" disabled={vietata || giaQui} onClick={() => onConferma(path)}
            title={!scrivibile ? 'Non puoi modificare questa cartella' : vietata ? 'Non puoi spostare una cartella dentro se stessa' : giaQui ? 'Sono già in questa cartella' : ''}>
            Sposta in «{parti.at(-1)?.nome || nomeCima(accesso)}»
          </button>
        </div>
      </div>
    </div>
  );
}

SceltaCartella.propTypes = { api: PropTypes.object.isRequired, accesso: PropTypes.object, voci: PropTypes.array.isRequired, partenza: PropTypes.string, onConferma: PropTypes.func.isRequired, onAnnulla: PropTypes.func.isRequired };

/* ───────── esplora file ───────── */

function Esplora({ api, accesso, account, onScollega, permessi }) {
  const [cartella, setCartella] = useState('');
  const [voci, setVoci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState('');
  const [testoRicerca, setTestoRicerca] = useState('');
  const [risultati, setRisultati] = useState(null); // null = nessuna ricerca attiva
  const [cercando, setCercando] = useState(false);
  const [finestra, setFinestra] = useState(null); // { tipo: 'cartella' | 'rinomina', voce }
  const [selezione, setSelezione] = useState([]); // voci spuntate (per path_lower)
  const [daSpostare, setDaSpostare] = useState(null); // voci da spostare
  const [daEliminare, setDaEliminare] = useState(null); // voci da eliminare
  const [operazione, setOperazione] = useState(''); // avanzamento delle operazioni su più elementi
  const [inLettura, setInLettura] = useState(null);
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
      const elenco = ordina(await elencaIn(api, accesso, path));
      if (cartellaAttuale.current === path) setVoci(elenco);
    } catch (err) {
      if (cartellaAttuale.current === path) setErrore(err.message);
    } finally {
      if (cartellaAttuale.current === path) setCaricamento(false);
    }
  }, [api, accesso]);

  useEffect(() => { aggiorna(); }, [cartella, aggiorna]);

  const apriCartella = (path) => { setRisultati(null); setTestoRicerca(''); setSelezione([]); setCartella(path); };

  const briciole = useMemo(() => briciolePer(cartella, accesso), [cartella, accesso]);
  const quiScrivibile = puoScrivere(accesso, cartella) && !(accesso && !cartella);
  // amministratore: quante persone vedono ogni cartella condivisa
  const condivisaCon = (v) => (permessi ? Object.values(permessi).filter((x) => (x.cartelle || []).some((c) => c.id === v.id)).length : 0);

  const cerca = async (e) => {
    e.preventDefault();
    const q = testoRicerca.trim();
    if (!q) { setRisultati(null); return; }
    setCercando(true);
    try {
      setRisultati(ordina(await api.cerca(q, cartella)));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCercando(false);
    }
  };

  // clic su un file: in lettura nel CRM se il formato lo permette, altrimenti si scarica
  const leggiFile = (voce) => (dbx.modoLettura(voce) ? setInLettura(voce) : scarica(voce));
  const chiudiLettura = useCallback(() => setInLettura(null), []);

  // il link temporaneo di Dropbox scarica il file: nessuna scheda nuova
  const scarica = async (voce) => {
    try {
      const link = await api.linkTemporaneo(voce.path_lower);
      const a = document.createElement('a');
      a.href = link;
      a.rel = 'noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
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
    if (!nomeValido(valore)) { toast.error('Nome non valido: evita i caratteri \\ / : * ? " < > |'); return; }
    setFinestra(null);
    if (tipo === 'cartella') await esegui(() => api.creaCartella(unisci(cartella, valore)), 'Cartella creata');
    if (tipo === 'rinomina' && valore !== voce.name) {
      await esegui(() => api.sposta(voce.path_lower, unisci(genitore(voce.path_display), valore)), 'Rinominato');
    }
  };

  // esegue un'operazione su più elementi uno alla volta, con avanzamento e riepilogo degli errori
  const suTutti = async (voci, etichetta, fn, fatto) => {
    const errori = [];
    for (let i = 0; i < voci.length; i++) {
      setOperazione(`${etichetta} ${i + 1} di ${voci.length}…`);
      try { await fn(voci[i]); } catch (err) { errori.push(`«${voci[i].name}»: ${err.message}`); }
    }
    setOperazione('');
    setSelezione([]);
    setRisultati(null);
    const ok = voci.length - errori.length;
    if (ok) toast.success(`${ok} element${ok === 1 ? 'o' : 'i'} ${fatto}`);
    if (errori.length) toast.error(`Non riuscit${errori.length === 1 ? 'o' : 'i'}: ${errori.join(' · ')}`, { duration: 8000 });
    await aggiorna();
  };

  const spostaIn = (dest) => {
    const voci = daSpostare;
    setDaSpostare(null);
    suTutti(voci, 'Spostamento', (v) => api.sposta(v.path_lower, unisci(dest, v.name)), `spostat${voci.length === 1 ? 'o' : 'i'} in «${dest.split('/').pop() || 'Dropbox'}»`);
  };

  const eliminaTutti = () => {
    const voci = daEliminare;
    setDaEliminare(null);
    suTutti(voci, 'Eliminazione', (v) => api.elimina(v.path_lower), `eliminat${voci.length === 1 ? 'o' : 'i'}`);
  };

  const selezionato = (v) => selezione.some((x) => x.path_lower === v.path_lower);
  const spunta = (v) => setSelezione((sel) => (sel.some((x) => x.path_lower === v.path_lower)
    ? sel.filter((x) => x.path_lower !== v.path_lower) : [...sel, v]));

  // file: [{ file, relativo }] — relativo è il percorso dentro la cartella scelta (caricamento di cartelle)
  const caricaFile = async (lista) => {
    if (!lista.length) return;
    if (!quiScrivibile) { toast.error('Non puoi caricare file in questa cartella'); return; }
    const destinazione = cartella;
    const nuovi = lista.map(({ file, relativo }) => ({ id: crypto.randomUUID(), nome: relativo || file.name, fatti: 0, totale: file.size, file }));
    setCaricamenti((c) => [...c, ...nuovi.map((v) => ({ id: v.id, nome: v.nome, fatti: 0, totale: v.totale }))]);
    let ok = 0;
    for (const voce of nuovi) {
      try {
        await api.carica(unisci(destinazione, voce.nome), voce.file, (fatti) =>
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
  const modificabili = elenco.filter((v) => puoModificare(accesso, v));

  return (
    <div
      className={`dbx${trascina ? ' dbx--trascina' : ''}`}
      onDragOver={(e) => { if (quiScrivibile && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setTrascina(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setTrascina(false); }}
      onDrop={rilascia}
    >
      <div className="dbx-head">
        <h2 className="ns-page-title">Archivio Dropbox</h2>
        {!accesso && (
          <div className="dbx-account">
            <span className="ns-muted"><Icona nome="utente" testo />{account?.nome || account?.email || 'Dropbox'}</span>
            <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onScollega}>Scollega</button>
          </div>
        )}
      </div>

      <div className="dbx-toolbar">
        <form className="dbx-cerca" onSubmit={cerca}>
          <input className="ns-input" value={testoRicerca} onChange={(e) => { setTestoRicerca(e.target.value); if (!e.target.value) setRisultati(null); }}
            placeholder={cartella ? 'Cerca in questa cartella' : accesso ? 'Cerca nelle tue cartelle' : 'Cerca in tutto Dropbox'} />
          <button type="submit" className="ns-btn ns-btn--secondary ns-btn--sm" disabled={cercando}><Icona nome="cerca" testo />{cercando ? 'Ricerca…' : 'Cerca'}</button>
        </form>
        <div className="dbx-azioni">
          <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" disabled={!quiScrivibile} onClick={() => setFinestra({ tipo: 'cartella' })}><Icona nome="piu" testo />Nuova cartella</button>
          <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" disabled={!quiScrivibile} onClick={() => inputCartella.current?.click()}><Icona nome="cartella" testo />Carica cartella</button>
          <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" disabled={!quiScrivibile} onClick={() => inputFile.current?.click()}><Icona nome="carica" testo />Carica file</button>
          <input ref={inputFile} type="file" multiple hidden onChange={daInput} />
          <input ref={inputCartella} type="file" hidden webkitdirectory="" directory="" onChange={daInput} />
        </div>
      </div>

      <nav className="dbx-briciole" aria-label="Percorso">
        <button type="button" onClick={() => apriCartella('')}>{nomeCima(accesso)}</button>
        {briciole.map((b) => (
          <span key={b.path}>
            <span aria-hidden="true">›</span>
            <button type="button" onClick={() => apriCartella(b.path)}>{b.nome}</button>
          </span>
        ))}
        {accesso && cartella && !quiScrivibile && <span className="ns-badge ns-badge--neutral" style={{ marginLeft: 8 }}>Sola lettura</span>}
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
        {modificabili.length > 0 && !(caricamento && !risultati) && (
          <div className={`dbx-selezione${selezione.length ? ' dbx-selezione--attiva' : ''}`}>
            <label>
              <input type="checkbox" checked={selezione.length === modificabili.length}
                ref={(el) => { if (el) el.indeterminate = selezione.length > 0 && selezione.length < modificabili.length; }}
                onChange={() => setSelezione(selezione.length === modificabili.length ? [] : modificabili)} />
              {selezione.length ? `${selezione.length} selezionat${selezione.length === 1 ? 'o' : 'i'}` : 'Seleziona tutti'}
            </label>
            {operazione ? <span className="ns-muted">{operazione}</span> : selezione.length > 0 && (
              <span className="dbx-selezione__azioni">
                <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => setDaSpostare(selezione)}><Icona nome="portale" testo />Sposta</button>
                <button type="button" className="ns-btn ns-btn--secondary ns-btn--sm" onClick={() => setDaEliminare(selezione)}><Icona nome="cestino" testo />Elimina</button>
                <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setSelezione([])}>Annulla</button>
              </span>
            )}
          </div>
        )}
        {risultati && <div className="dbx-info">{risultati.length} risultat{risultati.length === 1 ? 'o' : 'i'} per «{testoRicerca}» · <button type="button" onClick={() => { setRisultati(null); setTestoRicerca(''); }}>Torna alla cartella</button></div>}
        {caricamento && !risultati ? (
          <div className="dbx-vuoto">Caricamento…</div>
        ) : errore && !risultati ? (
          <div className="dbx-vuoto dbx-errore">{errore}</div>
        ) : elenco.length === 0 ? (
          <div className="dbx-vuoto">{risultati ? 'Nessun risultato.'
            : accesso && !cartella ? 'Nessuna cartella è condivisa con te: chiedi a un amministratore.'
            : quiScrivibile ? 'Cartella vuota. Trascina qui file o cartelle per caricarli.' : 'Cartella vuota.'}</div>
        ) : elenco.map((v) => (
          <div key={v.id || v.path_lower} className={`dbx-riga${selezionato(v) ? ' dbx-riga--scelta' : ''}`}>
            {puoModificare(accesso, v)
              ? <input type="checkbox" className="dbx-riga__spunta" checked={selezionato(v)} onChange={() => spunta(v)} aria-label={`Seleziona ${v.name}`} />
              : <span className="dbx-riga__spunta" aria-hidden="true" />}
            <button type="button" className="dbx-riga__nome" onClick={() => (isCartella(v) ? apriCartella(v.path_display) : leggiFile(v))} title={v.path_display}>
              <Icona nome={isCartella(v) ? 'cartella' : 'documento'} testo />
              <span>{v.name}</span>
              {risultati && <small className="ns-muted">{genitore(v.path_display) || '/'}</small>}
              {isCartella(v) && condivisaCon(v) > 0 && <small className="dbx-condivisa" title="Condivisa con altri utenti: si gestisce dalla pagina Utenti"><Icona nome="utenti" testo />{condivisaCon(v)}</small>}
              {accesso && accesso.eRadice(v.path_lower) && !accesso.puoScrivere(v.path_lower) && <small className="ns-muted">sola lettura</small>}
            </button>
            <span className="dbx-riga__meta">{isCartella(v) ? 'Cartella' : `${dimensione(v.size)} · ${dataOra(v.server_modified)}`}</span>
            <span className="dbx-riga__azioni">
              {!isCartella(v) && <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => scarica(v)} title="Scarica"><Icona nome="scarica" /></button>}
              {puoModificare(accesso, v) && <>
                <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setFinestra({ tipo: 'rinomina', voce: v })} title="Rinomina"><Icona nome="modifica" /></button>
                <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setDaSpostare([v])} title="Sposta"><Icona nome="portale" /></button>
                <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => setDaEliminare([v])} title="Elimina"><Icona nome="cestino" /></button>
              </>}
            </span>
          </div>
        ))}
      </div>

      {finestra && (
        <FinestraTesto
          key={finestra.tipo + (finestra.voce?.id || '')}
          titolo={finestra.tipo === 'rinomina' ? 'Rinomina' : 'Nuova cartella'}
          etichetta="Nome"
          iniziale={finestra.tipo === 'rinomina' ? finestra.voce.name : ''}
          conferma={finestra.tipo === 'rinomina' ? 'Rinomina' : 'Crea'}
          onConferma={confermaFinestra}
          onAnnulla={() => setFinestra(null)}
        />
      )}

      {inLettura && <Visualizzatore api={api} voce={inLettura} onChiudi={chiudiLettura} onScarica={scarica} />}

      {daSpostare && (
        <SceltaCartella api={api} accesso={accesso} voci={daSpostare} partenza={cartella} onConferma={spostaIn} onAnnulla={() => setDaSpostare(null)} />
      )}

      {daEliminare && (
        <ConfirmModal
          danger
          confirmLabel="Elimina"
          message={daEliminare.length === 1
            ? `Eliminare ${isCartella(daEliminare[0]) ? 'la cartella' : 'il file'} «${daEliminare[0].name}»${isCartella(daEliminare[0]) ? ' con tutto il suo contenuto' : ''}? Resta recuperabile dal cestino di Dropbox per 30 giorni.`
            : `Eliminare ${daEliminare.length} elementi${daEliminare.some(isCartella) ? ', comprese le cartelle con tutto il loro contenuto' : ''}? Restano recuperabili dal cestino di Dropbox per 30 giorni.`}
          onCancel={() => setDaEliminare(null)}
          onConfirm={eliminaTutti}
        />
      )}

      {trascina && <div className="dbx-rilascia">Rilascia per caricare in «{briciole.at(-1)?.nome || nomeCima(accesso)}»</div>}
    </div>
  );
}

Esplora.propTypes = { api: PropTypes.object.isRequired, accesso: PropTypes.object, account: PropTypes.object, onScollega: PropTypes.func, permessi: PropTypes.object };

/* ───────── pagina ───────── */

// amministratore: collegamento, tutto il Dropbox e condivisioni
function PaginaAdmin({ utente }) {
  const [collegamento, setCollegamento] = useState(null);
  const [chiediScollega, setChiediScollega] = useState(false);
  const [permessi, setPermessi] = useState({});

  const leggi = useCallback(() => {
    dbx.leggiCollegamento()
      .then(setCollegamento)
      .catch((err) => { toast.error(`Impossibile leggere il collegamento Dropbox: ${err.message}`); setCollegamento({}); });
  }, []);

  useEffect(leggi, [leggi]);
  useEffect(() => onSnapshot(
    collection(db, 'dropbox_permessi'),
    (snap) => setPermessi(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]))),
    () => setPermessi({}),
  ), []);

  const onScollega = useCallback(() => setChiediScollega(true), []);

  if (!collegamento) return <p className="ns-muted">Caricamento…</p>;

  return (
    <>
      {collegamento.refreshToken ? (
        <Esplora api={dbx} accesso={null} account={collegamento.account} onScollega={onScollega} permessi={permessi} />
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
          message="Scollegare Dropbox dal CRM? I file restano su Dropbox; per riaprirli dal CRM bisognerà ricollegare l'account. Anche gli utenti con cartelle condivise perderanno l'accesso finché non lo ricolleghi."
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

PaginaAdmin.propTypes = { utente: PropTypes.string };

// operatori e consulenti: solo le cartelle condivise con loro
function PaginaUtente() {
  const [radici, setRadici] = useState(null);
  const [errore, setErrore] = useState('');

  useEffect(() => {
    dbxUtente.radici().then(setRadici).catch((err) => setErrore(err.message));
  }, []);

  const accesso = useMemo(() => creaAccesso(radici), [radici]);

  if (errore) return <><h2 className="ns-page-title" style={{ marginBottom: 16 }}>Archivio Dropbox</h2><div className="ns-card dbx-vuoto dbx-errore">{errore}</div></>;
  if (!accesso) return <p className="ns-muted">Caricamento…</p>;
  return <Esplora api={dbxUtente} accesso={accesso} />;
}

export default function PaginaArchivioDropbox({ utente, ruolo = 'admin' }) {
  return ruolo === 'admin' ? <PaginaAdmin utente={utente} /> : <PaginaUtente />;
}

PaginaArchivioDropbox.propTypes = { utente: PropTypes.string, ruolo: PropTypes.string };
