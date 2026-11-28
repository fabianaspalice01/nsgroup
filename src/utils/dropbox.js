// Collegamento diretto a Dropbox (API v2) dal browser, con OAuth PKCE: nessun segreto nell'app.
//
// Il collegamento è uno solo per tutti gli amministratori: App key dell'app Dropbox e refresh token
// stanno in Firestore in dropbox_admin/collegamento, leggibile e scrivibile solo dagli admin
// (firestore.rules). Il token di accesso (4 ore) si rinnova da qui e resta solo in memoria.
//
// Account Dropbox Business: le cartelle del team stanno nello spazio radice del team, non in quello
// personale. Si legge root_info dall'account e, se diverso, si manda Dropbox-API-Path-Root.
import { doc, getDoc, setDoc, deleteField } from 'firebase/firestore';
import { db } from '../firebase';

const RIF = () => doc(db, 'dropbox_admin', 'collegamento');
const API = 'https://api.dropboxapi.com/2/';
const CONTENT = 'https://content.dropboxapi.com/2/';
const CANALE = 'ns-dropbox-auth';
const CHUNK = 8 * 1024 * 1024; // pezzi per i file grandi (upload a sessione)
const LIMITE_SINGOLO = 150 * 1024 * 1024; // oltre, Dropbox vuole l'upload a sessione

export const redirectUri = () => `${window.location.origin}/dropbox-auth.html`;

let sessione = null; // { appKey, refreshToken, accessToken, scade, pathRoot }

export async function leggiCollegamento() {
  const snap = await getDoc(RIF());
  return snap.exists() ? snap.data() : {};
}

export async function salvaAppKey(appKey) {
  await setDoc(RIF(), { appKey: appKey.trim() }, { merge: true });
}

export async function scollega() {
  try { if (sessione?.accessToken) await rpc('auth/token/revoke', null); } catch { /* già revocato */ }
  sessione = null;
  await setDoc(RIF(), { refreshToken: deleteField(), account: deleteField() }, { merge: true });
}

/* ───────── OAuth PKCE in una finestra a parte ───────── */

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const casuale = (n) => base64url(crypto.getRandomValues(new Uint8Array(n)));

// Apre la finestra di Dropbox; la pagina dropbox-auth.html rimanda qui code e state su un BroadcastChannel
export async function collega(appKey, utente) {
  const verifier = casuale(48);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = casuale(16);
  const url = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
    client_id: appKey, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
    token_access_type: 'offline', redirect_uri: redirectUri(), state,
  });
  const finestra = window.open(url, 'dropbox-auth', 'width=620,height=720');
  if (!finestra) throw new Error('Il browser ha bloccato la finestra di Dropbox: consenti i popup per questo sito e riprova.');

  const risposta = await new Promise((ok, ko) => {
    const canale = new BroadcastChannel(CANALE);
    const fine = (fn, v) => { clearInterval(controllo); canale.close(); fn(v); };
    canale.onmessage = ({ data }) => {
      if (data?.state !== state) return;
      if (data.error) fine(ko, new Error(data.error_description || data.error));
      else fine(ok, data);
    };
    // finestra chiusa a mano senza completare: si smette di aspettare dopo un po'
    let chiusaDa = 0;
    const controllo = setInterval(() => {
      if (!finestra.closed) return;
      chiusaDa += 1;
      if (chiusaDa > 10) fine(ko, new Error('Collegamento annullato.'));
    }, 500);
  });

  const token = await chiamaToken({
    grant_type: 'authorization_code', code: risposta.code, code_verifier: verifier,
    client_id: appKey, redirect_uri: redirectUri(),
  });
  sessione = { appKey, refreshToken: token.refresh_token, accessToken: token.access_token, scade: Date.now() + (token.expires_in - 60) * 1000 };
  const account = await preparaSpazio();
  await setDoc(RIF(), {
    appKey, refreshToken: token.refresh_token,
    account: { nome: account.name?.display_name || '', email: account.email || '' },
    collegatoDa: utente || '', collegatoIl: new Date().toISOString(),
  }, { merge: true });
  return account;
}

