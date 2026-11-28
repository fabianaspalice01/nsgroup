// Gestionale NS: pagina HTML autonoma con i dati dei clienti, salvata su Storage in gestionale/.
// Il browser non la scarica direttamente da Storage (servirebbe la configurazione CORS del bucket):
// la chiede a questa funzione, che controlla che sia un amministratore e restituisce il contenuto.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

const PERCORSO = 'gestionale/NS_GESTIONALE.html';

exports.scaricaGestionale = onCall({ memory: '512MiB', timeoutSeconds: 60 }, async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Accesso richiesto.');
  const amministratore = await admin.firestore().collection('admins').doc(email.toLowerCase()).get();
  if (!amministratore.exists) throw new HttpsError('permission-denied', 'Solo gli amministratori possono aprire il gestionale.');

  const file = admin.storage().bucket().file(PERCORSO);
  const [esiste] = await file.exists();
  if (!esiste) throw new HttpsError('not-found', 'Il gestionale non è ancora stato caricato.');
  const [contenuto] = await file.download();
  return { html: contenuto.toString('utf8') };
});
