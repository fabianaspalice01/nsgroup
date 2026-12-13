// Operazioni sull'archivio di una contabilità (raccolte Firestore crm_<società>_<nome>), per gli amministratori:
// - svuotarlo del tutto (dopo averne salvato una copia: lo fa ContabilitaGruppo con copiaDati),
// - riempirlo con i dati incorporati nel file HTML del CRM (quelli che la pagina mostra quando la si apre
//   dal disco, senza archivio online).
import { arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore';
import { deleteObject, listAll, ref } from 'firebase/storage';
import { db, storage } from '../../firebase';

// raccolte usate dalle varie versioni del CRM (contabilità, CRM Scuola di Formazione): servono a trovare tutto
// anche quando il file non dichiara le sue raccolte e prima che il registro (sotto) le abbia annotate
const NOTE = [
  'clienti', 'fornitori', 'fatture', 'movimenti', 'visite', 'registri', 'ddt', 'preventivi', 'allegati', 'file',
  'agenti', 'agmov', 'agprezzi', 'ricevute', 'docforn', 'docvend', 'vendite', 'cestino', 'piani', 'articoli', 'magmov',
  'dipendenti', 'presenze', 'pagdip',
  'courses', 'editions', 'students', 'enrollments', 'sessions', 'teachers', 'expenses', 'commissioni', 'accreditamento', 'meta',
];
const pulisci = (dati) => JSON.parse(JSON.stringify(dati));
const valido = (n) => /^[\w-]+$/.test(n);

// registro delle raccolte che le pagine usano davvero (lo aggiorna CrmContabilita a ogni apertura)
const rifRegistro = (azienda) => doc(db, `crm_${azienda}_indice`, 'archivi');
const giaRegistrate = new Set();
export function registraRaccolta(azienda, nome) {
  const k = `${azienda}/${nome}`;
  if (giaRegistrate.has(k) || !valido(nome)) return;
  giaRegistrate.add(k);
  setDoc(rifRegistro(azienda), { nomi: arrayUnion(nome) }, { merge: true }).catch(() => giaRegistrate.delete(k));
}

// tutte le raccolte da considerare per una società
export async function nomiArchivi(azienda, html) {
  const nomi = new Set(NOTE);
  const m = html && html.match(/COLS\s*=\s*\[([^\]]*)\]/);
  if (m) [...m[1].matchAll(/["']([^"']+)["']/g)].forEach((x) => nomi.add(x[1]));
  try {
    const r = await getDoc(rifRegistro(azienda));
    (r.exists() ? r.data().nomi || [] : []).forEach((n) => nomi.add(n));
  } catch { /* registro non leggibile: bastano gli altri nomi */ }
  return [...nomi].filter(valido);
}

/* ───────── svuotamento ───────── */

export async function svuotaArchivio(azienda, nomi, onAvanzamento) {
  // durante lo svuotamento le aziende dell'app non vanno segnate come «scollegate» (functions/contabilita.js):
  // così, quando i clienti tornano (backup o dati del file), si ricollegano da sole
  await setDoc(doc(db, `crm_${azienda}_indice`, 'svuotamento'), { fino: Date.now() + 15 * 60 * 1000 });
  let tolti = 0;
  for (const nome of nomi) {
    onAvanzamento?.(`Svuoto «${nome}»…`);
    const snap = await getDocs(collection(db, `crm_${azienda}_${nome}`));
    if (nome === 'allegati') {
      // allegati del CRM contabilità: file su Storage indicati in «percorso»
      await Promise.all(snap.docs.map((d) => (d.data().percorso ? deleteObject(ref(storage, d.data().percorso)).catch(() => {}) : null)));
    }
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    tolti += snap.size;
  }
  // allegati delle pagine Claude (use('assets')): solo su Storage, in crm_<società>/file/
  try {
    onAvanzamento?.('Elimino gli allegati…');
    const elenco = await listAll(ref(storage, `crm_${azienda}/file`));
    await Promise.all(elenco.items.map((f) => deleteObject(f).catch(() => {})));
    tolti += elenco.items.length;
  } catch { /* cartella assente */ }
  await deleteDoc(rifRegistro(azienda)).catch(() => {});
  return tolti;
}

/* ───────── dati incorporati nel file ───────── */

