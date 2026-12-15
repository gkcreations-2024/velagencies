/* ═══════════════════════════════════════════════════════════════
   FIREBASE CONFIG — Vel Agencies (admin panel)
   ───────────────────────────────────────────────────────────────
   MUST be the exact same values as frontend/js/firebase-config.js —
   both the public site and the admin panel talk to the same
   Firebase project.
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
const db = typeof firebase.firestore === 'function' ? firebase.firestore() : null;
const auth = firebase.auth();
