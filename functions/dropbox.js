// Archivio Dropbox per chi non è amministratore.
//
// Gli amministratori usano Dropbox direttamente dal browser (src/utils/dropbox.js). Gli altri utenti non
// possono avere il token del collegamento, che apre tutto il Dropbox: passano da questa funzione, che usa
// il token sul server e lascia fare solo ciò che è consentito nelle cartelle condivise con loro.
//
// Permessi: dropbox_permessi/<email> { cartelle: [{ id, path, scrittura }] }, scritti solo dagli admin.
// La cartella è riconosciuta dal suo id Dropbox: se viene rinominata o spostata il permesso resta valido.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

const db = () => admin.firestore();
const s = (v) => (v == null ? '' : String(v));
const API = 'https://api.dropboxapi.com/2/';
const CONTENT = 'https://content.dropboxapi.com/2/';
const LIMITE_ANTEPRIMA = 9 * 1024 * 1024; // le risposte delle funzioni chiamabili arrivano al massimo a 10 MB

/* ───────── token del collegamento (lo stesso degli amministratori) ───────── */

let cache = null; // { refreshToken, accessToken, scade, pathRoot }

async function sessione() {
  const c = (await db().collection('dropbox_admin').doc('collegamento').get()).data() || {};
  if (!c.refreshToken || !c.appKey) throw new HttpsError('failed-precondition', 'L\'archivio Dropbox non è collegato.');
  if (cache && cache.refreshToken === c.refreshToken && Date.now() < cache.scade) return cache;

  const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.appKey }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('Dropbox, rinnovo del token:', t.error_description || t.error || r.status);
    throw new HttpsError('failed-precondition', 'Il collegamento a Dropbox non è più valido: un amministratore deve ricollegarlo.');
  }
  const nuova = { refreshToken: c.refreshToken, accessToken: t.access_token, scade: Date.now() + (t.expires_in - 120) * 1000, pathRoot: null };
  // account Business: le cartelle del team stanno nello spazio radice del team
  const acc = await chiamaCon(nuova, 'users/get_current_account', null, true);
  const ri = acc.root_info;
  if (ri && ri.root_namespace_id !== ri.home_namespace_id) nuova.pathRoot = JSON.stringify({ '.tag': 'root', root: ri.root_namespace_id });
  cache = nuova;
  return cache;
}

const argHeader = (arg) => JSON.stringify(arg).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

async function errore(r) {
  const testo = await r.text();
  let sommario = testo;
  try { sommario = JSON.parse(testo).error_summary || testo; } catch { /* risposta non JSON */ }
  if (/not_found/.test(sommario)) return new HttpsError('not-found', 'File o cartella non trovati.');
  if (/conflict/.test(sommario)) return new HttpsError('already-exists', 'Esiste già un elemento con questo nome.');
  if (/insufficient_space/.test(sommario)) return new HttpsError('resource-exhausted', 'Spazio Dropbox esaurito.');
  console.error('Dropbox:', r.status, sommario);
  return new HttpsError('internal', `Dropbox: ${sommario}`);
}

async function chiamaCon(ses, endpoint, arg, senzaRadice = false) {
  const h = { Authorization: `Bearer ${ses.accessToken}` };
  if (arg !== null) h['Content-Type'] = 'application/json';
  if (!senzaRadice && ses.pathRoot) h['Dropbox-API-Path-Root'] = ses.pathRoot;
  const r = await fetch(API + endpoint, { method: 'POST', headers: h, body: arg === null ? undefined : JSON.stringify(arg) });
  if (!r.ok) throw await errore(r);
  const testo = await r.text();
  return testo ? JSON.parse(testo) : null;
}
const rpc = async (endpoint, arg) => chiamaCon(await sessione(), endpoint, arg);

/* ───────── permessi ───────── */

const dentro = (lower, radice) => lower === radice || lower.startsWith(radice + '/');

// cartelle condivise con l'utente, con il percorso attuale letto da Dropbox
async function cartelleDi(email) {
  const d = await db().collection('dropbox_permessi').doc(email).get();
  const elenco = d.exists && Array.isArray(d.data().cartelle) ? d.data().cartelle : [];
  const risolte = await Promise.all(elenco.map(async (c) => {
    try {
      const m = await rpc('files/get_metadata', { path: c.id || c.path });
      if (m['.tag'] !== 'folder') return null;
      return { id: m.id, path: m.path_display, lower: m.path_lower, nome: m.name, scrittura: !!c.scrittura };
    } catch {
      return null; // cartella eliminata: il permesso non vale più
    }
  }));
  return risolte.filter(Boolean);
}

function normalizza(path) {
  const p = s(path).trim();
  if (!p.startsWith('/') || p.split('/').some((x) => x === '..' || x === '.')) throw new HttpsError('invalid-argument', 'Percorso non valido.');
  return p.replace(/\/+$/, '');
}