// La pagina si apre in un riquadro invisibile come se fosse aperta dal disco: senza archivio online e con una
// memoria del browser vuota, così mostra i suoi dati incorporati (con gli aggiornamenti che applica da sola).
// Poi li si legge: dalle raccolte in memoria (S, nel CRM contabilità) o dal suo archivio locale (window.claude,
// nel CRM Scuola di Formazione).
const scriptEstrazione = (nomi) => `<script>(function(){
var casa=window.parent;window.__casa=casa;
try{window.parent=window}catch(e){}
var mem={};var finto={getItem:function(k){return Object.prototype.hasOwnProperty.call(mem,k)?mem[k]:null},setItem:function(k,v){mem[k]=String(v)},removeItem:function(k){delete mem[k]},key:function(i){return Object.keys(mem)[i]||null},clear:function(){mem={}}};
Object.defineProperty(finto,"length",{get:function(){return Object.keys(mem).length}});
try{Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return finto}})}catch(e){}
window.alert=function(){};window.confirm=function(){return false};window.prompt=function(){return null};
window.showDirectoryPicker=undefined;
window.__nomi=${JSON.stringify(nomi)};
})();</script>`;

const scriptRaccolta = `<script>(function(){
var casa=window.__casa,inizio=Date.now();
function invia(d){try{casa.__nsDatiDelFile(d)}catch(e){}}
async function daClaude(){var db=await window.claude.use("db");if(!db)return null;var out={};
 await Promise.all(window.__nomi.map(function(n){return new Promise(function(ok){var fatto=false,stop;
  try{stop=db.collection(n).onSnapshot(function(s){if(fatto)return;fatto=true;out[n]=(s.docs||[]).map(function(d){var x=d.data()||{};x.id=d.id;return x});if(stop)setTimeout(stop,0);ok()},function(){if(!fatto){fatto=true;ok()}})}catch(e){ok()}
  setTimeout(function(){if(!fatto){fatto=true;ok()}},4000)})}));
 return out}
function prova(){
 try{if(typeof S==="object"&&S&&(typeof PRONTO==="undefined"||PRONTO)){var out={};Object.keys(S).forEach(function(c){if(S[c] instanceof Map)out[c]=Array.from(S[c].values())});
  if(Object.keys(out).length){setTimeout(function(){var o={};Object.keys(S).forEach(function(c){if(S[c] instanceof Map)o[c]=Array.from(S[c].values())});invia({collezioni:o})},1500);return}}}catch(e){}
 if(window.claude&&window.claude.use&&Date.now()-inizio>1500){daClaude().then(function(o){invia(o?{collezioni:o}:{errore:"nessun dato"})},function(e){invia({errore:String(e&&e.message||e)})});return}
 if(Date.now()-inizio>40000){invia({errore:"La pagina non ha mostrato dati entro 40 secondi"});return}
 setTimeout(prova,500)}
setTimeout(prova,800);
})();</script>`;

export function estraiDatiDelFile(html, nomi) {
  return new Promise((ok, ko) => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden';
    const fine = (fn, v) => { delete window.__nsDatiDelFile; clearTimeout(timer); iframe.remove(); fn(v); };
    const timer = setTimeout(() => fine(ko, new Error('La pagina non ha risposto')), 90000);
    window.__nsDatiDelFile = (d) => (d && d.collezioni ? fine(ok, d.collezioni) : fine(ko, new Error(d?.errore || 'Nessun dato')));
    // in testa (prima degli script della pagina) e in fondo
    const i = html.search(/<script[\s>]/i);
    let pagina = i < 0 ? scriptEstrazione(nomi) + html : html.slice(0, i) + scriptEstrazione(nomi) + html.slice(i);
    const f = pagina.toLowerCase().lastIndexOf('</body>');
    pagina = f >= 0 && f > pagina.length - 40 ? pagina.slice(0, f) + scriptRaccolta + pagina.slice(f) : pagina + scriptRaccolta;
    iframe.srcdoc = pagina;
    document.body.appendChild(iframe);
  });
}

// scrive le raccolte nell'archivio online della società (stesso formato del CRM: il record così com'è)
export async function scriviDati(azienda, collezioni, onAvanzamento) {
  const record = [];
  Object.entries(collezioni).forEach(([c, lista]) => {
    if (!valido(c)) return;
    (lista || []).forEach((r) => { if (r && r.id != null && String(r.id) && !String(r.id).includes('/')) record.push([c, r]); });
  });
  for (let i = 0; i < record.length; i += 400) {
    const batch = writeBatch(db);
    record.slice(i, i + 400).forEach(([c, r]) => {
      const { id, ...dati } = r;
      batch.set(doc(db, `crm_${azienda}_${c}`, String(id)), pulisci(dati));
    });
    await batch.commit();
    onAvanzamento?.(`Scritti ${Math.min(i + 400, record.length)} di ${record.length}…`);
  }
  return record.length;
}
