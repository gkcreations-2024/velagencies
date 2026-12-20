/* ═══════════════════════════════════════════════════════════════
   CLOUDINARY CONFIG — Vel Agencies (public site)
   ───────────────────────────────────────────────────────────────
   The public site only displays Cloudinary image URLs stored in
   MongoDB Atlas (or /api/media/* image URLs served from the API),
   so it does not need any upload credentials.

   CLOUD_NAME is only used to build lightweight, on-the-fly resized
   thumbnails via Cloudinary's URL transformation syntax — see
   cloudinaryThumb() in js/main.js.
═══════════════════════════════════════════════════════════════ */
const CLOUDINARY_CLOUD_NAME = "tci2igsn";
