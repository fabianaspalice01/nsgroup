import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

// Calendari Google collegati all'Agenda (config/googleCalendar, scritto dalla funzione googleCalendar).
// calendarioDi(app) dà il calendario di un appuntamento: il suo se ancora collegato, altrimenti il principale.
export function useCalendariGoogle() {
  const [cfg, setCfg] = useState({ calendari: [], principale: '' });

  useEffect(() => onSnapshot(
    doc(db, 'config', 'googleCalendar'),
    (snap) => {
      const d = snap.exists() ? snap.data() : {};
      const calendari = Array.isArray(d.calendari) && d.calendari.length
        ? d.calendari
        : d.calendarId ? [{ id: d.calendarId, nome: 'Google Calendar', colore: '#2b6cb0' }] : [];
      setCfg({ calendari, principale: d.calendarId || '' });
    },
    () => setCfg({ calendari: [], principale: '' }),
  ), []);

  const calendarioDi = (app) => {
    const id = app?.calendario && cfg.calendari.some((c) => c.id === app.calendario) ? app.calendario : cfg.principale;
    return cfg.calendari.find((c) => c.id === id) || null;
  };

  return { ...cfg, calendarioDi };
}