async function chiamaToken(params) {
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params),
  });
  const dati = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dati.error_description || dati.error || `Dropbox ha risposto ${r.status}`);
  return dati;
}

async function preparaSpazio() {
  const account = await rpc('users/get_current_account', null, { senzaRadice: true });
  const radice = account.root_info;
  sessione.pathRoot = radice && radice.root_namespace_id !== radice.home_namespace_id
    ? JSON.stringify({ '.tag': 'root', root: radice.root_namespace_id })
    : null;
  return account;
}

async function token() {
  if (!sessione) {
    const c = await leggiCollegamento();
    if (!c.refreshToken || !c.appKey) throw Object.assign(new Error('Dropbox non collegato.'), { scollegato: true });
    sessione = { appKey: c.appKey, refreshToken: c.refreshToken };
  }
  if (!sessione.accessToken || Date.now() > sessione.scade) {
    let t;
    try {
      t = await chiamaToken({ grant_type: 'refresh_token', refresh_token: sessione.refreshToken, client_id: sessione.appKey });
    } catch (err) {
      sessione = null;
      throw Object.assign(new Error(`Il collegamento a Dropbox non è più valido (${err.message}): ricollega l'account.`), { scollegato: true });
    }
    sessione.accessToken = t.access_token;
    sessione.scade = Date.now() + (t.expires_in - 60) * 1000;
    if (sessione.pathRoot === undefined) await preparaSpazio();
  }
  return sessione.accessToken;
}

