import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import Icona from './Icona';
import ConfirmModal from './ConfirmModal';

const chiama = (dati) => httpsCallable(functions, 'googleCalendar', { timeout: 540000 })(dati).then((r) => r.data);

const toYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const sezione = { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 10, padding: 14, marginBottom: 14 };
const titoloSezione = { margin: '0 0 8px', fontSize: 14, fontWeight: 800, color: 'var(--ink)' };
const input = { width: '100%', padding: 8, border: '1px solid var(--line-strong)', borderRadius: 'var(--radius-sm)', fontSize: 14, background: 'white' };
const bottone = (attivo = true) => ({
    padding: '9px 16px', border: 'none', borderRadius: 8, background: attivo ? 'var(--primary)' : 'var(--ink-muted)',
    color: 'white', cursor: attivo ? 'pointer' : 'default', fontSize: 13, fontWeight: 700
});

function ModaleGoogleCalendar({ onClose }) {
    const [stato, setStato] = useState(null);
    // calendari collegati (modificabili qui: nome, colore, principale) e ID del calendario da aggiungere
    const [elenco, setElenco] = useState([]);
    const [principale, setPrincipale] = useState('');
    const [attivo, setAttivo] = useState(true);
    const [nuovoId, setNuovoId] = useState('');
    const [daImportare, setDaImportare] = useState('');
    const [confermaElimina, setConfermaElimina] = useState(false);
    const [occupato, setOccupato] = useState('');
    const oggi = new Date();
    const [dal, setDal] = useState(`${oggi.getFullYear() - 1}-01-01`);
    const [al, setAl] = useState(toYMD(oggi));
    const [esito, setEsito] = useState(null);

    useEffect(() => {
        chiama({ azione: 'stato' })
            .then((s) => { setStato(s); setElenco(s.calendari || []); setPrincipale(s.calendarId || ''); setAttivo(s.attivo ?? true); })
            .catch((e) => { toast.error(e.message); setStato({}); });
    }, []);

    const esegui = async (azione, dati, messaggioOk) => {
        setOccupato(azione);
        setEsito(null);
        try {
            const r = await chiama({ azione, ...dati });
            toast.success(messaggioOk(r));
            return r;
        } catch (e) {
            toast.error(e.message);
            return null;
        } finally {
            setOccupato('');
        }
    };

    const applica = (r) => {
        setStato((s) => ({ ...s, calendari: r.calendari, calendarId: r.calendarId, attivo: r.attivo }));
        setPrincipale(r.calendarId);
        setAttivo(r.attivo);
    };

    const aggiungi = async () => {
        const r = await esegui('aggiungi', { calendarId: nuovoId.trim() }, (x) => `Collegato «${x.nome}»`);
        if (!r) return;
        // le modifiche non ancora salvate agli altri calendari restano
        setElenco((attuale) => r.calendari.map((c) => attuale.find((x) => x.id === c.id) || c));
        applica(r);
        setNuovoId('');
    };

    const salva = async () => {
        const r = await esegui('salva', { calendari: elenco, calendarId: principale, attivo }, () => 'Calendari salvati');
        if (r) { setElenco(r.calendari); applica(r); }
    };

    const modifica = (id, campo, valore) => setElenco((l) => l.map((c) => (c.id === id ? { ...c, [campo]: valore } : c)));
    const rimuovi = (id) => {
        setElenco((l) => l.filter((c) => c.id !== id));
        if (principale === id) setPrincipale(elenco.find((c) => c.id !== id)?.id || '');
    };
    const daSalvare = !!stato && (JSON.stringify(elenco) !== JSON.stringify(stato.calendari || [])
        || principale !== (stato.calendarId || '') || attivo !== !!stato.attivo);

    const esporta = async () => {
        const r = await esegui('esporta', {}, (x) => `${x.inviati} appuntamenti inviati a Google`);
        if (r) setEsito(`Inviati: ${r.inviati} · già allineati: ${r.invariati}${r.errori ? ` · errori: ${r.errori}` : ''}`);
    };

    const importa = async () => {
        if (!dal || !al || dal > al) { toast.error('Intervallo di date non valido'); return; }
        const r = await esegui('importa', { dal, al, calendario: daImportare }, (x) => `${x.importati} eventi importati`);
        if (r) {
            setEsito(`Importati: ${r.importati} · già presenti: ${r.giaPresenti} · creati dall'app (saltati): ${r.creatiDallApp}`);
            setStato((s) => ({ ...s, ultimaImportazione: { il: new Date().toISOString(), dal, al, ...r } }));
        }
    };

    const eliminaImportati = async () => {
        setConfermaElimina(false);
        const r = await esegui('eliminaImportati', { calendario: daImportare }, (x) => `${x.eliminati} appuntamenti importati eliminati`);
        if (r) {
            setEsito(`Eliminati dall'agenda: ${r.eliminati}. Su Google Calendar gli eventi restano tutti.`);
            if (!daImportare) setStato((s) => ({ ...s, ultimaImportazione: null }));
        }
    };

    const nomeScelto = (stato?.calendari || []).find((c) => c.id === daImportare)?.nome;

    const copia = () => {
        navigator.clipboard?.writeText(stato.serviceAccount).then(() => toast.success('Indirizzo copiato'));
    };

    const collegato = !!stato?.calendari?.length;
    const ultima = stato?.ultimaImportazione;

    return (
        <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'var(--overlay)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: 'white', padding: 24, borderRadius: 'var(--radius-xl)', width: '92%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', boxShadow: 'var(--shadow-pop)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h2 style={{ margin: 0, fontSize: 20, color: 'var(--ink)' }}><Icona nome="link" testo />Google Calendar</h2>
                    <button onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, color: 'var(--ink-muted)' }}>✕</button>
                </div>

                {!stato ? (
                    <div style={{ padding: 30, textAlign: 'center', color: 'var(--ink-muted)' }}>Caricamento…</div>
                ) : (
                    <>
                        {/* 1. Condivisione */}
                        <div style={sezione}>
                            <h4 style={titoloSezione}>1. Condividi il calendario</h4>
                            <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                                In Google Calendar apri <b>Impostazioni e condivisione</b> del calendario → <b>Condividi con persone specifiche</b> →
                                aggiungi questo indirizzo con il permesso <b>«Apportare modifiche agli eventi»</b>:
                            </p>
                            {stato.serviceAccount ? (
                                <div style={{ display: 'flex', gap: 8 }}>
                                    <code style={{ flex: 1, padding: 8, background: 'white', border: '1px solid var(--line)', borderRadius: 6, fontSize: 12, wordBreak: 'break-all' }}>{stato.serviceAccount}</code>
                                    <button onClick={copia} style={bottone()}>Copia</button>
                                </div>
                            ) : (
                                <div style={{ fontSize: 12, color: 'var(--danger)' }}>Indirizzo dell'account di servizio non disponibile: verifica che le Cloud Functions siano pubblicate.</div>
                            )}
                        </div>

                        {/* 2. Calendari */}
                        <div style={sezione}>
                            <h4 style={titoloSezione}>2. Collega i calendari</h4>
                            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                                Puoi collegarne più d'uno (per esempio uno per tipo di lavoro): l'agenda si divide per calendario, con il suo colore.
                                Ogni calendario va condiviso con l'indirizzo del punto 1.
                            </p>

                            {elenco.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                                    {elenco.map((c) => (
                                        <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, background: 'white', border: '1px solid var(--line)', borderLeft: `5px solid ${c.colore}`, borderRadius: 8 }}>
                                            <input type="color" value={c.colore} onChange={(e) => modifica(c.id, 'colore', e.target.value)} title="Colore in agenda"
                                                style={{ width: 32, height: 32, padding: 0, border: 'none', background: 'none', cursor: 'pointer', flexShrink: 0 }} />
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <input value={c.nome} onChange={(e) => modifica(c.id, 'nome', e.target.value)} aria-label="Nome del calendario" style={{ ...input, padding: 6, fontWeight: 700 }} />
                                                <div title={c.id} style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.id}</div>
                                            </div>
                                            <label title="Riceve gli appuntamenti creati in app senza un calendario scelto" style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer' }}>
                                                <input type="radio" name="principale" checked={principale === c.id} onChange={() => setPrincipale(c.id)} />
                                                Principale
                                            </label>
                                            <button onClick={() => rimuovi(c.id)} title="Scollega questo calendario" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--danger)', fontSize: 15 }}>✕</button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{elenco.length ? 'Aggiungi un altro calendario' : 'ID calendario'}</label>
                            <div style={{ display: 'flex', gap: 8 }}>
                                <input value={nuovoId} onChange={(e) => setNuovoId(e.target.value)} placeholder="es. nome@gmail.com o ...@group.calendar.google.com" style={input} />
                                <button onClick={aggiungi} disabled={!!occupato || !nuovoId.trim()} style={{ ...bottone(!occupato && !!nuovoId.trim()), whiteSpace: 'nowrap' }}>
                                    {occupato === 'aggiungi' ? 'Verifica…' : 'Verifica e aggiungi'}
                                </button>
                            </div>
                            <p style={{ margin: '4px 0 12px', fontSize: 11, color: 'var(--ink-muted)' }}>
                                Per il calendario principale è l'indirizzo Gmail; per gli altri si trova in «Impostazioni e condivisione → Integra calendario».
                            </p>

                            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
                                <input type="checkbox" checked={attivo} onChange={(e) => setAttivo(e.target.checked)} />
                                Invia automaticamente a Google gli appuntamenti creati, modificati o eliminati in agenda
                            </label>
                            <button onClick={salva} disabled={!!occupato || !daSalvare} style={bottone(!occupato && daSalvare)}>
                                {occupato === 'salva' ? 'Salvataggio…' : 'Salva modifiche'}
                            </button>
                            {collegato && (
                                <span style={{ marginLeft: 10, fontSize: 12, color: stato.attivo ? 'var(--success)' : 'var(--warning)', fontWeight: 700 }}>
                                    {stato.attivo ? '● Sincronizzazione attiva' : '● Collegato, sincronizzazione sospesa'}
                                </span>
                            )}
                        </div>

                        {/* 3. Importazione storico */}
                        <div style={{ ...sezione, opacity: collegato ? 1 : 0.5 }}>
                            <h4 style={titoloSezione}>3. Importa lo storico da Google</h4>
                            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                                Gli eventi del periodo diventano appuntamenti (tipo «Da Google Calendar»). Se il titolo contiene il nome di
                                un'azienda vengono collegati a quell'azienda. Gli eventi già importati non vengono duplicati.
                            </p>
                            {(stato.calendari || []).length > 1 && (
                                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                                    Calendario
                                    <select value={daImportare} onChange={(e) => setDaImportare(e.target.value)} style={{ ...input, marginTop: 4 }}>
                                        <option value="">Tutti i calendari</option>
                                        {stato.calendari.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                                    </select>
                                </label>
                            )}
                            <div style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                                <label style={{ flex: 1, minWidth: 140, fontSize: 13, fontWeight: 600 }}>
                                    Dal <input type="date" value={dal} onChange={(e) => setDal(e.target.value)} style={{ ...input, marginTop: 4 }} />
                                </label>
                                <label style={{ flex: 1, minWidth: 140, fontSize: 13, fontWeight: 600 }}>
                                    Al <input type="date" value={al} onChange={(e) => setAl(e.target.value)} style={{ ...input, marginTop: 4 }} />
                                </label>
                            </div>
                            <button onClick={importa} disabled={!collegato || !!occupato} style={bottone(collegato && !occupato)}>
                                {occupato === 'importa' ? 'Importazione in corso…' : 'Importa eventi'}
                            </button>
                            <button onClick={() => setConfermaElimina(true)} disabled={!!occupato}
                                style={{ marginLeft: 8, padding: '9px 14px', borderRadius: 8, border: '1px solid #fecaca', background: 'var(--danger-soft)', color: 'var(--danger)', cursor: occupato ? 'default' : 'pointer', fontSize: 13, fontWeight: 700 }}>
                                {occupato === 'eliminaImportati' ? 'Eliminazione…' : 'Elimina appuntamenti importati'}
                            </button>
                            {ultima && (
                                <p style={{ margin: '8px 0 0', fontSize: 11, color: 'var(--ink-muted)' }}>
                                    Ultima importazione: {new Date(ultima.il).toLocaleString('it-IT')} ({ultima.dal.split('-').reverse().join('/')} – {ultima.al.split('-').reverse().join('/')}), {ultima.importati} eventi
                                </p>
                            )}
                        </div>

                        {/* 4. Esportazione */}
                        <div style={{ ...sezione, opacity: collegato ? 1 : 0.5, marginBottom: 0 }}>
                            <h4 style={titoloSezione}>4. Invia a Google gli appuntamenti esistenti</h4>
                            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-muted)' }}>
                                Da fare una volta dopo il collegamento: copia su Google gli appuntamenti già presenti in agenda.
                            </p>
                            <button onClick={esporta} disabled={!collegato || !!occupato} style={bottone(collegato && !occupato)}>
                                {occupato === 'esporta' ? 'Invio in corso…' : 'Invia appuntamenti'}
                            </button>
                        </div>

                        {esito && (
                            <div style={{ marginTop: 14, padding: 12, borderRadius: 8, background: 'var(--success-soft)', border: '1px solid #6ee7b7', color: 'var(--success)', fontSize: 13, fontWeight: 600 }}>
                                {esito}
                            </div>
                        )}
                    </>
                )}
            </div>
            {confermaElimina && (
                <div onClick={(e) => e.stopPropagation()}>
                    <ConfirmModal
                        danger
                        confirmLabel="Elimina"
                        message={`Eliminare dall'agenda tutti gli appuntamenti importati da Google${nomeScelto ? ` dal calendario «${nomeScelto}»` : ''}? Gli eventi su Google Calendar non vengono toccati e potrai reimportarli. Gli appuntamenti creati nell'app restano.`}
                        onCancel={() => setConfermaElimina(false)}
                        onConfirm={eliminaImportati}
                    />
                </div>
            )}
        </div>
    );
}

export default ModaleGoogleCalendar;
