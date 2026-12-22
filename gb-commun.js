// GreenBridge - fonctions communes (page client + atelier)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js?v=3";

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

export const MOIS = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];
export const moisTxt = (a, m) => MOIS[m - 1] + " " + a;

// Numero de serie : CODE-AAMM-NNN (ex. 10K-2612-001, GW-2701-014)
export function serie(s) {
  const v = String(s || "").trim().toUpperCase();
  const m = /^([A-Z0-9]{2,6})-(\d{2})(\d{2})-(\d{3,4})$/.exec(v);
  if (!m || +m[3] < 1 || +m[3] > 12) return null;
  return { serie: v, modele: m[1], annee: 2000 + +m[2], mois: +m[3] };
}

// valeurs de depart (ecrites dans votre base au premier passage dans l'atelier)
export const PRODUITS_DEFAUT = {
  "10K": { nom: "GreenBridge 10 000", categorie: "Powerbank", capacite_txt: "10 000 mAh", format: "18650", nb_cellules: 3, montage: "P", garantie_mois: 12, actif: true, ordre: 1 },
  "12K": { nom: "GreenBridge 12 000", categorie: "Powerbank", capacite_txt: "12 000 mAh", format: "18650", nb_cellules: 4, montage: "P", garantie_mois: 12, actif: true, ordre: 2 },
  "20K": { nom: "GreenBridge 20 000", categorie: "Powerbank", capacite_txt: "20 000 mAh", format: "18650", nb_cellules: 6, montage: "P", garantie_mois: 12, actif: true, ordre: 3 },
};
export const FORMATS_DEFAUT = {
  "18650":     { nom: "18650", chimie: "Li-ion", ir_max: 60, pct_a: 90, pct_b: 80, ecart_cap: 8, ecart_ir: 15, ordre: 1 },
  "21700":     { nom: "21700", chimie: "Li-ion", ir_max: 45, pct_a: 90, pct_b: 80, ecart_cap: 8, ecart_ir: 12, ordre: 2 },
  "LFP-32700": { nom: "LiFePO4 32700", chimie: "LiFePO4", ir_max: 15, pct_a: 92, pct_b: 85, ecart_cap: 5, ecart_ir: 5, ordre: 3 },
  "LFP-PRISM": { nom: "LiFePO4 prismatique", chimie: "LiFePO4", ir_max: 3, pct_a: 92, pct_b: 85, ecart_cap: 5, ecart_ir: 1, ordre: 4 },
};

// Tri d'une cellule : A / B / Rebut (capacite mesuree vs annoncee, resistance vs seuil du format)
export function pct(c) { return c.cap_nominale > 0 ? c.capacite / c.cap_nominale * 100 : null; }
export function grade(c, formats) {
  if (c.rebut) return "Rebut";
  const f = formats[c.format]; if (!f) return "?";
  const p = pct(c), ir = +c.resistance;
  if (p === null) return ir <= f.ir_max ? "A" : ir <= f.ir_max * 1.25 ? "B" : "Rebut";
  if (p >= f.pct_a && ir <= f.ir_max) return "A";
  if (p >= f.pct_b && ir <= f.ir_max * 1.25) return "B";
  return "Rebut";
}

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const nf = (v, d = 0) => v === null || v === undefined || v === "" || isNaN(v) ? "—" : Number(v).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
export const aujourdhui = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

// ---------- connexion : afficher le mot de passe, majuscules, messages clairs, mot de passe oublie ----------
const OEIL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const OEIL_BARRE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4.2M6.6 6.6A17 17 0 002 12s3.5 7 10 7a9.6 9.6 0 005.4-1.6M9.9 9.9a3 3 0 004.2 4.2"/></svg>';
const MSG_AUTH = { "auth/invalid-credential": "E-mail ou mot de passe incorrect. Vérifiez les majuscules, ou touchez l'œil pour voir ce que vous tapez.",
  "auth/wrong-password": "Mot de passe incorrect.", "auth/user-not-found": "Aucun compte avec cet e-mail.", "auth/invalid-email": "Cet e-mail n'est pas valide.",
  "auth/user-disabled": "Ce compte est désactivé. Contactez l'administrateur.", "auth/too-many-requests": "Trop d'essais : le compte est bloqué quelques minutes. Attendez, ou touchez « Mot de passe oublié ? ».",
  "auth/network-request-failed": "Pas de connexion internet. Vérifiez le réseau puis réessayez." };
export function connexion() {
  const $ = id => document.getElementById(id), em = $("em"), mdp = $("mdp"), err = $("loginErr"), b = $("bLogin"), voir = $("bVoir"), maj = $("maj"), oubli = $("bOubli");
  em.setAttribute("autocapitalize", "off"); em.setAttribute("spellcheck", "false"); mdp.setAttribute("autocapitalize", "off"); mdp.setAttribute("autocorrect", "off"); mdp.setAttribute("spellcheck", "false");
  if (voir) { voir.innerHTML = OEIL; voir.onclick = () => { const v = mdp.type === "password"; mdp.type = v ? "text" : "password"; voir.innerHTML = v ? OEIL_BARRE : OEIL; voir.setAttribute("aria-label", v ? "Masquer le mot de passe" : "Afficher le mot de passe"); voir.setAttribute("aria-pressed", v); mdp.focus(); }; }
  const majs = e => { if (maj && e.getModifierState) maj.hidden = !e.getModifierState("CapsLock"); }; mdp.addEventListener("keyup", majs); mdp.addEventListener("keydown", majs);
  $("fLogin").addEventListener("submit", async e => {
    e.preventDefault(); b.disabled = true; err.textContent = ""; err.style.color = "";
    try { await signInWithEmailAndPassword(auth, em.value.trim().toLowerCase(), mdp.value); }
    catch (x) { err.textContent = MSG_AUTH[x.code] || "Connexion impossible : " + (x.message || x); }
    b.disabled = false;
  });
  if (oubli) oubli.onclick = async () => {
    const e = em.value.trim().toLowerCase(); if (!e) { err.textContent = "Tapez d'abord votre e-mail, puis touchez « Mot de passe oublié ? »."; em.focus(); return; }
    try { await sendPasswordResetEmail(auth, e); err.style.color = "var(--vert3, #1E7A46)"; err.textContent = "C'est envoyé : ouvrez l'e-mail reçu à " + e + " (regardez aussi les spams) et choisissez un nouveau mot de passe."; }
    catch (x) { err.style.color = ""; err.textContent = MSG_AUTH[x.code] || "Envoi impossible : " + (x.message || x); }
  };
}
