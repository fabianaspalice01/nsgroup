import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

// Per chi non è amministratore: true se un amministratore gli ha condiviso almeno una cartella Dropbox
// (dropbox_permessi/<email>). Serve a mostrare la voce «Archivio Dropbox» nel menu solo quando serve.
export function useCartelleDropbox(userData) {
  const email = userData?.ruolo && userData.ruolo !== 'admin' ? (userData.email || '').toLowerCase() : '';
  const [stato, setStato] = useState({ email: '', ha: false });

  useEffect(() => {
    if (!email) return undefined;
    return onSnapshot(
      doc(db, 'dropbox_permessi', email),
      (snap) => setStato({ email, ha: snap.exists() && (snap.data().cartelle || []).length > 0 }),
      () => setStato({ email, ha: false }),
    );
  }, [email]);

  return !!email && stato.email === email && stato.ha;
}
