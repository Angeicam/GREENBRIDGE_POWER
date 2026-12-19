// GreenBridge - fonctions communes (page client + atelier)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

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
