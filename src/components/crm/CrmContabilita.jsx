import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { collection, doc, onSnapshot, setDoc, deleteDoc, updateDoc, getDocs, query, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { db, storage } from '../../firebase';

// Il CRM contabilità è una pagina HTML autonoma (public/crm-contabilita.html) caricata in un iframe.
// Qui gli prepariamo l'archivio dell'azienda: le collezioni Firestore crm_<azienda>_* e gli allegati su Storage.
// Il CRM lo legge da window.parent.NS_CRM con la stessa forma dell'interfaccia che si aspetta.

// Firestore rifiuta i campi undefined: il giro in JSON li toglie
const pulisci = (dati) => JSON.parse(JSON.stringify(dati));

// Logo mostrato in cima alla barra laterale del CRM
const LOGHI = { safety: '/logo-nssafety.jpeg', consulting: '/logo-nsconsulting.jpeg', academy: '/logo-nsacademy.jpeg', nsgroup: '/logo-nsgroup.jpeg' };

function creaArchivio(azienda, nomeAzienda, utente) {
  const prefisso = `crm_${azienda}_`;
  const collAllegati = `${prefisso}allegati`;
  const ascolti = [];

  const archivio = {
    utente,
    azienda: nomeAzienda,
    logo: LOGHI[azienda] || null,
    // nessun pulsante «Sincronizza con l'app»: l'allineamento avviene da solo a ogni modifica (functions/contabilita.js)
    sincronizza: null,
    collection: (nome) => ({
      onSnapshot: (ok, errore) => {
        const stop = onSnapshot(collection(db, prefisso + nome), ok, errore);
        ascolti.push(stop);
        return stop;
      },
      doc: (id) => ({
        set: (dati) => setDoc(doc(db, prefisso + nome, id), pulisci(dati)),
        delete: () => deleteDoc(doc(db, prefisso + nome, id)),
      }),
    }),
    allegati: {
      async elenco(chiave) {
        const snap = await getDocs(query(collection(db, collAllegati), where('chiave', '==', chiave)));
        return snap.docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .sort((a, b) => String(b.caricato).localeCompare(String(a.caricato)));
      },
      async salva(rec) {
        const { blob, ...meta } = rec;
        const percorso = `crm_${azienda}/allegati/${rec.id}/${rec.nome}`;
        await uploadBytes(ref(storage, percorso), blob, { contentType: rec.mime });
        const url = await getDownloadURL(ref(storage, percorso));
        await setDoc(doc(db, collAllegati, rec.id), pulisci({ ...meta, percorso, url }));
      },
      async elimina(a) {
        if (a.percorso) await deleteObject(ref(storage, a.percorso)).catch(() => {});
        await deleteDoc(doc(db, collAllegati, a.id));
      },
      sposta: (a, chiave) => updateDoc(doc(db, collAllegati, a.id), { chiave }),
    },
  };

  const chiudi = () => ascolti.splice(0).forEach((stop) => stop());
  return { archivio, chiudi };
}

// Una versione modificata come pagina Claude chiede l'archivio con window.claude.use('db') invece di NS_CRM:
// in testa alla pagina si aggiunge un collegamento che le risponde con l'archivio dell'app (Firestore).
const COLLEGAMENTO = '<script>(function(){try{var a=window.parent!==window&&window.parent.NS_CRM;'
  + 'if(a){window.claude=window.claude||{};window.claude.use=function(n){return Promise.resolve(n==="db"?a:null);};}}catch(e){}})();</script>';

function collega(html) {
  if (html.includes('NS_CRM')) return html;
  const testa = html.match(/<head[^>]*>/i) || html.match(/<!doctype[^>]*>/i);
  if (!testa) return COLLEGAMENTO + html;
  const fine = testa.index + testa[0].length;
  return html.slice(0, fine) + COLLEGAMENTO + html.slice(fine);
}

// html: versione del CRM caricata da un amministratore (crm_programma/ su Storage); senza, quella del sito.
// Con srcdoc la pagina ha la stessa origine dell'app, quindi trova window.parent.NS_CRM e salva su Firestore.
export default function CrmContabilita({ azienda, nomeAzienda, utente, html, className, style }) {
  const cornice = useRef(null);

  // L'iframe riceve la pagina solo dopo che l'archivio è pronto, così il CRM lo trova all'avvio
  useEffect(() => {
    const { archivio, chiudi } = creaArchivio(azienda, nomeAzienda, utente);
    window.NS_CRM = archivio;
    const iframe = cornice.current;
    if (html) iframe.srcdoc = collega(html);
    else iframe.src = '/crm-contabilita.html';
    return () => {
      iframe.removeAttribute('srcdoc');
      iframe.src = 'about:blank';
      chiudi();
      delete window.NS_CRM;
    };
  }, [azienda, nomeAzienda, utente, html]);

  return <iframe ref={cornice} className={className} style={style} title={`Contabilità ${nomeAzienda}`} />;
}

CrmContabilita.propTypes = {
  azienda: PropTypes.string.isRequired,
  nomeAzienda: PropTypes.string.isRequired,
  utente: PropTypes.string,
  html: PropTypes.string,
  className: PropTypes.string,
  style: PropTypes.object,
};