// la cartella condivisa che contiene path; per scrivere serve il permesso di modifica
function controlla(cartelle, path, { scrivere = false, nonLaRadice = false } = {}) {
  const lower = normalizza(path).toLowerCase();
  const radice = cartelle
    .filter((c) => dentro(lower, c.lower))
    .sort((a, b) => (b.scrittura - a.scrittura) || (b.lower.length - a.lower.length))[0];
  if (!radice) throw new HttpsError('permission-denied', 'Questa cartella non è condivisa con te.');
  if (scrivere && !radice.scrittura) throw new HttpsError('permission-denied', 'Hai accesso in sola lettura a questa cartella.');
  if (nonLaRadice && lower === radice.lower) throw new HttpsError('permission-denied', 'La cartella condivisa può essere modificata solo da un amministratore.');
  return radice;
}

const voce = (m) => ({
  '.tag': m['.tag'], id: m.id, name: m.name, path_display: m.path_display, path_lower: m.path_lower,
  size: m.size, server_modified: m.server_modified,
});

/* ───────── funzione chiamata dal browser ───────── */

exports.dropboxUtente = onCall({ memory: '512MiB', timeoutSeconds: 120 }, async (req) => {
  const email = s(req.auth?.token?.email).toLowerCase();
  if (!email) throw new HttpsError('unauthenticated', 'Accesso richiesto.');
  // solo personale interno attivo
  // le schede vecchie possono avere l'email con maiuscole: si confronta senza maiuscole
  let utenti = await db().collection('users').where('email', '==', req.auth.token.email).limit(1).get();
  if (utenti.empty) utenti = { docs: (await db().collection('users').get()).docs.filter((d) => s(d.data().email).trim().toLowerCase() === email) };
  const utente = utenti.docs.length ? utenti.docs[0].data() : null;
  if (!utente || !utente.attivo || !['admin', 'operatore', 'consulente'].includes(utente.ruolo)) {
    throw new HttpsError('permission-denied', 'Non hai accesso all\'archivio Dropbox.');
  }

  const { azione, path, query, da, a } = req.data || {};
  const cartelle = await cartelleDi(email);

  if (azione === 'radici') {
    return { cartelle: cartelle.map(({ id, path: p, nome, scrittura }) => ({ id, path: p, nome, scrittura })) };
  }

  if (azione === 'elenca') {
    controlla(cartelle, path);
    let r = await rpc('files/list_folder', { path: normalizza(path), limit: 2000 });
    const voci = [...r.entries];
    while (r.has_more && voci.length < 20000) {
      r = await rpc('files/list_folder/continue', { cursor: r.cursor });
      voci.push(...r.entries);
    }
    return { voci: voci.map(voce) };
  }

  if (azione === 'cerca') {
    const q = s(query).trim();
    if (!q) return { voci: [] };
    // da «Le mie cartelle» si cerca in tutte le cartelle condivise
    const dove = path ? [controlla(cartelle, path) && normalizza(path)] : cartelle.map((c) => c.path);
    const trovate = [];
    for (const p of dove) {
      const r = await rpc('files/search_v2', { query: q, options: { path: p, max_results: 100, file_status: 'active' } });
      trovate.push(...r.matches.map((m) => m.metadata.metadata));
    }
    return { voci: trovate.filter((m) => cartelle.some((c) => dentro(s(m.path_lower), c.lower))).map(voce) };
  }

  if (azione === 'link') {
    controlla(cartelle, path);
    return { link: (await rpc('files/get_temporary_link', { path: normalizza(path) })).link };
  }

  if (azione === 'anteprima') {
    controlla(cartelle, path);
    const ses = await sessione();
    const h = { Authorization: `Bearer ${ses.accessToken}`, 'Dropbox-API-Arg': argHeader({ path: normalizza(path) }) };
    if (ses.pathRoot) h['Dropbox-API-Path-Root'] = ses.pathRoot;
    const r = await fetch(CONTENT + 'files/get_preview', { method: 'POST', headers: h });
    if (!r.ok) throw await errore(r);
    const dati = Buffer.from(await r.arrayBuffer());
    if (dati.length > LIMITE_ANTEPRIMA) throw new HttpsError('resource-exhausted', 'Anteprima troppo grande: scarica il file.');
    return { dati: dati.toString('base64') };
  }

  if (azione === 'creaCartella') {
    controlla(cartelle, path, { scrivere: true, nonLaRadice: true });
    return voce((await rpc('files/create_folder_v2', { path: normalizza(path), autorename: false })).metadata);
  }

  if (azione === 'sposta') {
    controlla(cartelle, da, { scrivere: true, nonLaRadice: true });
    controlla(cartelle, a, { scrivere: true, nonLaRadice: true });
    return voce((await rpc('files/move_v2', { from_path: normalizza(da), to_path: normalizza(a), autorename: false })).metadata);
  }

  if (azione === 'elimina') {
    controlla(cartelle, path, { scrivere: true, nonLaRadice: true });
    await rpc('files/delete_v2', { path: normalizza(path) });
    return { ok: true };
  }

  // indirizzo per caricare un file direttamente su Dropbox (fino a 150 MB, valido un'ora)
  if (azione === 'linkCaricamento') {
    controlla(cartelle, path, { scrivere: true, nonLaRadice: true });
    const r = await rpc('files/get_temporary_upload_link', {
      commit_info: { path: normalizza(path), mode: 'add', autorename: true, mute: false },
      duration: 3600,
    });
    return { link: r.link };
  }

  throw new HttpsError('invalid-argument', 'Azione sconosciuta.');
});
