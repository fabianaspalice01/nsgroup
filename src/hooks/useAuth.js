import { useState, useEffect } from 'react';
import { auth, db } from '../firebase';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { collection, query, where, getDocs, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import toast from 'react-hot-toast';

// Scheda dell'utente in «users». Firebase restituisce l'email sempre in minuscolo, ma le schede create in passato
// la tengono come era stata scritta (es. con la maiuscola iniziale messa dal telefono): se la ricerca esatta non
// trova nulla si confronta senza maiuscole e spazi, e si corregge la scheda così la volta dopo si trova subito.
async function trovaUtente(email) {
  const esatta = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
  if (!esatta.empty) return esatta.docs[0];
  const norm = (x) => String(x || '').trim().toLowerCase();
  let tutte;
  try { tutte = await getDocs(collection(db, 'users')); } catch { return null; } // il manutentore legge solo la propria
  const trovata = tutte.docs.find((d) => norm(d.data().email) === norm(email));
  if (trovata) updateDoc(trovata.ref, { email: norm(email) }).catch(() => {});
  return trovata || null;
}

export function useAuth() {
  const [user, setUser] = useState(null);
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // dopo il login si resta in ascolto del proprio utente: le pagine scelte da un amministratore
    // (e una disattivazione) valgono subito, senza dover rientrare
    let smettiDiAscoltare = () => {};
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      smettiDiAscoltare();
      smettiDiAscoltare = () => {};
      if (firebaseUser) {
        try {
          const userDoc = await trovaUtente(firebaseUser.email);

          if (userDoc) {
            const data = { id: userDoc.id, ...userDoc.data() };

            // l'account azienda è dismesso: non entra più
            const ruoloValido = ['admin', 'operatore', 'consulente', 'manutentore'].includes(data.ruolo);
            if (!ruoloValido) {
              setUser(null);
              setUserData(null);
              toast.error('Accesso non autorizzato.');
              await signOut(auth);
              setLoading(false);
              return;
            }

            if (!data.attivo) {
              toast.error("Il tuo account è stato disattivato. Contatta l'amministratore.");
              await signOut(auth);
              setLoading(false);
              return;
            }

            setUser(firebaseUser);
            setUserData(data);
            smettiDiAscoltare = onSnapshot(doc(db, 'users', userDoc.id), (snapUtente) => {
              if (!snapUtente.exists()) return;
              const nuovo = snapUtente.data();
              if (!nuovo.attivo) {
                toast.error("Il tuo account è stato disattivato. Contatta l'amministratore.");
                signOut(auth);
                return;
              }
              // si aggiornano solo le pagine nascoste, e solo se cambiano: altri campi (es. il token delle
              // notifiche) cambiano spesso e farebbero ripartire i caricamenti che dipendono dall'utente
              const pagine = Array.isArray(nuovo.pagineNascoste) ? nuovo.pagineNascoste : [];
              setUserData((prima) => {
                if (!prima || JSON.stringify(prima.pagineNascoste || []) === JSON.stringify(pagine)) return prima;
                return { ...prima, pagineNascoste: pagine };
              });
            }, () => {});
          } else {
            toast.error('Utente non autorizzato');
            await signOut(auth);
          }
        } catch (error) {
          toast.error('Errore nel caricamento dati utente');
          console.error(error);
        }
      } else {
        setUser(null);
        setUserData(null);
      }
      setLoading(false);
    });

    return () => { smettiDiAscoltare(); unsubscribe(); };
  }, []);

  const login = async (email, password) => {
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      if (error.code === 'auth/invalid-credential') throw new Error('Email o password non corretti');
      if (error.code === 'auth/too-many-requests') throw new Error('Troppi tentativi. Riprova più tardi');
      throw new Error('Errore durante il login');
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return { user, userData, loading, login, logout };
}
