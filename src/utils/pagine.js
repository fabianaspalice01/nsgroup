// Pagine del menu. Le sceglie un amministratore per ogni utente, dalla pagina Utenti, tra TUTTE le pagine:
// si salvano in accessi_pagine/<email> { pagine: [...] }, che solo gli amministratori possono scrivere.
// Il ruolo decide solo come si comporta una pagina (es. un consulente vede solo i suoi preventivi).
// Chi non ha ancora una scelta salvata vede le pagine predefinite del suo ruolo.
// Contabilità e Gestionale aprono anche l'accesso ai loro dati (firestore.rules, storage.rules, functions).

export const TUTTE_LE_PAGINE = [
  { id: 'dashboard', label: 'Home', icona: 'home' },
  { id: 'agenda', label: 'Agenda', icona: 'agenda' },
  { id: 'planning', label: 'Planning', icona: 'planning' },
  { id: 'aziende', label: 'Aziende', icona: 'aziende' },
  { id: 'manutenzioni', label: 'Manutenzioni', icona: 'manutenzioni' },
  { id: 'gestionale', label: 'Gestionale', icona: 'gestionale', riservata: true },
  { id: 'dropbox', label: 'Archivio Dropbox', icona: 'archivio' },
  // collegamento esterno: si apre in una nuova scheda
  { id: 'haccp', label: 'Portale HACCP', icona: 'scudo', href: 'https://haccp-digital-ns.web.app/admin/' },
  { id: 'utenti', label: 'Utenti', icona: 'utenti' },
  { id: 'preventivi', label: 'Preventivi - Contratti', icona: 'preventivi' },
  { id: 'contabilita', label: 'Contabilità', icona: 'contabilita', riservata: true },
  { id: 'listino', label: 'Listino', icona: 'listino' },
  { id: 'impostazioni', label: 'Impostazioni', icona: 'impostazioni' },
];

// pagine di partenza, finché un amministratore non sceglie per l'utente.
// «dropbox», tra le predefinite di operatori e consulenti, compare solo se hanno cartelle condivise (App.jsx).
const PREDEFINITE = {
  admin: ['dashboard', 'agenda', 'planning', 'gestionale', 'dropbox', 'haccp', 'utenti', 'preventivi', 'contabilita', 'listino', 'impostazioni'],
  operatore: ['dashboard', 'agenda', 'planning', 'dropbox', 'haccp', 'utenti', 'preventivi', 'listino', 'impostazioni'],
  consulente: ['agenda', 'aziende', 'dropbox', 'preventivi'],
};

// ruoli del personale interno, a cui si scelgono le pagine (il manutentore ha la sola pagina Manutenzioni)
export const RUOLI_CON_PAGINE = ['admin', 'operatore', 'consulente'];

// id delle pagine dell'utente: la scelta dell'amministratore, altrimenti quelle del ruolo
// (meno quelle nascoste con la versione precedente, campo pagineNascoste dell'utente)
export function idPagine(utente, scelte) {
  if (!RUOLI_CON_PAGINE.includes(utente?.ruolo)) return [];
  if (Array.isArray(scelte)) return scelte;
  const nascoste = Array.isArray(utente.pagineNascoste) ? utente.pagineNascoste : [];
  return PREDEFINITE[utente.ruolo].filter((id) => !nascoste.includes(id));
}

// le voci del menu, nell'ordine dell'elenco
export const pagineVisibili = (utente, scelte) => {
  const ids = idPagine(utente, scelte);
  return TUTTE_LE_PAGINE.filter((p) => ids.includes(p.id));
};
