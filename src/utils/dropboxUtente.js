// Archivio Dropbox per chi non è amministratore: stesse operazioni di utils/dropbox.js, ma passando dalla
// funzione dropboxUtente (functions/dropbox.js), che usa il collegamento sul server e controlla le cartelle
// condivise con l'utente. Il browser non vede mai il token di Dropbox.
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { modoLettura } from './dropbox';

const chiama = (dati) => httpsCallable(functions, 'dropboxUtente', { timeout: 130000 })(dati).then((r) => r.data);
const LIMITE_CARICAMENTO = 150 * 1024 * 1024;

export const radici = async () => (await chiama({ azione: 'radici' })).cartelle;
export const elenca = async (path) => (await chiama({ azione: 'elenca', path })).voci;
export const cerca = async (query, path) => (await chiama({ azione: 'cerca', query, path })).voci;
export const linkTemporaneo = async (path) => (await chiama({ azione: 'link', path })).link;
export const creaCartella = (path) => chiama({ azione: 'creaCartella', path });
export const sposta = (da, a) => chiama({ azione: 'sposta', da, a });
export const elimina = (path) => chiama({ azione: 'elimina', path });

export async function carica(path, file, onProgresso) {
  if (file.size > LIMITE_CARICAMENTO) throw new Error('File troppo grande (massimo 150 MB): chiedi a un amministratore di caricarlo.');
  const { link } = await chiama({ azione: 'linkCaricamento', path });
  const r = await fetch(link, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  if (!r.ok) throw new Error(`Caricamento non riuscito (${r.status})`);
  onProgresso?.(file.size);
  return r.json().catch(() => null);
}

// contenuto pronto da mostrare, come dbx.leggi
export async function leggi(voce) {
  const modo = modoLettura(voce);
  if (!modo) throw new Error('Anteprima non disponibile per questo file.');
  let grezzo;
  if (modo.fonte === 'anteprima') {
    const { dati } = await chiama({ azione: 'anteprima', path: voce.path_lower });
    grezzo = Uint8Array.from(atob(dati), (c) => c.charCodeAt(0));
  } else {
    const r = await fetch(await linkTemporaneo(voce.path_lower));
    if (!r.ok) throw new Error(`Apertura non riuscita (${r.status})`);
    grezzo = await r.blob();
  }
  const blob = new Blob([grezzo], { type: modo.mime });
  if (modo.tipo === 'text' || modo.tipo === 'foglio') return { tipo: modo.tipo, testo: await blob.text() };
  return { tipo: modo.tipo, url: URL.createObjectURL(blob) };
}
