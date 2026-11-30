// CRM contabilità: gli amministratori possono caricare dal sito una nuova versione della pagina
// (crm-contabilita.html), che sostituisce quella pubblicata con il sito solo per la società scelta.
// Il file sta su Storage in crm_programma/<società>/; il browser non lo scarica direttamente (servirebbe
// il CORS del bucket): lo chiede a questa funzione, che controlla l'accesso alla Contabilità.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

const AZIENDE = ['nsgroup', 'consulting', 'safety', 'academy'];

exports.scaricaCrmContabilita = onCall({ memory: '512MiB', timeoutSeconds: 60 }, async (request) => {
  const azienda = request.data?.azienda;
  if (!AZIENDE.includes(azienda)) throw new HttpsError('invalid-argument', 'Società non valida.');
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Accesso richiesto.');
  const [amministratore, accessi] = await Promise.all([
    admin.firestore().collection('admins').doc(email.toLowerCase()).get(),
    admin.firestore().collection('accessi_pagine').doc(email.toLowerCase()).get(),
  ]);
  const haPagina = accessi.exists && Array.isArray(accessi.data().pagine) && accessi.data().pagine.includes('contabilita');
  if (!amministratore.exists && !haPagina) throw new HttpsError('permission-denied', 'Non hai accesso alla contabilità.');

  const file = admin.storage().bucket().file(`crm_programma/${azienda}/crm-contabilita.html`);
  const [esiste] = await file.exists();
  // nessuna versione caricata per questa società: il sito usa quella pubblicata con l'app
  if (!esiste) return { html: null };
  const [[contenuto], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
  return {
    html: contenuto.toString('utf8'),
    aggiornato: meta.updated || null,
    caricatoDa: meta.metadata?.caricatoDa || null,
  };
});
