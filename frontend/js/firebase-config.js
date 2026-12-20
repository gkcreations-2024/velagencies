/* ═══════════════════════════════════════════════════════════════
   FIREBASE CONFIG — Vel Agencies (reference copy)
   ───────────────────────────────────────────────────────────────
   Matches frontend/admin/js/firebase-config.js and backend
   FIREBASE_PROJECT_ID ("velagencies-ffdf4").
   Note: Public storefront uses REST APIs backed by MongoDB Atlas;
   Firebase is used for Admin Authentication in /admin/.
═══════════════════════════════════════════════════════════════ */
const firebaseConfig = {
  apiKey: "AIzaSyAgu2W8WoG7U4NgbCvHDVuadXtSFNU1SNk",
  authDomain: "velagencies-ffdf4.firebaseapp.com",
  projectId: "velagencies-ffdf4",
  storageBucket: "velagencies-ffdf4.firebasestorage.app",
  messagingSenderId: "473143164142",
  appId: "1:473143164142:web:ef935a1a0f30e0eb3b87ff",
  measurementId: "G-3B977W5R2G"
};

if (typeof firebase !== 'undefined' && firebase.initializeApp) {
  firebase.initializeApp(firebaseConfig);
}
const db = typeof firebase !== 'undefined' && typeof firebase.firestore === 'function' ? firebase.firestore() : null;