// Dropbox-API-Arg va in un header HTTP: i caratteri non ASCII (accenti) vanno scritti come \uXXXX
const argHeader = (arg) => JSON.stringify(arg).replace(/[\u007f-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

async function errore(r) {
  const testo = await r.text();
  let dati = {};
  try { dati = JSON.parse(testo); } catch { /* risposta non JSON */ }
  const sommario = dati.error_summary || testo || `errore ${r.status}`;
  if (/not_found/.test(sommario)) return new Error('File o cartella non trovati.');
  if (/conflict/.test(sommario)) return new Error('Esiste già un elemento con questo nome.');
  if (/insufficient_space/.test(sommario)) return new Error('Spazio Dropbox esaurito.');
  if (/missing_scope/.test(sommario)) return new Error('All\'app Dropbox mancano dei permessi: attivali nella scheda Permissions, poi scollega e ricollega.');
  return new Error(`Dropbox: ${sommario}`);
}

async function intestazioni(extra = {}, senzaRadice = false) {
  const h = { Authorization: `Bearer ${await token()}`, ...extra };
  if (!senzaRadice && sessione.pathRoot) h['Dropbox-API-Path-Root'] = sessione.pathRoot;
  return h;
}

async function rpc(endpoint, arg, { senzaRadice = false } = {}) {
  const h = await intestazioni(arg === null ? {} : { 'Content-Type': 'application/json' }, senzaRadice);
  const r = await fetch(API + endpoint, { method: 'POST', headers: h, body: arg === null ? undefined : JSON.stringify(arg) });
  if (!r.ok) throw await errore(r);
  const testo = await r.text();
  return testo ? JSON.parse(testo) : null;
}

async function content(endpoint, arg, corpo) {
  const h = await intestazioni({ 'Dropbox-API-Arg': argHeader(arg), 'Content-Type': 'application/octet-stream' });
  const r = await fetch(CONTENT + endpoint, { method: 'POST', headers: h, body: corpo });
  if (!r.ok) throw await errore(r);
  return r.json();
}

/* ───────── operazioni sui file ───────── */

export async function elenca(path) {
  let r = await rpc('files/list_folder', { path, include_deleted: false, limit: 2000 });
  const voci = [...r.entries];
  while (r.has_more) {
    r = await rpc('files/list_folder/continue', { cursor: r.cursor });
    voci.push(...r.entries);
  }
  return voci;
}

export async function cerca(query, path) {
  const r = await rpc('files/search_v2', { query, options: { path, max_results: 200, file_status: 'active' } });
  return r.matches.map((m) => m.metadata.metadata);
}

export const linkTemporaneo = async (path) => (await rpc('files/get_temporary_link', { path })).link;

/* ───────── lettura (anteprima nel CRM) ───────── */

// Come si mostra un file: il browser legge da sé PDF, immagini, testo, audio e video; per i documenti
// Office Dropbox fornisce l'anteprima già convertita (PDF, o HTML per i fogli di calcolo).
// HTML e SVG non si aprono mai come pagina: potrebbero eseguire script con l'origine del CRM.
const MIME = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  txt: 'text/plain', log: 'text/plain', md: 'text/plain', json: 'text/plain', xml: 'text/plain', csv: 'text/plain', html: 'text/plain', htm: 'text/plain', svg: 'text/plain',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
};
const ANTEPRIMA_PDF = ['doc', 'docx', 'docm', 'odt', 'rtf', 'ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'ppsm', 'odp', 'ai', 'eps'];
const ANTEPRIMA_HTML = ['xls', 'xlsx', 'xlsm', 'ods'];
const LIMITE_LETTURA = 200 * 1024 * 1024;

const estensione = (nome) => (nome.includes('.') ? nome.split('.').pop().toLowerCase() : '');

export function modoLettura(voce) {
  const ext = estensione(voce.name);
  if (voce.size > LIMITE_LETTURA) return null;
  if (MIME[ext]) return { tipo: MIME[ext].split('/')[0] === 'application' ? 'pdf' : MIME[ext].split('/')[0], mime: MIME[ext], fonte: 'file' };
  if (ANTEPRIMA_PDF.includes(ext)) return { tipo: 'pdf', mime: 'application/pdf', fonte: 'anteprima' };
  if (ANTEPRIMA_HTML.includes(ext)) return { tipo: 'foglio', mime: 'text/html', fonte: 'anteprima' };
  return null;
}

async function scaricaBlob(endpoint, arg) {
  const h = await intestazioni({ 'Dropbox-API-Arg': argHeader(arg) });
  const r = await fetch(CONTENT + endpoint, { method: 'POST', headers: h });
  if (!r.ok) throw await errore(r);
  return r.blob();
}

// contenuto pronto da mostrare: { tipo, url (blob), testo? }
export async function leggi(voce) {
  const modo = modoLettura(voce);
  if (!modo) throw new Error('Anteprima non disponibile per questo file.');
  const grezzo = await scaricaBlob(modo.fonte === 'anteprima' ? 'files/get_preview' : 'files/download', { path: voce.path_lower });
  const blob = new Blob([grezzo], { type: modo.mime });
  if (modo.tipo === 'text' || modo.tipo === 'foglio') return { tipo: modo.tipo, testo: await blob.text() };
  return { tipo: modo.tipo, url: URL.createObjectURL(blob) };
}
export const creaCartella = (path) => rpc('files/create_folder_v2', { path, autorename: false });
export const sposta = (da, a) => rpc('files/move_v2', { from_path: da, to_path: a, autorename: false });
export const elimina = (path) => rpc('files/delete_v2', { path });

// Carica un file; i file grandi a pezzi da 8 MB. onProgresso(byte inviati)
export async function carica(path, file, onProgresso) {
  const modo = { path, mode: 'add', autorename: true, mute: false };
  if (file.size <= LIMITE_SINGOLO) {
    const r = await content('files/upload', modo, file);
    onProgresso?.(file.size);
    return r;
  }
  const { session_id } = await content('files/upload_session/start', { close: false }, file.slice(0, CHUNK));
  let offset = CHUNK;
  onProgresso?.(offset);
  while (file.size - offset > CHUNK) {
    await content('files/upload_session/append_v2', { cursor: { session_id, offset }, close: false }, file.slice(offset, offset + CHUNK));
    offset += CHUNK;
    onProgresso?.(offset);
  }
  const r = await content('files/upload_session/finish', { cursor: { session_id, offset }, commit: modo }, file.slice(offset));
  onProgresso?.(file.size);
  return r;
}
