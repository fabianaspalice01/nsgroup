// Gestionale NS: pagina HTML autonoma con i dati dei clienti, salvata su Storage in gestionale/.
// Il browser non la scarica direttamente da Storage (servirebbe la configurazione CORS del bucket):
// la chiede a questa funzione, che controlla che sia un amministratore e restituisce il contenuto.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

const PERCORSO = 'gestionale/NS_GESTIONALE.html';

exports.scaricaGestionale = onCall({ memory: '512MiB', timeoutSeconds: 60 }, async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Accesso richiesto.');
  // amministratori, o chi ha ricevuto la pagina Gestionale da un amministratore (accessi_pagine)
  const [amministratore, accessi] = await Promise.all([
    admin.firestore().collection('admins').doc(email.toLowerCase()).get(),
    admin.firestore().collection('accessi_pagine').doc(email.toLowerCase()).get(),
  ]);
  const haPagina = accessi.exists && Array.isArray(accessi.data().pagine) && accessi.data().pagine.includes('gestionale');
  if (!amministratore.exists && !haPagina) throw new HttpsError('permission-denied', 'Non hai accesso al gestionale.');

  const file = admin.storage().bucket().file(PERCORSO);
  const [esiste] = await file.exists();
  if (!esiste) throw new HttpsError('not-found', 'Il gestionale non è ancora stato caricato.');
  const [contenuto] = await file.download();
  return { html: contenuto.toString('utf8') };
});
