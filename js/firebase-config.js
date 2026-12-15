/* ═══════════════════════════════════════════════════════════════
   FIREBASE CONFIG — Vel Agencies (public site)
   ───────────────────────────────────────────────────────────────
   Replace the values below with the ones from your own Firebase
   project: Firebase Console → Project settings → General →
   "Your apps" → Web app → SDK setup and configuration → Config.

   This same file (with the same values) also lives in
   admin/js/firebase-config.js — keep both copies in sync.

   These values are safe to expose in client-side code; Firebase
   security is enforced by firestore.rules (see /backend), not by
   hiding this config.
═══════════════════════════════════════════════════════════════ */
const firebaseConfig = {
  apiKey: "AIzaSyA7QO30HB0ltNONH7OO7itj0BP3fmkvdZw",
  authDomain: "velagencies-adc0b.firebaseapp.com",
  projectId: "velagencies-adc0b",
  storageBucket: "velagencies-adc0b.firebasestorage.app",
  messagingSenderId: "413937152577",
  appId: "1:413937152577:web:509231294dbeea715b8cc0",
  measurementId: "G-57SBFF3J7J"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
