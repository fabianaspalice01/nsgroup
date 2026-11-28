import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { db } from '../firebase';
import { TUTTE_LE_PAGINE, idPagine } from '../utils/pagine';
import Icona from './Icona';

// Pagine che un utente vede nel menu: un amministratore le spunta tra tutte le pagine dell'app.
// Si salvano in accessi_pagine/<email>, che solo gli amministratori possono scrivere (firestore.rules).
export default function ModalePagineUtente({ utente, onClose }) {
  const email = (utente.email || '').toLowerCase();
  const [scelte, setScelte] = useState(null); // id delle pagine spuntate
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    getDoc(doc(db, 'accessi_pagine', email))
      .then((snap) => setScelte(idPagine(utente, snap.exists() ? snap.data().pagine : null)))
      .catch((err) => { toast.error(err.message); setScelte(idPagine(utente, null)); });
  }, [email, utente]);

  const cambia = (id) => setScelte((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const salva = async () => {
    if (!scelte.length) { toast.error('Lascia almeno una pagina visibile'); return; }
    setSalvando(true);
    try {
      // nell'ordine dell'elenco, così il menu resta ordinato
      const pagine = TUTTE_LE_PAGINE.map((p) => p.id).filter((id) => scelte.includes(id));
      await setDoc(doc(db, 'accessi_pagine', email), { email, nome: utente.nome || '', pagine }, { merge: true });
      toast.success(`Pagine di ${utente.nome} aggiornate`);
      onClose();
    } catch (err) {
      console.error(err);
      toast.error('Salvataggio non riuscito');
      setSalvando(false);
    }
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'white', borderRadius: 'var(--radius-xl)', padding: 28, width: '90%', maxWidth: 460, maxHeight: '90vh', overflowY: 'auto', boxShadow: 'var(--shadow-pop)' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 17 }}><Icona nome="elenco" testo />Pagine visibili</h3>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--ink-muted)' }}>{utente.nome} — {utente.email}</p>

        {!scelte ? <p style={{ color: 'var(--ink-muted)' }}>Caricamento…</p> : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, fontSize: 13 }}>
              <span style={{ color: 'var(--ink-muted)' }}>{scelte.length} di {TUTTE_LE_PAGINE.length} pagine</span>
              <span style={{ display: 'flex', gap: 10 }}>
                <button type="button" onClick={() => setScelte(TUTTE_LE_PAGINE.map((p) => p.id))} style={{ padding: 0, border: 0, background: 'none', color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', fontSize: 13 }}>Tutte</button>
                <button type="button" onClick={() => setScelte([])} style={{ padding: 0, border: 0, background: 'none', color: 'var(--primary)', fontWeight: 600, cursor: 'pointer', fontSize: 13 }}>Nessuna</button>
              </span>
            </div>

            <div style={{ border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
              {TUTTE_LE_PAGINE.map((p, i) => {
                const spuntata = scelte.includes(p.id);
                return (
                  <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', cursor: 'pointer', borderTop: i ? '1px solid var(--line)' : 'none', background: spuntata ? 'white' : 'var(--surface-2)' }}>
                    <input type="checkbox" checked={spuntata} onChange={() => cambia(p.id)} style={{ width: 17, height: 17, margin: 0, cursor: 'pointer' }} />
                    <span style={{ color: spuntata ? 'var(--primary)' : 'var(--ink-muted)', display: 'inline-flex' }}><Icona nome={p.icona} /></span>
                    <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: spuntata ? 'var(--ink)' : 'var(--ink-muted)' }}>{p.label}</span>
                    {p.riservata && <span title="Dà accesso ai dati di questa pagina" style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 10, background: 'var(--warning-soft)', color: 'var(--warning)' }}>DATI RISERVATI</span>}
                    {p.href && <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>link esterno</span>}
                  </label>
                );
              })}
            </div>

            <p style={{ margin: '0 0 18px', fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
              Le pagine con «Dati riservati» (Contabilità, Gestionale) danno accesso anche ai loro dati. Nelle altre pagine il ruolo
              resta valido: per esempio un consulente vede solo i suoi preventivi. Le modifiche valgono subito.
            </p>
          </>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={{ padding: '9px 20px', border: '1px solid var(--line)', borderRadius: 8, background: 'white', cursor: 'pointer', fontSize: 14 }}>
            Annulla
          </button>
          <button onClick={salva} disabled={!scelte || salvando} style={{ padding: '9px 20px', border: 'none', borderRadius: 8, background: 'var(--primary)', color: 'white', cursor: salvando ? 'progress' : 'pointer', fontSize: 14, fontWeight: 700 }}>
            {salvando ? 'Salvataggio…' : 'Salva'}
          </button>
        </div>
      </div>
    </div>
  );
}

ModalePagineUtente.propTypes = {
  utente: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
};
