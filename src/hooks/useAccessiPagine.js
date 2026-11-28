import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

// Pagine scelte da un amministratore per l'utente (accessi_pagine/<email>), in tempo reale.
// null = nessuna scelta salvata (valgono le pagine predefinite del ruolo).
export function useAccessiPagine(userData) {
  const email = (userData?.email || '').toLowerCase();
  const [stato, setStato] = useState({ email: '', pagine: null });

  useEffect(() => {
    if (!email) return undefined;
    return onSnapshot(
      doc(db, 'accessi_pagine', email),
      (snap) => setStato({ email, pagine: snap.exists() && Array.isArray(snap.data().pagine) ? snap.data().pagine : null }),
      () => setStato({ email, pagine: null }),
    );
  }, [email]);

  return stato.email === email ? stato.pagine : null;
}
