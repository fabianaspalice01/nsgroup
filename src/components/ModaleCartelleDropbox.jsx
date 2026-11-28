import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { db } from '../firebase';
import * as dbx from '../utils/dropbox';
import Icona from './Icona';
import './PaginaArchivioDropbox.css';

// Cartelle Dropbox che un operatore o consulente può vedere: un amministratore le spunta sfogliando il Dropbox.
// Si salvano in dropbox_permessi/<email> { cartelle: [{ id, path, scrittura }] }: la funzione dropboxUtente
// lascia all'utente solo queste cartelle (con le sottocartelle). L'id tiene valido il permesso se la cartella
// viene rinominata o spostata.

const ordina = (voci) => [...voci].sort((a, b) => a.name.localeCompare(b.name, 'it', { numeric: true, sensitivity: 'base' }));

export default function ModaleCartelleDropbox({ utente, onClose }) {
  const email = (utente.email || '').toLowerCase();
  const [scelte, setScelte] = useState(null); // [{ id, path, scrittura }]
  const [path, setPath] = useState('');
  const [cartelle, setCartelle] = useState(null);
  const [errore, setErrore] = useState('');
  const [salvando, setSalvando] = useState(false);

  // permessi attuali dell'utente
  useEffect(() => {
    getDoc(doc(db, 'dropbox_permessi', email))
      .then((snap) => setScelte(snap.exists() && Array.isArray(snap.data().cartelle) ? snap.data().cartelle : []))
      .catch((err) => { toast.error(err.message); setScelte([]); });
  }, [email]);

  // sottocartelle della cartella aperta
  useEffect(() => {
    let annullato = false;
    dbx.elenca(path)
      .then((v) => { if (!annullato) setCartelle(ordina(v.filter((x) => x['.tag'] === 'folder'))); })
      .catch((err) => { if (!annullato) setErrore(err.scollegato ? 'Dropbox non è collegato: collegalo dalla pagina Archivio Dropbox.' : err.message); });
    return () => { annullato = true; };
  }, [path]);

  const vai = (nuovo) => { setCartelle(null); setErrore(''); setPath(nuovo); };
  const parti = path.split('/').filter(Boolean);

  const scelta = (c) => scelte?.find((x) => x.id === c.id);
  // una cartella dentro una già scelta è già visibile all'utente
  const giaInclusa = (c) => scelte?.some((x) => x.id !== c.id && c.path_lower.startsWith(x.path.toLowerCase() + '/'));
  const spunta = (c) => setScelte((l) => (l.some((x) => x.id === c.id)
    ? l.filter((x) => x.id !== c.id)
    : [...l, { id: c.id, path: c.path_display, scrittura: false }]));
  const cambiaScrittura = (id) => setScelte((l) => l.map((x) => (x.id === id ? { ...x, scrittura: !x.scrittura } : x)));
  const togli = (id) => setScelte((l) => l.filter((x) => x.id !== id));

  const salva = async () => {
    setSalvando(true);
    try {
      await setDoc(doc(db, 'dropbox_permessi', email), { email, nome: utente.nome || '', cartelle: scelte }, { merge: true });
      toast.success(`Cartelle Dropbox di ${utente.nome} aggiornate`);
      onClose();
    } catch (err) {
      toast.error(`Salvataggio non riuscito: ${err.message}`);
      setSalvando(false);
    }
  };

  return (
    <div className="dbx-overlay" onClick={onClose}>
      <div className="dbx-finestra dbx-condividi" onClick={(e) => e.stopPropagation()}>
        <h3><Icona nome="archivio" testo />Cartelle Dropbox</h3>
        <p className="ns-muted" style={{ margin: 0, fontSize: 13 }}>{utente.nome} — {utente.email}</p>

        <div>
          <div className="ns-label" style={{ marginBottom: 6 }}>Cartelle che vede ({scelte?.length || 0})</div>
          {!scelte ? <div className="dbx-vuoto">Caricamento…</div>
            : scelte.length === 0 ? <div className="dbx-condividi__vuoto">Nessuna: spunta le cartelle qui sotto.</div>
            : (
              <div className="dbx-condividi__lista dbx-condividi__lista--scelte">
                {scelte.map((c) => (
                  <div key={c.id} className="dbx-condividi__riga dbx-condividi__riga--attiva">
                    <span className="dbx-condividi__chi" title={c.path}>
                      <Icona nome="cartella" testo />
                      <span><strong>{c.path.split('/').pop()}</strong><small>{c.path}</small></span>
                    </span>
                    <label className="dbx-condividi__modifica" title="Può caricare, rinominare, spostare ed eliminare dentro questa cartella">
                      <input type="checkbox" checked={!!c.scrittura} onChange={() => cambiaScrittura(c.id)} />
                      Può modificare
                    </label>
                    <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => togli(c.id)} title="Togli questa cartella" aria-label={`Togli ${c.path}`}>✕</button>
                  </div>
                ))}
              </div>
            )}
        </div>

        <div>
          <div className="ns-label" style={{ marginBottom: 6 }}>Scegli dal Dropbox</div>
          <nav className="dbx-briciole" aria-label="Percorso">
            <button type="button" onClick={() => vai('')}>Dropbox</button>
            {parti.map((nome, i) => (
              <span key={i}>
                <span aria-hidden="true">›</span>
                <button type="button" onClick={() => vai('/' + parti.slice(0, i + 1).join('/'))}>{nome}</button>
              </span>
            ))}
          </nav>
          <div className="dbx-condividi__lista">
            {errore ? <div className="dbx-vuoto dbx-errore">{errore}</div>
              : !cartelle || !scelte ? <div className="dbx-vuoto">Caricamento…</div>
              : cartelle.length === 0 ? <div className="dbx-vuoto">Nessuna sottocartella</div>
              : cartelle.map((c) => {
                const inclusa = giaInclusa(c);
                return (
                  <div key={c.id} className={`dbx-condividi__riga${scelta(c) ? ' dbx-condividi__riga--attiva' : ''}`}>
                    <label className="dbx-condividi__chi" title={inclusa ? 'Già visibile: è dentro una cartella scelta' : c.path_display}>
                      <input type="checkbox" checked={!!scelta(c) || inclusa} disabled={inclusa} onChange={() => spunta(c)} />
                      <Icona nome="cartella" testo /><span><strong>{c.name}</strong></span>
                    </label>
                    <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={() => vai(c.path_display)} title="Apri le sottocartelle">Apri ›</button>
                  </div>
                );
              })}
          </div>
        </div>

        <p className="ns-muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
          L'utente vede ogni cartella spuntata con tutte le sue sottocartelle. Con «Può modificare» può anche caricare, rinominare,
          spostare ed eliminare al suo interno; la cartella spuntata in sé la modifica solo un amministratore.
        </p>

        <div className="dbx-finestra__azioni">
          <button type="button" className="ns-btn ns-btn--ghost ns-btn--sm" onClick={onClose}>Annulla</button>
          <button type="button" className="ns-btn ns-btn--primary ns-btn--sm" onClick={salva} disabled={!scelte || salvando}>{salvando ? 'Salvataggio…' : 'Salva'}</button>
        </div>
      </div>
    </div>
  );
}

ModaleCartelleDropbox.propTypes = {
  utente: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
};
