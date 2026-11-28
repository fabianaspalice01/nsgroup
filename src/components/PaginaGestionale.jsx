import { useEffect, useRef, useState } from 'react';
import { ref, uploadBytes } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import toast from 'react-hot-toast';
import { storage, functions } from '../firebase';
import PropTypes from 'prop-types';
import Icona from './Icona';

// Il gestionale NS è una pagina HTML autonoma (con i dati dei clienti al suo interno).
// Sta su Firebase Storage in gestionale/, leggibile solo dagli amministratori (storage.rules),
// e viene mostrata in un riquadro: non è mai tra i file pubblici del sito.
// Si legge tramite la funzione scaricaGestionale (niente download diretto da Storage, quindi niente CORS).
const PERCORSO = 'gestionale/NS_GESTIONALE.html';

// puoCaricare: solo gli amministratori sostituiscono il file (storage.rules); gli altri lo aprono soltanto
export default function PaginaGestionale({ puoCaricare = false }) {
  const [url, setUrl] = useState(null);
  const [stato, setStato] = useState('caricamento'); // caricamento | pronto | assente | errore
  const [caricando, setCaricando] = useState(false);
  const [versione, setVersione] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    let annullato = false;
    let urlCreato = null;
    setStato('caricamento');
    httpsCallable(functions, 'scaricaGestionale', { timeout: 120000 })()
      .then(({ data }) => {
        if (annullato) return;
        urlCreato = URL.createObjectURL(new Blob([data.html], { type: 'text/html' }));
        setUrl(urlCreato);
        setStato('pronto');
      })
      .catch(err => {
        if (annullato) return;
        console.error('Gestionale:', err);
        setStato(err?.code === 'functions/not-found' ? 'assente' : 'errore');
      });
    return () => {
      annullato = true;
      if (urlCreato) URL.revokeObjectURL(urlCreato);
    };
  }, [versione]);

  const caricaFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.html?$/i.test(file.name)) {
      toast.error('Scegli il file HTML del gestionale');
      return;
    }
    setCaricando(true);
    try {
      await uploadBytes(ref(storage, PERCORSO), file, { contentType: 'text/html' });
      toast.success('Gestionale aggiornato');
      setVersione(v => v + 1);
    } catch (err) {
      console.error('Caricamento gestionale:', err);
      toast.error('Caricamento non riuscito');
    } finally {
      setCaricando(false);
    }
  };

  const pulsanteCarica = (
    <>
      <input ref={inputRef} type="file" accept=".html,.htm,text/html" hidden onChange={caricaFile} />
      <button
        type="button"
        className={`ns-btn ns-btn--sm ${stato === 'pronto' ? 'ns-btn--secondary' : 'ns-btn--primary'}`}
        onClick={() => inputRef.current?.click()}
        disabled={caricando}
      >
        {caricando ? 'Caricamento…' : stato === 'pronto' ? 'Carica nuova versione' : 'Carica il file del gestionale'}
      </button>
    </>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 24 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2 className="ns-page-title">Gestionale</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          {stato === 'pronto' && (
            <a className="ns-btn ns-btn--ghost ns-btn--sm" href={url} target="_blank" rel="noreferrer">
              <Icona nome="portale" testo />Apri a schermo intero
            </a>
          )}
          {puoCaricare && stato !== 'caricamento' && pulsanteCarica}
        </div>
      </div>

      {stato === 'caricamento' && <p style={{ color: 'var(--ink-muted)' }}>Caricamento del gestionale…</p>}
      {stato === 'assente' && (
        <div className="ns-card" style={{ padding: 24, color: 'var(--ink-muted)' }}>
          {puoCaricare
            ? 'Il gestionale non è ancora stato caricato. Usa «Carica il file del gestionale» e scegli NS_GESTIONALE.html.'
            : 'Il gestionale non è ancora stato caricato: chiedi a un amministratore.'}
        </div>
      )}
      {stato === 'errore' && (
        <div className="ns-card" style={{ padding: 24, color: 'var(--ink-muted)' }}>
          Impossibile aprire il gestionale. Riprova più tardi.
        </div>
      )}
      {stato === 'pronto' && (
        <iframe
          title="Gestionale NS"
          src={url}
          className="ns-card"
          style={{ width: '100%', height: 'calc(100vh - 170px)', minHeight: 520, padding: 0 }}
        />
      )}
    </div>
  );
}

PaginaGestionale.propTypes = { puoCaricare: PropTypes.bool };
