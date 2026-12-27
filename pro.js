// GreenBridge PRO : caisse, ventes, credits, stock, produits et prix, depenses, apports, associes, rapports, reglages
import { collection, doc, getDoc, getDocs, query, where, orderBy, limit, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { setDoc, updateDoc, deleteDoc, runTransaction, writeBatch, demarrerJournal, pageVue, surEcriture } from "./journal.js?v=4";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { db, auth, serie, esc, nf, aujourdhui, MOIS , connexion } from "./gb-commun.js?v=3";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const CFG_DEFAUT = {
  nom: "GreenBridge Technologies", slogan: "Énergie fiable, conçue à Abidjan", adresse: "Abatta, Abidjan · Côte d'Ivoire", tel: "01 72 61 15 37",
  site: "www.greenbridge-technologies.com", rccm: "", cc: "", forme: "", capital: "", siege: "", regime: "", centre_impots: "", tva: 18, mentions: "", pied: "Merci pour votre confiance ! Conservez ce reçu : il fait office de garantie.",
  taux: 655.957, emplacements: ["Boutique Abatta", "Sénégal", "France"], emplacement_defaut: "Boutique Abatta",
  modes: ["Espèces", "Wave", "Orange Money", "MTN MoMo", "Moov Money", "Virement / carte"], associes: ["Ange", "Ibrahima", "Sidya", "Kelly"],
  pays: ["Côte d'Ivoire", "Sénégal", "Autres"],
  categories_depenses: ["Achat marchandises / composants", "Powerbank TELEPHONE", "Batterie LIFEPO4", "Powerbank WIFI", "Powerbank ORDINATEUR", "Powerbank TELEVISION", "Powerbank FRIGO", "Transport Logistique", "Exploitation", "Administratif", "Divers"],
  categories_apports: ["Achat_marchandises", "Transport_logistique", "Société_administration", "Exploitation", "Divers", "Apport en capital"],
  charges_fixes: [{ poste: "Bureau / local", montant: 120000 }, { poste: "Électricité", montant: 40000 }, { poste: "Eau", montant: 10000 }, { poste: "Salaire (1 employé)", montant: 160000 },
    { poste: "Charges patronales CNPS", montant: 34000 }, { poste: "Transport personnel", montant: 100000 }, { poste: "Wifi, téléphone, divers", montant: 50000 }],
};
const ROLES = { associe: "Associé", vendeur: "Vendeur", technicien: "Technicien" };
const STATUTS = { payee: ["Payée", ""], credit: ["À solder", "or"], commande: ["Commande", "bleu"], annulee: ["Annulée", "gris"] };

const $ = id => document.getElementById(id), V = $("vue");
let MOI = {}, CFG = { ...CFG_DEFAUT }, P = {}, C = {}, STK = {}, PH = null, ACH = [], OBJ = { ca_mensuel: 0, marge_pct: 35, reserve_mois: 3, produits: {} };
const MEM = (() => { try { return JSON.parse(localStorage.getItem("gb_pro") || "{}"); } catch (e) { return {}; } })();
const garder = () => { try { localStorage.setItem("gb_pro", JSON.stringify(MEM)); } catch (e) {} };
const A = () => MOI.role === "associe";
const F = v => nf(Math.round(+v || 0)) + " F";
const num = v => { v = String(v ?? "").replace(",", ".").replace(/\s/g, ""); return v === "" || isNaN(v) ? null : +v; };

// ---- Montants lisibles : 200000 -> « 200 000 » pendant la saisie (num() enleve les espaces)
const espacer = v => { v = String(v ?? ""); const neg = /^\s*-/.test(v); v = v.replace(/[^\d.,]/g, ""); const i = v.search(/[.,]/);
  const e = (i < 0 ? v : v.slice(0, i)).replace(/\B(?=(\d{3})+(?!\d))/g, " "), d = i < 0 ? "" : "," + v.slice(i + 1).replace(/[.,]/g, ""); return (neg ? "-" : "") + e + d; };
const CHIFFRE = 'input[inputmode="numeric"]:not([data-brut]),input[inputmode="decimal"]:not([data-brut])';
document.addEventListener("input", ev => { const x = ev.target; if (!x.matches?.(CHIFFRE)) return;
  const avant = x.value.slice(0, x.selectionStart ?? x.value.length).replace(/[^\d.,-]/g, "").length, nv = espacer(x.value); if (nv === x.value) return;
  x.value = nv; let p = 0, n = 0; while (p < nv.length && n < avant) { if (/[\d.,-]/.test(nv[p])) n++; p++; } try { x.setSelectionRange(p, p); } catch {} }, true);
const espacerTout = r => r.querySelectorAll?.(CHIFFRE).forEach(x => { if (x !== document.activeElement && x.value) { const nv = espacer(x.value); if (nv !== x.value) x.value = nv; } });
document.addEventListener("focusout", ev => { if (ev.target.matches?.(CHIFFRE) && ev.target.value) ev.target.value = espacer(ev.target.value); }, true);
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && espacerTout(n)))).observe(document.documentElement, { childList: true, subtree: true });
const cleMois = d => (d || "").slice(0, 7);
const moisDe = k => MOIS[+k.slice(5, 7) - 1] + " " + k.slice(0, 4);
const moisCourt = k => MOIS[+k.slice(5, 7) - 1].slice(0, 4).replace(/\.$/, "") + ". " + k.slice(2, 4);
const moisSuivant = k => { let [a, m] = k.split("-").map(Number); m++; if (m > 12) { m = 1; a++; } return a + "-" + String(m).padStart(2, "0"); };
const moisPrecedent = k => { let [a, m] = k.split("-").map(Number); m--; if (m < 1) { m = 12; a--; } return a + "-" + String(m).padStart(2, "0"); };
const dateFr = d => d ? new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";
const tri = o => Object.values(o).sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99) || a.nom.localeCompare(b.nom));
const enVente = () => tri(P).filter(p => p.en_vente !== false && (p.prix_vente > 0 || p.en_vente));
const stockDe = (code, emp) => { const q = STK[code]?.q || {}; return emp ? (q[emp] || 0) : Object.values(q).reduce((a, b) => a + b, 0); };
// coques sans cellules (vide), detail par option (v), cellules par piece
const videDe = (code, emp) => { const q = STK[code]?.vide || {}; return emp ? (q[emp] || 0) : Object.values(q).reduce((a, b) => a + b, 0); };
const aOptions = p => !!(p?.puissances?.length || p?.coloris?.length);
const libVar = (pu, co) => [pu, co].filter(Boolean).join(" · ");
const varsDe = (code, emp) => Object.entries(STK[code]?.v || {}).map(([k, q]) => [k, emp ? (q[emp] || 0) : Object.values(q).reduce((a, b) => a + b, 0)]).filter(([, n]) => n > 0);
const PUISSANCES = ["Charge rapide 22,5 W", "Charge standard 10–15 W"];
function cellsDe(code) {
  const p = P[code] || {}; if (+p.cellules) return { n: +p.cellules, comp: p.cellule_comp || "" };
  const ls = (NOM[code]?.lignes || []).filter(l => (COMP[l.comp]?.categorie || "") === "Cellules");
  if (ls.length) return { n: ls.reduce((s, l) => s + (+l.qte || 0), 0), comp: ls[0].comp };
  return { n: +C[code]?.nb_cellules || 0, comp: "" };
}
const etatStock = s => { const d = s && s.exists() ? s.data() : {}; return { q: { ...(d.q || {}) }, vide: { ...(d.vide || {}) }, depot: { ...(d.depot || {}) }, v: JSON.parse(JSON.stringify(d.v || {})) }; };
const ecrireStock = (tx, code, st) => { tx.set(doc(db, "stocks", code), st, { merge: true }); STK[code] = st; };
const ajVar = (st, lib, emp, n, seulementSiDispo) => { if (!lib) return; const m = st.v[lib] = st.v[lib] || {}; if (seulementSiDispo && n < 0) n = -Math.min(-n, Math.max(0, m[emp] || 0)); m[emp] = (m[emp] || 0) + n; };
const cellComps = () => Object.values(COMP).filter(x => (x.categorie || "") === "Cellules").sort((a, b) => a.nom.localeCompare(b.nom));
const nouvelId = p => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
// prix de revient : meme formule que le fichier Excel « Prix de Ventes »
// ---------------------------------------------------------------- MOTEUR DE COUTS (transparent)
// coût rendu d'une ligne d'achat = prix unitaire converti + frais locaux / unité + part du transport de son envoi
// prix d'achat unitaire d'un article = moyenne PONDÉRÉE par les quantités de ses coûts rendus
// prix de revient d'un produit = achat du produit / kit (s'il est acheté) + Σ composants de la nomenclature + main d'œuvre + autres
const CATS_COMP = ["Cellules", "Électronique", "Boîtiers", "Impression 3D", "Connectique et câbles", "Emballage et étiquettes", "Batteries et BMS", "Solaire et onduleurs", "Consommables", "Autre"];
const MODES_ENVOI = ["Avion", "Bateau", "Route", "Coursier express", "Bagage accompagné"];
const BASES = { poids: "au poids", valeur: "à la valeur", quantite: "à la quantité" };
const FRAIS_ENVOI = ["Fret", "Douane et taxes", "Transit / dédouanement", "Assurance", "Transport local", "Autre"];
const MODE_ACHAT = { pondere: "achats du mois, moyenne pondérée par les quantités", simple: "achats du mois, moyenne simple (quantités à compléter)", manuel: "prix saisi à la main, valable à partir de sa date", reference: "prix de référence (sans date)", aucun: "aucun prix" };
// libelle court du prix retenu
const libPrix = p => !p ? "" : p.mode === "manuel" ? "saisi · depuis le " + dateFr(p.date) : p.mode === "reference" ? "prix de référence" : `achat ${moisCourt(p.date.slice(0, 7))} · ${p.nlot} ligne${p.nlot > 1 ? "s" : ""}`;
let COMP = {}, ENV = {}, NOM = {}, CONSO = [];
const typeA = a => a.type || (COMP[a.code] ? "composant" : "produit");
const nomArticle = (type, code) => type === "composant" ? (COMP[code]?.nom || code) : (P[code]?.nom || code);
const taux = () => CFG.taux || 655.957;
const enF = (v, devise, t) => (+v || 0) * (devise === "EUR" ? (t || taux()) : 1);
const convTexte = (v, dv) => !v ? "" : dv === "EUR" ? `${nf(v, 2)} € = <b>${F(v * taux())}</b>` : `${F(v)} ≈ <b>${nf(v / taux(), 2)} €</b>`;
const devisePref = () => MEM.devise || "FCFA", retenirDevise = dv => { if (dv && MEM.devise !== dv) { MEM.devise = dv; garder(); } };
const fraisEnvoi = e => (e?.frais || []).reduce((s, f) => s + enF(f.montant, f.devise), 0);
const poidsLigne = a => (+a.poids_g || (typeA(a) === "composant" ? +COMP[a.code]?.poids_g : +P[a.code]?.poids_g) || 0);
function baseEnvoi(e, a) { return e.base === "poids" ? a.qte * poidsLigne(a) : e.base === "quantite" ? a.qte : a.qte * enF(a.pu, a.devise, a.taux); }
const forfaitMode = () => CFG.transport_mode === "forfait";
const forfaitT = (type, code) => !forfaitMode() ? 0 : +(type === "composant" ? COMP[code]?.transport_u : C[code]?.transport_u) || 0;
function partTransport(a) {           // F par unité (mode "envois" seulement)
  if (forfaitMode()) return 0;
  const e = a.envoi && ENV[a.envoi]; if (!e || !(a.qte > 0)) return 0;
  const L = ACH.filter(x => x.envoi === a.envoi && x.qte > 0), S = L.reduce((s, x) => s + baseEnvoi(e, x), 0);
  return S ? fraisEnvoi(e) * baseEnvoi(e, a) / S / a.qte : 0;
}
const coutRendu = a => a.pu !== undefined && a.pu !== null ? enF(a.pu, a.devise, a.taux) + (+a.frais_u || 0) + partTransport(a) : (+a.cout_u || 0);
// Prix dans le temps : chaque mois d'achat donne un prix (moyenne pondérée du mois) et chaque prix saisi à la main
// est valable à partir de sa date. À une date D, on retient le DERNIER prix connu à cette date :
// les ventes anciennes gardent le coût de leur époque, les marges restent justes dans le temps.
function pointsPrix(type, code) {
  const L = ACH.filter(a => a.code === code && typeA(a) === type).map(a => ({ ...a, cu: coutRendu(a) })).filter(a => a.cu > 0).sort((a, b) => a.date.localeCompare(b.date));
  const parMois = {}; for (const a of L) (parMois[a.date.slice(0, 7)] = parMois[a.date.slice(0, 7)] || []).push(a);
  const pts = Object.values(parMois).map(g => { const q = g.filter(a => a.qte > 0), n = q.reduce((s, a) => s + a.qte, 0);
    return { date: g[g.length - 1].date, prix: n ? q.reduce((s, a) => s + a.cu * a.qte, 0) / n : g.reduce((s, a) => s + a.cu, 0) / g.length, mode: n ? "pondere" : "simple", nlot: g.length, qte: n, lignes: g }; });
  const hist = type === "composant" ? COMP[code]?.prix_hist : C[code]?.prix_hist;
  for (const h of hist || []) if (+h.prix > 0 && h.date) pts.push({ date: h.date, prix: +h.prix, mode: "manuel", nlot: 0, qte: 0, note: h.note || "", eur: h.eur || null, lignes: [] });
  return { pts: pts.sort((a, b) => a.date.localeCompare(b.date) || (a.mode === "manuel") - (b.mode === "manuel")), L };
}
function prixArticle(type, code, D) {
  D = D || aujourdhui(); const { pts, L } = pointsPrix(type, code), t = forfaitT(type, code);
  const mm = L.length ? { min: Math.min(...L.map(a => a.cu)), max: Math.max(...L.map(a => a.cu)) } : {}, dernier = L[L.length - 1] || null;
  if (pts.length) { const avant = pts.filter(x => x.date <= D), pt = avant.length ? avant[avant.length - 1] : pts[0];
    return { f: pt.prix + t, base: pt.prix, transport: t, mode: pt.mode, date: pt.date, nlot: pt.nlot, n: L.length, qte: pt.qte, dernier, ...mm, lignes: L, points: pts, avantPremier: !avant.length }; }
  const ref = type === "composant" ? +COMP[code]?.prix_ref : +C[code]?.achat_eur * taux();
  return ref ? { f: ref + t, base: ref, transport: t, mode: "reference", date: "", nlot: 0, n: 0, qte: 0, dernier: null, lignes: [], points: [] } : null;
}
const achatU = (code, D) => prixArticle("produit", code, D);
// fiche de coût détaillée d'un produit
function ficheCout(code, D) {
  const n = NOM[code], c = C[code] || {}, lignes = [], kit = n?.sans_kit ? null : achatU(code, D);
  if (kit) lignes.push({ lib: n?.kit_lib || "Produit / kit acheté", type: "produit", code, qte: 1, pu: kit.f, src: kit, total: kit.f });
  if (n && (n.lignes || []).length) {
    for (const l of n.lignes) { const p = prixArticle("composant", l.comp, D); lignes.push({ lib: COMP[l.comp]?.nom || l.comp, type: "composant", code: l.comp, qte: +l.qte || 0, pu: p ? p.f : 0, src: p, total: (+l.qte || 0) * (p ? p.f : 0) }); }
    if (+n.mo) lignes.push({ lib: "Main d'œuvre / assemblage", type: "mo", qte: 1, pu: +n.mo, total: +n.mo });
    if (+n.autres) lignes.push({ lib: n.autres_lib || "Autres frais par unité", type: "autre", qte: 1, pu: +n.autres, total: +n.autres });
  } else if (+c.nb_cellules) {          // ancien calcul (avant nomenclature)
    lignes.push({ lib: "Cellules (" + c.nb_cellules + " × " + nf(c.cout_cellule_eur, 2) + " €)", type: "autre", qte: +c.nb_cellules, pu: enF(c.cout_cellule_eur, "EUR"), total: +c.nb_cellules * enF(c.cout_cellule_eur, "EUR") });
    if (+c.autres_fcfa) lignes.push({ lib: "Autres frais", type: "autre", qte: 1, pu: +c.autres_fcfa, total: +c.autres_fcfa });
  }
  const total = lignes.reduce((s, l) => s + l.total, 0), manque = lignes.filter(l => l.type === "composant" && !l.src);
  return { lignes, total, manque, complet: lignes.length > 0 && !manque.length };
}
function revient(code, D) { const f = ficheCout(code, D); return f.lignes.length ? Math.round(f.total) : null; }
const margeCible = code => (NOM[code]?.marge ?? C[code]?.marge ?? (OBJ.marge_pct ? OBJ.marge_pct / 100 : 0.35));
function conseille(code) { const r = revient(code); return r === null ? null : Math.ceil(r * (1 + +margeCible(code)) / 50) * 50; }
// stock des composants = quantités reçues (envoi arrivé ou sans envoi) − consommations (production, atelier)
function stockComp(code) {
  const recu = ACH.filter(a => a.code === code && typeA(a) === "composant" && a.qte > 0 && a.source !== "import" && (!a.envoi || ENV[a.envoi]?.statut === "arrive")).reduce((s, a) => s + a.qte, 0);
  const enRoute = ACH.filter(a => a.code === code && typeA(a) === "composant" && a.qte > 0 && a.source !== "import" && a.envoi && ENV[a.envoi] && ENV[a.envoi].statut !== "arrive").reduce((s, a) => s + a.qte, 0);
  return { stock: recu + CONSO.filter(m => m.code === code).reduce((s, m) => s + m.qte, 0), enRoute };
}
const selectArticle = (sel, nameAttr = "art") => `<select name="${nameAttr}"><optgroup label="Produits (achetés finis ou en kit)">${tri(P).map(p => `<option value="produit|${esc(p.code)}" ${sel === "produit|" + p.code ? "selected" : ""}>${esc(p.nom)}</option>`).join("")}</optgroup>
  ${CATS_COMP.map(c => { const l = Object.values(COMP).filter(x => (x.categorie || "Autre") === c).sort((a, b) => a.nom.localeCompare(b.nom)); return l.length ? `<optgroup label="Composants · ${esc(c)}">${l.map(x => `<option value="composant|${esc(x.code)}" ${sel === "composant|" + x.code ? "selected" : ""}>${esc(x.nom)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select>`;

const I = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${({
  bord: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>', menu: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', caisse: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V5h10v4M7 14h2M11 14h2M15 14h2"/>',
  ventes: '<path d="M6 2l1.5 3h9L18 2M5 5h14l-1 15H6L5 5z"/><path d="M9 10a3 3 0 006 0"/>', credits: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stock: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>', produits: '<path d="M20 12l-8 8-9-9V3h8l9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  depenses: '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4"/>', associes: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14c3 0 5 2 5 5"/>',
  achats: '<path d="M3 4h2l2.5 11h11L21 7H7"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>', cible: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  rapports: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h7M9 17h7"/>', reglages: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  atelier: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', scan: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><path d="M7 12h10"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  sortir: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"/>', dl: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', ok: '<path d="M20 6L9 17l-5-5"/>',
  alerte: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18v.01"/>', impr: '<path d="M6 9V2h12v7M6 18H4v-7h16v7h-2"/><rect x="6" y="14" width="12" height="8"/>',
  retour: '<path d="M15 18l-6-6 6-6"/>', photo: '<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.5"/>', poubelle: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  wa: '<path d="M4 20l1.3-4A8 8 0 1112 20a8 8 0 01-3.9-1L4 20z"/>', cadenas: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
  transfert: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>', inventaire: '<path d="M9 4h6v3H9zM6 5H4v16h16V5h-2M8 12l2 2 4-4M8 17h8"/>',
})[n] || ""}</svg>`;

// ---------- interface ----------
let tT;
function toast(t, ko) { const e = $("toast"); e.textContent = t; e.className = "vu" + (ko ? " ko" : ""); clearTimeout(tT); tT = setTimeout(() => e.className = "", 3400); }
const dlg = $("dlg");
function convertisseur() {
  const d = fenetre(`<h2>Convertisseur € ⇄ F CFA</h2><p class="muted" style="margin:0 0 14px">Taux fixe officiel : 1 € = ${nf(taux(), 3)} F CFA. Il ne change jamais : toutes les pages convertissent automatiquement.</p>
    <div class="champs"><label>Euros (€)<input id="cvE" inputmode="decimal" autofocus></label><label>Francs CFA (F)<input id="cvF" inputmode="decimal"></label></div>
    <div class="pied"><button type="button" class="ghost" data-fermer>Fermer</button></div>`);
  const E = d.querySelector("#cvE"), Fc = d.querySelector("#cvF");
  E.oninput = () => { const v = num(E.value); Fc.value = v === null ? "" : espacer(String(Math.round(v * taux()))); };
  Fc.oninput = () => { const v = num(Fc.value); E.value = v === null ? "" : espacer((Math.round(v / taux() * 100) / 100).toFixed(2)); };
  E.focus();
}
function fenetre(html, fixe, large) { $("dlgC").innerHTML = html; dlg.dataset.fixe = fixe ? "1" : ""; dlg.style.width = large ? "min(1040px, calc(100% - 24px))" : ""; if (!dlg.open) dlg.showModal(); return $("dlgC"); }
const fermer = () => { dlg.close(); arreterCamera(); };
dlg.addEventListener("cancel", e => { if (dlg.dataset.fixe) e.preventDefault(); else arreterCamera(); });
dlg.addEventListener("click", e => { if (e.target === dlg && !dlg.dataset.fixe) fermer(); if (e.target.closest("[data-fermer]")) fermer(); });
const go = h => { if (location.hash === h) afficher(); else location.hash = h; };
const entete = (t, s, a = "") => `<div class="entete"><div><h1>${t}</h1>${s ? `<p>${s}</p>` : ""}</div><div class="actions">${a}</div></div>`;
const vide = (ic, t, s) => `<div class="vide">${I(ic)}<b>${t}</b>${s || ""}</div>`;
const puceStatut = s => { const [t, c] = STATUTS[s] || [s, "gris"]; return `<span class="puce ${c}">${t}</span>`; };
V.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); });
V.addEventListener("click", e => { const r = e.target.closest("[data-href]"); if (r && !e.target.closest("button,a,input,select")) go(r.dataset.href); });

// ---------- connexion et roles ----------
connexion();
$("bSortir").innerHTML = I("sortir");
for (const b of ["bSortir", "bSortir2"]) $(b).addEventListener("click", () => signOut(auth));
for (const b of ["bConv", "bConv2"]) $(b)?.addEventListener("click", convertisseur);

onAuthStateChanged(auth, async user => {
  $("login").hidden = !!user; $("app").hidden = !user; if (!user) return;
  try {
    const pr = await getDoc(doc(db, "profils", user.uid));
    const d = pr.exists() ? pr.data() : {};
    MOI = { uid: user.uid, email: user.email, nom: d.nom || user.email.split("@")[0], role: d.role || "", droits: d.droits || {}, admin: false };
    if (!MOI.role) return accesEnAttente(pr.exists());
    await chargerBase();
  } catch (e) { console.error(e); V.innerHTML = `<div class="card"><b>Connexion à la base impossible.</b><p class="muted">${esc(e.message)}</p></div>`; return; }
  demarrerJournal({ uid: MOI.uid, nom: MOI.nom, email: MOI.email }, "pro", () => (location.hash || "#/").slice(2).split("?")[0]);
  $("avatar").textContent = MOI.nom.slice(0, 1).toUpperCase(); $("moiNom").textContent = MOI.nom; $("moiRole").textContent = MOI.admin ? "Associé · administrateur" : (ROLES[MOI.role] || MOI.role);
  afficher();
  if (A()) verifierRapport();
});
async function accesEnAttente(existe) {
  $("menu").innerHTML = "";
  let proprio = null; try { proprio = await getDoc(doc(db, "config", "proprietaire")); } catch (e) {}
  if (proprio && !proprio.exists()) {      // tout premier lancement : le premier connecte devient associe
    V.innerHTML = `<div class="card verrou">${I("cadenas")}<h1 style="margin:10px 0">Premier lancement</h1><p>Aucun associé n'est encore enregistré. En continuant, <b>${esc(MOI.email)}</b> devient le premier associé, avec l'accès complet. Vous ajouterez ensuite les autres depuis Réglages › Équipe.</p>
      <label style="text-align:left;margin:16px 0">Votre prénom<input id="pn" value="${esc(MOI.nom)}"></label><button class="vif" id="bProp" style="width:100%">Devenir le premier associé</button></div>`;
    $("bProp").onclick = async () => {
      const b = writeBatch(db), nom = $("pn").value.trim() || MOI.nom;
      b.set(doc(db, "config", "proprietaire"), { uid: MOI.uid, email: MOI.email, le: new Date().toISOString() });
      b.set(doc(db, "profils", MOI.uid), { nom, email: MOI.email, role: "associe" }, { merge: true });
      await b.commit(); location.reload();
    };
    return;
  }
  if (!existe) { try { await setDoc(doc(db, "profils", MOI.uid), { nom: MOI.nom, email: MOI.email, role: "" }); } catch (e) {} }
  V.innerHTML = `<div class="card verrou">${I("cadenas")}<h1 style="margin:10px 0">Accès en attente</h1><p>Votre compte <b>${esc(MOI.email)}</b> est bien connecté, mais aucun rôle ne lui est encore attribué.</p><p class="muted">Demandez à un associé d'ouvrir Réglages › Équipe et de vous donner le rôle Vendeur, Technicien ou Associé.</p><button class="ghost" onclick="location.reload()">Actualiser</button></div>`;
}
// ---------- droits d'ecriture : le proprietaire a tout ; les autres demandent, onglet par onglet
const MODULES = { ventes: "Caisse, ventes et encaissements", stock: "Stock des produits", produits: "Produits, marges et nomenclatures", achats: "Achats, envois et composants", finances: "Dépenses et apports", reglages: "Réglages (société, objectifs, listes, import)", atelier: "Atelier (lots, tests, packs)" };
const PAGE_MOD = { caisse: "ventes", ventes: "ventes", vente: "ventes", credits: "ventes", revendeurs: "ventes", revendeur: "ventes", precommandes: "ventes", precommande: "ventes", stock: "stock", produits: "produits", produit: "produits", achats: "achats", depenses: "finances", reglages: "reglages" };
const peut = m => MOI.admin || !!MOI.droits?.[m] || (MOI.role === "vendeur" && ["ventes", "stock"].includes(m)) || (MOI.role === "technicien" && ["stock", "atelier"].includes(m));
let DEMANDES = [];
async function chargerBase() {
  try { const pr = await getDoc(doc(db, "config", "proprietaire")); MOI.admin = pr.exists() && pr.data().uid === MOI.uid; } catch (e) {}
  if (MOI.admin) { try { DEMANDES = (await getDocs(query(collection(db, "demandes"), where("statut", "==", "attente")))).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { DEMANDES = []; } }
  await compterAttentes();
  const [cfg, ps, st, cs] = await Promise.all([getDoc(doc(db, "config", "societe")), getDocs(collection(db, "produits")), getDocs(collection(db, "stocks")),
    A() ? getDocs(collection(db, "couts")) : Promise.resolve(null)]);
  CFG = { ...CFG_DEFAUT, ...(cfg.exists() ? cfg.data() : {}) };
  P = {}; ps.forEach(d => P[d.id] = { code: d.id, ...d.data() });
  STK = {}; st.forEach(d => STK[d.id] = d.data());
  C = {}; if (cs) cs.forEach(d => C[d.id] = d.data());
  if (A()) { const [ac, ob, co, en, no, mc] = await Promise.all([getDocs(collection(db, "achats")), getDoc(doc(db, "config", "objectifs")), getDocs(collection(db, "composants")), getDocs(collection(db, "envois")), getDocs(collection(db, "nomenclatures")), getDocs(collection(db, "mouvements_comp"))]);
    ACH = ac.docs.map(d => ({ id: d.id, ...d.data() })); OBJ = { ...OBJ, ...(ob.exists() ? ob.data() : {}) };
    COMP = {}; co.forEach(d => COMP[d.id] = { code: d.id, ...d.data() }); ENV = {}; en.forEach(d => ENV[d.id] = { id: d.id, ...d.data() });
    NOM = {}; no.forEach(d => NOM[d.id] = d.data()); CONSO = mc.docs.map(d => ({ id: d.id, ...d.data() })); }
}
async function compterAttentes() {
  if (MOI.admin) { try { VALID = (await getDocs(query(collection(db, "ventes"), where("validation", "==", "a_valider")))).docs.map(d => ({ id: d.id, ...d.data() })).filter(aValider); } catch (e) { VALID = []; } }
  if (["associe", "vendeur"].includes(MOI.role) || MOI.admin) { try { PRECO_N = (await getDocs(query(collection(db, "precommandes"), where("statut", "==", "attente")))).size; } catch (e) { PRECO_N = 0; } }
}
// Images du site (dossier /produits) utilisees tant qu'aucune photo n'est ajoutee dans la fiche produit
const IMG_SITE = ["ONLY", "MINI", "CORE", "PLUS", "ECO", "AFRIC", "PRO", "RECK", "WIRE", "WLESS", "TECH", "LAPP", "LAP", "WIFI", "LFP12", "V1", "V2", "V3"];
async function photos() { if (PH) return PH; PH = {}; (await getDocs(collection(db, "photos"))).forEach(d => PH[d.id] = d.data().data); IMG_SITE.forEach(c => { if (!PH[c]) PH[c] = `/produits/${c}.jpg?v=1`; });
  // produits crees avec un autre code : on retrouve la photo du site par le nom (GreenPro, GreenWireless, ...)
  const NOMS = { greencore: "CORE", greenmini: "MINI", greenpro: "PRO", greenwireless: "WLESS", greenwire: "WIRE", greeneco: "ECO", greenplus: "PLUS", greenafrica: "AFRIC", greenreck: "RECK", greentech: "TECH", greenonly: "ONLY", greenwifi: "WIFI", greenlaptop: "LAP", greenlaptopplus: "LAPP" };
  for (const p of Object.values(P)) { if (PH[p.code]) continue; const k = String(p.nom || "").toLowerCase().replace(/\+/g, "plus").normalize("NFD").replace(/[^a-z0-9]/g, ""); if (NOMS[k]) PH[p.code] = `/produits/${NOMS[k]}.jpg?v=1`; }
  return PH; }

// ---------- navigation ----------
const PAGES = [
  ["accueil", "Tableau de bord", "bord", ["associe"]], ["pilotage", "Pilotage et trésorerie", "cible", ["associe"]], ["caisse", "Caisse", "caisse", ["associe", "vendeur"]], ["ventes", "Ventes", "ventes", ["associe", "vendeur"]],
  ["credits", "À encaisser", "credits", ["associe", "vendeur"]], ["precommandes", "Précommandes", "achats", ["associe", "vendeur"]], ["revendeurs", "Revendeurs et dépôts", "associes", ["associe", "vendeur"]], ["stock", "Stock", "stock", ["associe", "vendeur", "technicien"]],
  ["produits", "Produits et marges", "produits", ["associe"]], ["achats", "Achats", "achats", ["associe"]], ["depenses", "Dépenses et apports", "depenses", ["associe"]], ["associes", "Associés", "associes", ["associe"]],
  ["rapports", "Rapports", "rapports", ["associe"]], ["journal", "Journal d'activité", "inventaire", ["associe"], "admin"], ["reglages", "Réglages", "reglages", ["associe"]]];
const pageVisible = p => p[3].includes(MOI.role) && (p[4] !== "admin" || MOI.admin);
let rapportDu = null;
// ---------- téléphone : barre d'onglets en bas + feuille « Plus »
const TAB_PREF = ["accueil", "caisse", "ventes", "stock", "atelier"];
function barreMobile(actif) {
  const vis = PAGES.filter(pageVisible), clefs = vis.map(p => p[0]);
  const tabs = TAB_PREF.filter(k => clefs.includes(k)).concat(clefs.filter(k => !TAB_PREF.includes(k))).slice(0, 4);
  const lib = k => ({ accueil: "Accueil", caisse: "Caisse", ventes: "Ventes", stock: "Stock" })[k] || vis.find(p => p[0] === k)[1];
  const badge = k => k === "ventes" && MOI.admin && VALID.length ? `<b class="pastille">${VALID.length}</b>` : "";
  const autres = vis.filter(p => !tabs.includes(p[0])), surPlus = actif && !tabs.includes(actif);
  const nb = (MOI.admin ? DEMANDES.length : 0) + PRECO_N + (rapportDu ? 1 : 0);
  $("tabbar").innerHTML = tabs.map(k => `<a href="#/${k}" class="${k === actif ? "on" : ""}">${I(vis.find(p => p[0] === k)[2])}<span>${lib(k)}</span>${badge(k)}</a>`).join("") +
    `<button type="button" id="tabPlus" class="${surPlus ? "on" : ""}">${I("menu")}<span>Plus</span>${nb ? `<b class="pastille">${nb}</b>` : ""}</button>`;
  $("feuille").innerHTML = `<div class="feuille-fond" data-fermer-f></div><div class="feuille-corps" role="dialog" aria-label="Toutes les rubriques"><div class="feuille-poignee"></div>
    <div class="feuille-moi"><div class="avatar">${esc(MOI.nom.slice(0, 1).toUpperCase())}</div><div><b>${esc(MOI.nom)}</b><span>${esc($("moiRole")?.textContent || "")}</span></div><button type="button" class="ghost petit" id="fSortir">Sortir</button></div>
    <div class="feuille-grille">${autres.map(([k, n, ic]) => `<a href="#/${k}" class="${k === actif ? "on" : ""}">${I(ic)}<span>${n}</span>${k === "precommandes" && PRECO_N ? `<b class="pastille">${PRECO_N}</b>` : ""}${k === "reglages" && MOI.admin && DEMANDES.length ? `<b class="pastille">${DEMANDES.length}</b>` : ""}${k === "rapports" && rapportDu ? '<b class="pastille">1</b>' : ""}</a>`).join("")}
      ${["associe", "technicien"].includes(MOI.role) ? `<a href="/atelier.html">${I("atelier")}<span>Atelier</span></a>` : ""}
      <button type="button" id="fConv">${I("achats")}<span>Convertir € ⇄ F</span></button></div></div>`;
  const ouvrir = o => { document.body.classList.toggle("feuille-ouverte", o); };
  $("tabPlus").onclick = () => ouvrir(!document.body.classList.contains("feuille-ouverte"));
  $("feuille").querySelectorAll("a,[data-fermer-f]").forEach(x => x.addEventListener("click", () => ouvrir(false)));
  $("fConv").onclick = () => { ouvrir(false); convertisseur(); };
  $("fSortir").onclick = () => signOut(auth);
}
function menu(actif) {
  if ($("tabbar")) barreMobile(actif);
  $("menu").innerHTML = PAGES.filter(pageVisible).map(([k, n, ic]) => `<a href="#/${k}" class="${k === actif ? "on" : ""}">${I(ic)}<span>${n}</span>${k === "rapports" && rapportDu ? '<b class="pastille">1</b>' : ""}${k === "ventes" && MOI.admin && VALID.length ? `<b class="pastille">${VALID.length}</b>` : ""}${k === "precommandes" && PRECO_N ? `<b class="pastille" style="background:var(--vert3)">${PRECO_N}</b>` : ""}${k === "reglages" && MOI.admin && DEMANDES.length ? `<b class="pastille">${DEMANDES.length}</b>` : ""}</a>`).join("")
    + (["associe", "technicien"].includes(MOI.role) ? `<div class="sep"></div><a href="/atelier.html" class="ext">${I("atelier")}<span>Atelier</span></a>` : "");
}
window.addEventListener("hashchange", afficher);
// téléphone : chaque cellule de tableau reçoit le nom de sa colonne (affiché en carte, voir pro.css)
function etiqueterTableaux(racine) {
  racine.querySelectorAll("table").forEach(t => { const th = [...t.querySelectorAll("thead th")].map(x => x.textContent.trim()); if (!th.length) return; t.classList.add("cartes");
    t.querySelectorAll("tbody tr").forEach(tr => [...tr.children].forEach((td, i) => { if (!td.hasAttribute("data-l")) td.setAttribute("data-l", th[i] || ""); })); });
}
new MutationObserver(() => { clearTimeout(window.__et); window.__et = setTimeout(() => { etiqueterTableaux(document); const o = document.querySelector(".onglets .on"); if (o && !o.dataset.vu) { o.dataset.vu = 1; o.scrollIntoView({ inline: "center", block: "nearest" }); } }, 60); }).observe(document.body, { childList: true, subtree: true });
async function afficher() {
  if (!MOI.role) return;
  let [, page = "", arg = ""] = (location.hash || "#/").split("/").map(decodeURIComponent); page = page.split("?")[0];
  const autorise = PAGES.filter(pageVisible).map(p => p[0]);
  const parent = { vente: "ventes", produit: "produits", associe: "associes", precommande: "precommandes", revendeur: "revendeurs" };
  if (parent[page] && !autorise.includes(parent[page])) page = "";
  if (!parent[page] && !autorise.includes(page)) page = autorise[0];
  menu(parent[page] || page); arreterCamera(); pageVue(page + (arg ? "/" + arg : ""));
  V.innerHTML = '<p class="charge">Chargement…</p>';
  try { await ({ accueil: vAccueil, pilotage: vPilotage, caisse: vCaisse, ventes: vVentes, vente: vVente, produit: vProduit, associe: vAssocie, achats: vAchats, credits: vCredits, journal: vJournal, precommandes: vPrecommandes, precommande: vPrecommande, revendeurs: vRevendeurs, revendeur: vRevendeur, stock: vStock, produits: vProduits, depenses: vDepenses, associes: vAssocies, rapports: vRapports, reglages: vReglages })[page](arg); }
  catch (e) { console.error(e); V.innerHTML = `<div class="card"><b>Une erreur est survenue.</b><p class="muted">${esc(e.message || e)}</p></div>`; }
  const mod = PAGE_MOD[page], lecture = mod && !peut(mod);
  document.body.classList.toggle("lecture", !!lecture); document.body.dataset.module = mod || "";
  if (lecture) V.insertAdjacentHTML("afterbegin", `<div class="alerte info" id="bandeauLecture" style="margin:0 0 16px;align-items:center;flex-wrap:wrap">${I("cadenas")}<div style="flex:1"><b>Lecture seule.</b> Vous pouvez consulter cette page, mais pas la modifier : « ${esc(MODULES[mod])} ». Seul l'administrateur peut vous donner ce droit.</div><button class="vif petit" data-lire id="bDemande">${I("plus")} Demander le droit d'écrire</button></div>`);
  if ($("bDemande")) $("bDemande").onclick = () => demanderDroit(mod);
  if (MOI.admin && VALID.length && page === "accueil") V.insertAdjacentHTML("afterbegin", `<div class="alerte info" style="margin:0 0 16px;border-left:4px solid var(--or)">${I("ventes")}<div><b>${VALID.length} vente(s) à valider</b> pour ${F(VALID.reduce((s, v) => s + v.total, 0))}${VALID.some(v => remiseDe(v) > 0) ? " · dont avec remise" : ""}. Elles ne comptent pas encore dans le chiffre d'affaires. <a href="#/ventes" data-valider="1">Voir et valider</a></div></div>`);
  if (MOI.admin && DEMANDES.length && page === "accueil") V.insertAdjacentHTML("afterbegin", `<div class="alerte info" style="margin:0 0 16px">${I("cadenas")}<div><b>${DEMANDES.length} demande(s) de droit d'écriture</b> en attente : ${DEMANDES.map(d => esc(d.nom) + " (" + esc(MODULES[d.module] || d.module) + ")").join(", ")}. <a href="#/reglages/equipe"><b>Répondre</b></a></div></div>`);
  window.scrollTo(0, 0);
}
// en lecture seule : on bloque l'enregistrement (formulaires et boutons d'action), on garde la navigation, les filtres et les exports
const AUTORISE = "[data-go],#bRap,#bPdfI,[data-mm],[data-lire],[data-o],[data-m],[data-pre],[data-pdf],[data-pdfs],[data-href],[data-fermer],[data-h],[data-c],#bX,#bPDF,#bTout,#bScan,#bFiche,.lien,.onglets button,.puces-filtre button,#bDemande,#bEnvoyerDemande";
function bloquer(e) {
  if (!document.body.classList.contains("lecture")) return;
  if (e.type === "submit") { if (e.target.id === "fDem") return; e.preventDefault(); e.stopImmediatePropagation(); toast("Lecture seule : demandez le droit d'écrire à l'administrateur.", 1); return; }
  const b = e.target.closest("button, .tuile, label.btn"); if (!b || b.closest(AUTORISE) || b.matches(AUTORISE)) return;
  if (b.type === "submit" && b.closest("form")?.id === "fDem") return;
  e.preventDefault(); e.stopImmediatePropagation(); toast("Lecture seule : demandez le droit d'écrire à l'administrateur.", 1);
}
for (const el of [V, $("dlgC")]) { el.addEventListener("click", bloquer, true); el.addEventListener("submit", bloquer, true); }
function demanderDroit(mod) {
  const d = fenetre(`<h2>Demander le droit d'écrire</h2><p class="muted" style="margin:0 0 14px">L'administrateur recevra votre demande dans Réglages › Équipe et pourra l'accorder onglet par onglet.</p>
    <form id="fDem"><div style="display:grid;gap:4px">${Object.entries(MODULES).map(([k, t]) => `<label class="case"><input type="checkbox" name="m" value="${k}" ${k === mod ? "checked" : ""} ${MOI.droits?.[k] ? "disabled" : ""}> ${t}${MOI.droits?.[k] ? ' <span class="puce">déjà accordé</span>' : ""}</label>`).join("")}</div>
    <label style="margin-top:12px">Pourquoi ? (facultatif)<input name="motif" placeholder="Ex. : je m'occupe des achats au Sénégal"></label>
    <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif" id="bEnvoyerDemande">Envoyer la demande</button></div></form>`);
  d.querySelector("#fDem").addEventListener("submit", async ev => { ev.preventDefault(); const ms = [...ev.target.querySelectorAll("[name=m]:checked")].map(x => x.value); if (!ms.length) return toast("Choisissez au moins un onglet.", 1);
    const b = writeBatch(db), now = new Date().toISOString();
    for (const m of ms) b.set(doc(db, "demandes", MOI.uid + "-" + m), { uid: MOI.uid, nom: MOI.nom, email: MOI.email, module: m, motif: ev.target.motif.value.trim(), le: now, statut: "attente" });
    await b.commit(); fermer(); toast("Demande envoyée à l'administrateur."); });
}

// ---------- donnees ----------
// Mémoire des lectures (5 min) : changer de page ou de période ne relit pas toute la base.
// Firebase gratuit = 50 000 lectures par jour ; toute écriture vide la mémoire de la collection concernée.
const CACHE = new Map(), TTL = 5 * 60 * 1000;
async function enCache(cle, col, f) { const c = CACHE.get(cle); if (c && Date.now() - c.t < TTL) return c.v.map(x => ({ ...x })); const v = await f(); CACHE.set(cle, { t: Date.now(), col, v }); return v.map(x => ({ ...x })); }
function invalider(col) { for (const [k, c] of CACHE) if (c.col === col) CACHE.delete(k); }
surEcriture(path => invalider(path.split("/")[0]));
const ventesDepuis = (deb, fin) => enCache("v:" + deb + ":" + (fin || ""), "ventes", async () => (await getDocs(fin ? query(collection(db, "ventes"), where("date", ">=", deb), where("date", "<", fin)) : query(collection(db, "ventes"), where("date", ">=", deb)))).docs.map(d => ({ id: d.id, ...d.data() })));
const toutes = col => enCache("t:" + col, col, async () => (await getDocs(collection(db, col))).docs.map(d => ({ id: d.id, ...d.data() })));
const actives = vs => vs.filter(v => v.statut !== "annulee");
// ventes saisies par un autre que l'administrateur : en attente tant qu'il ne les a pas validees (hors chiffre d'affaires)
const aValider = v => v.validation === "a_valider" && v.statut !== "annulee";
const comptees = vs => actives(vs).filter(v => v.validation !== "a_valider");
const remiseDe = v => (v.lignes || []).reduce((s, l) => s + Math.max(0, ((+P[l.code]?.prix_vente || 0) - (+l.pu || 0)) * (+l.qte || 1)), 0);
const puceValid = v => (aValider(v) ? ' <span class="puce or">À valider</span>' : v.validation === "refusee" ? ' <span class="puce gris">Refusée</span>' : "") + (v.antidatee ? ` <span class="puce bleu" title="Saisie le ${esc((v.saisie_le || v.le || "").slice(0, 10))}">Antidatée</span>` : "");
let VALID = [], PRECO_N = 0, PRECO = null;
// coût d'une vente = prix de revient de chaque produit À LA DATE DE LA VENTE
const coutVente = v => (v.lignes || []).reduce((s, l) => s + (revient(l.code, v.date) ?? 0) * (l.qte || 1), 0);
const sansCout = v => (v.lignes || []).some(l => revient(l.code, v.date) === null);

// =====================================================================  GRAPHIQUES (SVG, sans bibliotheque)
const kF = v => Math.abs(v) >= 1e6 ? nf(v / 1e6, 1) + " M" : Math.abs(v) >= 1e3 ? nf(v / 1e3) + " k" : nf(v);
function gBarres(pts, { obj = 0, h = 210, coul = "var(--vert3)", coul2 = "var(--energie)" } = {}) {      // pts: [{l, v, v2?, on?}]
  const W = 640, H = h, pad = 26, n = pts.length || 1, mx = Math.max(1, obj * 1.1, ...pts.map(p => p.v)), bw = (W - 10) / n;
  const y = v => H - pad - v / mx * (H - pad - 18);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img">
    ${[0.25, .5, .75, 1].map(f => `<line x1="0" x2="${W}" y1="${y(mx * f)}" y2="${y(mx * f)}" stroke="#ECE8DC"/>`).join("")}
    ${pts.map((p, i) => { const x = 5 + i * bw + bw * .18, w = bw * .64; return `<g><title>${esc(p.l)} : ${F(p.v)}${p.v2 !== undefined ? " · encaissé " + F(p.v2) : ""}</title>
      <rect x="${x}" y="${y(p.v)}" width="${w}" height="${Math.max(0, H - pad - y(p.v))}" rx="5" fill="${coul2}" opacity="${p.on === false ? .45 : 1}"/>
      ${p.v2 !== undefined ? `<rect x="${x}" y="${y(p.v2)}" width="${w}" height="${Math.max(0, H - pad - y(p.v2))}" rx="5" fill="${coul}"/>` : ""}
      ${p.v ? `<text x="${x + w / 2}" y="${y(p.v) - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#5E6B64">${kF(p.v)}</text>` : ""}
      <text x="${x + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${p.on ? "#0F2A1F" : "#5E6B64"}" font-weight="${p.on ? 800 : 400}">${esc(p.l)}</text></g>`; }).join("")}
    ${obj ? `<line x1="0" x2="${W}" y1="${y(obj)}" y2="${y(obj)}" stroke="var(--R)" stroke-width="2" stroke-dasharray="6 5"/><text x="${W - 4}" y="${y(obj) - 6}" text-anchor="end" font-size="11" font-weight="800" fill="var(--R)">objectif ${kF(obj)}</text>` : ""}
  </svg>`;
}
function gCourbes(series, labels, { h = 200 } = {}) {      // series: [{nom, coul, v:[...]}]
  const W = 640, H = h, pad = 26, n = labels.length, all = series.flatMap(s => s.v), mx = Math.max(1, ...all), mn = Math.min(0, ...all);
  const x = i => 30 + i * (W - 50) / Math.max(1, n - 1), y = v => H - pad - (v - mn) / (mx - mn || 1) * (H - pad - 16);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img">
    ${[0, .5, 1].map(f => { const v = mn + (mx - mn) * f; return `<line x1="30" x2="${W - 20}" y1="${y(v)}" y2="${y(v)}" stroke="#ECE8DC"/><text x="0" y="${y(v) + 4}" font-size="10" fill="#5E6B64">${kF(v)}</text>`; }).join("")}
    ${series.map(s => `<polyline fill="none" stroke="${s.coul}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="${s.v.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>
      ${s.v.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${s.coul}"><title>${esc(s.nom)} · ${esc(labels[i])} : ${F(v)}</title></circle>`).join("")}`).join("")}
    ${labels.map((l, i) => (n <= 12 || i % 2 === 0) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#5E6B64">${esc(l)}</text>` : "").join("")}
  </svg><div class="legende">${series.map(s => `<span><i style="background:${s.coul}"></i>${esc(s.nom)}</span>`).join("")}</div>`;
}
const PALETTE = ["#1E7A46", "#3FE08F", "#E2C46A", "#2563EB", "#B4441C", "#7C3AED", "#0EA5E9", "#A16207", "#64748B", "#DB2777"];
function gDonut(parts, centre = "") {      // parts: [[nom, valeur]]
  const tot = parts.reduce((s, p) => s + p[1], 0) || 1; let a = -Math.PI / 2;
  const arc = (v, c) => { const b = a + v / tot * Math.PI * 2, r = 70, R = 100, l = b - a > Math.PI ? 1 : 0, p = (rr, t) => [110 + rr * Math.cos(t), 110 + rr * Math.sin(t)];
    const d = `M${p(R, a)} A${R} ${R} 0 ${l} 1 ${p(R, b)} L${p(r, b)} A${r} ${r} 0 ${l} 0 ${p(r, a)}Z`; a = b; return `<path d="${d}" fill="${c}"/>`; };
  return `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 220 220" style="width:170px;flex:none">${parts.length === 1 ? `<circle cx="110" cy="110" r="85" fill="none" stroke="${PALETTE[0]}" stroke-width="30"/>` : parts.map((p, i) => arc(p[1], PALETTE[i % PALETTE.length])).join("")}
    <text x="110" y="106" text-anchor="middle" font-size="13" fill="#5E6B64">total</text><text x="110" y="128" text-anchor="middle" font-size="20" font-weight="800" fill="#0F2A1F">${kF(tot)}</text></svg>
    <div style="display:grid;gap:5px;font-size:13px;flex:1;min-width:160px">${parts.slice(0, 9).map((p, i) => `<div style="display:flex;gap:8px;align-items:center"><i style="width:10px;height:10px;border-radius:3px;background:${PALETTE[i % PALETTE.length]};flex:none"></i><span style="flex:1">${esc(p[0])}</span><b>${nf(p[1] / tot * 100)} %</b></div>`).join("")}</div></div>`;
}
const jauge = (v, obj, txt) => { const p = obj ? v / obj * 100 : 0, c = p >= 100 ? "var(--A)" : p >= 70 ? "var(--B)" : "var(--R)";
  return `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:10px;font-size:14px;margin-bottom:5px"><span>${txt}</span><b style="color:${c}">${obj ? nf(p) + " %" : "—"}</b></div><div class="barre" style="height:10px"><i style="width:${Math.min(100, p)}%;background:${c}"></i></div></div>`; };

// ---------- premier usage : importer les fichiers Excel en un clic
const bandeauImport = () => MOI.admin && !ACH.length ? `<div class="card" id="bandeau" style="margin-bottom:16px;border:2px solid var(--energie);background:#F1FBF5">
  <div class="h" style="font-size:20px">${I("dl")} Vos données Excel ne sont pas encore dans GreenBridge Pro</div>
  <p style="margin:0 0 14px">Un seul fichier suffit : <b>GreenBridge_donnees_a_importer.xlsx</b>, votre fichier Excel prérempli (vous pouvez le corriger avant). Il contient, déjà nettoyés : vos produits et prix de vente, <b>tous vos prix d'achat mois par mois</b>, les cellules 18650 et LiFePO4, BMS, câbles, filaments, la nomenclature, les envois, les 123 ventes, les apports et les dépenses.</p>
  <label class="btn vif" style="cursor:pointer;min-height:54px;font-size:16px">${I("dl")} Choisir le fichier et importer<input type="file" id="fjB" accept=".xlsx,.json" hidden></label> <span id="resB" class="muted" style="margin-left:10px"></span></div>` : "";
function brancherImport() { const x = $("fjB"); if (!x) return; x.onchange = async () => { const f = x.files[0]; if (!f) return; $("resB").textContent = "Import en cours…";
  try { const n = await importer(await lireFichier(f)); await chargerBase(); toast(`Import terminé : ${n.x} lignes d'achat, ${n.k} composants, ${n.v} ventes.`); afficher(); } catch (e) { $("resB").innerHTML = `<b class="neg">Échec :</b> ${esc(e.message)}`; } }; }

// =====================================================================  PERIODES, INDICATEURS ET SANTE DE L'ENTREPRISE
const listeMois = (n = 18) => { const l = []; for (let m = cleMois(aujourdhui()), i = 0; i < n; i++, m = moisPrecedent(m)) l.push(m); return l; };
function periode() { const ok = (MEM.periode || []).filter(m => /^\d{4}-\d{2}$/.test(m)); return ok.length ? ok.sort() : [cleMois(aujourdhui())]; }
const libPeriode = ms => ms.length === 1 ? moisDe(ms[0]) : ms.length > 1 && ms.every((m, i) => !i || moisSuivant(ms[i - 1]) === m) ? `${moisDe(ms[0])} → ${moisDe(ms[ms.length - 1])} (${ms.length} mois)` : ms.length + " mois sélectionnés";
function selecteurPeriode(idChips = "per") {
  const sel = periode(), L = listeMois(18), cur = cleMois(aujourdhui()), an = cur.slice(0, 4);
  const presets = [["Ce mois", [cur]], ["Mois dernier", [moisPrecedent(cur)]], ["3 mois", L.slice(0, 3)], ["6 mois", L.slice(0, 6)], ["12 mois", L.slice(0, 12)], ["Année " + an, L.filter(m => m.startsWith(an))], ["Année " + (an - 1), L.filter(m => m.startsWith(String(an - 1)))]];
  return `<div class="card selper" style="margin-bottom:16px;padding:14px 16px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px"><b>Période : <span style="color:var(--vert3)">${libPeriode(sel)}</span></b>
    <div class="presets" style="display:flex;gap:6px;flex-wrap:wrap">${presets.filter(p => p[1].length).map(([t, ms]) => `<button class="ghost petit" data-pre="${ms.join(",")}">${t}</button>`).join("")}</div></div>
    <div class="puces-filtre mois-strip" id="${idChips}" style="margin:0">${[...L].reverse().map(m => `<button data-m="${m}" class="${sel.includes(m) ? "on" : ""}" style="min-height:34px;font-size:13px">${moisCourt(m)}</button>`).join("")}</div>
    <p class="muted aide-per" style="margin:8px 0 0;font-size:12px">Cliquez sur plusieurs mois pour les additionner (ex. 2 ou 3 mois), ou choisissez un raccourci.</p></div>`;
}
function brancherPeriode(idChips = "per") {
  V.querySelectorAll("[data-pre]").forEach(b => b.onclick = () => { MEM.periode = b.dataset.pre.split(","); garder(); afficher(); });
  $(idChips)?.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { const m = b.dataset.m, s = new Set(periode()); s.has(m) && s.size > 1 ? s.delete(m) : s.add(m); MEM.periode = [...s]; garder(); afficher(); });
}
// ---------- apports / dépenses : qui a réellement mis l'argent (v35)
const CAISSE = "Caisse société";
const apportCompte = a => !a.doublon_de;               // un apport marqué doublon est déjà compté comme dépense
const financeur = d => (d.finance_par || "").trim() || d.personne;   // celui qui a fourni l'argent
function contributions(app, dep) {
  const R = {}, g = n => (R[n] ||= { dep: 0, nbDep: 0, verse: 0, recu: 0, aClasser: 0, net: 0 });
  for (const d of dep) { const f = financeur(d); if (f && f !== CAISSE) { g(f).dep += +d.montant || 0; g(f).nbDep++; } }
  for (const a of app) { if (!apportCompte(a) || !a.personne) continue; const m = +a.montant || 0; g(a.personne).verse += m;
    if (a.remis_a && a.remis_a !== CAISSE && a.remis_a !== a.personne) g(a.remis_a).recu += m; if (!a.remis_a) g(a.personne).aClasser += m; }
  for (const n in R) R[n].net = R[n].dep + R[n].verse - R[n].recu;
  return R;
}
function rapprochements(app, dep) {
  const kw = t => new Set((String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{5,}/g) || []).map(w => w.slice(0, 6)));
  const mo = x => { const d = new Date((x || "") + "T12:00"); return isNaN(d) ? 0 : d.getFullYear() * 12 + d.getMonth(); };
  const pris = new Set(app.filter(a => a.doublon_de).map(a => a.doublon_de)), out = [];
  for (const a of app) {
    if (a.doublon_de || a.remis_a || a.rappro_ok) continue;
    const ka = kw(a.libelle), d = dep.find(d => !pris.has(d.id) && financeur(d) === a.personne && Math.abs((+d.montant || 0) - (+a.montant || 0)) <= Math.max(0.05 * (+a.montant || 0), 650)
      && Math.abs(mo(d.date) - mo(a.date)) <= 2 && [...kw(d.libelle)].some(w => ka.has(w)));
    if (d) pris.add(d.id);
    out.push({ a, d: d || null });
  }
  return out.sort((x, y) => (!!y.d - !!x.d) || (y.a.montant - x.a.montant));
}
const tresoComptee = () => { const T = OBJ.tresorerie_comptee; if (!T || !T.date) return null;
  return (+T.caisse || 0) + (+T.mobile || 0) + (+T.banque || 0) + Object.values(T.en_main || {}).reduce((s, x) => s + (+x || 0), 0); };
// toutes les donnees utiles en une fois
async function chiffres(ms) {
  const [toutesV, dep, app, pcs] = await Promise.all([toutes("ventes"), toutes("depenses"), toutes("apports"), toutes("precommandes").catch(() => [])]);
  const acomptesPre = pcs.filter(p => p.statut === "attente").reduce((s, p) => s + (+p.acompte || 0), 0);
  const va = comptees(toutesV), somme = (a, f) => a.reduce((s, x) => s + (+f(x) || 0), 0), dans = set => x => set.includes(cleMois(x.date));
  // periode precedente de meme longueur
  let p0 = ms[0]; const prec = []; for (let i = 0; i < ms.length; i++) { p0 = moisPrecedent(p0); prec.unshift(p0); }
  const bloc = set => { const v = va.filter(dans(set)), ca = somme(v, x => x.total), cout = somme(v, coutVente);
    return { v, ca, enc: somme(v, x => x.paye), cout, marge: ca - cout, art: somme(v, x => somme(x.lignes, l => l.qte || 1)), dep: somme(dep.filter(dans(set)), d => d.montant), app: somme(app.filter(apportCompte).filter(dans(set)), a => a.montant) }; };
  const P1 = bloc(ms), P0 = bloc(prec);
  const fixesM = (CFG.charges_fixes || []).reduce((s, c) => s + (+c.montant || 0), 0), n = ms.length;
  const totApp = somme(app.filter(apportCompte), a => a.montant), totDep = somme(dep, d => d.montant), encTot = somme(va, v => v.paye) + acomptesPre, tresoCalc = totApp - totDep + encTot, tc = tresoComptee(), treso = tc ?? tresoCalc,
    tresoSource = tc !== null ? "comptée le " + dateFr(OBJ.tresorerie_comptee.date) : "estimation non vérifiée";
  const credits = va.filter(v => v.reste > 0), ages = { "0-30 j": 0, "31-60 j": 0, "61-90 j": 0, "+90 j": 0 };
  for (const v of credits) { const j = (Date.now() - new Date(v.date + "T12:00")) / 864e5; ages[j <= 30 ? "0-30 j" : j <= 60 ? "31-60 j" : j <= 90 ? "61-90 j" : "+90 j"] += v.reste; }
  const totCred = somme(credits, v => v.reste);
  // stock valorise (prix de revient)
  const stP = tri(P).map(p => { const q = stockDe(p.code), r = revient(p.code) || 0; return { code: p.code, nom: p.nom, cat: p.categorie || "Produits", q, cu: r, val: Math.max(0, q) * r, lieux: STK[p.code]?.q || {} }; }).filter(x => x.q);
  const stC = Object.values(COMP).map(c => { const s = stockComp(c.code), pa = prixArticle("composant", c.code), cu = pa ? pa.f : 0; return { code: c.code, nom: c.nom, cat: c.categorie || "Composants", q: s.stock, route: s.enRoute, cu, val: Math.max(0, s.stock) * cu, valRoute: s.enRoute * cu }; }).filter(x => x.q || x.route);
  const valStock = somme(stP, x => x.val) + somme(stC, x => x.val), valRoute = somme(stC, x => x.valRoute);
  // rythme mensuel moyen sur les 3 derniers mois complets
  const m3 = listeMois(4).slice(1), b3 = bloc(m3), depMoy = b3.dep / 3, encMoy = b3.enc / 3, coutMoy = b3.cout / 3;
  const besoinMois = Math.max(fixesM, depMoy), reserveObj = (OBJ.reserve_mois ?? 3) * besoinMois;
  const bfr = valStock + totCred;            // dettes fournisseurs non suivies : achats payés comptant
  const joursStock = coutMoy > 0 ? valStock / (coutMoy / 30) : null, dso = P1.ca ? (somme(P1.v, x => x.reste) / P1.ca) * 30 * n : null;
  const burn = depMoy - encMoy, runway = burn > 0 ? treso / burn : null;
  return { acomptesPre, ms, prec, P1, P0, n, fixesM, totApp, totDep, encTot, treso, tresoCalc, tresoSource, credits, totCred, ages, stP, stC, valStock, valRoute, depMoy, encMoy, coutMoy, besoinMois, reserveObj, bfr, joursStock, dso, burn, runway, va, dep, app: app.filter(apportCompte) };
}
// indicateurs de sante : [titre, valeur, statut (ok|moyen|ko), explication, conseil]
function sante(K) {
  const P1 = K.P1, P0 = K.P0, pm = P1.ca ? P1.marge / P1.ca * 100 : 0, obj = OBJ.ca_mensuel * K.n, fix = K.fixesM * K.n;
  const st = (bon, moyen) => bon ? "ok" : moyen ? "moyen" : "ko", evol = P0.ca ? (P1.ca - P0.ca) / P0.ca * 100 : null;
  const I = [
    ["Croissance des ventes", evol === null ? "—" : (evol >= 0 ? "+" : "") + nf(evol) + " %", evol === null ? "moyen" : st(evol >= 10, evol >= 0), `${F(P1.ca)} contre ${F(P0.ca)} sur la période précédente.`, evol !== null && evol < 0 ? "Relancez la communication et les revendeurs ; vérifiez le stock des produits qui se vendent." : "Gardez le rythme : suivez les produits qui tirent la croissance."],
    ["Objectif de chiffre d'affaires", obj ? nf(P1.ca / obj * 100) + " %" : "—", obj ? st(P1.ca >= obj, P1.ca >= obj * .7) : "moyen", obj ? `${F(P1.ca)} sur ${F(obj)} visés.` : "Aucun objectif défini.", obj && P1.ca < obj ? `Il manque ${F(obj - P1.ca)}.` : ""],
    ["Taux de marge brute", nf(pm) + " %", st(pm >= (OBJ.marge_pct || 35), pm >= (OBJ.marge_pct || 35) * .7), `Marge ${F(P1.marge)} sur ${F(P1.ca)} de ventes (objectif ${nf(OBJ.marge_pct || 35)} %).`, pm < (OBJ.marge_pct || 35) ? "Regardez les fiches de coût : prix trop bas, transport ou kit trop cher ?" : ""],
    ["Couverture des charges fixes", fix ? nf(P1.marge / fix * 100) + " %" : "—", fix ? st(P1.marge >= fix, P1.marge >= fix * .6) : "moyen", `La marge couvre ${F(P1.marge)} sur ${F(fix)} de charges fixes prévues.`, fix && P1.marge < fix ? `Il faut ${F(fix - P1.marge)} de marge en plus${P1.marge > 0 && P1.art ? `, soit environ ${nf(Math.ceil((fix - P1.marge) / (P1.marge / P1.art)))} articles de plus à la marge actuelle` : " : la marge actuelle est négative, revoir d'abord les prix et les coûts"}.` : ""],
    ["Encaissement", P1.ca ? nf(P1.enc / P1.ca * 100) + " %" : "—", P1.ca ? st(P1.enc >= P1.ca * .9, P1.enc >= P1.ca * .7) : "moyen", `${F(P1.enc)} encaissés. Reste dû par les clients (toutes périodes) : ${F(K.totCred)}.`, K.ages["+90 j"] + K.ages["61-90 j"] > 0 ? `${F(K.ages["+90 j"] + K.ages["61-90 j"])} ont plus de 60 jours : relancez en priorité.` : ""],
    ["Réserve de trésorerie", K.besoinMois ? nf(K.treso / K.besoinMois, 1) + " mois" : "—", st(K.treso >= K.reserveObj, K.treso >= K.reserveObj / 2), `Objectif : ${OBJ.reserve_mois ?? 3} mois d'avance, soit ${F(K.reserveObj)}. Trésorerie (${K.tresoSource}) : ${F(K.treso)}.`, K.treso < K.reserveObj ? `Manque ${F(K.reserveObj - K.treso)} pour atteindre ${OBJ.reserve_mois ?? 3} mois.` : ""],
    ["Stock immobilisé", F(K.valStock), K.joursStock === null ? "moyen" : st(K.joursStock <= 60, K.joursStock <= 120), K.joursStock === null ? "Pas assez de ventes récentes pour calculer la rotation." : `Environ ${nf(K.joursStock)} jours de ventes au prix de revient.`, K.joursStock > 90 ? "Trop d'argent dort dans le stock : promotions sur les produits lents, achats plus petits." : ""],
  ];
  const pts = { ok: 100, moyen: 55, ko: 15 }, score = Math.round(I.reduce((s, x) => s + pts[x[2]], 0) / I.length);
  return { I, score };
}
const COUL = { ok: "var(--A)", moyen: "var(--B)", ko: "var(--R)" }, FOND = { ok: "#E6F5EC", moyen: "#FBF2D5", ko: "#FBE6DC" }, SYM = { ok: "●", moyen: "●", ko: "●" };
const tuileSante = ([t, v, s, e, c]) => `<div style="border:1px solid var(--line);border-radius:14px;padding:14px;background:#fff;display:grid;gap:6px;border-top:4px solid ${COUL[s]}">
  <div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--soft)"><span>${t}</span><span style="color:${COUL[s]}">${SYM[s]}</span></div>
  <b style="font:800 24px Archivo,sans-serif;color:${COUL[s]}">${v}</b><span style="font-size:13px">${e}</span>${c ? `<span style="font-size:12px;background:${FOND[s]};border-radius:8px;padding:6px 8px">${c}</span>` : ""}</div>`;
const delta = (a, b) => b ? `<span style="font-size:12px;font-weight:700;color:${a >= b ? "var(--A)" : "var(--R)"}">${a >= b ? "▲" : "▼"} ${nf(Math.abs((a - b) / b * 100))} %</span>` : "";

// =====================================================================  TABLEAU DE BORD (associes)
async function vAccueil() {
  const ms = periode(), K = await chiffres(ms), P1 = K.P1, P0 = K.P0, S = sante(K), n = K.n;
  const pm = P1.ca ? P1.marge / P1.ca * 100 : 0, obj = OBJ.ca_mensuel * n;
  const mp = {}; for (const v of P1.v) for (const l of v.lignes) { const r = revient(l.code); mp[l.code] ||= { nom: l.nom, q: 0, ca: 0, m: 0, sans: false }; mp[l.code].q += l.qte; mp[l.code].ca += l.qte * l.pu; if (r === null) mp[l.code].sans = true; else mp[l.code].m += l.qte * (l.pu - r); }
  const mpL = Object.entries(mp).sort((a, b) => b[1].m - a[1].m);
  const vendu = c => P1.v.reduce((s, v) => s + v.lignes.filter(l => l.code === c).reduce((a, l) => a + l.qte, 0), 0);
  const objP = Object.entries(OBJ.produits || {}).filter(([, q]) => q > 0);
  const L12 = listeMois(12).reverse(), serie = L12.map(m => { const x = K.va.filter(v => cleMois(v.date) === m); return { l: moisCourt(m), v: x.reduce((s, v) => s + v.total, 0), v2: x.reduce((s, v) => s + v.paye, 0), on: ms.includes(m) }; });
  const depCat = {}; for (const d of K.dep.filter(d => ms.includes(cleMois(d.date)))) depCat[d.categorie] = (depCat[d.categorie] || 0) + d.montant;
  const parVend = {}; for (const v of P1.v) parVend[v.vendeur || "—"] = (parVend[v.vendeur || "—"] || 0) + v.total;
  const coulScore = S.score >= 70 ? "var(--A)" : S.score >= 45 ? "var(--B)" : "var(--R)", motScore = S.score >= 70 ? "en bonne santé" : S.score >= 45 ? "à surveiller" : "en difficulté";
  const kpi = (ic, cl, t, v, d, sous) => `<div class="card kpi"><div class="ic ${cl}">${I(ic)}</div><div><span>${t}</span><b>${v}</b><span>${d} ${sous || ""}</span></div></div>`;
  V.innerHTML = bandeauImport() + entete("Tableau de bord", "Les chiffres de la période choisie, la santé de l'entreprise et les priorités.", `<button class="ghost" id="bPDF">${I("rapports")} Compte rendu PDF</button><a class="btn ghost" href="#/pilotage">${I("cible")} Pilotage</a><a class="btn vif" href="#/caisse">${I("caisse")} Caisse</a>`) +
  (rapportDu ? `<div class="alerte info" style="margin:0 0 16px">${I("rapports")}<div>Le rapport financier de <b>${moisDe(rapportDu)}</b> doit être téléchargé. <a href="#/rapports"><b>Ouvrir les rapports</b></a></div></div>` : "") +
  selecteurPeriode() +
  `<div class="grille" style="grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:16px;margin-bottom:16px" id="g1">
    <div class="card" style="background:linear-gradient(160deg,#0F3B2A,#1A5440);color:#fff;border:0;display:grid;gap:14px;align-content:start">
      <div style="font-size:13px;color:#CFE3D6;text-transform:uppercase;letter-spacing:.08em">Santé de l'entreprise</div>
      <div style="display:flex;align-items:center;gap:16px"><svg viewBox="0 0 120 120" width="110" height="110"><circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="12"/><circle cx="60" cy="60" r="50" fill="none" stroke="${coulScore}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${S.score * 3.14} 400" transform="rotate(-90 60 60)"/><text x="60" y="68" text-anchor="middle" font-size="30" font-weight="900" fill="#fff">${S.score}</text></svg>
        <div><b style="font:800 20px Archivo,sans-serif">${motScore}</b><div style="color:#CFE3D6;font-size:13px">note sur 100, calculée sur ${S.I.length} indicateurs</div></div></div>
      <div style="display:grid;gap:6px">${S.I.map(([t, v, s]) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;border-top:1px solid rgba(255,255,255,.1);padding-top:6px"><span style="color:#E6F0EA">${t}</span><b style="color:${s === "ok" ? "#7EF0B6" : s === "moyen" ? "#F3DA8A" : "#FFB59A"}">${v}</b></div>`).join("")}</div>
      <a href="#/pilotage" class="btn vif" style="justify-content:center">Voir le détail et les conseils</a></div>
    <div class="pile">
      <div class="grille kpis" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
        ${kpi("ventes", "", "Chiffre d'affaires", F(P1.ca), delta(P1.ca, P0.ca), "vs période préc.")}
        ${kpi("produits", "or", "Marge brute", `<i style="font-style:normal" class="${P1.marge < 0 ? "neg" : ""}">${F(P1.marge)}</i>`, `${nf(pm)} %`, "du CA")}
        ${kpi("ok", "bleu", "Encaissé", F(P1.enc), P1.ca ? nf(P1.enc / P1.ca * 100) + " %" : "", "des ventes")}
        ${kpi("ventes", "", "Articles vendus", nf(P1.art), delta(P1.art, P0.art), P1.v.length ? "· panier moyen " + F(P1.ca / P1.v.length) : "")}
        ${kpi("depenses", "rouge", "Dépenses", F(P1.dep), P0.dep ? `<span style="font-size:12px;font-weight:700;color:${P1.dep <= P0.dep ? "var(--A)" : "var(--R)"}">${P1.dep >= P0.dep ? "▲" : "▼"} ${nf(Math.abs((P1.dep - P0.dep) / P0.dep * 100))} %</span>` : "", "vs période préc.")}
        ${kpi("associes", "bleu", "Apports associés", F(P1.app), "", "sur la période")}
        ${kpi("credits", "rouge", "Reste à encaisser", F(K.totCred), K.ages["+90 j"] ? `<b class="neg" style="font-size:12px;display:inline">${F(K.ages["+90 j"])} à +90 j</b>` : "", "")}
        ${kpi("stock", "or", "Valeur du stock", F(K.valStock), K.valRoute ? "+ " + F(K.valRoute) + " en route" : "", "")}
      </div>
      <div class="card"><div class="h">Objectifs de la période <a class="btn ghost petit" href="#/reglages/objectifs">${I("cible")} Modifier</a></div>
        <div class="grille g2" style="gap:6px 24px">${obj ? jauge(P1.ca, obj, `Chiffre d'affaires · ${F(P1.ca)} / ${F(obj)}`) : ""}${OBJ.marge_pct ? jauge(pm, OBJ.marge_pct, `Taux de marge · ${nf(pm)} % / ${nf(OBJ.marge_pct)} %`) : ""}
          ${K.fixesM ? jauge(P1.marge, K.fixesM * n, `Marge / charges fixes · ${F(P1.marge)} / ${F(K.fixesM * n)}`) : ""}${jauge(K.treso, K.reserveObj, `Réserve ${OBJ.reserve_mois ?? 3} mois · ${F(K.treso)} / ${F(K.reserveObj)}`)}
          ${objP.map(([c, q]) => jauge(vendu(c), q * n, `${esc(P[c]?.nom || c)} · ${vendu(c)} / ${q * n}`)).join("")}</div></div>
    </div></div>
  <div class="grille g2" style="margin-bottom:16px">
    <div class="card"><div class="h">Ventes sur 12 mois <small>clair = vendu · foncé = encaissé · mois sélectionnés en gras</small></div>${gBarres(serie, { obj: OBJ.ca_mensuel })}</div>
    <div class="card"><div class="h">Marge par produit <small>${libPeriode(ms)}</small></div>${mpL.length ? `<div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Vendus</th><th class="d">Vente u.</th><th class="d">Revient u.</th><th class="d">Marge u.</th><th class="d">Marge totale</th></tr></thead><tbody>
      ${mpL.map(([c, x]) => { const r = revient(c), pu = x.ca / x.q; return `<tr class="clic" data-href="#/produit/${esc(c)}"><td><b>${esc(x.nom)}</b></td><td class="d">${x.q}</td><td class="d">${F(pu)}</td><td class="d">${r !== null ? F(r) : "—"}</td><td class="d">${r !== null ? `<b class="${pu - r < 0 ? "neg" : "pos"}">${F(pu - r)}</b>` : "—"}</td><td class="d"><b>${x.sans ? "?" : F(x.m)}</b></td></tr>`; }).join("")}</tbody></table></div>` : '<p class="muted">Aucune vente sur la période.</p>'}</div>
  </div>
  <div class="grille g3">
    <div class="card"><div class="h">Dépenses de la période</div>${Object.keys(depCat).length ? gDonut(Object.entries(depCat).sort((a, b) => b[1] - a[1])) : '<p class="muted">Aucune dépense.</p>'}</div>
    <div class="card"><div class="h">Ventes par vendeur</div>${Object.keys(parVend).length ? gDonut(Object.entries(parVend).sort((a, b) => b[1] - a[1])) : '<p class="muted">Aucune vente.</p>'}</div>
    <div class="card"><div class="h">Créances clients par ancienneté</div>${K.totCred ? gDonut(Object.entries(K.ages).filter(x => x[1] > 0)) : '<p class="muted">Aucune créance.</p>'}<p style="margin:10px 0 0"><a class="btn ghost petit" href="#/credits">Relancer les clients</a></p></div>
  </div>`;
  if (matchMedia("(max-width:1100px)").matches) $("g1").style.gridTemplateColumns = "1fr";
  brancherPeriode(); brancherImport();
  $("bPDF").onclick = () => compteRenduPDF(ms);
}

// =====================================================================  TRÉSORERIE COMPTÉE (v35)
function formTresorerie() {
  const T = OBJ.tresorerie_comptee || {}, em = T.en_main || {};
  const d = fenetre(`<h2>Compter la trésorerie</h2><p class="muted">Saisissez l'argent qui existe vraiment aujourd'hui, pas un calcul. C'est ce chiffre qui sert ensuite à la réserve, à la couverture et au compte rendu.</p><form id="fT"><div class="champs" style="margin-top:14px">
    <label>Date du comptage<input name="date" type="date" value="${esc(aujourdhui())}" required></label>
    <label>Caisse (espèces)<input name="caisse" inputmode="numeric" value="${esc(T.caisse ?? "")}" placeholder="0"></label>
    <label>Mobile Money au nom de la société<input name="mobile" inputmode="numeric" value="${esc(T.mobile ?? "")}" placeholder="0"></label>
    <label>Compte bancaire<input name="banque" inputmode="numeric" value="${esc(T.banque ?? "")}" placeholder="0"></label>
    ${CFG.associes.map((a, i) => `<label>Argent de la société en main : ${esc(a)}<input name="m_${i}" inputmode="numeric" value="${esc(em[a] ?? "")}" placeholder="0"><span class="aide">ventes encaissées pas encore remises ni dépensées</span></label>`).join("")}
  </div><p class="conv-live" id="tT"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  const f = d.querySelector("#fT"), tot = () => { let t = ["caisse", "mobile", "banque"].reduce((s, k) => s + (num(f[k].value) || 0), 0); CFG.associes.forEach((a, i) => t += num(f["m_" + i].value) || 0); $("tT").innerHTML = "Total : <b>" + F(t) + "</b>"; return t; };
  f.addEventListener("input", tot); tot();
  f.addEventListener("submit", async e => { e.preventDefault(); const o = { date: f.date.value, caisse: num(f.caisse.value) || 0, mobile: num(f.mobile.value) || 0, banque: num(f.banque.value) || 0, en_main: {}, saisi_par: MOI.nom, saisi_le: new Date().toISOString() };
    CFG.associes.forEach((a, i) => { const v = num(f["m_" + i].value); if (v) o.en_main[a] = v; });
    try { await setDoc(doc(db, "config", "objectifs"), { tresorerie_comptee: o }, { merge: true }); OBJ.tresorerie_comptee = o; fermer(); toast("Trésorerie enregistrée : " + F(tot()) + "."); afficher(); }
    catch (err) { toast("Échec : " + err.message, 1); } });
}

// =====================================================================  PILOTAGE : santé, trésorerie, BFR, stock détaillé
async function vPilotage() {
  const ms = periode(), K = await chiffres(ms), S = sante(K), mois = OBJ.reserve_mois ?? 3;
  const besoin = K.besoinMois, pR = K.reserveObj ? Math.min(100, K.treso / K.reserveObj * 100) : 0;
  const lieux = CFG.emplacements, parCat = {}; for (const x of [...K.stP, ...K.stC]) parCat[x.cat] = (parCat[x.cat] || 0) + x.val;
  const ventes60 = new Set(K.va.filter(v => (Date.now() - new Date(v.date + "T12:00")) / 864e5 <= 60).flatMap(v => v.lignes.map(l => l.code)));
  const dormants = K.stP.filter(x => x.q > 0 && !ventes60.has(x.code));
  const actions = S.I.filter(x => x[2] !== "ok" && x[4]).map(x => [x[2], x[0], x[4]]);
  if (dormants.length) actions.push(["moyen", "Stock dormant", `${dormants.length} produit(s) sans vente depuis 60 jours (${F(dormants.reduce((s, x) => s + x.val, 0))}) : ${dormants.slice(0, 4).map(x => esc(x.nom)).join(", ")}.`]);
  const bas = enVente().filter(p => p.seuil > 0 && stockDe(p.code) <= p.seuil); if (bas.length) actions.push(["ko", "Rupture proche", bas.map(p => `${esc(p.nom)} (${stockDe(p.code)})`).join(", ") + " : prévoir une commande."]);
  const compBas = Object.values(COMP).filter(c => c.seuil > 0 && stockComp(c.code).stock <= c.seuil); if (compBas.length) actions.push(["moyen", "Composants à racheter", compBas.map(c => esc(c.nom)).join(", ")]);
  const ordre = { ko: 0, moyen: 1, ok: 2 }; actions.sort((a, b) => ordre[a[0]] - ordre[b[0]]);
  V.innerHTML = entete("Pilotage et trésorerie", "Comment se porte GreenBridge, où est l'argent, et ce qu'il faut faire en priorité.", `<a class="btn ghost" href="#/accueil">${I("retour")} Tableau de bord</a><button class="ghost" id="bX">${I("dl")} Excel</button><button class="vif" id="bPDF">${I("rapports")} Compte rendu PDF</button>`) +
  selecteurPeriode() +
  `<div class="card" style="margin-bottom:16px"><div class="h">Priorités <small>générées à partir des chiffres</small></div>${actions.length ? `<div style="display:grid;gap:8px">${actions.map(([s, t, c], i) => `<div style="display:flex;gap:12px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:${FOND[s]}"><b style="font:900 18px Archivo;color:${COUL[s]};min-width:22px">${i + 1}</b><div><b>${t}</b><div style="font-size:14px">${c}</div></div></div>`).join("")}</div>` : `<div class="alerte okk" style="margin:0">${I("ok")}<div>Aucun point bloquant : tous les indicateurs sont au vert.</div></div>`}</div>
  <div class="grille g4" style="margin-bottom:16px">${S.I.map(tuileSante).join("")}</div>
  <div class="grille g2" style="margin-bottom:16px">
    <div class="card"><div class="h">Réserve de trésorerie <small>objectif : ${mois} mois d'avance</small></div>
      <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><span class="gros ${K.treso < 0 ? "neg" : ""}">${F(K.treso)}</span><span class="muted">${K.tresoSource === "estimation non vérifiée" ? '<span class="puce or">estimation non vérifiée</span>' : esc(K.tresoSource)} · objectif ${F(K.reserveObj)}</span>${peut("reglages") ? `<button class="ghost petit" id="bTC">${I("plus")} Compter la trésorerie</button>` : ""}</div>
      <div class="barre" style="height:16px;margin:12px 0 6px"><i style="width:${pR}%;background:${pR >= 100 ? "var(--A)" : pR >= 50 ? "var(--B)" : "var(--R)"}"></i></div>
      <div class="legende">${Array.from({ length: mois }, (_, i) => `<span>mois ${i + 1} : ${F(besoin * (i + 1))}</span>`).join("")}</div>
      <div class="analyse"><div><b>${F(besoin)}</b><span>Besoin par mois (charges fixes ou dépenses moyennes, le plus élevé)</span></div><div><b>${besoin ? nf(K.treso / besoin, 1) : "—"} mois</b><span>Couverture actuelle</span></div>
        <div><b class="${K.treso - K.reserveObj < 0 ? "neg" : "pos"}">${F(K.treso - K.reserveObj)}</b><span>${K.treso >= K.reserveObj ? "Excédent au-delà de l'objectif" : "Manque pour l'objectif"}</span></div><div><b>${K.runway ? nf(K.runway, 1) + " mois" : "∞"}</b><span>${K.runway ? "Autonomie au rythme actuel (dépenses > encaissements)" : "Les encaissements couvrent les dépenses"}</span></div></div>
      <p class="muted" style="margin:12px 0 0;font-size:12px">${K.tresoSource === "estimation non vérifiée" ? `<b>Trésorerie pas encore comptée.</b> Le chiffre affiché est un calcul (apports − dépenses + ventes encaissées) : il est faux dès qu'un achat n'a été saisi qu'en apport. Cliquez sur « Compter la trésorerie » et saisissez l'argent réel (caisse, Mobile Money, banque, argent de la société en main de chaque associé).` : `Trésorerie = argent réellement compté (caisse + Mobile Money + banque + argent de la société en main des associés). Calcul théorique pour contrôle : ${F(K.tresoCalc)}, écart ${F(K.tresoCalc - K.treso)} : s'il est grand, des achats ont été saisis seulement en apport (voir Associés › À vérifier).`} Rythme moyen calculé sur les 3 derniers mois complets.</p></div>
    <div class="card"><div class="h">Besoin en fonds de roulement (BFR)</div>
      <table><tbody><tr><td>Stock (au prix de revient)</td><td class="d"><b>${F(K.valStock)}</b></td></tr><tr><td>+ Créances clients (reste à encaisser)</td><td class="d"><b>${F(K.totCred)}</b></td></tr>
        <tr><td>− Dettes fournisseurs <span class="muted">(achats payés comptant)</span></td><td class="d">0 F</td></tr><tr class="totaux"><td>BFR</td><td class="d">${F(K.bfr)}</td></tr>
        <tr><td>Marchandises en route</td><td class="d">${F(K.valRoute)}</td></tr><tr><td>Trésorerie disponible</td><td class="d"><b>${F(K.treso)}</b></td></tr></tbody></table>
      <div class="analyse"><div><b>${F(K.bfr + K.reserveObj)}</b><span>Argent nécessaire : BFR + réserve ${OBJ.reserve_mois ?? 3} mois</span></div><div><b>${K.dso !== null ? nf(K.dso) + " j" : "—"}</b><span>Délai moyen de paiement clients (période)</span></div><div><b>${K.joursStock !== null ? nf(K.joursStock) + " j" : "—"}</b><span>Jours de stock</span></div></div>
      <p class="muted" style="margin:12px 0 0;font-size:12px">Le BFR est l'argent bloqué dans le stock et chez les clients. Pour garder ${mois} mois d'avance, il faut : trésorerie ≥ ${F(K.reserveObj)}, en plus de ce BFR.</p></div>
  </div>
  <div class="grille g2" style="margin-bottom:16px">
    <div class="card"><div class="h">Évolution de la trésorerie <small>calcul théorique, 12 mois, cumul</small></div>${(() => { const L = listeMois(12).reverse(), av = L[0] + "-01"; let a = K.app.filter(x => (x.date || "") < av).reduce((s, x) => s + x.montant, 0), d = K.dep.filter(x => (x.date || "") < av).reduce((s, x) => s + x.montant, 0), e = K.va.filter(x => x.date < av).reduce((s, x) => s + x.paye, 0); const T = [], O = [];
      for (const m of L) { a += K.app.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.montant, 0); d += K.dep.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.montant, 0); e += K.va.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.paye, 0); T.push(a - d + e); O.push(K.reserveObj); }
      return gCourbes([{ nom: "Trésorerie", coul: "#1E7A46", v: T }, { nom: `Objectif ${mois} mois`, coul: "#B4441C", v: O }], L.map(moisCourt)); })()}</div>
    <div class="card"><div class="h">Où est l'argent du stock</div>${Object.keys(parCat).length ? gDonut(Object.entries(parCat).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1])) : '<p class="muted">Stock vide ou sans prix.</p>'}</div>
  </div>
  <div class="card" style="margin-bottom:16px"><div class="h">Valeur du stock en détail <small>quantité × prix de revient (produits) ou prix d'achat pondéré (composants)</small></div><div class="scroll"><table><thead><tr><th>Article</th><th>Type</th>${lieux.map(l => `<th class="d">${esc(l)}</th>`).join("")}<th class="d">Quantité</th><th class="d">En route</th><th class="d">Coût unitaire</th><th class="d">Valeur</th><th class="d">Part</th></tr></thead><tbody>
    ${[...K.stP.map(x => ({ ...x, t: "Produit" })), ...K.stC.map(x => ({ ...x, t: "Composant" }))].sort((a, b) => b.val - a.val).map(x => `<tr${x.t === "Produit" ? ` class="clic" data-href="#/produit/${esc(x.code)}"` : ""}><td><b>${esc(x.nom)}</b>${dormants.some(d => d.code === x.code) ? ' <span class="puce or">dormant</span>' : ""}</td><td class="muted">${x.t} · ${esc(x.cat)}</td>${lieux.map(l => `<td class="d">${x.t === "Produit" ? (x.lieux[l] || "—") : (l === CFG.emplacement_defaut ? nf(x.q) : "—")}</td>`).join("")}<td class="d ${x.q < 0 ? "neg" : ""}"><b>${nf(x.q)}</b></td><td class="d">${x.route ? nf(x.route) : "—"}</td><td class="d">${x.cu ? F(x.cu) : '<span class="puce or">sans prix</span>'}</td><td class="d"><b>${F(x.val)}</b></td><td class="d muted">${K.valStock ? nf(x.val / K.valStock * 100) + " %" : ""}</td></tr>`).join("") || `<tr><td class="muted" colspan="9">Aucun stock enregistré.</td></tr>`}
    <tr class="totaux"><td colspan="${lieux.length + 5}">Total immobilisé ${K.valRoute ? `(+ ${F(K.valRoute)} en route)` : ""}</td><td class="d">${F(K.valStock)}</td><td></td></tr></tbody></table></div></div>
  <div class="card"><div class="h">Créances clients <a class="btn ghost petit" href="#/credits">Voir et encaisser</a></div><div class="grille g4">${Object.entries(K.ages).map(([k, v], i) => `<div class="kpi"><div class="ic ${["", "or", "rouge", "rouge"][i]}">${I("credits")}</div><div><span>${k}</span><b>${F(v)}</b></div></div>`).join("")}</div></div>`;
  brancherPeriode();
  if ($("bTC")) $("bTC").onclick = formTresorerie;
  $("bPDF").onclick = () => compteRenduPDF(ms);
  $("bX").onclick = () => classeur("GreenBridge_pilotage_" + aujourdhui(), [["Indicateurs", [["Indicateur", "Valeur", "Statut", "Explication", "Conseil"], ...S.I.map(x => [x[0], x[1], { ok: "Bon", moyen: "À surveiller", ko: "Mauvais" }[x[2]], x[3], x[4]]), [], ["Note de santé /100", S.score]]],
    ["Trésorerie et BFR", [["Poste", "Montant (F)"], ["Trésorerie (" + K.tresoSource + ")", Math.round(K.treso)], ["Calcul théorique (contrôle)", Math.round(K.tresoCalc)], ["Objectif réserve " + mois + " mois", Math.round(K.reserveObj)], ["Besoin mensuel", Math.round(besoin)], ["Stock", Math.round(K.valStock)], ["Créances clients", Math.round(K.totCred)], ["BFR", Math.round(K.bfr)], ["En route", Math.round(K.valRoute)], ...Object.entries(K.ages).map(([k, v]) => ["Créances " + k, Math.round(v)])]],
    ["Stock valorisé", [["Article", "Type", "Catégorie", "Quantité", "En route", "Coût unitaire (F)", "Valeur (F)"], ...K.stP.map(x => [x.nom, "Produit", x.cat, x.q, "", Math.round(x.cu), Math.round(x.val)]), ...K.stC.map(x => [x.nom, "Composant", x.cat, x.q, x.route, Math.round(x.cu), Math.round(x.val)])]]]);
}

// =====================================================================  CAISSE
let PANIER = [], MODE = null, filtreCat = "", DATE_V = "", REM = { v: 0, t: "pct" };
// remises de vente : % par ligne (sur le prix de base) puis remise sur tout le ticket (% ou F), répartie à la valeur
const netLigne = l => Math.round((l.pb ?? l.pu) * (1 - (+l.rp || 0) / 100));
function totauxPanier() {
  PANIER.forEach(l => { if (l.pb === undefined) l.pb = l.pu; l.pu1 = netLigne(l); });
  const brut = PANIER.reduce((s, l) => s + l.qte * l.pb, 0), s1 = PANIER.reduce((s, l) => s + l.qte * l.pu1, 0);
  const G = Math.min(s1, Math.round(REM.t === "pct" ? s1 * Math.min(+REM.v || 0, 100) / 100 : +REM.v || 0)), tot = s1 - G;
  PANIER.forEach(l => l.pu = s1 ? l.pu1 * (tot / s1) : l.pu1);
  return { brut, s1, G, tot, remise: brut - tot };
}
async function vCaisse() {
  const ph = await photos(); try { await chargerRev(); } catch (e) { REV = REV || {}; } const emps = CFG.emplacements; if (!emps.includes(MEM.emp)) MEM.emp = CFG.emplacement_defaut || emps[0];
  MODE = MODE || CFG.modes[0];
  const prods = enVente(), cats = [...new Set(prods.map(p => p.categorie || "Autres"))];
  V.innerHTML = entete("Caisse", `Vendeur : <b>${esc(MOI.nom)}</b>`, `<label style="min-width:200px">Point de vente<select id="emp">${emps.map(e => `<option ${e === MEM.emp ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label>`) +
  `<div class="caisse"><div>
    <div class="filtres" style="margin-bottom:12px"><label style="flex:2 1 240px">Rechercher<input id="rch" placeholder="Nom du produit…" autocomplete="off"></label>
      <label style="flex:1 1 200px">N° de série (QR)<input id="ser" placeholder="10K-2612-001" autocapitalize="characters" style="font-family:ui-monospace,monospace"></label>
      <button class="ghost" id="bScan" style="flex:0 0 auto">${I("scan")} Scanner</button></div>
    <div class="puces-filtre"><button data-c="" class="${filtreCat ? "" : "on"}">Tous</button>${cats.map(c => `<button data-c="${esc(c)}" class="${filtreCat === c ? "on" : ""}">${esc(c)}</button>`).join("")}</div>
    <div class="tuiles" id="tuiles"></div>
    ${prods.length ? "" : vide("produits", "Aucun produit en vente", A() ? 'Ajoutez vos produits et leurs prix dans <a href="#/produits">Produits et prix</a>, ou importez votre historique Excel dans Réglages.' : "Un associé doit d'abord renseigner les produits.")}
  </div>
  <div class="card panier">${PRECO ? `<div class="alerte info" style="margin:0 0 12px">${I("achats")}<div><b>Livraison de la précommande ${esc(PRECO.num)}</b><br>${esc(PRECO.client?.nom || "")} · acompte déjà versé <b>${F(PRECO.acompte)}</b>. Scannez les QR des produits livrés, puis encaissez le reste.<br><button class="lien" id="bQuitPre">Abandonner la livraison</button></div></div>` : ""}<div class="tete"><b style="font-size:17px">${PRECO ? "Livraison" : "Vente en cours"}</b><button class="lien" id="bVider">Vider</button></div>
    <div class="lignes" id="lignes"></div>
    <div class="total" id="zoneTotal">
      <div class="champs" style="grid-template-columns:1fr .8fr;gap:10px;margin-bottom:10px"><label>Remise sur le ticket<input id="remG" inputmode="decimal" placeholder="0" value="${REM.v || ""}"></label><label>Type<select id="remT"><option value="pct">en %</option><option value="mt" ${REM.t === "mt" ? "selected" : ""}>en F CFA</option></select></label></div>
      <div class="t"><span>Total</span><b id="tot">0 F</b></div><div id="remInfo" style="font-size:13px;color:#BFE7CF;margin:-4px 0 8px;text-align:right"></div>
      <div class="modes" id="modes">${CFG.modes.map(m => `<button data-m="${esc(m)}" class="${m === MODE ? "on" : ""}">${esc(m)}</button>`).join("")}</div>
      <div class="champs" style="grid-template-columns:1fr 1fr;gap:10px">
        <label>Montant reçu<input id="recu" inputmode="numeric" placeholder="= total"></label>
        <label>Date de la vente<input id="dv" type="date" value="${esc(DATE_V || aujourdhui())}" max="${aujourdhui()}"></label>
        <label>Pays<select id="pays">${CFG.pays.map(p => `<option ${p === (MEM.pays || CFG.pays[0]) ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        <label>Client<input id="cli" placeholder="Nom (facultatif)" autocomplete="off" list="dlRev" value="${esc(PRECO?.client?.nom || "")}"><datalist id="dlRev">${Object.values(REV || {}).map(r => `<option value="${esc(r.nom)}">`).join("")}</datalist></label>
        <label>Téléphone<input id="tel" inputmode="tel" placeholder="Pour le reçu WhatsApp" autocomplete="off" value="${esc(PRECO?.client?.tel || "")}"></label>
      </div>
      <div class="rendu" id="rendu"></div>
      <button class="vif" id="bEnc" style="width:100%;min-height:58px;margin-top:14px;font-size:18px">${I("ok")} ${PRECO ? "Livrer et encaisser" : "Encaisser"}</button>
      ${PRECO ? "" : `<button class="ghost" id="bPre" style="width:100%;margin-top:8px">${I("achats")} Enregistrer en précommande</button>`}
      ${MOI.admin ? "" : '<p class="muted" style="margin:8px 0 0;font-size:12px;text-align:center">Vos ventes sont validées ensuite par l\'administrateur.</p>'}
    </div></div></div><button id="flot" hidden><span id="flotN"></span><span id="flotT"></span></button>`;
  $("flot").onclick = () => $("zoneTotal").scrollIntoView({ behavior: "smooth", block: "start" });
  try { const io = new IntersectionObserver(([e]) => document.body.classList.toggle("total-vu", e.isIntersecting), { threshold: 0.15 }); io.observe($("zoneTotal")); } catch (e) {}
  const dessinerTuiles = () => { const q = $("rch").value.trim().toLowerCase();
    $("tuiles").innerHTML = prods.filter(p => (!filtreCat || (p.categorie || "Autres") === filtreCat) && (!q || p.nom.toLowerCase().includes(q))).map(p => { const s = stockDe(p.code, MEM.emp);
      return `<button class="tuile" data-p="${esc(p.code)}"><div class="ph" style="background-image:${ph[p.code] ? `url('${esc(ph[p.code])}')` : "none"}">${ph[p.code] ? "" : I("photo")}</div><span class="stk ${s <= 0 ? "bas" : ""}">${s} en stock</span><b>${esc(p.nom)}</b><span class="px">${F(p.prix_vente)}</span></button>`; }).join(""); };
  dessinerTuiles(); dessinerPanier();
  $("rch").oninput = dessinerTuiles;
  $("emp").onchange = e => { MEM.emp = e.target.value; garder(); dessinerTuiles(); };
  $("pays").onchange = e => { MEM.pays = e.target.value; garder(); };
  V.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { filtreCat = b.dataset.c; V.querySelectorAll("[data-c]").forEach(x => x.classList.toggle("on", x === b)); dessinerTuiles(); });
  $("tuiles").addEventListener("click", e => { const t = e.target.closest("[data-p]"); if (t) ajouter(t.dataset.p); });
  $("modes").addEventListener("click", e => { const b = e.target.closest("[data-m]"); if (!b) return; MODE = b.dataset.m; $("modes").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); });
  $("recu").oninput = dessinerPanier;
  const marquerDate = () => { const x = $("dv"), ant = x.value && x.value !== aujourdhui(); x.style.borderColor = ant ? "var(--or)" : ""; x.style.background = ant ? "#FFF6E0" : ""; x.style.color = ant ? "#5A3D00" : ""; x.title = ant ? "Vente antidatée" : ""; };
  $("dv").onchange = () => { if ($("dv").value > aujourdhui()) $("dv").value = aujourdhui(); DATE_V = $("dv").value === aujourdhui() ? "" : $("dv").value; marquerDate(); }; marquerDate();
  $("bVider").onclick = () => { PANIER = []; REM = { v: 0, t: "pct" }; $("remG").value = ""; dessinerPanier(); };
  $("ser").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ajouterSerie($("ser").value); } });
  $("bScan").onclick = () => scanner(s => ajouterSerie(s));
  $("lignes").addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (!b) return; const l = PANIER[+b.dataset.i]; l.qte += +b.dataset.q; if (l.qte <= 0 || l.serie) PANIER.splice(+b.dataset.i, 1); dessinerPanier(); });
  $("lignes").addEventListener("change", e => { const x = e.target.closest("[data-pu]"), y = e.target.closest("[data-rp]");
    if (x) { PANIER[+x.dataset.pu].pb = num(x.value) ?? 0; dessinerPanier(); }
    if (y) { PANIER[+y.dataset.rp].rp = Math.min(100, Math.max(0, num(y.value) || 0)); dessinerPanier(); } });
  const majRem = () => { REM = { v: num($("remG").value) || 0, t: $("remT").value }; dessinerPanier(); }; $("remG").oninput = majRem; $("remT").onchange = majRem;
  $("bEnc").onclick = encaisser;
  if ($("bPre")) $("bPre").onclick = precommander;
  if ($("bQuitPre")) $("bQuitPre").onclick = () => { PRECO = null; PANIER = []; afficher(); };
}
function ajouter(code, serieN, opt) {
  const p = P[code]; if (!p) return;
  if (aOptions(p) && opt === undefined) return choisirOption(p, o => ajouter(code, serieN, o));
  const vr = opt || "", l = !serieN && PANIER.find(x => x.code === code && !x.serie && (x.var || "") === vr);
  if (l) l.qte++; else PANIER.push({ code, nom: p.nom + (vr ? " — " + vr : ""), var: vr || null, qte: 1, pu: +p.prix_vente || 0, serie: serieN || null, garantie_mois: +p.garantie_mois || 0 });
  dessinerPanier();
}
// choix de la puissance et du coloris (produits qui en ont)
function choisirOption(p, ok) {
  const pu = p.puissances || [], co = p.coloris || [], dispo = lib => { const n = varsDe(p.code, MEM.emp).find(([k]) => k === lib); return n ? ` <small>${n[1]} en stock</small>` : ""; };
  const d = fenetre(`<h2>${esc(p.nom)}</h2><p class="muted" style="margin:0 0 16px">Choisissez la version vendue.</p>
    ${pu.length ? `<div class="h" style="font-size:15px;margin-bottom:8px">Puissance</div><div class="choix-opt" id="oPu">${pu.map((x, i) => `<button type="button" data-v="${esc(x)}" class="${i ? "" : "on"}">${esc(x)}</button>`).join("")}</div>` : ""}
    ${co.length ? `<div class="h" style="font-size:15px;margin:16px 0 8px">Coloris</div><div class="choix-opt" id="oCo">${co.map((x, i) => `<button type="button" data-v="${esc(x)}" class="${i ? "" : "on"}">${esc(x)}</button>`).join("")}</div>` : ""}
    <p class="muted" id="oDispo" style="margin:14px 0 0"></p>
    <div class="pied"><button type="button" class="ghost" id="oSans">Sans préciser</button><button type="button" class="vif" id="oOk">${I("ok")} Ajouter</button></div>`);
  const val = id => d.querySelector("#" + id + " .on")?.dataset.v || "", lib = () => libVar(val("oPu"), val("oCo"));
  const maj = () => { const n = varsDe(p.code, MEM.emp).find(([k]) => k === lib()); $("oDispo").textContent = `${lib()} : ${n ? n[1] : 0} en stock à ${MEM.emp || ""}`; };
  d.querySelectorAll(".choix-opt").forEach(g => g.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; g.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); maj(); })); maj();
  $("oOk").onclick = () => { fermer(); ok(lib()); }; $("oSans").onclick = () => { fermer(); ok(""); };
}
async function ajouterSerie(txt) {
  const s = serie(txt); if (!s) return toast("Numéro de série invalide (ex. 10K-2612-001).", 1);
  if (PANIER.some(l => l.serie === s.serie)) return toast("Ce pack est déjà dans la vente.", 1);
  const pk = await getDoc(doc(db, "packs", s.serie));
  if (!pk.exists()) return toast(s.serie + " n'est pas enregistré à l'atelier.", 1);
  if (pk.data().statut === "vendu") return toast(s.serie + " est déjà vendu (vente " + (pk.data().vente || "?") + ").", 1);
  const mod = pk.data().modele || s.modele, prod = Object.values(P).find(p => p.lien_atelier === mod && p.en_vente !== false) || P[mod];
  if (!prod) return toast("Aucun produit lié au modèle " + mod + ".", 1);
  const sansNo = PANIER.find(l => l.code === prod.code && !l.serie && l.qte > 0);
  if (sansNo) { sansNo.qte--; if (!sansNo.qte) PANIER.splice(PANIER.indexOf(sansNo), 1); PANIER.push({ code: prod.code, nom: sansNo.nom, var: sansNo.var || null, qte: 1, pu: sansNo.pu, pb: sansNo.pb, rp: sansNo.rp, serie: s.serie, garantie_mois: +prod.garantie_mois || 0 }); dessinerPanier(); }
  else ajouter(prod.code, s.serie);
  if ($("ser")) $("ser").value = ""; toast(s.serie + " ajouté.");
}
function dessinerPanier() {
  const T = totauxPanier(), tot = T.tot;
  $("lignes").innerHTML = PANIER.length ? PANIER.map((l, i) => `<div class="ligne"><div><div class="n">${esc(l.nom)}</div>${l.serie ? `<div class="s">${esc(l.serie)}</div>` : ""}</div><b>${F(l.qte * l.pu)}</b>
    <div class="qte"><button data-q="-1" data-i="${i}" aria-label="Moins">−</button><b>${l.qte}</b>${l.serie ? "" : `<button data-q="1" data-i="${i}" aria-label="Plus">+</button>`}</div>
    <label class="qte" style="font-weight:500;color:var(--soft)">prix <input data-pu="${i}" inputmode="numeric" value="${l.pb ?? l.pu}"></label>
    <label class="qte" style="font-weight:500;color:var(--soft)">remise % <input data-rp="${i}" inputmode="decimal" value="${l.rp || ""}" placeholder="0" style="width:64px"></label>
    ${l.rp ? `<span class="muted" style="font-size:12px;grid-column:1/-1">${F(l.pb)} − ${nf(l.rp)} % = <b>${F(netLigne(l))}</b> l'unité</span>` : ""}</div>`).join("")
    : `<div class="vide" style="padding:24px 0">${I("caisse")}<b>Panier vide</b>Touchez un produit ou scannez un QR.</div>`;
  $("tot").textContent = F(tot) + (PRECO ? ` · reste ${F(Math.max(0, tot - PRECO.acompte))}` : "");
  if ($("remInfo")) $("remInfo").innerHTML = T.remise > 0 ? `Prix normal ${F(T.brut)} · <b>remise ${F(T.remise)}</b>` : "";
  const nArt = PANIER.reduce((s, l) => s + l.qte, 0); $("flot").hidden = !nArt; $("flotN").textContent = `Panier · ${nArt} article${nArt > 1 ? "s" : ""}`; $("flotT").textContent = F(tot) + " ›";
  const r = num($("recu").value), e = $("rendu"), du = Math.max(0, tot - (PRECO?.acompte || 0));
  if (!PANIER.length || r === null) { e.className = "rendu"; e.innerHTML = ""; }
  else if (r >= du) { e.className = "rendu"; e.innerHTML = `<span>Monnaie à rendre</span><b>${F(r - du)}</b>`; }
  else { e.className = "rendu credit"; e.innerHTML = `<span>Paiement partiel : reste à solder</span><b>${F(du - r)}</b>`; }
}
async function encaisser() {
  if (!PANIER.length) return toast("Le panier est vide.", 1);
  const T = totauxPanier(), tot = T.tot, dejaPre = PRECO?.acompte || 0, du = Math.max(0, tot - dejaPre), r = num($("recu").value), nouveau = r === null ? du : Math.min(r, du), paye = dejaPre + nouveau, reste = tot - paye, pre = PRECO;
  const cli = { nom: $("cli").value.trim(), tel: $("tel").value.trim() }, rvC = Object.values(REV || {}).find(r => cli.nom && r.nom.toLowerCase() === cli.nom.toLowerCase());
  if (reste > 0 && !cli.nom) return toast("Vente à crédit : indiquez le nom du client.", 1);
  $("bEnc").disabled = true;
  const now = new Date(), auj = aujourdhui(), date = ($("dv")?.value && $("dv").value <= auj) ? $("dv").value : auj, aamm = auj.slice(2, 4) + auj.slice(5, 7), emp = MEM.emp;   // numero = mois de saisie (jamais de doublon)
  if (date !== auj && !confirm(`Enregistrer cette vente à la date du ${dateFr(date)} ?`)) return;
  const lignes = PANIER.map(l => ({ code: l.code, nom: l.nom, ...(l.var ? { var: l.var } : {}), qte: l.qte, pu: Math.round(l.pu * 100) / 100, serie: l.serie, garantie_mois: l.garantie_mois, ...(l.pb - l.pu > 0.004 ? { pu_brut: l.pb, remise_pct: +l.rp || null } : {}) }));
  try {
    const v = await runTransaction(db, async tx => {
      const cr = doc(db, "compteurs", "ventes"), cs = await tx.get(cr);
      const codes = [...new Set(lignes.map(l => l.code))], ss = await Promise.all(codes.map(c => tx.get(doc(db, "stocks", c))));
      const series = lignes.filter(l => l.serie).map(l => l.serie), ps = await Promise.all(series.map(s => tx.get(doc(db, "packs", s))));
      for (const p of ps) if (!p.exists() || p.data().statut === "vendu") throw new Error(p.id + " n'est plus disponible.");
      const n = cs.exists() && cs.data().aamm === aamm ? cs.data().n + 1 : 1, id = "V-" + aamm + "-" + String(n).padStart(4, "0");
      if (pre) { const ps = await tx.get(doc(db, "precommandes", pre.id)); if (!ps.exists() || ps.data().statut !== "attente") throw new Error("la précommande " + pre.num + " n'est plus en attente."); }
      const v = { num: id, date, le: now.toISOString(), vendeur: MOI.nom, vendeur_uid: MOI.uid, emplacement: emp, pays: $("pays").value, client: cli, lignes, total: tot,
        paiements: [...(pre ? (pre.acomptes || []).map(a => ({ ...a, acompte: true })) : []), ...(nouveau > 0 ? [{ le: now.toISOString(), mode: MODE, montant: nouveau, recu: r ?? nouveau, par: MOI.nom }] : [])], paye, reste, statut: reste > 0 ? "credit" : "payee", source: pre ? "precommande" : "caisse",
        ...(pre ? { precommande: pre.id } : {}), ...(rvC ? { revendeur: rvC.id } : {}), ...(T.remise > 0 ? { remise_accordee: T.remise, remise_ticket: T.G ? { v: REM.v, t: REM.t, montant: T.G } : null } : {}), ...(date !== auj ? { antidatee: true, saisie_le: now.toISOString() } : {}), remise: lignes.reduce((s, l) => s + Math.max(0, ((+P[l.code]?.prix_vente || 0) - l.pu) * l.qte), 0),
        validation: MOI.admin ? "validee" : "a_valider", ...(MOI.admin ? { validee_par: MOI.nom, validee_le: now.toISOString() } : {}) };
      if (pre) tx.update(doc(db, "precommandes", pre.id), { statut: "livree", vente: id, livree_le: now.toISOString(), livree_par: MOI.nom });
      tx.set(cr, { aamm, n }); tx.set(doc(db, "ventes", id), v);
      codes.forEach((c, i) => { const st = etatStock(ss[i]); st.q[emp] = (st.q[emp] || 0) - lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0);
        lignes.filter(l => l.code === c && l.var).forEach(l => ajVar(st, l.var, emp, -l.qte, true)); ecrireStock(tx, c, st);
        tx.set(doc(db, "mouvements", id + "-" + c), { date, le: now.toISOString(), code: c, emplacement: emp, qte: -lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0), type: "vente", ref: id, par: MOI.nom }); });
      for (const s of series) tx.update(doc(db, "packs", s), { statut: "vendu", vendu_le: date, vente: id, modifie_le: now.toISOString() });
      return v;
    });
    PANIER = []; REM = { v: 0, t: "pct" }; $("recu").value = ""; $("cli").value = ""; $("tel").value = ""; if ($("remG")) $("remG").value = ""; dessinerPanier();
    if (pre) { PRECO = null; compterAttentes().then(() => menu("caisse")); afficher(); }
    if (!MOI.admin) compterAttentes();
    toast("Vente " + v.num + " enregistrée" + (MOI.admin ? "." : " : en attente de validation.")); recu(v);
  } catch (err) { toast("Échec : " + err.message, 1); }
  if ($("bEnc")) $("bEnc").disabled = false;
}


// ---------- mentions legales (Cote d'Ivoire) ----------
const REGIMES = { "": "Non renseigné", nonimm: "Pas encore immatriculée", TEE: "Entreprenant · Taxe d'État de l'entreprenant (TEE)", IS: "Impôt synthétique", RSI: "Régime du réel simplifié (RSI)", RNI: "Régime du réel normal (RNI)" };
const assujettiTVA = () => ["RSI", "RNI"].includes(CFG.regime);
const tvaDe = ttc => { const t = (+CFG.tva || 18) / 100, ht = Math.round(ttc / (1 + t)); return { ht, tva: ttc - ht, taux: +CFG.tva || 18 }; };
const mentionTVA = () => assujettiTVA() ? `Prix TTC, TVA ${+CFG.tva || 18} % incluse` : CFG.regime === "TEE" ? "Non assujetti à la TVA (régime de l'entreprenant)" : CFG.regime === "IS" ? "Non assujetti à la TVA (impôt synthétique)" : "";
function enteteLegal(ticket) {
  const l1 = [CFG.nom, CFG.forme, CFG.capital ? "au capital de " + CFG.capital : ""].filter(Boolean).join(" · "), siege = CFG.siege || CFG.adresse;
  const ids = [CFG.rccm ? "RCCM " + CFG.rccm : "", CFG.cc ? "NCC " + CFG.cc : ""].filter(Boolean).join(" · "), fisc = [["RSI", "RNI", "TEE", "IS"].includes(CFG.regime) ? REGIMES[CFG.regime].split(" · ")[0].replace(/\s*\(.*\)/, "") : "", CFG.centre_impots ? "Centre des impôts : " + CFG.centre_impots : ""].filter(Boolean).join(" · ");
  if (ticket) return `<div class="c"><h1>GREENBRIDGE</h1><div>${esc(CFG.slogan)}</div><div style="font-size:11px">${esc(l1)}</div><div>${esc(siege)}</div><div>Tél. ${esc(CFG.tel)}</div>${ids ? `<div style="font-size:11px">${esc(ids)}</div>` : ""}${fisc ? `<div style="font-size:11px">${esc(fisc)}</div>` : ""}</div>`;
  return `<div style="margin-top:8px">${esc(l1)}<br>${esc(siege)}<br>Tél. ${esc(CFG.tel)} · ${esc(CFG.site)}${ids ? "<br>" + esc(ids) : ""}${fisc ? "<br>" + esc(fisc) : ""}</div>`;
}
const piedLegal = () => `${mentionTVA() ? `<div class="c" style="font-size:11px">${esc(mentionTVA())}</div>` : ""}${CFG.mentions ? `<div class="c" style="font-size:11px">${esc(CFG.mentions)}</div>` : ""}`;
// montant en lettres (factures) : 125450 -> « cent vingt-cinq mille quatre cent cinquante »
function enLettres(n) {
  n = Math.round(Math.abs(+n || 0)); if (!n) return "zéro";
  const U = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"], D = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];
  const moins100 = x => { if (x <= 16) return U[x]; if (x < 20) return "dix-" + U[x - 10];
    let d = Math.floor(x / 10), u = x % 10; if (d === 7 || d === 9) { d -= 1; u += 10; }
    const base = d === 8 ? "quatre-vingt" : D[d]; if (!u) return d === 8 ? "quatre-vingts" : base;
    if ((u === 1 || u === 11) && d !== 8) return base + " et " + moins100(u); return base + "-" + moins100(u); };
  const moins1000 = (x, finale) => { const c = Math.floor(x / 100), r = x % 100; let t = "";
    if (c) t = (c > 1 ? U[c] + " " : "") + "cent" + (c > 1 && !r && finale ? "s" : ""); if (r) { let m = moins100(r); if (!finale && r === 80) m = "quatre-vingt"; t += (t ? " " : "") + m; } return t; };
  const parts = []; const mds = Math.floor(n / 1e9), mns = Math.floor(n / 1e6) % 1000, ml = Math.floor(n / 1000) % 1000, r = n % 1000;
  if (mds) parts.push(moins1000(mds, true) + " milliard" + (mds > 1 ? "s" : "")); if (mns) parts.push(moins1000(mns, true) + " million" + (mns > 1 ? "s" : ""));
  if (ml) parts.push(ml === 1 ? "mille" : moins1000(ml, false) + " mille"); if (r) parts.push(moins1000(r, true));
  return parts.join(" ");
}
// ---------- recu / facture ----------
const finGarantie = (v, l) => { if (!l.garantie_mois) return ""; const d = new Date(v.date + "T12:00"); d.setMonth(d.getMonth() + l.garantie_mois); return d.toLocaleDateString("fr-FR"); };
function htmlTicket(v) {
  const rendu = v.paiements?.[0] && v.paiements[0].recu > v.paiements[0].montant ? v.paiements[0].recu - v.paiements[0].montant : 0;
  const tv = assujettiTVA() ? tvaDe(v.total) : null;
  return `<div class="ticket">${enteteLegal(true)}<hr>
  <div>Reçu <b>${esc(v.num)}</b></div><div>${v.le && v.le.slice(0, 10) === v.date ? new Date(v.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : new Date(v.date + "T12:00").toLocaleDateString("fr-FR")} · ${esc(v.vendeur)}</div>${v.client?.nom ? `<div>Client : ${esc(v.client.nom)}</div>` : ""}<hr>
  <table style="width:100%">${v.lignes.map(l => { const pb = l.pu_brut ?? l.pu; return `<tr><td colspan="2">${esc(l.nom)}${l.serie ? `<br>N° ${esc(l.serie)}` : ""}</td></tr><tr><td>${l.qte} × ${nf(pb)}${l.remise_pct ? ` <i>(remise ${nf(l.remise_pct)} %)</i>` : ""}</td><td class="r">${nf(l.qte * pb)}</td></tr>`; }).join("")}</table><hr>
  <table style="width:100%">${v.remise_accordee > 0 ? `<tr><td>Sous-total</td><td class="r">${nf(v.total + v.remise_accordee)}</td></tr><tr><td>Remise${v.remise_ticket && v.lignes.some(l => l.remise_pct) ? " (ticket + articles)" : v.remise_ticket ? (v.remise_ticket.t === "pct" ? " " + nf(v.remise_ticket.v) + " % sur le ticket" : " sur le ticket") : " sur articles"}</td><td class="r">− ${nf(v.remise_accordee)}</td></tr>` : ""}${tv ? `<tr><td>Total HT</td><td class="r">${nf(tv.ht)}</td></tr><tr><td>TVA ${tv.taux} %</td><td class="r">${nf(tv.tva)}</td></tr>` : ""}<tr><td class="gt">TOTAL${tv ? " TTC" : ""}</td><td class="r gt">${nf(v.total)} F</td></tr>
  ${(v.paiements || []).map(p => `<tr><td>${p.acompte ? "Acompte · " : ""}${esc(p.mode)}</td><td class="r">${nf(p.recu ?? p.montant)}</td></tr>`).join("")}
  ${rendu ? `<tr><td>Rendu</td><td class="r">${nf(rendu)}</td></tr>` : ""}${v.reste > 0 ? `<tr><td><b>RESTE À PAYER</b></td><td class="r"><b>${nf(v.reste)} F</b></td></tr>` : ""}</table>
  ${v.lignes.some(l => l.garantie_mois) ? `<hr>${v.lignes.filter(l => l.garantie_mois).map(l => `<div>Garantie ${esc(l.nom)}${l.serie ? " " + esc(l.serie) : ""} : jusqu'au ${finGarantie(v, l)}</div>`).join("")}` : ""}
  <hr><div class="c">${esc(CFG.pied)}</div>${piedLegal()}<div class="c">${esc(CFG.site)} · WhatsApp ${esc(CFG.tel)}</div></div>`;
}
function htmlFacture(v) {
  const tv = assujettiTVA() ? tvaDe(v.total) : null;
  return `<div class="facture"><div class="en"><div><h1>GREENBRIDGE</h1><div style="color:#666;font-size:11px;letter-spacing:.3em">TECHNOLOGIES</div>${enteteLegal(false)}</div>
  <div style="text-align:right"><div style="font:900 20px Archivo,Arial;color:#0F3B2A">FACTURE</div><div>N° <b>${esc(v.num)}</b></div><div>Date : ${dateFr(v.date)}</div><div>Vendeur : ${esc(v.vendeur)}</div></div></div>
  <div style="margin-bottom:14px"><b>Client :</b> ${esc(v.client?.nom || "Client comptoir")}${v.client?.tel ? " · " + esc(v.client.tel) : ""}</div>
  <table style="width:100%"><thead><tr><th>Désignation</th><th>N° de série</th><th>Garantie</th><th style="text-align:right">Qté</th><th style="text-align:right">Prix unitaire</th><th style="text-align:right">Total</th></tr></thead><tbody>
  ${v.lignes.map(l => { const pb = l.pu_brut ?? l.pu; return `<tr><td>${esc(l.nom)}${l.remise_pct ? `<br><span style="font-size:11px;color:#666">remise ${nf(l.remise_pct)} %</span>` : ""}</td><td>${esc(l.serie || "")}</td><td>${l.garantie_mois ? "jusqu'au " + finGarantie(v, l) : ""}</td><td style="text-align:right">${l.qte}</td><td style="text-align:right">${F(pb)}</td><td style="text-align:right">${F(l.qte * pb)}</td></tr>`; }).join("")}</tbody></table>
  <table class="tot">${v.remise_accordee > 0 ? `<tr><td>Sous-total</td><td style="text-align:right">${F(v.total + v.remise_accordee)}</td></tr><tr><td>Remise accordée</td><td style="text-align:right">− ${F(v.remise_accordee)}</td></tr>` : ""}${tv ? `<tr><td>Total HT</td><td style="text-align:right">${F(tv.ht)}</td></tr><tr><td>TVA ${tv.taux} %</td><td style="text-align:right">${F(tv.tva)}</td></tr>` : ""}<tr><td>Total${tv ? " TTC" : ""}</td><td style="text-align:right"><b>${F(v.total)}</b></td></tr><tr><td>Payé</td><td style="text-align:right">${F(v.paye)}</td></tr><tr><td><b>Reste à payer</b></td><td style="text-align:right"><b>${F(v.reste)}</b></td></tr></table>
  <p style="margin-top:24px;font-size:12px;color:#555">${(v.paiements || []).map(p => `${dateFr(p.le.slice(0, 10))} : ${esc(p.mode)} ${F(p.montant)}`).join(" · ")}</p>
  <p style="margin-top:18px">Arrêtée la présente facture à la somme de : <b>${esc(enLettres(v.total))} francs CFA</b>${tv ? " TTC" : ""}.</p>
  <p style="margin-top:30px;font-size:12px;color:#555;border-top:1px solid #ddd;padding-top:10px">${esc(CFG.pied)} Montants en francs CFA.${mentionTVA() ? " " + esc(mentionTVA()) + "." : ""}${CFG.mentions ? "<br>" + esc(CFG.mentions) : ""}</p></div>`;
}
function imprimer(html) { $("impr").innerHTML = html; setTimeout(() => window.print(), 50); }
function recu(v) {
  const d = fenetre(`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><h2 style="margin:0">${v.reste > 0 ? "Vente à crédit" : "Vente encaissée"} · ${esc(v.num)}</h2>${puceStatut(v.statut)}</div>
    <div class="apercu">${htmlTicket(v)}</div>
    <div class="pied"><button class="ghost" id="bWa">${I("wa")} WhatsApp</button><button class="ghost" id="bA4">${I("impr")} Facture A4</button><button id="bTk">${I("impr")} Imprimer le reçu</button><button class="vif" data-fermer>Nouvelle vente</button></div>`);
  d.querySelector("#bTk").onclick = () => imprimer(htmlTicket(v));
  d.querySelector("#bA4").onclick = () => imprimer(htmlFacture(v));
  d.querySelector("#bWa").onclick = () => {
    const t = `${CFG.nom}\nReçu ${v.num} du ${dateFr(v.date)}\n${v.lignes.map(l => `${l.qte} × ${l.nom}${l.serie ? " (" + l.serie + ")" : ""} : ${nf(l.qte * (l.pu_brut ?? l.pu))} F`).join("\n")}${v.remise_accordee > 0 ? `\nRemise : − ${nf(v.remise_accordee)} F` : ""}\nTotal : ${nf(v.total)} F${v.reste > 0 ? `\nReste à payer : ${nf(v.reste)} F` : ""}\n${v.lignes.filter(l => l.garantie_mois).map(l => `Garantie ${l.nom} jusqu'au ${finGarantie(v, l)}`).join("\n")}\nMerci ! ${CFG.site}`;
    let tel = (v.client?.tel || "").replace(/\D/g, ""); if (tel.length === 10) tel = "225" + tel;
    window.open("https://wa.me/" + tel + "?text=" + encodeURIComponent(t), "_blank", "noopener");
  };
}

// =====================================================================  VENTES
let fV = { mois: "", vendeur: "", statut: "", q: "" };
async function vVentes() {
  const cur = cleMois(aujourdhui()); fV.mois = fV.mois || cur;
  const vs = fV.mois === "tout" ? await toutes("ventes") : await ventesDepuis(fV.mois + "-01", moisSuivant(fV.mois) + "-01");
  vs.sort((a, b) => (b.le || b.date).localeCompare(a.le || a.date));
  const moisOpt = []; for (let m = cur, i = 0; i < 24; i++, m = moisPrecedent(m)) moisOpt.push(m);
  const vendeurs = [...new Set(vs.map(v => v.vendeur).filter(Boolean))].sort();
  V.innerHTML = entete("Ventes", "Toutes les ventes de la caisse et l'historique importé.", `<button class="ghost" id="bX">${I("dl")} Excel</button><a class="btn vif" href="#/caisse">${I("plus")} Nouvelle vente</a>`) +
  (MOI.admin && VALID.length ? `<div class="card" style="margin-bottom:16px;border:2px solid var(--or)"><div class="h">Ventes à valider <small>${VALID.length} · ${F(VALID.reduce((s, v) => s + v.total, 0))}</small><button class="vif petit" id="bToutVal">${I("ok")} Tout valider</button></div>
    <p class="muted" style="margin:0 0 10px">Saisies par l'équipe : le stock a déjà bougé et le client a son reçu, mais elles n'entrent dans le chiffre d'affaires et les rapports qu'après votre validation. Vérifiez surtout les <b>remises</b> et les <b>crédits</b>.</p>
    <div class="scroll"><table><tbody>${VALID.sort((a, b) => (a.le || a.date).localeCompare(b.le || b.date)).map(v => `<tr><td><a href="#/vente/${esc(v.id)}"><b>${esc(v.num)}</b></a><br><span class="muted">${dateFr(v.date)} · ${esc(v.vendeur || "")}</span></td><td style="white-space:normal">${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}${v.client?.nom ? `<br><span class="muted">${esc(v.client.nom)}</span>` : ""}</td><td>${puceStatut(v.statut)}${remiseDe(v) > 0 ? ` <span class="puce or">Remise ${F(remiseDe(v))}</span>` : ""}${v.antidatee ? ` <span class="puce bleu">Antidatée</span>` : ""}</td><td class="d"><b>${F(v.total)}</b></td><td class="d" style="white-space:nowrap"><button class="vif petit" data-val="${esc(v.id)}">Valider</button> <a class="btn ghost petit" href="#/vente/${esc(v.id)}">Voir</a></td></tr>`).join("")}</tbody></table></div></div>` : "") +
  `<div class="card"><div class="filtres">
    <label>Rechercher<input id="q" value="${esc(fV.q)}" placeholder="N° de vente, client, produit, n° de série…"></label>
    <label>Mois<select id="fm"><option value="tout" ${fV.mois === "tout" ? "selected" : ""}>Tout l'historique</option>${moisOpt.map(m => `<option value="${m}" ${fV.mois === m ? "selected" : ""}>${moisDe(m)}</option>`).join("")}</select></label>
    <label>Vendeur<select id="fv"><option value="">Tous</option>${vendeurs.map(x => `<option ${fV.vendeur === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    <label>Statut<select id="fs"><option value="">Tous</option><option value="a_valider" ${fV.statut === "a_valider" ? "selected" : ""}>À valider</option>${Object.entries(STATUTS).map(([k, [t]]) => `<option value="${k}" ${fV.statut === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
  </div><div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Produits</th><th>Vendeur</th><th>Statut</th><th class="d">Total</th><th class="d">Payé</th><th class="d">Reste</th></tr></thead><tbody id="lv"></tbody></table></div></div>`;
  let sel = [];
  const dessiner = () => {
    fV = { mois: $("fm").value, vendeur: $("fv").value, statut: $("fs").value, q: $("q").value.trim() }; const q = fV.q.toLowerCase();
    sel = vs.filter(v => (!fV.vendeur || v.vendeur === fV.vendeur) && (!fV.statut || (fV.statut === "a_valider" ? aValider(v) : v.statut === fV.statut)) && (!q || [v.num, v.client?.nom, v.client?.tel, v.commentaire, ...v.lignes.map(l => l.nom + " " + (l.serie || ""))].join(" ").toLowerCase().includes(q)));
    const a = actives(sel);
    $("lv").innerHTML = sel.map(v => `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num || v.id)}</b></td><td>${dateFr(v.date)}</td><td>${esc(v.client?.nom || (v.source === "import" ? v.commentaire : "") || "—")}</td><td style="white-space:normal;min-width:180px">${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}</td><td>${esc(v.vendeur || "")}</td><td>${puceStatut(v.statut) + puceValid(v) + (v.remise > 0 ? ' <span class="puce or">Remise</span>' : "")}</td><td class="d">${F(v.total)}</td><td class="d">${F(v.paye)}</td><td class="d ${v.reste > 0 && v.statut !== "annulee" ? "neg" : ""}">${v.reste > 0 ? F(v.reste) : "—"}</td></tr>`).join("")
      + (sel.length ? `<tr class="totaux"><td colspan="6">${a.length} vente${a.length > 1 ? "s" : ""} (hors annulées)</td><td class="d">${F(a.reduce((s, v) => s + v.total, 0))}</td><td class="d">${F(a.reduce((s, v) => s + v.paye, 0))}</td><td class="d">${F(a.reduce((s, v) => s + v.reste, 0))}</td></tr>` : `<tr><td colspan="9" class="muted">Aucune vente.</td></tr>`);
  };
  dessiner();
  for (const k of ["q", "fv", "fs"]) $(k).addEventListener("input", dessiner);
  $("fm").onchange = () => { fV.mois = $("fm").value; afficher(); };
  $("bX").onclick = () => classeur("GreenBridge_ventes_" + (fV.mois || "tout"), feuillesVentes(sel));
  V.querySelectorAll("[data-val]").forEach(b => b.onclick = async () => { b.disabled = true; await validerVentes([b.dataset.val]); });
  if ($("bToutVal")) $("bToutVal").onclick = async () => { if (!confirm(`Valider les ${VALID.length} ventes en attente (${F(VALID.reduce((s, v) => s + v.total, 0))}) ?`)) return; await validerVentes(VALID.map(v => v.id)); };
}
async function validerVentes(ids) {
  const now = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 400) { const b = writeBatch(db); ids.slice(i, i + 400).forEach(id => b.update(doc(db, "ventes", id), { validation: "validee", validee_par: MOI.nom, validee_le: now })); await b.commit(); }
  toast(ids.length > 1 ? ids.length + " ventes validées." : "Vente validée."); await compterAttentes(); afficher();
}
async function annulerVente(v, extra = {}) {
  await runTransaction(db, async tx => {
    const codes = [...new Set(v.lignes.map(l => l.code))], ss = await Promise.all(codes.map(c => tx.get(doc(db, "stocks", c))));
    const emp = v.emplacement || CFG.emplacement_defaut;
    if (v.source !== "import") codes.forEach((c, i) => { const st = etatStock(ss[i]); const n = v.lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0); if (v.source === "depot" && v.revendeur) st.depot[v.revendeur] = (st.depot[v.revendeur] || 0) + n; else st.q[emp] = (st.q[emp] || 0) + n;
      v.lignes.filter(l => l.code === c && l.var).forEach(l => ajVar(st, l.var, emp, l.qte)); ecrireStock(tx, c, st);
      tx.set(doc(db, "mouvements", v.id + "-ANN-" + c), { date: aujourdhui(), le: new Date().toISOString(), code: c, emplacement: emp, qte: n, type: "annulation", ref: v.id, par: MOI.nom }); });
    for (const l of v.lignes.filter(l => l.serie)) tx.update(doc(db, "packs", l.serie), { statut: "stock", vendu_le: null, vente: null });
    tx.update(doc(db, "ventes", v.id), { statut: "annulee", annulee_le: new Date().toISOString(), annulee_par: MOI.nom, ...extra });
  });
}
async function vVente(id) {
  const s = await getDoc(doc(db, "ventes", id)); if (!s.exists()) { V.innerHTML = entete("Vente introuvable") + `<a class="btn ghost" href="#/ventes">${I("retour")} Ventes</a>`; return; }
  const v = { id, ...s.data() }, cout = A() ? coutVente(v) : null;
  V.innerHTML = entete(`Vente ${esc(v.num || id)}`, `${dateFr(v.date)} · ${esc(v.vendeur || "")} · ${esc(v.emplacement || v.pays || "")}${v.source === "import" ? " · historique Excel" : ""}`,
    `<a class="btn ghost" href="#/ventes">${I("retour")} Ventes</a><button class="ghost" id="bTk">${I("impr")} Reçu</button><button class="ghost" id="bA4">${I("impr")} Facture A4</button>`) +
  (aValider(v) ? (MOI.admin ? `<div class="card" style="margin-bottom:16px;border:2px solid var(--or)"><div class="h">Vente à valider <small>saisie par ${esc(v.vendeur || "?")}</small></div>
      ${remiseDe(v) > 0 ? `<div class="alerte ko" style="margin:0 0 12px">${I("alerte")}<div><b>Remise de ${F(remiseDe(v))}</b> par rapport aux prix du catalogue : ${esc(v.lignes.filter(l => (+P[l.code]?.prix_vente || 0) > l.pu).map(l => `${l.nom} vendu ${nf(l.pu)} F au lieu de ${nf(P[l.code].prix_vente)} F`).join(" · "))}</div></div>` : ""}
      ${v.reste > 0 ? `<div class="alerte info" style="margin:0 0 12px">${I("credits")}<div>Vente à crédit : reste <b>${F(v.reste)}</b> à encaisser auprès de ${esc(v.client?.nom || "?")}.</div></div>` : ""}
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="vif" id="bVal">${I("ok")} Valider la vente</button><button class="danger" id="bRef">Refuser et annuler</button></div>
      <p class="muted" style="margin:10px 0 0;font-size:12px">Refuser annule la vente : les produits reviennent en stock et les QR sont libérés.</p></div>`
    : `<div class="alerte info" style="margin:0 0 16px">${I("cadenas")}<div>Vente <b>en attente de validation</b> par l'administrateur.</div></div>`) : "") +
  `<div class="grille g2"><div class="card"><div class="h">Détail ${puceStatut(v.statut)}${puceValid(v)}</div>
    <div class="scroll"><table><thead><tr><th>Produit</th><th>N° de série</th><th class="d">Qté</th><th class="d">Prix</th><th class="d">Total</th></tr></thead><tbody>
    ${v.lignes.map(l => `<tr><td><b>${esc(l.nom)}</b></td><td>${l.serie ? `<span style="font-family:ui-monospace,monospace">${esc(l.serie)}</span>` : "—"}</td><td class="d">${l.qte}</td><td class="d">${F(l.pu)}</td><td class="d">${F(l.qte * l.pu)}</td></tr>`).join("")}
    <tr class="totaux"><td colspan="4">Total</td><td class="d">${F(v.total)}</td></tr></tbody></table></div>
    ${A() && cout !== null ? `<p class="muted" style="margin:12px 0 0">Coût de revient estimé : <b>${F(cout)}</b> · marge <b class="${v.total - cout < 0 ? "neg" : "pos"}">${F(v.total - cout)}</b>${sansCout(v) ? " (coûts incomplets)" : ""}</p>` : ""}
    <p class="muted" style="margin:8px 0 0">Client : <b>${esc(v.client?.nom || "—")}</b>${v.client?.tel ? " · " + esc(v.client.tel) : ""}${v.commentaire ? " · " + esc(v.commentaire) : ""}</p></div>
  <div class="pile"><div class="card"><div class="h">Paiements</div>
    ${(v.paiements || []).length ? `<table><tbody>${v.paiements.map(p => `<tr><td>${dateFr((p.le || "").slice(0, 10))}</td><td>${esc(p.mode)}</td><td class="muted">${esc(p.par || "")}</td><td class="d"><b>${F(p.montant)}</b></td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aucun paiement.</p>'}
    <div class="analyse"><div><b>${F(v.paye)}</b><span>Payé</span></div><div><b class="${v.reste > 0 ? "neg" : ""}">${F(v.reste)}</b><span>Reste à payer</span></div></div>
    ${v.reste > 0 && v.statut !== "annulee" ? `<button class="vif" id="bPay" style="width:100%;margin-top:14px">${I("plus")} Enregistrer un paiement</button>` : ""}</div>
    ${A() && v.statut !== "annulee" ? `<div class="card"><div class="h">Annulation</div><p class="muted" style="margin:0 0 12px">Annule la vente, remet les produits en stock et libère les packs. Réservé aux associés.</p><button class="danger" id="bAnn">${I("poubelle")} Annuler cette vente</button></div>` : ""}
  </div></div>`;
  $("bTk").onclick = () => imprimer(htmlTicket(v)); $("bA4").onclick = () => imprimer(htmlFacture(v));
  if ($("bPay")) $("bPay").onclick = () => paiement(v);
  if ($("bAnn")) $("bAnn").onclick = async () => {
    if (!confirm(`Annuler la vente ${v.num} ? Les produits reviennent en stock.`)) return;
    await annulerVente(v); await compterAttentes(); toast("Vente annulée."); afficher();
  };
  if ($("bVal")) $("bVal").onclick = async () => { $("bVal").disabled = true; await validerVentes([v.id]); };
  if ($("bRef")) $("bRef").onclick = async () => {
    const motif = prompt(`Refuser la vente ${v.num} ? Elle sera annulée et les produits reviendront en stock.\n\nMotif (facultatif) :`, ""); if (motif === null) return;
    await annulerVente(v, { validation: "refusee", refusee_motif: motif.trim(), validee_par: MOI.nom, validee_le: new Date().toISOString() }); await compterAttentes(); toast("Vente refusée et annulée."); afficher();
  };
}
function paiement(v) {
  const d = fenetre(`<h2>Paiement · ${esc(v.num)}</h2><p class="muted" style="margin:0 0 14px">${esc(v.client?.nom || "")} · reste à payer <b>${F(v.reste)}</b></p>
  <form id="fPay"><div class="champs"><label>Montant<input name="m" inputmode="numeric" value="${v.reste}" required></label><label>Mode<select name="mode">${CFG.modes.map(m => `<option>${esc(m)}</option>`).join("")}</select></label></div>
  <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Encaisser</button></div></form>`);
  d.querySelector("#fPay").addEventListener("submit", async e => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), m = Math.min(num(fd.m) || 0, v.reste); if (m <= 0) return toast("Montant invalide.", 1);
    await runTransaction(db, async tx => { const s = await tx.get(doc(db, "ventes", v.id)), x = s.data(), paye = (x.paye || 0) + m, reste = x.total - paye;
      tx.update(s.ref, { paiements: [...(x.paiements || []), { le: new Date().toISOString(), mode: fd.mode, montant: m, par: MOI.nom }], paye, reste, statut: reste > 0 ? (x.statut === "commande" ? "commande" : "credit") : "payee" }); });
    fermer(); toast(F(m) + " encaissés."); afficher();
  });
}

// =====================================================================  PRECOMMANDES
// Le client reserve et verse (ou non) un acompte ; rien ne sort du stock. A la livraison, la precommande
// est chargee dans la caisse : on scanne les QR, on encaisse le reste et elle devient une vente.
const ST_PRE = { attente: ["En attente", "bleu"], livree: ["Livrée", ""], annulee: ["Annulée", "gris"] };
const pucePre = s => { const [t, c] = ST_PRE[s] || [s, "gris"]; return `<span class="puce ${c}">${t}</span>`; };
function precommander() {
  if (!PANIER.length) return toast("Ajoutez d'abord les produits réservés.", 1);
  const tot = PANIER.reduce((s, l) => s + l.qte * l.pu, 0), d0 = new Date(); d0.setDate(d0.getDate() + 14);
  const d = fenetre(`<h2>Précommande · ${F(tot)}</h2><p class="muted" style="margin:0 0 14px">${esc(PANIER.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}. Le stock ne bouge pas tant que la précommande n'est pas livrée.</p>
    <form id="fPre"><div class="champs"><label>Nom du client<input name="nom" required value="${esc($("cli")?.value || "")}"></label><label>Téléphone<input name="tel" inputmode="tel" value="${esc($("tel")?.value || "")}" placeholder="Pour le prévenir"></label>
      <label>Livraison prévue<input name="prevue" type="date" value="${d0.toISOString().slice(0, 10)}"></label><label>Acompte versé<input name="acompte" inputmode="numeric" placeholder="0"></label>
      <label>Mode de paiement<select name="mode">${CFG.modes.map(m => `<option ${m === MODE ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label><label>Point de vente<input name="emp" value="${esc(MEM.emp || CFG.emplacement_defaut)}" readonly></label>
      <label class="large">Notes<input name="notes" placeholder="Couleur, accessoire, adresse de livraison…"></label></div>
    <div class="pied"><button type="button" class="ghost" data-fermer>Retour</button><button class="vif" id="bPreOk">Enregistrer la précommande</button></div></form>`);
  d.querySelector("#fPre").addEventListener("submit", async e => {
    e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), ac = Math.min(num(fd.acompte) || 0, tot); $("bPreOk").disabled = true;
    const now = new Date(), date = aujourdhui(), aamm = date.slice(2, 4) + date.slice(5, 7);
    const lignes = PANIER.map(l => ({ code: l.code, nom: l.nom, ...(l.var ? { var: l.var } : {}), qte: l.qte, pu: l.pu, garantie_mois: l.garantie_mois }));
    try {
      const pc = await runTransaction(db, async tx => {
        const cr = doc(db, "compteurs", "precommandes"), cs = await tx.get(cr), n = cs.exists() && cs.data().aamm === aamm ? cs.data().n + 1 : 1, id = "PC-" + aamm + "-" + String(n).padStart(3, "0");
        const acomptes = ac > 0 ? [{ le: now.toISOString(), mode: fd.mode, montant: ac, par: MOI.nom }] : [];
        const o = { num: id, date, le: now.toISOString(), vendeur: MOI.nom, vendeur_uid: MOI.uid, emplacement: fd.emp, client: { nom: fd.nom.trim(), tel: fd.tel.trim() }, lignes, total: tot,
          acomptes, acompte: ac, reste: tot - ac, prevue: fd.prevue || "", notes: fd.notes.trim(), statut: "attente", vente: null };
        tx.set(cr, { aamm, n }); tx.set(doc(db, "precommandes", id), o); return { id, ...o };
      });
      PANIER = []; REM = { v: 0, t: "pct" }; fermer(); await compterAttentes(); afficher(); toast("Précommande " + pc.num + " enregistrée."); recuAcompte(pc);
    } catch (err) { toast("Échec : " + err.message, 1); $("bPreOk").disabled = false; }
  });
}
function htmlAcompte(pc) {
  return `<div class="ticket">${enteteLegal(true)}<hr><div><b>BON DE PRÉCOMMANDE ${esc(pc.num)}</b></div><div>${new Date(pc.le || pc.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${esc(pc.vendeur)}</div><div>Client : ${esc(pc.client?.nom || "")}${pc.client?.tel ? " · " + esc(pc.client.tel) : ""}</div>${pc.prevue ? `<div>Livraison prévue : ${dateFr(pc.prevue)}</div>` : ""}<hr>
  <table style="width:100%">${pc.lignes.map(l => `<tr><td colspan="2">${esc(l.nom)}</td></tr><tr><td>${l.qte} × ${nf(l.pu)}</td><td class="r">${nf(l.qte * l.pu)}</td></tr>`).join("")}</table><hr>
  <table style="width:100%"><tr><td class="gt">TOTAL</td><td class="r gt">${nf(pc.total)} F</td></tr>${(pc.acomptes || []).map(a => `<tr><td>Acompte ${dateFr(a.le.slice(0, 10))} · ${esc(a.mode)}</td><td class="r">${nf(a.montant)}</td></tr>`).join("")}<tr><td><b>RESTE À LA LIVRAISON</b></td><td class="r"><b>${nf(pc.reste)} F</b></td></tr></table>
  <hr><div style="font-size:11px">Ce bon n'est pas une facture. Les acomptes sont déduits du prix à la livraison ; la facture et la garantie sont remises avec le produit.</div>${piedLegal()}</div>`;
}
function recuAcompte(pc) {
  const d = fenetre(`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><h2 style="margin:0">Précommande ${esc(pc.num)}</h2>${pucePre(pc.statut)}</div><div class="apercu">${htmlAcompte(pc)}</div>
    <div class="pied"><button class="ghost" id="bWaP">${I("wa")} WhatsApp</button><button id="bTkP">${I("impr")} Imprimer le bon</button><button class="vif" data-fermer>Terminé</button></div>`);
  d.querySelector("#bTkP").onclick = () => imprimer(htmlAcompte(pc));
  d.querySelector("#bWaP").onclick = () => { let tel = (pc.client?.tel || "").replace(/\D/g, ""); if (tel.length === 10) tel = "225" + tel;
    const t = `${CFG.nom}\nPrécommande ${pc.num} du ${dateFr(pc.date)}\n${pc.lignes.map(l => `${l.qte} × ${l.nom} : ${nf(l.qte * l.pu)} F`).join("\n")}\nTotal : ${nf(pc.total)} F\nAcompte versé : ${nf(pc.acompte)} F\nReste à la livraison : ${nf(pc.reste)} F${pc.prevue ? "\nLivraison prévue : " + dateFr(pc.prevue) : ""}\nMerci ! ${CFG.site}`;
    window.open("https://wa.me/" + tel + "?text=" + encodeURIComponent(t), "_blank", "noopener"); };
}
let fPC = "attente";
async function vPrecommandes() {
  const tout = (await toutes("precommandes")).sort((a, b) => (b.le || b.date).localeCompare(a.le || a.date)), att = tout.filter(p => p.statut === "attente");
  const sel = fPC === "tout" ? tout : tout.filter(p => p.statut === fPC);
  const besoin = {}; att.forEach(p => p.lignes.forEach(l => besoin[l.code] = (besoin[l.code] || 0) + (+l.qte || 1)));
  const stockTot = c => Object.values(STK[c]?.q || {}).reduce((s, x) => s + (+x || 0), 0), enRetard = att.filter(p => p.prevue && p.prevue < aujourdhui());
  V.innerHTML = entete("Précommandes", "Produits réservés par les clients, avec ou sans acompte. Le stock ne bouge qu'à la livraison.", `<a class="btn vif" href="#/caisse">${I("plus")} Nouvelle précommande</a>`) +
  `<div class="kpis" style="margin-bottom:16px"><div class="kpi"><span>En attente</span><b>${att.length}</b></div><div class="kpi"><span>Montant réservé</span><b>${F(att.reduce((s, p) => s + p.total, 0))}</b></div>
    <div class="kpi"><span>Acomptes encaissés</span><b>${F(att.reduce((s, p) => s + (p.acompte || 0), 0))}</b></div><div class="kpi"><span>En retard</span><b class="${enRetard.length ? "neg" : ""}">${enRetard.length}</b></div></div>
  ${Object.keys(besoin).length ? `<div class="card" style="margin-bottom:16px"><div class="h">À prévoir pour livrer <small>précommandes en attente comparées au stock</small></div><div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Réservés</th><th class="d">En stock</th><th class="d">Manque</th></tr></thead><tbody>
    ${Object.entries(besoin).map(([c, q]) => { const st = stockTot(c), m = Math.max(0, q - st); return `<tr><td><b>${esc(P[c]?.nom || c)}</b></td><td class="d">${q}</td><td class="d">${st}</td><td class="d">${m ? `<b class="neg">${m} à fabriquer ou commander</b>` : '<span class="pos">OK</span>'}</td></tr>`; }).join("")}</tbody></table></div></div>` : ""}
  <div class="card"><div class="puces-filtre" id="fpc">${[["attente", "En attente"], ["livree", "Livrées"], ["annulee", "Annulées"], ["tout", "Toutes"]].map(([k, t]) => `<button data-f="${k}" class="${fPC === k ? "on" : ""}">${t}</button>`).join("")}</div>
  ${sel.length ? `<div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Produits</th><th>Livraison prévue</th><th>Statut</th><th class="d">Total</th><th class="d">Acompte</th><th class="d">Reste</th></tr></thead><tbody>
    ${sel.map(p => `<tr class="clic" data-href="#/precommande/${esc(p.id)}"><td><b>${esc(p.num)}</b></td><td>${dateFr(p.date)}</td><td>${esc(p.client?.nom || "")}${p.client?.tel ? `<br><span class="muted">${esc(p.client.tel)}</span>` : ""}</td><td style="white-space:normal;min-width:160px">${esc(p.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}</td>
      <td>${p.prevue ? `<span class="${p.statut === "attente" && p.prevue < aujourdhui() ? "neg" : ""}">${dateFr(p.prevue)}</span>` : "—"}</td><td>${pucePre(p.statut)}</td><td class="d">${F(p.total)}</td><td class="d">${F(p.acompte || 0)}</td><td class="d">${F(p.reste)}</td></tr>`).join("")}</tbody></table></div>`
    : vide("achats", "Aucune précommande ici", "Dans la caisse, ajoutez les produits puis « Enregistrer en précommande ».")}</div>`;
  $("fpc").querySelectorAll("[data-f]").forEach(b => b.onclick = () => { fPC = b.dataset.f; afficher(); });
}
async function vPrecommande(id) {
  const sn = await getDoc(doc(db, "precommandes", id)); if (!sn.exists()) { V.innerHTML = entete("Précommande introuvable") + `<a class="btn ghost" href="#/precommandes">${I("retour")} Précommandes</a>`; return; }
  const pc = { id, ...sn.data() }, att = pc.statut === "attente";
  V.innerHTML = entete(`Précommande ${esc(pc.num)}`, `${dateFr(pc.date)} · ${esc(pc.vendeur || "")} · ${esc(pc.emplacement || "")}`, `<a class="btn ghost" href="#/precommandes">${I("retour")} Précommandes</a><button class="ghost" id="bBon">${I("impr")} Bon de précommande</button>`) +
  `<div class="grille g2"><div class="card"><div class="h">Produits réservés ${pucePre(pc.statut)}</div><div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Qté</th><th class="d">Prix</th><th class="d">Total</th></tr></thead><tbody>
    ${pc.lignes.map(l => `<tr><td><b>${esc(l.nom)}</b></td><td class="d">${l.qte}</td><td class="d">${F(l.pu)}</td><td class="d">${F(l.qte * l.pu)}</td></tr>`).join("")}<tr class="totaux"><td colspan="3">Total</td><td class="d">${F(pc.total)}</td></tr></tbody></table></div>
    <p class="muted" style="margin:12px 0 0">Client : <b>${esc(pc.client?.nom || "")}</b>${pc.client?.tel ? " · " + esc(pc.client.tel) : ""}${pc.prevue ? ` · livraison prévue le <b>${dateFr(pc.prevue)}</b>` : ""}${pc.notes ? `<br>${esc(pc.notes)}` : ""}</p>
    ${pc.vente ? `<p style="margin:12px 0 0">Livrée le ${dateFr((pc.livree_le || "").slice(0, 10))} : vente <a href="#/vente/${esc(pc.vente)}"><b>${esc(pc.vente)}</b></a></p>` : ""}${pc.statut === "annulee" ? `<p class="muted">Annulée le ${dateFr((pc.annulee_le || "").slice(0, 10))} par ${esc(pc.annulee_par || "")}${pc.motif ? " : " + esc(pc.motif) : ""}</p>` : ""}</div>
  <div class="pile"><div class="card"><div class="h">Acomptes</div>${(pc.acomptes || []).length ? `<table><tbody>${pc.acomptes.map(a => `<tr><td>${dateFr(a.le.slice(0, 10))}</td><td>${esc(a.mode)}</td><td class="muted">${esc(a.par || "")}</td><td class="d"><b>${F(a.montant)}</b></td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aucun acompte.</p>'}
    <div class="analyse"><div><b>${F(pc.acompte || 0)}</b><span>Déjà versé</span></div><div><b>${F(pc.reste)}</b><span>Reste à la livraison</span></div></div>
    ${att ? `<button class="ghost" id="bAc" style="width:100%;margin-top:12px">${I("plus")} Ajouter un acompte</button><button class="vif" id="bLiv" style="width:100%;min-height:54px;margin-top:10px;font-size:16px">${I("caisse")} Livrer : ouvrir dans la caisse</button>` : ""}</div>
    ${att ? `<div class="card"><div class="h">Annuler la précommande</div><p class="muted" style="margin:0 0 12px">${pc.acompte ? `Pensez à rembourser l'acompte de <b>${F(pc.acompte)}</b> au client, puis enregistrez le remboursement dans les dépenses si besoin.` : "Aucun acompte n'a été versé."}</p><button class="danger" id="bAnnP">Annuler la précommande</button></div>` : ""}</div></div>`;
  $("bBon").onclick = () => recuAcompte(pc);
  if ($("bLiv")) $("bLiv").onclick = () => { PRECO = { id: pc.id, num: pc.num, acompte: pc.acompte || 0, acomptes: pc.acomptes || [], client: pc.client };
    PANIER = pc.lignes.map(l => ({ code: l.code, nom: l.nom, ...(l.var ? { var: l.var } : {}), qte: l.qte, pu: l.pu, serie: null, garantie_mois: l.garantie_mois || +P[l.code]?.garantie_mois || 0 }));
    if (pc.emplacement && CFG.emplacements.includes(pc.emplacement)) { MEM.emp = pc.emplacement; garder(); } location.hash = "#/caisse"; };
  if ($("bAc")) $("bAc").onclick = () => { const d = fenetre(`<h2>Acompte · ${esc(pc.num)}</h2><p class="muted" style="margin:0 0 14px">Reste à payer : <b>${F(pc.reste)}</b></p><form id="fAc"><div class="champs"><label>Montant<input name="m" inputmode="numeric" required></label><label>Mode<select name="mode">${CFG.modes.map(m => `<option>${esc(m)}</option>`).join("")}</select></label></div><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
    d.querySelector("#fAc").addEventListener("submit", async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), m = Math.min(num(fd.m) || 0, pc.reste); if (m <= 0) return toast("Montant invalide.", 1);
      await runTransaction(db, async tx => { const s = await tx.get(doc(db, "precommandes", pc.id)), x = s.data(); if (x.statut !== "attente") throw new Error("plus en attente");
        const acomptes = [...(x.acomptes || []), { le: new Date().toISOString(), mode: fd.mode, montant: m, par: MOI.nom }], acompte = acomptes.reduce((s, a) => s + a.montant, 0); tx.update(s.ref, { acomptes, acompte, reste: x.total - acompte }); });
      fermer(); toast(F(m) + " enregistrés."); afficher(); }); };
  if ($("bAnnP")) $("bAnnP").onclick = async () => { const motif = prompt(`Annuler la précommande ${pc.num} ?\n\nMotif (facultatif) :`, ""); if (motif === null) return;
    await updateDoc(doc(db, "precommandes", pc.id), { statut: "annulee", annulee_le: new Date().toISOString(), annulee_par: MOI.nom, motif: motif.trim() }); await compterAttentes(); toast("Précommande annulée."); afficher(); };
}

// =====================================================================  JOURNAL D'ACTIVITE (administrateur)
const LIB_COL = { ventes: "Vente", precommandes: "Précommande", stocks: "Stock", mouvements: "Mouvement de stock", produits: "Produit", photos: "Photo", couts: "Coûts produit", nomenclatures: "Nomenclature",
  composants: "Composant", achats: "Achat", envois: "Envoi", mouvements_comp: "Mouvement composant", depenses: "Dépense", apports: "Apport", config: "Réglages", profils: "Compte", demandes: "Demande de droit",
  packs: "Pack", packs_public: "Pack (page client)", lots: "Lot de cellules", cellules: "Cellule", formats: "Format", couts_lots: "Prix d'un lot" };
const LIB_OP = { ecrit: "créé / remplacé", modif: "modifié", suppr: "supprimé" };
const duree = s => s < 60 ? s + " s" : s < 3600 ? Math.round(s / 60) + " min" : Math.floor(s / 3600) + " h " + String(Math.round(s % 3600 / 60)).padStart(2, "0");
let fJ = { qui: "", jours: 7 };
async function vJournal() {
  if (!MOI.admin) { V.innerHTML = entete("Journal d'activité") + `<div class="card">${vide("cadenas", "Réservé à l'administrateur", "")}</div>`; return; }
  const depuis = new Date(Date.now() - fJ.jours * 864e5).toISOString();
  let ss = [], js = [];
  try { [ss, js] = await Promise.all([getDocs(query(collection(db, "sessions"), where("debut", ">=", depuis))), getDocs(query(collection(db, "journal"), where("le", ">=", depuis)))]);
    ss = ss.docs.map(d => d.data()); js = js.docs.map(d => d.data()); } catch (e) { V.innerHTML = entete("Journal d'activité") + `<div class="alerte ko">${I("alerte")}<div>Lecture impossible : publiez d'abord les nouvelles règles Firebase.<br><span class="muted">${esc(e.message)}</span></div></div>`; return; }
  const noms = [...new Set([...ss, ...js].map(x => x.nom).filter(Boolean))].sort();
  if (fJ.qui) { ss = ss.filter(x => x.nom === fJ.qui); js = js.filter(x => x.nom === fJ.qui); }
  ss.sort((a, b) => b.debut.localeCompare(a.debut)); js.sort((a, b) => b.le.localeCompare(a.le));
  const parPers = {}; ss.forEach(x => { const p = parPers[x.nom] = parPers[x.nom] || { n: 0, s: 0, der: "" }; p.n++; p.s += x.duree_s || 0; if ((x.fin || "") > p.der) p.der = x.fin; });
  js.forEach(x => { const p = parPers[x.nom] = parPers[x.nom] || { n: 0, s: 0, der: "" }; p.m = (p.m || 0) + (x.actions || []).length; });
  const quand = iso => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  const ligneAction = a => { const [col, ...id] = a.path.split("/"), ch = a.champs ? Object.entries(a.champs).filter(([k]) => !["le", "modifie_le", "par", "uid", "vendeur_uid", "saisie_le"].includes(k)).slice(0, 6).map(([k, v]) => `${esc(k)} : <b>${esc(String(v))}</b>`).join(" · ") : "";
    return `<div style="margin:2px 0"><span class="puce ${a.op === "suppr" ? "rouge" : a.op === "modif" ? "or" : ""}">${LIB_OP[a.op] || a.op}</span> ${esc(LIB_COL[col] || col)} <b>${esc(id.join("/"))}</b>${ch ? `<br><span class="muted" style="font-size:12px">${ch}</span>` : ""}</div>`; };
  V.innerHTML = entete("Journal d'activité", "Qui s'est connecté, combien de temps, quelles pages, et ce qui a été modifié. Visible par vous seul.") +
  `<div class="card" style="margin-bottom:16px"><div class="filtres"><label>Personne<select id="jq"><option value="">Tout le monde</option>${noms.map(n => `<option ${fJ.qui === n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <label>Période<select id="jp">${[[1, "Aujourd'hui et hier"], [7, "7 derniers jours"], [30, "30 derniers jours"], [90, "3 derniers mois"]].map(([v, t]) => `<option value="${v}" ${fJ.jours === v ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <div class="scroll"><table><thead><tr><th>Personne</th><th class="d">Connexions</th><th class="d">Temps actif</th><th class="d">Modifications</th><th>Dernière activité</th></tr></thead><tbody>
    ${Object.entries(parPers).map(([n, p]) => `<tr><td><b>${esc(n)}</b></td><td class="d">${p.n}</td><td class="d">${duree(p.s)}</td><td class="d">${p.m || 0}</td><td>${p.der ? quand(p.der) : "—"}</td></tr>`).join("") || '<tr><td colspan="5" class="muted">Aucune activité sur la période.</td></tr>'}</tbody></table></div></div>
  <div class="grille g2"><div class="card"><div class="h">Modifications <small>${js.length}</small></div>${js.length ? `<div style="max-height:640px;overflow-y:auto">${js.slice(0, 300).map(x => `<div style="padding:10px 0;border-bottom:1px solid #ECEAE3"><div><b>${esc(x.nom)}</b> <span class="muted">· ${quand(x.le)} · ${x.app === "atelier" ? "Atelier" : "Pro"}${x.page ? " › " + esc(x.page) : ""}</span></div>${(x.actions || []).slice(0, 12).map(ligneAction).join("")}${(x.actions || []).length > 12 ? `<div class="muted" style="font-size:12px">+ ${x.actions.length - 12} autres écritures</div>` : ""}</div>`).join("")}</div>` : '<p class="muted">Aucune modification.</p>'}</div>
  <div class="card"><div class="h">Connexions <small>${ss.length}</small></div>${ss.length ? `<div style="max-height:640px;overflow-y:auto"><table><tbody>${ss.slice(0, 200).map(x => `<tr><td><b>${esc(x.nom)}</b><br><span class="muted" style="font-size:12px">${x.app === "atelier" ? "Atelier" : "Pro"} · ${esc(x.appareil || "")}</span></td><td>${quand(x.debut)}<br><span class="muted" style="font-size:12px">actif ${duree(x.duree_s || 0)}</span></td>
      <td style="white-space:normal;font-size:12px;max-width:260px">${(x.pages || []).map(p => `<span class="muted">${esc(p.h)}</span> ${esc(p.p)}`).join(" · ")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Aucune connexion.</p>'}</div></div>
  <p class="muted" style="font-size:12px;margin-top:12px">Le temps actif ne compte que les moments où la page est affichée à l'écran. Les connexions d'avant cette mise à jour ne sont pas connues.</p>`;
  $("jq").onchange = () => { fJ.qui = $("jq").value; afficher(); }; $("jp").onchange = () => { fJ.jours = +$("jp").value; afficher(); };
}

// ---------- detail de la marge d'un mois : par produit et par vente, avec les causes d'une marge negative
async function detailMarges(mm) {
  const fin = (() => { const d = new Date(+mm.slice(0, 4), +mm.slice(5, 7), 0); return mm + "-" + String(d.getDate()).padStart(2, "0"); })();
  const vs = comptees(await ventesDepuis(mm + "-01", moisSuivant(mm) + "-01")).sort((a, b) => a.date.localeCompare(b.date));
  const pr = {}; let ca = 0, co = 0;
  for (const v of vs) for (const l of v.lignes) { const r = revient(l.code, v.date), x = pr[l.code] = pr[l.code] || { nom: l.nom, q: 0, ca: 0, cout: 0, sans: false }; x.q += l.qte; x.ca += l.qte * l.pu; x.cout += (r ?? 0) * l.qte; if (r === null) x.sans = true; ca += l.qte * l.pu; co += (r ?? 0) * l.qte; }
  const L = Object.entries(pr).sort((a, b) => (a[1].ca - a[1].cout) - (b[1].ca - b[1].cout)), neg = L.filter(([, x]) => x.ca - x.cout < 0);
  fenetre(`<h2>Marge de ${moisDe(mm)}</h2>
    <div class="analyse" style="margin:10px 0 16px"><div><b>${F(ca)}</b><span>Chiffre d'affaires</span></div><div><b>${F(co)}</b><span>Coût des produits vendus</span></div><div><b class="${ca - co < 0 ? "neg" : "pos"}">${F(ca - co)}</b><span>Marge brute${ca ? " · " + Math.round((ca - co) / ca * 100) + " %" : ""}</span></div></div>
    ${neg.length ? `<div class="alerte ko" style="margin:0 0 14px">${I("alerte")}<div><b>${neg.length} produit${neg.length > 1 ? "s" : ""} vendu${neg.length > 1 ? "s" : ""} sous le prix de revient</b> : ${neg.map(([c, x]) => esc(x.nom)).join(", ")}. Voir le détail du coût plus bas.</div></div>` : ""}
    <div class="h">Par produit</div><div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Vendus</th><th class="d">Prix moyen</th><th class="d">Revient u.</th><th class="d">CA</th><th class="d">Marge</th></tr></thead><tbody>
    ${L.map(([c, x]) => { const m = x.ca - x.cout; return `<tr class="clic" data-href="#/produit/${esc(c)}"><td><b>${esc(x.nom)}</b>${x.sans ? ' <span class="puce or">coût inconnu</span>' : ""}</td><td class="d">${x.q}</td><td class="d">${F(x.ca / x.q)}</td><td class="d">${F(x.cout / x.q)}</td><td class="d">${F(x.ca)}</td><td class="d"><b class="${m < 0 ? "neg" : "pos"}">${F(m)}</b></td></tr>`; }).join("")}</tbody></table></div>
    ${neg.map(([c, x]) => { const fc = ficheCout(c, fin); return `<div class="card" style="margin-top:14px;background:#FBF3EF"><div class="h">Pourquoi ${esc(x.nom)} perd de l'argent <small>vendu ${F(x.ca / x.q)} en moyenne · coûte ${F(x.cout / x.q)}</small></div>
      <table><tbody>${fc.lignes.map(l => `<tr><td>${esc(l.lib)}</td><td class="d">${l.qte !== 1 ? nf(l.qte, 2) + " × " : ""}${F(l.pu)}</td><td class="d"><b>${F(l.total)}</b></td><td class="muted" style="font-size:12px">${l.src ? esc(libPrix(l.src)) : ""}</td></tr>`).join("")}</tbody></table>
      <p class="muted" style="margin:8px 0 0;font-size:12px">À vérifier : un prix d'achat trop élevé ou en double (ex. le kit acheté <b>et</b> ses composants comptés ensemble), une quantité de composant, ou un prix de vente trop bas.</p></div>`; }).join("")}
    <div class="h" style="margin-top:16px">Ventes du mois <small>${vs.length}</small></div><div class="scroll" style="max-height:320px;overflow-y:auto"><table><thead><tr><th>N°</th><th>Date</th><th>Produits</th><th class="d">Total</th><th class="d">Coût</th><th class="d">Marge</th></tr></thead><tbody>
    ${vs.map(v => { const c = coutVente(v), m = v.total - c; return `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num || v.id)}</b></td><td>${dateFr(v.date)}</td><td style="white-space:normal">${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}</td><td class="d">${F(v.total)}</td><td class="d">${F(c)}</td><td class="d"><b class="${m < 0 ? "neg" : ""}">${F(m)}</b></td></tr>`; }).join("")}</tbody></table></div>
    <div class="pied"><button class="vif" data-fermer>Fermer</button></div>`, false, true);
  document.querySelectorAll("#dlgC [data-href]").forEach(r => r.addEventListener("click", () => { fermer(); location.hash = r.dataset.href; }));
}

// =====================================================================  A ENCAISSER (credits et commandes)
async function vCredits() {
  const vs = actives(await enCache("credits", "ventes", async () => (await getDocs(query(collection(db, "ventes"), where("reste", ">", 0)))).docs.map(d => ({ id: d.id, ...d.data() })))).sort((a, b) => a.date.localeCompare(b.date));
  const tot = vs.reduce((s, v) => s + v.reste, 0), parV = {}; for (const v of vs) parV[v.vendeur || "—"] = (parV[v.vendeur || "—"] || 0) + v.reste;
  V.innerHTML = entete("À encaisser", "Ventes à crédit, acomptes et commandes pas encore soldées.") +
  `<div class="grille g4" style="margin-bottom:16px"><div class="card kpi"><div class="ic rouge">${I("credits")}</div><div><span>Total à encaisser</span><b>${F(tot)}</b><span>${vs.length} vente${vs.length > 1 ? "s" : ""}</span></div></div>
    ${Object.entries(parV).map(([n, x]) => `<div class="card kpi"><div class="avatar" style="width:44px;height:44px">${esc(n.slice(0, 1))}</div><div><span>Suivi par ${esc(n)}</span><b>${F(x)}</b></div></div>`).join("")}</div>
  <div class="card">${vs.length ? `<div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Client / note</th><th>Produits</th><th>Vendeur</th><th>Statut</th><th class="d">Total</th><th class="d">Reste</th><th></th></tr></thead><tbody>
    ${vs.map(v => { const j = Math.floor((Date.now() - new Date(v.date + "T12:00")) / 864e5); return `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num || v.id)}</b></td><td>${dateFr(v.date)}<br><span class="muted ${j > 30 ? "neg" : ""}">il y a ${j} j</span></td><td>${esc(v.client?.nom || v.commentaire || "—")}${v.client?.tel ? `<br><span class="muted">${esc(v.client.tel)}</span>` : ""}</td><td style="white-space:normal">${esc(v.lignes.map(l => l.nom).join(", "))}</td><td>${esc(v.vendeur || "")}</td><td>${puceStatut(v.statut)}</td><td class="d">${F(v.total)}</td><td class="d neg"><b>${F(v.reste)}</b></td><td><button class="vif petit" data-pay="${esc(v.id)}">Encaisser</button></td></tr>`; }).join("")}</tbody></table></div>`
    : vide("ok", "Rien à encaisser", "Toutes les ventes sont soldées.")}</div>`;
  V.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => paiement(vs.find(v => v.id === b.dataset.pay)));
}

// =====================================================================  REVENDEURS ET DEPOTS
// Depot : les appareils restent a nous (stock « chez le revendeur ») jusqu'a ce qu'il declare une vente.
// Vente a credit : l'appareil est vendu tout de suite, il paie peu a peu. Les deux finissent en ventes « à encaisser ».
let REV = null;
const chargerRev = async () => (REV = Object.fromEntries((await toutes("revendeurs")).map(r => [r.id, r])));
const depotDe = (code, pid) => { const d = STK[code]?.depot || {}; return pid ? (d[pid] || 0) : Object.values(d).reduce((a, b) => a + b, 0); };
const prixRev = (r, code) => Math.round((+P[code]?.prix_vente || 0) * (1 - (+r.remise || 0) / 100));
async function numeroVente(tx) {
  const auj = aujourdhui(), aamm = auj.slice(2, 4) + auj.slice(5, 7), cr = doc(db, "compteurs", "ventes"), cs = await tx.get(cr);
  const n = cs.exists() && cs.data().aamm === aamm ? cs.data().n + 1 : 1; return { id: "V-" + aamm + "-" + String(n).padStart(4, "0"), ecrire: () => tx.set(cr, { aamm, n }) };
}
async function vRevendeurs() {
  await chargerRev(); const rs = Object.values(REV).sort((a, b) => a.nom.localeCompare(b.nom));
  const dus = actives(await enCache("credits", "ventes", async () => (await getDocs(query(collection(db, "ventes"), where("reste", ">", 0)))).docs.map(d => ({ id: d.id, ...d.data() }))));
  const du = id => dus.filter(v => v.revendeur === id).reduce((s, v) => s + v.reste, 0), chez = id => Object.keys(STK).reduce((s, c) => s + depotDe(c, id), 0);
  const valChez = id => Object.keys(STK).reduce((s, c) => s + depotDe(c, id) * (+P[c]?.prix_vente || 0), 0);
  V.innerHTML = entete("Revendeurs et dépôts", "Savoir chez qui sont vos appareils, combien, et ce qu'on vous doit. Dépôt : l'appareil reste à vous jusqu'à ce qu'il soit vendu. Crédit : il est vendu, le client paie peu à peu.",
    `<button class="vif" id="bNR">${I("plus")} Nouveau revendeur ou client</button>`) +
  `<div class="grille g4 kpis" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Appareils en dépôt</span><b>${nf(rs.reduce((s, r) => s + chez(r.id), 0))}</b><span>chez ${rs.filter(r => chez(r.id) > 0).length} revendeur(s)</span></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ventes")}</div><div><span>Valeur en dépôt</span><b>${F(rs.reduce((s, r) => s + valChez(r.id), 0))}</b><span>au prix boutique</span></div></div>
    <div class="card kpi"><div class="ic rouge">${I("credits")}</div><div><span>Ils vous doivent</span><b>${F(rs.reduce((s, r) => s + du(r.id), 0))}</b><span>ventes déclarées et crédits</span></div></div></div>
  <div class="card">${rs.length ? `<div class="scroll"><table><thead><tr><th>Revendeur / client</th><th>Téléphone</th><th class="d">Appareils en dépôt</th><th class="d">Reste à payer</th><th></th></tr></thead><tbody>
    ${rs.map(r => `<tr class="clic" data-href="#/revendeur/${esc(r.id)}"><td><b>${esc(r.nom)}</b><br><span class="muted">${esc(r.type === "client" ? "Client" : "Revendeur")}${r.ville ? " · " + esc(r.ville) : ""}${+r.remise ? " · remise " + nf(r.remise) + " %" : ""}</span></td><td>${esc(r.tel || "—")}</td><td class="d"><b>${chez(r.id) || "—"}</b></td><td class="d ${du(r.id) ? "neg" : ""}"><b>${du(r.id) ? F(du(r.id)) : "—"}</b></td><td class="d"><span class="lien">Ouvrir ›</span></td></tr>`).join("")}</tbody></table></div>`
    : vide("associes", "Aucun revendeur pour l'instant", "Ajoutez vos revendeurs et les clients qui paient en plusieurs fois.")}</div>`;
  $("bNR").onclick = () => formRevendeur();
}
function formRevendeur(r) {
  const e = !!r; r = r || { nom: "", tel: "", ville: "", type: "revendeur", remise: "", note: "" };
  const d = fenetre(`<h2>${e ? esc(r.nom) : "Nouveau revendeur ou client"}</h2><form id="fR"><div class="champs">
    <label>Nom<input name="nom" value="${esc(r.nom)}" required></label><label>Téléphone<input name="tel" inputmode="tel" value="${esc(r.tel || "")}"></label>
    <label>Ville / quartier<input name="ville" value="${esc(r.ville || "")}"></label><label>Type<select name="type"><option value="revendeur">Revendeur (dépôt-vente)</option><option value="client" ${r.type === "client" ? "selected" : ""}>Client qui paie en plusieurs fois</option></select></label>
    <label>Remise accordée (%)<input name="remise" inputmode="decimal" value="${esc(r.remise || "")}" placeholder="0"><span class="aide">Prix proposé = prix boutique − remise</span></label>
    <label class="large">Note<input name="note" value="${esc(r.note || "")}" placeholder="Boutique au marché d'Adjamé…"></label></div>
    <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  d.querySelector("#fR").addEventListener("submit", async ev => { ev.preventDefault(); const fd = Object.fromEntries(new FormData(ev.target)), id = r.id || nouvelId("R-");
    const o = { nom: fd.nom.trim(), tel: fd.tel.trim(), ville: fd.ville.trim(), type: fd.type, remise: num(fd.remise) || 0, note: fd.note.trim(), ...(e ? {} : { cree_le: new Date().toISOString(), cree_par: MOI.nom }) };
    await setDoc(doc(db, "revendeurs", id), o, { merge: true }); invalider("revendeurs"); fermer(); toast(o.nom + " enregistré."); e ? afficher() : go("#/revendeur/" + id); });
}
async function vRevendeur(id) {
  await chargerRev(); const r = REV[id]; if (!r) { V.innerHTML = entete("Introuvable") + `<a class="btn ghost" href="#/revendeurs">${I("retour")} Revendeurs</a>`; return; }
  const [vs0, mv0] = await Promise.all([getDocs(query(collection(db, "ventes"), where("revendeur", "==", id))), getDocs(query(collection(db, "mouvements"), where("revendeur", "==", id)))]);
  const vs = actives(vs0.docs.map(d => ({ id: d.id, ...d.data() }))).sort((a, b) => (b.le || b.date).localeCompare(a.le || a.date)), mv = mv0.docs.map(d => d.data());
  const codes = [...new Set([...Object.keys(STK).filter(c => depotDe(c, id)), ...vs.flatMap(v => v.lignes.map(l => l.code)), ...mv.map(m => m.code)])].filter(c => P[c]);
  const lig = codes.map(c => ({ c, chez: depotDe(c, id), confies: mv.filter(m => m.code === c && m.type === "depot" && !m.miroir).reduce((s, m) => s - m.qte, 0), rendus: mv.filter(m => m.code === c && m.type === "retour_depot" && !m.miroir).reduce((s, m) => s + m.qte, 0),
    vendus: vs.filter(v => v.source === "depot").reduce((s, v) => s + v.lignes.filter(l => l.code === c).reduce((a, l) => a + l.qte, 0), 0), credit: vs.filter(v => v.source !== "depot").reduce((s, v) => s + v.lignes.filter(l => l.code === c).reduce((a, l) => a + l.qte, 0), 0) }));
  const du = vs.reduce((s, v) => s + (v.reste || 0), 0), paye = vs.reduce((s, v) => s + (v.paye || 0), 0), chezT = lig.reduce((s, l) => s + l.chez, 0);
  const pays = vs.flatMap(v => (v.paiements || []).map(p => ({ ...p, num: v.num }))).sort((a, b) => b.le.localeCompare(a.le));
  const hist = [...mv.filter(m => !m.miroir && m.type !== "vente").map(m => ({ le: m.le, t: m.type === "depot" ? `Confié : ${-m.qte} × ${esc(P[m.code]?.nom || m.code)} (depuis ${esc(m.emplacement)})` : `Rendu : ${m.qte} × ${esc(P[m.code]?.nom || m.code)} (vers ${esc(m.emplacement)})`, par: m.par })),
    ...vs.map(v => ({ le: v.le || v.date, t: `${v.source === "depot" ? "Vente déclarée" : "Vente à crédit"} ${esc(v.num)} : ${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))} · ${F(v.total)}`, par: v.vendeur, href: "#/vente/" + v.id })),
    ...pays.map(p => ({ le: p.le, t: `Paiement ${F(p.montant)} (${esc(p.mode || "")}) sur ${esc(p.num)}`, par: p.par }))].sort((a, b) => (b.le || "").localeCompare(a.le || ""));
  V.innerHTML = entete(esc(r.nom), `${r.type === "client" ? "Client qui paie en plusieurs fois" : "Revendeur"}${r.ville ? " · " + esc(r.ville) : ""}${r.tel ? " · " + esc(r.tel) : ""}${+r.remise ? " · remise " + nf(r.remise) + " %" : ""}`,
    `<a class="btn ghost" href="#/revendeurs">${I("retour")} Revendeurs</a><button class="ghost" id="bEdR">Modifier</button><button class="ghost" id="bRet">${I("transfert")} Retour</button><button class="ghost" id="bDec">${I("ventes")} Il a vendu</button><button class="ghost" id="bCre">${I("credits")} Vente à crédit</button><button class="vif" id="bDep">${I("stock")} Confier des appareils</button>`) +
  `<div class="grille g4 kpis" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Appareils chez lui (dépôt)</span><b>${chezT}</b><span>toujours à vous</span></div></div>
    <div class="card kpi"><div class="ic rouge">${I("credits")}</div><div><span>Reste à payer</span><b class="${du ? "neg" : ""}">${F(du)}</b></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ok")}</div><div><span>Déjà payé</span><b>${F(paye)}</b><span>${pays[0] ? "dernier : " + dateFr(pays[0].le.slice(0, 10)) : ""}</span></div></div></div>
  ${du ? `<div style="margin-bottom:16px"><button class="vif" id="bPay" style="min-height:52px">${I("ok")} Encaisser un paiement</button></div>` : ""}
  <div class="card" style="margin-bottom:16px"><div class="h">Appareils</div>${lig.length ? `<div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Confiés</th><th class="d">Vendus (déclarés)</th><th class="d">Rendus</th><th class="d">Encore chez lui</th><th class="d">Achetés à crédit</th></tr></thead><tbody>
    ${lig.map(l => `<tr><td><b>${esc(P[l.c].nom)}</b></td><td class="d">${l.confies || "—"}</td><td class="d">${l.vendus || "—"}</td><td class="d">${l.rendus || "—"}</td><td class="d"><b>${l.chez || "—"}</b></td><td class="d">${l.credit || "—"}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Aucun appareil pour l\'instant.</p>'}</div>
  <div class="card" style="margin-bottom:16px"><div class="h">Ventes à encaisser</div>${vs.filter(v => v.reste > 0).length ? `<div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Produits</th><th class="d">Total</th><th class="d">Reste</th></tr></thead><tbody>
    ${vs.filter(v => v.reste > 0).map(v => `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num)}</b>${puceValid(v)}</td><td>${dateFr(v.date)}</td><td style="white-space:normal">${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}</td><td class="d">${F(v.total)}</td><td class="d neg"><b>${F(v.reste)}</b></td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Tout est payé.</p>'}</div>
  <div class="card"><div class="h">Historique</div>${hist.length ? `<div class="scroll"><table><tbody>${hist.slice(0, 60).map(h => `<tr ${h.href ? `class="clic" data-href="${h.href}"` : ""}><td>${dateFr((h.le || "").slice(0, 10))}</td><td style="white-space:normal">${h.t}</td><td class="muted">${esc(h.par || "")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Rien pour l\'instant.</p>'}</div>`;
  $("bEdR").onclick = () => formRevendeur(r);
  $("bDep").onclick = () => mouvementRev(r, "depot"); $("bRet").onclick = () => mouvementRev(r, "retour"); $("bDec").onclick = () => mouvementRev(r, "declare"); $("bCre").onclick = () => mouvementRev(r, "credit");
  if ($("bPay")) $("bPay").onclick = () => payerRev(r, vs.filter(v => v.reste > 0).sort((a, b) => (a.date + (a.le || "")).localeCompare(b.date + (b.le || ""))));
}
// depot | retour | declare (il a vendu, depuis le depot) | credit (vendu tout de suite, depuis la boutique)
function mouvementRev(r, mode) {
  const emps = CFG.emplacements, enDepot = Object.values(P).filter(p => depotDe(p.code, r.id) > 0), prods = mode === "depot" || mode === "credit" ? enVente() : enDepot;
  if (!prods.length) return toast(mode === "retour" ? "Aucun appareil en dépôt chez " + r.nom + "." : "Aucun appareil en dépôt : déclarez d'abord un dépôt.", 1);
  const T = { depot: ["Confier des appareils", `Les appareils sortent de la boutique et restent à vous chez ${esc(r.nom)}, jusqu'à ce qu'il les vende.`, "Confier"],
    retour: ["Retour d'appareils", `${esc(r.nom)} vous rend des appareils non vendus : ils reviennent en boutique.`, "Enregistrer le retour"],
    declare: ["Il a vendu des appareils", `${esc(r.nom)} a vendu des appareils de son dépôt. Cela crée une vente à encaisser à son nom ; il paie maintenant ou plus tard.`, "Enregistrer la vente"],
    credit: ["Vente à crédit", `Les appareils sont vendus à ${esc(r.nom)} tout de suite ; il paie peu à peu.`, "Enregistrer la vente"] }[mode], prix = mode === "declare" || mode === "credit";
  const ligne = () => `<div class="champs rL" style="grid-template-columns:minmax(0,2.2fr) .8fr ${prix ? "1fr " : ""}auto;align-items:end;margin-bottom:8px"><label>Produit<select name="c">${prods.map(p => `<option value="${esc(p.code)}">${esc(p.nom)}${mode === "retour" || mode === "declare" ? ` (${depotDe(p.code, r.id)} chez lui)` : ""}</option>`).join("")}</select></label><label>Quantité<input name="q" inputmode="numeric" value="1"></label>${prix ? `<label>Prix unitaire<input name="pu" inputmode="numeric"></label>` : ""}<button type="button" class="ghost petit" data-rm>✕</button></div>`;
  const d = fenetre(`<h2>${T[0]}</h2><p class="muted" style="margin:0 0 14px">${T[1]}</p><form id="fM"><div id="rl">${ligne()}</div><p><button type="button" class="ghost petit" id="bAj">${I("plus")} Autre produit</button></p>
    <div class="champs">${mode !== "declare" ? `<label>${mode === "retour" ? "Revient à" : "Sort de"}<select name="emp">${emps.map(e => `<option ${e === (MEM.emp || CFG.emplacement_defaut) ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label>` : ""}
      ${prix ? `<label>Payé maintenant<input name="paye" inputmode="numeric" placeholder="0"></label><label>Mode<select name="mode">${CFG.modes.map(m => `<option>${esc(m)}</option>`).join("")}</select></label>` : ""}<label class="large">Note<input name="note"></label></div>
    <p class="muted" id="rInfo"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif" id="bOkM">${T[2]}</button></div></form>`, false, true);
  const f = d.querySelector("#fM");
  const remplirPrix = x => { const pu = x.querySelector("[name=pu]"); if (pu && !pu.dataset.touche) pu.value = prixRev(r, x.querySelector("[name=c]").value); };
  const lignes = () => [...f.querySelectorAll(".rL")].map(x => ({ code: x.querySelector("[name=c]").value, qte: num(x.querySelector("[name=q]").value) || 0, pu: prix ? num(x.querySelector("[name=pu]").value) || 0 : 0 })).filter(l => l.qte > 0);
  const maj = () => { const L = lignes(), tot = L.reduce((s, l) => s + l.qte * l.pu, 0); $("rInfo").innerHTML = prix ? `Total <b>${F(tot)}</b>${num(f.paye.value) ? ` · reste à payer <b>${F(Math.max(0, tot - num(f.paye.value)))}</b>` : " · tout reste à payer"}` : `${L.reduce((s, l) => s + l.qte, 0)} appareil(s)`; };
  f.querySelectorAll(".rL").forEach(remplirPrix); maj();
  $("bAj").onclick = () => { $("rl").insertAdjacentHTML("beforeend", ligne()); remplirPrix([...f.querySelectorAll(".rL")].pop()); maj(); };
  f.addEventListener("click", e => { if (e.target.closest("[data-rm]") && f.querySelectorAll(".rL").length > 1) { e.target.closest(".rL").remove(); maj(); } });
  f.addEventListener("change", e => { if (e.target.name === "c") remplirPrix(e.target.closest(".rL")); maj(); });
  f.addEventListener("input", e => { if (e.target.name === "pu") e.target.dataset.touche = 1; maj(); });
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const L = lignes(), emp = f.emp?.value, note = f.note.value.trim(); if (!L.length) return toast("Indiquez au moins une quantité.", 1);
    const parCode = {}; L.forEach(l => parCode[l.code] = (parCode[l.code] || 0) + l.qte);
    if (mode === "retour" || mode === "declare") for (const [c, q] of Object.entries(parCode)) if (q > depotDe(c, r.id)) return toast(`${r.nom} n'a que ${depotDe(c, r.id)} × ${P[c].nom} en dépôt.`, 1);
    $("bOkM").disabled = true; const now = new Date().toISOString(), date = aujourdhui();
    try {
      const v = await runTransaction(db, async tx => {
        const codes = Object.keys(parCode), ss = await Promise.all(codes.map(c => tx.get(doc(db, "stocks", c)))), nv = prix ? await numeroVente(tx) : null, id = nv?.id || nouvelId("D-");
        codes.forEach((c, i) => { const st = etatStock(ss[i]), q = parCode[c];
          if (mode === "retour" || mode === "declare") { if ((st.depot[r.id] || 0) < q) throw new Error("le dépôt a changé, rechargez la page."); st.depot[r.id] -= q; }
          if (mode === "depot") st.depot[r.id] = (st.depot[r.id] || 0) + q;
          if (mode === "depot" || mode === "credit") st.q[emp] = (st.q[emp] || 0) - q;
          if (mode === "retour") st.q[emp] = (st.q[emp] || 0) + q;
          ecrireStock(tx, c, st);
          if (mode !== "declare") tx.set(doc(db, "mouvements", id + "-" + c), { date, le: now, code: c, emplacement: emp, qte: mode === "retour" ? q : -q, type: { depot: "depot", retour: "retour_depot", credit: "vente" }[mode], revendeur: r.id, ref: mode === "credit" ? id : r.nom, note, par: MOI.nom });
          if (mode === "depot" || mode === "retour") tx.set(doc(db, "mouvements", id + "-" + c + "-R"), { date, le: now, code: c, emplacement: "Dépôt " + r.nom, qte: mode === "depot" ? q : -q, type: mode === "depot" ? "depot" : "retour_depot", revendeur: r.id, ref: r.nom, note, par: MOI.nom, miroir: true });
        });
        if (!prix) return null;
        const lignesV = L.map(l => ({ code: l.code, nom: P[l.code].nom, qte: l.qte, pu: l.pu, serie: null, garantie_mois: +P[l.code].garantie_mois || 0 })), tot = lignesV.reduce((s, l) => s + l.qte * l.pu, 0), p0 = Math.min(num(f.paye.value) || 0, tot);
        const v = { num: id, date, le: now, vendeur: MOI.nom, vendeur_uid: MOI.uid, emplacement: mode === "declare" ? "Dépôt " + r.nom : emp, pays: CFG.pays[0], client: { nom: r.nom, tel: r.tel || "" }, lignes: lignesV, total: tot,
          paiements: p0 > 0 ? [{ le: now, mode: f.mode.value, montant: p0, recu: p0, par: MOI.nom }] : [], paye: p0, reste: tot - p0, statut: tot - p0 > 0 ? "credit" : "payee", source: mode === "declare" ? "depot" : "revendeur", revendeur: r.id, ...(note ? { commentaire: note } : {}),
          remise: lignesV.reduce((s, l) => s + Math.max(0, ((+P[l.code]?.prix_vente || 0) - l.pu) * l.qte), 0), validation: MOI.admin ? "validee" : "a_valider", ...(MOI.admin ? { validee_par: MOI.nom, validee_le: now } : {}) };
        nv.ecrire(); tx.set(doc(db, "ventes", id), v); return v;
      });
      invalider("ventes"); fermer(); toast({ depot: "Appareils confiés.", retour: "Retour enregistré.", declare: "Vente " + v?.num + " enregistrée.", credit: "Vente " + v?.num + " enregistrée." }[mode]);
      if (!MOI.admin && v) compterAttentes(); if (v) recu(v); afficher();
    } catch (err) { toast("Échec : " + err.message, 1); $("bOkM").disabled = false; }
  });
}
// un paiement du revendeur solde ses ventes, de la plus ancienne a la plus recente
function payerRev(r, vs) {
  const du = vs.reduce((s, v) => s + v.reste, 0);
  const d = fenetre(`<h2>Paiement · ${esc(r.nom)}</h2><p class="muted" style="margin:0 0 14px">Reste à payer <b>${F(du)}</b> sur ${vs.length} vente(s). Le montant solde d'abord les plus anciennes.</p>
    <form id="fPR"><div class="champs"><label>Montant<input name="m" inputmode="numeric" value="${du}" required></label><label>Mode<select name="mode">${CFG.modes.map(m => `<option>${esc(m)}</option>`).join("")}</select></label></div>
    <p class="muted" id="prI"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Encaisser</button></div></form>`);
  const f = d.querySelector("#fPR"), rep = m => { const o = []; for (const v of vs) { if (m <= 0) break; const x = Math.min(m, v.reste); o.push([v, x]); m -= x; } return o; };
  const maj = () => { const m = Math.min(num(f.m.value) || 0, du); $("prI").innerHTML = rep(m).map(([v, x]) => `${esc(v.num)} : ${F(x)}${x >= v.reste ? " (soldée)" : ""}`).join(" · "); };
  f.m.oninput = maj; maj();
  f.addEventListener("submit", async e => { e.preventDefault(); const m = Math.min(num(f.m.value) || 0, du); if (m <= 0) return toast("Montant invalide.", 1); const now = new Date().toISOString();
    await runTransaction(db, async tx => { const R = rep(m), ss = await Promise.all(R.map(([v]) => tx.get(doc(db, "ventes", v.id))));
      R.forEach(([v, x], i) => { const s = ss[i].data(), y = Math.min(x, s.reste), paye = (s.paye || 0) + y, reste = s.total - paye;
        tx.update(ss[i].ref, { paiements: [...(s.paiements || []), { le: now, mode: f.mode.value, montant: y, par: MOI.nom }], paye, reste, statut: reste > 0 ? "credit" : "payee" }); }); });
    invalider("ventes"); fermer(); toast(F(m) + " encaissés de " + r.nom + "."); afficher(); });
}

// =====================================================================  STOCK
// ---------- detail et correction des mouvements de stock
const TYPES_MV = { vente: "Vente", entree: "Entrée", atelier: "Atelier", transfert: "Transfert", inventaire: "Inventaire", annulation: "Annulation", production: "Production", garnissage: "Cellules posées", depot: "Dépôt revendeur", retour_depot: "Retour de dépôt" };
const MV_SUPPR = ["entree", "inventaire", "transfert", "garnissage", "production"];   // saisies manuelles : supprimables
const MV_PAS = { vente: "Annulez la vente dans Ventes", annulation: "Ligne liée à une vente", atelier: "Ligne liée à un pack de l'atelier", depot: "Corrigez depuis Revendeurs", retour_depot: "Corrigez depuis Revendeurs" };
let MV_LIM = 40, MVC_LIM = 25;
const btnSuppr = (attr, id) => `<button class="ghost petit suppr" ${attr}="${esc(id)}" title="Supprimer cette ligne (erreur de saisie)" aria-label="Supprimer">${I("poubelle")}</button>`;
const tableMv = (L, prod = true) => L.length ? `<div class="scroll"><table class="mvts"><thead><tr><th>Date</th>${prod ? "<th>Produit</th>" : "<th>Version</th>"}<th>Lieu</th><th>Type</th><th class="d">Qté</th><th>Détail</th>${MOI.admin ? "<th></th>" : ""}</tr></thead><tbody>${L.map(m => `<tr><td style="white-space:nowrap">${dateFr(m.date)}${m.le ? `<br><span class="muted" style="font-size:12px">${new Date(m.le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>` : ""}</td>
  ${prod ? `<td><a href="javascript:void 0" data-det="${esc(m.code)}"><b>${esc(P[m.code]?.nom || m.code)}</b></a>${m.var ? `<br><span class="muted">${esc(m.var)}</span>` : ""}</td>` : `<td>${m.var ? esc(m.var) : '<span class="muted">—</span>'}</td>`}
  <td>${esc(m.emplacement || "")}</td><td><span class="puce ${m.qte < 0 ? "or" : ""}">${esc(TYPES_MV[m.type] || m.type)}${m.etat === "vide" ? " · sans cellules" : ""}</span></td><td class="d"><b class="${m.qte < 0 ? "neg" : "pos"}">${m.qte > 0 ? "+" : ""}${m.qte}</b></td><td class="muted">${[...new Set([m.ref, m.note, m.par].filter(Boolean))].map(esc).join(" · ")}</td>
  ${MOI.admin ? `<td class="d">${MV_SUPPR.includes(m.type) && m.id ? btnSuppr("data-delmv", m.id) : `<span class="muted" title="${esc(MV_PAS[m.type] || "")}" style="font-size:12px">${MV_PAS[m.type] ? "lié" : ""}</span>`}</td>` : ""}</tr>`).join("")}</tbody></table></div>` : '<p class="muted">Aucun mouvement.</p>';
const brancherMv = (zone, L, apres) => {
  zone.querySelectorAll("[data-delmv]").forEach(b => b.onclick = async e => { e.preventDefault(); e.stopPropagation(); const m = L.find(x => x.id === b.dataset.delmv); if (m && await supprimerMv(m)) apres(); });
  zone.querySelectorAll("a[data-det]").forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); detailProduit(a.dataset.det); });
};
// supprime une ligne saisie par erreur et remet le stock comme avant
async function supprimerMv(m) {
  const nom = P[m.code]?.nom || m.code, L = [m];
  if (m.type === "transfert" && /[ab]$/.test(m.id)) { try { const o = await getDoc(doc(db, "mouvements", m.id.slice(0, -1) + (m.id.endsWith("a") ? "b" : "a"))); if (o.exists()) L.push({ id: o.id, ...o.data() }); } catch (e) {} }
  const ref = m.ref || m.id, comps = ["garnissage", "production"].includes(m.type) ? CONSO.filter(c => c.id && c.ref === ref && c.type === m.type) : [];
  const eff = L.map(x => x.type === "garnissage" ? `${x.emplacement} : ${x.qte} prêt(s) à vendre redeviennent ${x.qte} coque(s) sans cellules`
    : `${x.emplacement} : ${x.etat === "vide" ? "sans cellules" : "prêts à vendre"}${x.var ? " (" + x.var + ")" : ""} ${x.qte > 0 ? "−" : "+"}${Math.abs(x.qte)}`);
  if (comps.length) eff.push("Composants remis en stock : " + comps.map(c => `${COMP[c.code]?.nom || c.code} +${nf(-c.qte)}`).join(", "));
  if (!confirm(`Supprimer cette ligne ?\n\n${nom} · ${TYPES_MV[m.type] || m.type} du ${dateFr(m.date)} (${m.qte > 0 ? "+" : ""}${m.qte})${L.length > 1 ? "\nLes deux côtés du transfert seront supprimés." : ""}\n\nLe stock sera corrigé :\n• ${eff.join("\n• ")}\n\nLa suppression est notée dans le journal d'activité.`)) return false;
  try {
    await runTransaction(db, async tx => {
      const s = await tx.get(doc(db, "stocks", m.code)), st = etatStock(s);
      for (const x of L) { const e = x.emplacement, ch = x.etat === "vide" ? "vide" : "q";
        st[ch][e] = (st[ch][e] || 0) - x.qte; if (x.type === "garnissage") st.vide[e] = (st.vide[e] || 0) + x.qte;
        if (x.var && st.v[x.var]) st.v[x.var][e] = Math.max(0, (st.v[x.var][e] || 0) - x.qte);
        tx.delete(doc(db, "mouvements", x.id)); }
      comps.forEach(c => tx.delete(doc(db, "mouvements_comp", c.id)));
      ecrireStock(tx, m.code, st);
    });
    CONSO = CONSO.filter(c => !comps.includes(c)); toast("Ligne supprimée, stock corrigé."); return true;
  } catch (err) { toast("Échec : " + err.message, 1); return false; }
}
// fiche detaillee d'un produit : par point de vente, versions, revendeurs, tout l'historique
async function detailProduit(code, filtre = "") {
  const p = P[code] || { nom: code }, emps = [...new Set([...CFG.emplacements, ...Object.keys(STK[code]?.q || {}), ...Object.keys(STK[code]?.vide || {})])].filter(e => CFG.emplacements.includes(e) || stockDe(code, e) || videDe(code, e));
  const d = fenetre(`<h2>${esc(p.nom)}</h2><p class="charge">Chargement de l'historique…</p>`, false, true);
  if (!REV && depotDe(code)) { try { await chargerRev(); } catch (e) {} }
  let L = []; try { L = (await getDocs(query(collection(db, "mouvements"), where("code", "==", code)))).docs.map(x => ({ id: x.id, ...x.data() })).sort((a, b) => (b.le || b.date || "").localeCompare(a.le || a.date || "")); } catch (e) { L = null; }
  const vs = varsDe(code), cs = cellsDe(code), dep = Object.entries(STK[code]?.depot || {}).filter(([, n]) => n);
  const som = t => (L || []).filter(m => t.includes(m.type)).reduce((s, m) => s + m.qte, 0);
  const types = [...new Set((L || []).map(m => m.type))], Lf = (L || []).filter(m => !filtre || m.type === filtre);
  d.innerHTML = `<h2 style="margin-bottom:4px">${esc(p.nom)}</h2><p class="muted" style="margin:0 0 14px">${esc(p.categorie || "")}${cs.n ? ` · ${cs.n} cellule${cs.n > 1 ? "s" : ""} par pièce` : ""}${p.seuil ? ` · seuil d'alerte ${p.seuil}` : ""}</p>
    <div class="grille g4 kpis" style="margin-bottom:14px"><div class="card kpi"><div><span>Prêts à vendre</span><b>${stockDe(code)}</b></div></div><div class="card kpi"><div><span>Sans cellules</span><b>${videDe(code)}</b></div></div><div class="card kpi"><div><span>Chez les revendeurs</span><b>${depotDe(code)}</b></div></div>${A() && revient(code) ? `<div class="card kpi"><div><span>Valeur (revient)</span><b>${F(Math.max(0, stockDe(code)) * revient(code))}</b></div></div>` : ""}</div>
    <div class="card" style="margin-bottom:14px"><div class="h">Par point de vente</div><div class="scroll"><table><thead><tr><th>Point de vente</th><th class="d">Prêts à vendre</th><th>Dont versions</th><th class="d">Sans cellules</th></tr></thead><tbody>
      ${emps.map(e => { const ve = varsDe(code, e), re = stockDe(code, e) - ve.reduce((s, [, n]) => s + n, 0); return `<tr><td><b>${esc(e)}</b></td><td class="d ${stockDe(code, e) < 0 ? "neg" : ""}"><b>${stockDe(code, e)}</b></td><td>${ve.length ? `<div class="vars" style="margin:0">${ve.map(([k, n]) => `<span>${esc(k)} <b>${n}</b></span>`).join("")}${re > 0 ? `<span class="muted">non précisé <b>${re}</b></span>` : ""}</div>` : '<span class="muted">—</span>'}</td><td class="d">${videDe(code, e) || "—"}</td></tr>`; }).join("")}
      <tr class="totaux"><td>Total</td><td class="d">${stockDe(code)}</td><td>${vs.length ? vs.map(([k, n]) => `${esc(k)} ${n}`).join(" · ") : ""}</td><td class="d">${videDe(code) || "—"}</td></tr></tbody></table></div></div>
    ${dep.length ? `<div class="card" style="margin-bottom:14px"><div class="h">Chez les revendeurs</div><table><tbody>${dep.map(([id, n]) => `<tr><td><a href="#/revendeur/${esc(id)}" data-fermer>${esc(REV?.[id]?.nom || id)}</a></td><td class="d"><b>${n}</b></td></tr>`).join("")}</tbody></table></div>` : ""}
    <div class="card"><div class="h">Historique complet <small>${L ? L.length + " ligne" + (L.length > 1 ? "s" : "") : ""}</small></div>
      ${L === null ? '<p class="neg">Historique illisible (droits).</p>' : `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px"><select id="fDT" style="max-width:240px"><option value="">Tous les types</option>${types.map(t => `<option value="${esc(t)}" ${t === filtre ? "selected" : ""}>${esc(TYPES_MV[t] || t)}</option>`).join("")}</select>
        <span class="muted">Entrées ${som(["entree", "production", "atelier", "garnissage"]) > 0 ? "+" : ""}${som(["entree", "production", "atelier", "garnissage"])} · Ventes ${som(["vente", "annulation"])} · Inventaires ${som(["inventaire"]) > 0 ? "+" : ""}${som(["inventaire"])}</span></div>${tableMv(Lf, false)}`}
      ${MOI.admin ? `<p class="muted" style="margin:10px 0 0">${I("poubelle")} supprime une ligne saisie par erreur (entrée, transfert, inventaire, cellules posées, production) et remet le stock comme avant. Les ventes s'annulent depuis Ventes.</p>` : ""}</div>
    <div class="pied"><button type="button" class="ghost" data-fermer>Fermer</button></div>`;
  if ($("fDT")) $("fDT").onchange = () => detailProduit(code, $("fDT").value);
  brancherMv(d, Lf, async () => { await afficher(); detailProduit(code, filtre); });
}
// ---------- composants : detail et correction
const LIB_MVC = { entree: "Entrée", sortie: "Sortie", inventaire: "Inventaire", production: "Production", atelier: "Atelier (pack)", garnissage: "Cellules posées", achat: "Achat reçu", route: "Achat en route" };
const MVC_SUPPR = ["entree", "sortie", "inventaire"];
const tableMvc = (L, comp = true) => L.length ? `<div class="scroll"><table class="mvts"><thead><tr><th>Date</th>${comp ? "<th>Composant</th>" : ""}<th>Type</th><th class="d">Qté</th><th>Détail</th>${MOI.admin ? "<th></th>" : ""}</tr></thead><tbody>${L.map(m => `<tr><td style="white-space:nowrap">${dateFr(m.date)}</td>${comp ? `<td><a href="javascript:void 0" data-detk="${esc(m.code)}"><b>${esc(COMP[m.code]?.nom || m.code)}</b></a>${m.motif ? `<br><span class="muted">${esc(m.motif)}</span>` : ""}</td>` : ""}
  <td><span class="puce ${m.qte < 0 ? "or" : ""} ${m.type === "route" ? "bleu" : ""}">${esc(LIB_MVC[m.type] || m.type)}</span>${!comp && m.motif ? `<br><span class="muted">${esc(m.motif)}</span>` : ""}</td><td class="d"><b class="${m.type === "route" ? "" : m.qte < 0 ? "neg" : "pos"}">${m.qte > 0 ? "+" : ""}${nf(m.qte, m.qte % 1 ? 2 : 0)}</b></td>
  <td class="muted">${esc(m.note || (m.produit ? P[m.produit]?.nom || m.produit : "") || m.ref || "")}${m.par ? " · " + esc(m.par) : ""}</td>${MOI.admin ? `<td class="d">${MVC_SUPPR.includes(m.type) && m.id ? btnSuppr("data-delk", m.id) : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>` : '<p class="muted">Aucun mouvement.</p>';
const brancherMvc = (zone, apres) => {
  zone.querySelectorAll("[data-delk]").forEach(b => b.onclick = async e => { e.preventDefault(); e.stopPropagation(); const m = CONSO.find(x => x.id === b.dataset.delk); if (m && await supprimerMvComp(m)) apres(); });
  zone.querySelectorAll("[data-detk]").forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); detailComp(a.dataset.detk); });
};
async function supprimerMvComp(m) {
  const x = COMP[m.code] || { nom: m.code }, s = stockComp(m.code).stock;
  const prixLie = m.type === "entree" && (x.prix_hist || []).some(h => h.le === m.le && h.note === "entrée de stock");
  if (!confirm(`Supprimer cette ligne ?\n\n${x.nom} · ${LIB_MVC[m.type] || m.type} du ${dateFr(m.date)} (${m.qte > 0 ? "+" : ""}${nf(m.qte, m.qte % 1 ? 2 : 0)})\n\nStock : ${nf(s)} → ${nf(s - m.qte)}${prixLie ? "\nLe prix saisi avec cette entrée est retiré aussi." : ""}\n\nLa suppression est notée dans le journal d'activité.`)) return false;
  try {
    const b = writeBatch(db); b.delete(doc(db, "mouvements_comp", m.id)); let h = null;
    if (prixLie) { h = x.prix_hist.filter(p => !(p.le === m.le && p.note === "entrée de stock")); b.update(doc(db, "composants", m.code), { prix_hist: h }); }
    await b.commit(); CONSO = CONSO.filter(c => c !== m); if (h) COMP[m.code].prix_hist = h;
    toast("Ligne supprimée, stock corrigé."); return true;
  } catch (err) { toast("Échec : " + err.message, 1); return false; }
}
function detailComp(code, filtre = "") {
  const x = COMP[code]; if (!x) return;
  const st = stockComp(code), mv = CONSO.filter(m => m.code === code);
  const achats = ACH.filter(a => a.code === code && typeA(a) === "composant" && a.qte > 0 && a.source !== "import").map(a => ({ date: a.date, le: a.date, code, qte: a.qte, type: !a.envoi || ENV[a.envoi]?.statut === "arrive" ? "achat" : "route", note: [a.fournisseur || a.site, ENV[a.envoi]?.ref].filter(Boolean).join(" · ") }));
  const tout = [...mv, ...achats].sort((a, b) => (b.le || b.date || "").localeCompare(a.le || a.date || "")), types = [...new Set(tout.map(m => m.type))], Lf = tout.filter(m => !filtre || m.type === filtre);
  const som = t => tout.filter(m => m.type === t).reduce((s, m) => s + m.qte, 0), pr = prixArticle("composant", code)?.f || 0, alerte = +x.seuil && st.stock <= +x.seuil;
  const d = fenetre(`<h2 style="margin-bottom:4px">${esc(x.nom)}</h2><p class="muted" style="margin:0 0 14px"><span style="font-family:ui-monospace,monospace">${esc(x.code)}</span> · ${esc(x.categorie || "Autre")} · ${esc(x.unite || "pièce")}</p>
    <div class="grille g4 kpis" style="margin-bottom:14px"><div class="card kpi"><div><span>En stock</span><b class="${st.stock < 0 || alerte ? "neg" : ""}">${nf(st.stock)}</b>${alerte ? '<span class="neg">à commander</span>' : ""}</div></div><div class="card kpi"><div><span>En route</span><b>${nf(st.enRoute)}</b></div></div><div class="card kpi"><div><span>Seuil d'alerte</span><b>${+x.seuil ? nf(x.seuil) : "—"}</b></div></div><div class="card kpi"><div><span>Prix retenu</span><b>${pr ? F(pr) : "—"}</b>${pr ? `<span>valeur ${F(Math.max(0, st.stock) * pr)}</span>` : ""}</div></div></div>
    <div class="card" style="margin-bottom:14px"><div class="h">D'où vient le stock</div><table><tbody>
      ${[["achat", "Achats reçus (Achats)"], ["entree", "Entrées manuelles"], ["sortie", "Sorties (consommé, cassé, perdu…)"], ["production", "Utilisé en production"], ["atelier", "Utilisé dans les packs de l'atelier"], ["garnissage", "Cellules posées dans les coques"], ["inventaire", "Écarts d'inventaire"]].filter(([t]) => tout.some(m => m.type === t)).map(([t, l]) => `<tr><td>${l}</td><td class="d"><b class="${som(t) < 0 ? "neg" : "pos"}">${som(t) > 0 ? "+" : ""}${nf(som(t), som(t) % 1 ? 2 : 0)}</b></td></tr>`).join("")}
      <tr class="totaux"><td>Stock actuel</td><td class="d">${nf(st.stock)}</td></tr></tbody></table></div>
    <div class="card"><div class="h">Historique complet <small>${tout.length} ligne${tout.length > 1 ? "s" : ""}</small></div>
      <div style="margin-bottom:10px"><select id="fDK" style="max-width:240px"><option value="">Tous les types</option>${types.map(t => `<option value="${esc(t)}" ${t === filtre ? "selected" : ""}>${esc(LIB_MVC[t] || t)}</option>`).join("")}</select></div>${tableMvc(Lf, false)}
      <p class="muted" style="margin:10px 0 0">Les achats se corrigent dans Achats.${MOI.admin ? ` ${I("poubelle")} supprime une entrée, une sortie ou un inventaire saisi par erreur. Production, packs et cellules posées se corrigent depuis le produit.` : ""}</p></div>
    <div class="pied"><button type="button" class="ghost" id="bFicheK">Modifier la fiche</button><button type="button" class="ghost" id="bSortK3">− Sortie</button><button type="button" class="vif" id="bEntK3">+ Entrée</button></div>`, false, true);
  $("fDK").onchange = () => detailComp(code, $("fDK").value);
  $("bFicheK").onclick = () => formComposant(x); $("bEntK3").onclick = () => mouvementComp("entree", code); $("bSortK3").onclick = () => mouvementComp("sortie", code);
  brancherMvc(d, () => { afficher(); detailComp(code, filtre); });
}
async function vStock(arg) {
  if (arg === "composants" && A()) return vStockComp();
  const emps = CFG.emplacements, prods = tri(P).filter(p => p.en_vente !== false && (p.prix_vente > 0 || STK[p.code]));
  const mv = (await getDocs(query(collection(db, "mouvements"), orderBy("le", "desc"), limit(MV_LIM)))).docs.map(d => ({ id: d.id, ...d.data() }));
  const val = A() ? prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)) * (revient(p.code) || 0), 0) : 0;
  const valV = prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)) * (+p.prix_vente || 0), 0);
  const nVide = prods.reduce((s, p) => s + Math.max(0, videDe(p.code)), 0), avecVide = prods.some(p => videDe(p.code) || cellsDe(p.code).n), avecDep = prods.some(p => depotDe(p.code));
  const detail = p => { const vs = varsDe(p.code), t = stockDe(p.code), reste = t - vs.reduce((s, [, n]) => s + n, 0);
    return vs.length ? `<div class="vars">${vs.map(([k, n]) => `<span>${esc(k)} <b>${n}</b></span>`).join("")}${reste > 0 ? `<span class="muted">non précisé <b>${reste}</b></span>` : ""}</div>` : ""; };
  V.innerHTML = entete("Stock", "Produits finis par point de vente, et coques en attente de cellules. Les packs montés à l'atelier entrent ici automatiquement ; chaque vente les retire.",
    `<button class="ghost" id="bInv">${I("inventaire")} Inventaire</button><button class="ghost" id="bTr">${I("transfert")} Transfert</button>${nVide ? `<button class="ghost" id="bGarnir">${I("ok")} Poser les cellules</button>` : ""}<button class="vif" id="bEnt">${I("plus")} Entrée de stock</button>`) + ongletsStock("produits") +
  `<div class="grille g4 kpis" style="margin-bottom:16px"><div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Produits finis en stock</span><b>${nf(prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)), 0))}</b></div></div>
    <div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Coques sans cellules</span><b>${nf(nVide)}</b><span>À compléter avant la vente</span></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ventes")}</div><div><span>Valeur au prix de vente</span><b>${F(valV)}</b></div></div>
    ${A() ? `<div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Valeur au prix de revient</span><b>${F(val)}</b><span>Argent immobilisé</span></div></div>` : ""}</div>
  ${A() && avecVide ? `<div class="card" style="margin-bottom:16px" id="besoin"><div class="h">Besoin en cellules <small>estimatif</small></div><p class="charge">Calcul…</p></div>` : ""}
  <div class="card" style="margin-bottom:16px"><div class="scroll"><table><thead><tr><th>Produit</th>${emps.map(e => `<th class="d">${esc(e)}</th>`).join("")}<th class="d">Total prêt à vendre</th>${avecDep ? `<th class="d">Chez les revendeurs</th>` : ""}${avecVide ? `<th class="d">Sans cellules</th>` : ""}<th class="d">Seuil</th></tr></thead><tbody>
    ${prods.map(p => { const t = stockDe(p.code), vd = videDe(p.code); return `<tr class="clic" data-det="${esc(p.code)}" title="Voir le détail"><td><b>${esc(p.nom)}</b> <span class="muted det">Détail ›</span><br><span class="muted">${esc(p.categorie || "")}</span>${detail(p)}</td>${emps.map(e => `<td class="d ${stockDe(p.code, e) < 0 ? "neg" : ""}">${stockDe(p.code, e) || "—"}${videDe(p.code, e) ? `<br><span class="muted" style="font-size:12px">+ ${videDe(p.code, e)} sans cell.</span>` : ""}</td>`).join("")}<td class="d"><b>${t}</b></td>${avecDep ? `<td class="d">${depotDe(p.code) ? `<a href="#/revendeurs">${depotDe(p.code)}</a>` : "—"}</td>` : ""}${avecVide ? `<td class="d">${vd ? `<span class="puce or">${vd}</span>` : "—"}</td>` : ""}<td class="d">${p.seuil ? (t <= p.seuil ? `<span class="puce rouge">${p.seuil}</span>` : p.seuil) : "—"}</td></tr>`; }).join("") || `<tr><td class="muted">Aucun produit.</td></tr>`}
  </tbody></table></div><p class="muted" style="margin:12px 0 0">« Sans cellules » : coques ou boîtiers reçus, pas encore vendables. Un chiffre négatif veut dire que des ventes ont été faites avant l'entrée du stock : faites un inventaire pour corriger.</p></div>
  <div class="card" id="cMv"><div class="h">Mouvements <small>${mv.length} dernières lignes</small></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><select id="fMvP" style="max-width:260px"><option value="">Tous les produits</option>${[...new Set(mv.map(m => m.code))].map(c => `<option value="${esc(c)}">${esc(P[c]?.nom || c)}</option>`).join("")}</select><select id="fMvT" style="max-width:220px"><option value="">Tous les types</option>${[...new Set(mv.map(m => m.type))].map(t => `<option value="${esc(t)}">${esc(TYPES_MV[t] || t)}</option>`).join("")}</select></div>
    <div id="lMv"></div>${mv.length >= MV_LIM ? `<p style="margin:12px 0 0"><button class="ghost petit" id="bPlusMv">Afficher plus de lignes</button></p>` : ""}<p class="muted" style="margin:10px 0 0">Cliquez sur un produit pour voir tout son historique et le détail par point de vente.${MOI.admin ? ` ${I("poubelle")} supprime une ligne saisie par erreur et corrige le stock.` : ""}</p></div>`;
  const optP = (l = prods, sel) => l.map(p => `<option value="${esc(p.code)}" ${p.code === sel ? "selected" : ""}>${esc(p.nom)}</option>`).join(""), optE = sel => emps.map(e => `<option ${e === sel ? "selected" : ""}>${esc(e)}</option>`).join("");
  const champsOpt = code => { const p = P[code] || {}; return (p.puissances?.length ? `<label>Puissance<select name="pu"><option value="">— non précisée</option>${p.puissances.map(x => `<option>${esc(x)}</option>`).join("")}</select></label>` : "") +
    (p.coloris?.length ? `<label>Coloris<select name="co"><option value="">— non précisé</option>${p.coloris.map(x => `<option>${esc(x)}</option>`).join("")}</select></label>` : ""); };
  const formStock = (type) => {
    const t = { entree: ["Entrée de stock", "Réception d'une commande, retour fournisseur, produits terminés hors atelier… ou coques vides en attente de cellules."], transfert: ["Transfert", "Déplacer des produits d'un point de vente à un autre."], inventaire: ["Inventaire", "Indiquez la quantité réellement comptée : l'écart est enregistré."] }[type];
    const d = fenetre(`<h2>${t[0]}</h2><p class="muted" style="margin:0 0 14px">${t[1]}</p><form id="fS"><div class="champs">
      <label class="large">Produit<select name="code">${optP()}</select></label>
      <label class="large">État<select name="etat"><option value="complet">Complet, prêt à vendre</option><option value="vide">Sans cellules (coque ou boîtier vide)</option></select></label>
      <div class="large champs" id="zOpt" style="margin:0"></div>
      ${type === "transfert" ? `<label>De<select name="de">${optE(MEM.emp)}</select></label><label>Vers<select name="vers">${optE(emps.find(e => e !== MEM.emp))}</select></label>` : `<label>Point de vente<select name="emp">${optE(MEM.emp || CFG.emplacement_defaut)}</select></label>`}
      <label>${type === "inventaire" ? "Quantité comptée" : "Quantité"}<input name="qte" inputmode="numeric" required></label><label class="large">Note<input name="note" placeholder="${type === "entree" ? "Commande AliExpress du…" : ""}"></label>
    </div><p class="muted" id="info"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Valider</button></div></form>`);
    const f = d.querySelector("#fS");
    const lib = () => f.etat.value === "complet" ? libVar(f.pu?.value, f.co?.value) : "";
    const info = () => { const e = f.emp?.value || f.de.value, c = f.code.value, n = cellsDe(c).n;
      $("info").textContent = f.etat.value === "vide" ? `Coques sans cellules à ${e} : ${videDe(c, e)}.${n ? ` Chacune attend ${n} cellule${n > 1 ? "s" : ""}.` : ""}`
        : `Prêts à vendre à ${e} : ${stockDe(c, e)}${lib() ? ` · dont ${(varsDe(c, e).find(([k]) => k === lib()) || [0, 0])[1]} en ${lib()}` : ""}.`; };
    const opts = () => { $("zOpt").innerHTML = f.etat.value === "complet" ? champsOpt(f.code.value) : ""; $("zOpt").style.display = $("zOpt").innerHTML ? "" : "none"; info(); };
    f.code.onchange = opts; f.etat.onchange = opts; (f.emp || f.de).onchange = info; f.addEventListener("change", e => { if (["pu", "co"].includes(e.target.name)) info(); }); opts();
    f.addEventListener("submit", async ev => {
      ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), q = num(fd.qte), vide = fd.etat === "vide", vr = vide ? "" : libVar(fd.pu, fd.co);
      if (q === null || (type !== "inventaire" && q <= 0)) return toast("Quantité invalide.", 1);
      if (type === "transfert" && fd.de === fd.vers) return toast("Choisissez deux points de vente différents.", 1);
      const now = new Date().toISOString(), id = nouvelId("M-"), champ = vide ? "vide" : "q";
      await runTransaction(db, async tx => {
        const s = await tx.get(doc(db, "stocks", fd.code)), st = etatStock(s), qq = st[champ];
        const mvt = (emp, n, k) => tx.set(doc(db, "mouvements", id + k), { date: aujourdhui(), le: now, code: fd.code, emplacement: emp, qte: n, type, note: fd.note, par: MOI.nom, ...(vide ? { etat: "vide" } : {}), ...(vr ? { var: vr } : {}) });
        if (type === "entree") { qq[fd.emp] = (qq[fd.emp] || 0) + q; ajVar(st, vr, fd.emp, q); mvt(fd.emp, q, ""); }
        if (type === "transfert") { qq[fd.de] = (qq[fd.de] || 0) - q; qq[fd.vers] = (qq[fd.vers] || 0) + q; ajVar(st, vr, fd.de, -q, true); ajVar(st, vr, fd.vers, q); mvt(fd.de, -q, "a"); mvt(fd.vers, q, "b"); }
        if (type === "inventaire") {
          if (vr) { const avant = st.v[vr]?.[fd.emp] || 0, ec = q - avant; ajVar(st, vr, fd.emp, ec); qq[fd.emp] = (qq[fd.emp] || 0) + ec; mvt(fd.emp, ec, ""); }
          else { const ec = q - (qq[fd.emp] || 0); qq[fd.emp] = q; mvt(fd.emp, ec, ""); }
        }
        ecrireStock(tx, fd.code, st);
      });
      fermer(); toast(vide ? "Coques enregistrées." : "Stock mis à jour."); afficher();
    });
  };
  // poser les cellules : coque vide -> produit fini, les cellules sortent du stock composants
  const garnir = () => {
    const avec = prods.filter(p => videDe(p.code) > 0), comps = A() ? cellComps() : [];
    const d = fenetre(`<h2>Poser les cellules</h2><p class="muted" style="margin:0 0 14px">Transforme des coques sans cellules en produits prêts à vendre${comps.length ? ", et retire les cellules utilisées du stock composants" : ""}.</p><form id="fG"><div class="champs">
      <label class="large">Produit<select name="code">${optP(avec)}</select></label>
      <label>Point de vente<select name="emp">${optE(MEM.emp || CFG.emplacement_defaut)}</select></label><label>Nombre de pièces<input name="qte" inputmode="numeric" required></label>
      <div class="large champs" id="zOptG" style="margin:0"></div>
      ${comps.length ? `<label>Cellules utilisées<select name="comp"><option value="">— ne pas déduire</option>${comps.map(x => `<option value="${esc(x.code)}">${esc(x.nom)}</option>`).join("")}</select></label><label>Cellules par pièce<input name="cpu" inputmode="decimal"></label>` : ""}
    </div><p class="muted" id="infoG"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">${I("ok")} Valider</button></div></form>`);
    const f = d.querySelector("#fG");
    const maj = () => { const c = f.code.value, q = num(f.qte.value) || 0, cpu = num(f.cpu?.value) || 0, s = f.comp?.value ? stockComp(f.comp.value).stock : null;
      $("infoG").innerHTML = `Coques sans cellules à ${esc(f.emp.value)} : <b>${videDe(c, f.emp.value)}</b>${f.comp?.value && q ? ` · cellules nécessaires <b class="${q * cpu > s ? "neg" : ""}">${nf(q * cpu)}</b> (en stock ${nf(s)})` : ""}`; };
    const prod = () => { const c = f.code.value, cs = cellsDe(c); $("zOptG").innerHTML = champsOpt(c); $("zOptG").style.display = $("zOptG").innerHTML ? "" : "none";
      if (f.comp) { f.comp.value = cs.comp && COMP[cs.comp] ? cs.comp : (comps.length === 1 ? comps[0].code : ""); f.cpu.value = cs.n || ""; }
      const e = emps.find(x => videDe(c, x) > 0); if (e && !videDe(c, f.emp.value)) f.emp.value = e; maj(); };
    f.code.onchange = prod; f.addEventListener("input", maj); f.addEventListener("change", e => { if (e.target.name !== "code") maj(); }); prod();
    f.addEventListener("submit", async ev => {
      ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), q = num(fd.qte) || 0, vr = libVar(fd.pu, fd.co), cpu = num(fd.cpu) || 0;
      if (q <= 0) return toast("Quantité invalide.", 1);
      if (q > videDe(fd.code, fd.emp)) return toast(`Il n'y a que ${videDe(fd.code, fd.emp)} coque(s) sans cellules à ${fd.emp}.`, 1);
      const now = new Date().toISOString(), id = nouvelId("GAR-");
      try {
        await runTransaction(db, async tx => {
          const s = await tx.get(doc(db, "stocks", fd.code)), st = etatStock(s);
          if ((st.vide[fd.emp] || 0) < q) throw new Error("le nombre de coques a changé, rechargez la page.");
          st.vide[fd.emp] -= q; st.q[fd.emp] = (st.q[fd.emp] || 0) + q; ajVar(st, vr, fd.emp, q); ecrireStock(tx, fd.code, st);
          tx.set(doc(db, "mouvements", id), { date: aujourdhui(), le: now, code: fd.code, emplacement: fd.emp, qte: q, type: "garnissage", ref: id, par: MOI.nom, ...(vr ? { var: vr } : {}) });
          if (fd.comp && cpu) { const m = { date: aujourdhui(), le: now, code: fd.comp, qte: -q * cpu, type: "garnissage", produit: fd.code, ref: id, par: MOI.nom }; tx.set(doc(db, "mouvements_comp", id), m); CONSO.push({ id, ...m }); }
        });
        fermer(); toast(`${q} × ${P[fd.code].nom} prêt(s) à vendre.`); afficher();
      } catch (err) { toast("Échec : " + err.message, 1); }
    });
  };
  $("bEnt").onclick = () => formStock("entree"); $("bTr").onclick = () => formStock("transfert"); $("bInv").onclick = () => formStock("inventaire");
  if ($("bGarnir")) $("bGarnir").onclick = garnir;
  if ($("besoin")) besoinCellules(prods);
  V.querySelectorAll("tr[data-det]").forEach(r => r.onclick = () => detailProduit(r.dataset.det));
  const rendMv = () => { const fp = $("fMvP").value, ft = $("fMvT").value, L = mv.filter(m => (!fp || m.code === fp) && (!ft || m.type === ft)); $("lMv").innerHTML = tableMv(L); brancherMv($("lMv"), L, afficher); };
  $("fMvP").onchange = rendMv; $("fMvT").onchange = rendMv; rendMv();
  if ($("bPlusMv")) $("bPlusMv").onclick = () => { MV_LIM += 150; afficher(); };
}
// besoin en cellules : coques en stock x cellules par piece, et objectif du mois, face aux cellules disponibles
// onglets du stock : produits finis / composants et consommables (associes)
const ongletsStock = k => A() ? `<div class="onglets">${[["produits", "Produits finis", "#/stock"], ["composants", "Composants et consommables", "#/stock/composants"]].map(([c, t, h]) => `<button data-go="${h}" class="${c === k ? "on" : ""}">${t}</button>`).join("")}</div>` : "";
const MOTIFS_SORTIE = ["Consommé en production / réparation", "Défectueux ou cassé", "Perdu", "Donné / échantillon", "Autre"];
async function vStockComp() {
  const cats = CATS_COMP.filter(c => Object.values(COMP).some(x => (x.categorie || "Autre") === c));
  const bas = Object.values(COMP).filter(x => +x.seuil && stockComp(x.code).stock <= +x.seuil);
  const valeur = Object.values(COMP).reduce((s, x) => s + Math.max(0, stockComp(x.code).stock) * (prixArticle("composant", x.code)?.f || 0), 0);
  const tousK = CONSO.filter(m => m.le).sort((a, b) => b.le.localeCompare(a.le)), recents = tousK.slice(0, MVC_LIM);
  V.innerHTML = entete("Stock", "Cartes électroniques, cellules, boîtiers, filament et autres consommables. Entrez ce que vous recevez, sortez ce que vous utilisez ou jetez, et faites un inventaire de temps en temps.",
    `<button class="ghost" id="bNK2">${I("plus")} Nouveau composant</button><button class="ghost" id="bInvK2">${I("inventaire")} Inventaire</button><button class="ghost" id="bSortK">${I("transfert")} Sortie</button><button class="vif" id="bEntK">${I("plus")} Entrée de composants</button>`) + ongletsStock("composants") +
  `<div class="grille g4 kpis" style="margin-bottom:16px"><div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Références suivies</span><b>${Object.keys(COMP).length}</b></div></div>
    <div class="card kpi"><div class="ic rouge">${I("alerte")}</div><div><span>Sous le seuil d'alerte</span><b class="${bas.length ? "neg" : ""}">${bas.length}</b><span>${bas.length ? esc(bas.slice(0, 3).map(x => x.nom).join(", ")) + (bas.length > 3 ? "…" : "") : "rien à commander"}</span></div></div>
    <div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Valeur des composants</span><b>${F(valeur)}</b><span>au prix retenu</span></div></div></div>
  ${cats.map(cat => { const L = Object.values(COMP).filter(x => (x.categorie || "Autre") === cat).sort((a, b) => a.nom.localeCompare(b.nom));
    return `<div class="card" style="margin-bottom:16px"><div class="h">${esc(cat)} <small>${L.length} référence${L.length > 1 ? "s" : ""}</small></div><div class="scroll"><table><thead><tr><th>Composant</th><th class="d">En stock</th><th class="d">En route</th><th class="d">Seuil</th><th></th></tr></thead><tbody>
    ${L.map(x => { const st = stockComp(x.code), alerte = +x.seuil && st.stock <= +x.seuil; return `<tr class="clic" data-dk="${esc(x.code)}" title="Voir le détail"><td><b>${esc(x.nom)}</b> <span class="muted det">Détail ›</span><br><span class="muted" style="font-family:ui-monospace,monospace">${esc(x.code)}</span> <span class="muted">· ${esc(x.unite || "pièce")}</span></td><td class="d"><b class="${st.stock < 0 || alerte ? "neg" : ""}">${nf(st.stock)}</b>${alerte ? ' <span class="puce rouge">à commander</span>' : ""}</td><td class="d">${st.enRoute ? nf(st.enRoute) : "—"}</td><td class="d">${+x.seuil ? nf(x.seuil) : "—"}</td><td class="d"><button class="ghost petit" data-ek="${esc(x.code)}">+ Entrée</button> <button class="ghost petit" data-sk="${esc(x.code)}">− Sortie</button></td></tr>`; }).join("")}</tbody></table></div></div>`; }).join("") || `<div class="card">${vide("stock", "Aucun composant", "Créez vos composants : cartes électroniques, cellules, boîtiers, filament…")}</div>`}
  <div class="card" id="cMvK"><div class="h">Derniers mouvements de composants <small>${recents.length} sur ${tousK.length}</small></div><div id="lMvK">${tableMvc(recents)}</div>${tousK.length > recents.length ? `<p style="margin:12px 0 0"><button class="ghost petit" id="bPlusK">Afficher plus de lignes</button></p>` : ""}<p class="muted" style="margin:10px 0 0">Cliquez sur un composant pour voir d'où vient son stock et tout son historique.${MOI.admin ? ` ${I("poubelle")} supprime une ligne saisie par erreur.` : ""}</p></div>
  <p class="muted" style="margin-top:12px">Les commandes passées dans Achats entrent aussi ici automatiquement quand leur envoi est marqué « arrivé ». N'utilisez « Entrée de composants » que pour ce qui n'est pas saisi dans Achats (sinon il serait compté deux fois).</p>`;
  $("bNK2").onclick = () => formComposant(); $("bInvK2").onclick = inventaireComp;
  $("bEntK").onclick = () => mouvementComp("entree"); $("bSortK").onclick = () => mouvementComp("sortie");
  V.querySelectorAll("[data-sk]").forEach(b => b.onclick = e => { e.stopPropagation(); mouvementComp("sortie", b.dataset.sk); });
  V.querySelectorAll("[data-ek]").forEach(b => b.onclick = e => { e.stopPropagation(); mouvementComp("entree", b.dataset.ek); });
  V.querySelectorAll("tr[data-dk]").forEach(r => r.onclick = () => detailComp(r.dataset.dk));
  brancherMvc($("lMvK"), afficher);
  if ($("bPlusK")) $("bPlusK").onclick = () => { MVC_LIM += 100; afficher(); };
}
// entree ou sortie de plusieurs composants d'un coup
function mouvementComp(type, code0) {
  const L = Object.values(COMP).sort((a, b) => (a.categorie || "").localeCompare(b.categorie || "") || a.nom.localeCompare(b.nom)), entree = type === "entree", prixOk = peut("achats");
  const opt = sel => CATS_COMP.map(c => { const l = L.filter(x => (x.categorie || "Autre") === c); return l.length ? `<optgroup label="${esc(c)}">${l.map(x => `<option value="${esc(x.code)}" ${x.code === sel ? "selected" : ""}>${esc(x.nom)}</option>`).join("")}</optgroup>` : ""; }).join("");
  const ligne = sel => `<div class="champs kL" style="grid-template-columns:minmax(0,2.4fr) .8fr ${entree && prixOk ? "1fr " : ""}auto;align-items:end;margin-bottom:8px"><label>Composant<select name="c">${opt(sel)}</select></label><label>Quantité<input name="q" inputmode="decimal"></label>${entree && prixOk ? `<label>Prix unitaire (facultatif)<input name="pu" inputmode="decimal"></label>` : ""}<button type="button" class="ghost petit" data-rm>✕</button></div>`;
  const d = fenetre(`<h2>${entree ? "Entrée de composants" : "Sortie de composants"}</h2><p class="muted" style="margin:0 0 14px">${entree ? "Réception de cartes électroniques, cellules, boîtiers, filament… qui ne passe pas par une commande dans Achats." : "Ce qui part du stock en dehors de la production : consommé, cassé, perdu, donné."}</p>
    <form id="fK2"><div id="kl">${ligne(code0)}</div><p><button type="button" class="ghost petit" id="bAjK">${I("plus")} Autre composant</button></p>
    <div class="champs">${entree ? (prixOk ? `<label>Devise des prix<select name="dv"><option value="FCFA">F CFA</option><option value="EUR" ${devisePref() === "EUR" ? "selected" : ""}>€ euro</option></select></label>` : "") : `<label>Motif<select name="motif">${MOTIFS_SORTIE.map(m => `<option>${esc(m)}</option>`).join("")}</select></label>`}
      <label>Date<input name="date" type="date" value="${aujourdhui()}" max="${aujourdhui()}"></label><label class="large">Note<input name="note" placeholder="${entree ? "Fournisseur, colis du…" : "Réparation GreenCore de M. …"}"></label></div>
    <p class="muted" id="kInfo"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif" id="bOkK">${I("ok")} Enregistrer</button></div></form>`, false, true);
  const f = d.querySelector("#fK2");
  const lignes = () => [...f.querySelectorAll(".kL")].map(x => ({ code: x.querySelector("[name=c]").value, qte: num(x.querySelector("[name=q]").value) || 0, pu: num(x.querySelector("[name=pu]")?.value) })).filter(l => l.code && l.qte > 0);
  const maj = () => { $("kInfo").innerHTML = lignes().map(l => { const s = stockComp(l.code).stock, apres = entree ? s + l.qte : s - l.qte; return `${esc(COMP[l.code]?.nom || l.code)} : ${nf(s)} → <b class="${apres < 0 ? "neg" : ""}">${nf(apres)}</b>`; }).join(" · "); };
  $("bAjK").onclick = () => { $("kl").insertAdjacentHTML("beforeend", ligne()); maj(); };
  f.addEventListener("click", e => { if (e.target.closest("[data-rm]") && f.querySelectorAll(".kL").length > 1) { e.target.closest(".kL").remove(); maj(); } });
  f.addEventListener("input", maj); f.addEventListener("change", maj); maj();
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const Ls = lignes(); if (!Ls.length) return toast("Indiquez au moins une quantité.", 1);
    if (!entree) { const trop = Ls.find(l => l.qte > stockComp(l.code).stock); if (trop && !confirm(`${COMP[trop.code].nom} : vous sortez plus que le stock connu (${nf(stockComp(trop.code).stock)}). Continuer quand même ?`)) return; }
    $("bOkK").disabled = true; const now = new Date().toISOString(), id = nouvelId(entree ? "ENT-" : "SOR-"), date = f.date.value || aujourdhui(), dv = f.dv?.value || "FCFA";
    try {
      const b = writeBatch(db), prixMaj = {};
      Ls.forEach((l, i) => { const m = { date, le: now, code: l.code, qte: entree ? l.qte : -l.qte, type, ref: id, par: MOI.nom, ...(f.note.value.trim() ? { note: f.note.value.trim() } : {}), ...(entree ? {} : { motif: f.motif.value }) };
        b.set(doc(db, "mouvements_comp", id + "-" + i), m); CONSO.push({ id: id + "-" + i, ...m });
        if (entree && l.pu > 0) { const h = prixMaj[l.code] || [...(COMP[l.code].prix_hist || [])]; h.push({ date, prix: Math.round(l.pu * (dv === "EUR" ? taux() : 1) * 100) / 100, eur: dv === "EUR" ? l.pu : null, note: "entrée de stock", par: MOI.nom, le: now }); prixMaj[l.code] = h; } });
      for (const [c, h] of Object.entries(prixMaj)) { b.update(doc(db, "composants", c), { prix_hist: h }); COMP[c].prix_hist = h; }
      if (Object.keys(prixMaj).length) retenirDevise(dv);
      await b.commit(); fermer(); toast(entree ? "Entrée enregistrée." : "Sortie enregistrée."); afficher();
    } catch (err) { toast("Échec : " + err.message, 1); $("bOkK").disabled = false; }
  });
}
async function besoinCellules(prods) {
  const z = $("besoin"); if (!z) return;
  let libresAtelier = null; try { libresAtelier = (await getCountFromServer(query(collection(db, "cellules"), where("pack", "==", null)))).data().count; } catch (e) {}
  const L = prods.map(p => { const c = cellsDe(p.code), vd = Math.max(0, videDe(p.code)), obj = +OBJ.produits?.[p.code] || 0, pret = Math.max(0, stockDe(p.code)), aProd = Math.max(0, obj - pret - vd);
    return { p, c, vd, obj, aProd, bV: vd * c.n, bO: aProd * c.n }; }).filter(x => x.c.n && (x.vd || x.obj));
  if (!L.length) { z.innerHTML = `<div class="h">Besoin en cellules <small>estimatif</small></div><p class="muted">Aucune coque sans cellules et aucun objectif de vente pour les produits à cellules. Indiquez le nombre de cellules par pièce dans la fiche de chaque produit (Produits › Fiche commerciale).</p>`; return; }
  const parType = {}; for (const x of L) { const k = x.c.comp || ""; const t = parType[k] = parType[k] || { v: 0, o: 0 }; t.v += x.bV; t.o += x.bO; }
  const totV = L.reduce((s, x) => s + x.bV, 0), totO = L.reduce((s, x) => s + x.bO, 0);
  z.innerHTML = `<div class="h">Besoin en cellules <small>estimatif</small></div>
    <div class="grille g4 kpis" style="margin-bottom:14px">
      <div class="card kpi" style="box-shadow:none"><div><span>Pour finir les coques en stock</span><b>${nf(totV)}</b><span>cellules</span></div></div>
      <div class="card kpi" style="box-shadow:none"><div><span>Pour l'objectif du mois</span><b>${nf(totV + totO)}</b><span>coques comprises</span></div></div>
      ${libresAtelier !== null ? `<div class="card kpi" style="box-shadow:none"><div><span>Cellules testées libres à l'atelier</span><b>${nf(libresAtelier)}</b><span>prêtes à monter</span></div></div>` : ""}</div>
    <div class="scroll"><table><thead><tr><th>Produit</th><th class="d">Cellules / pièce</th><th class="d">Coques sans cellules</th><th class="d">Besoin pour les coques</th><th class="d">Objectif du mois</th><th class="d">Reste à produire</th><th class="d">Besoin pour l'objectif</th></tr></thead><tbody>
    ${L.map(x => `<tr><td><b>${esc(x.p.nom)}</b>${x.c.comp ? `<br><span class="muted">${esc(COMP[x.c.comp]?.nom || x.c.comp)}</span>` : ""}</td><td class="d">${nf(x.c.n)}</td><td class="d">${x.vd || "—"}</td><td class="d"><b>${x.bV ? nf(x.bV) : "—"}</b></td><td class="d">${x.obj || "—"}</td><td class="d">${x.aProd || "—"}</td><td class="d">${x.bO ? nf(x.bO) : "—"}</td></tr>`).join("")}
    <tr class="totaux"><td>Total</td><td></td><td class="d">${L.reduce((s, x) => s + x.vd, 0)}</td><td class="d">${nf(totV)}</td><td></td><td></td><td class="d">${nf(totO)}</td></tr></tbody></table></div>
    <div style="display:grid;gap:8px;margin-top:14px">${Object.entries(parType).map(([k, t]) => { if (!k) return `<div class="alerte info" style="margin:0">${I("produits")}<div>${nf(t.v + t.o)} cellules sans type défini : choisissez le type de cellule dans la fiche du produit pour comparer au stock.</div></div>`;
      const s = stockComp(k), manque = t.v - s.stock, manqueO = t.v + t.o - s.stock - s.enRoute;
      const ko = manque > 0 || manqueO > 0;
      return `<div class="alerte ${ko ? "" : "okk"}" style="margin:0">${I(ko ? "achats" : "ok")}<div><b>${esc(COMP[k]?.nom || k)}</b> : ${nf(s.stock)} en stock${s.enRoute ? `, ${nf(s.enRoute)} en route` : ""}.
        ${!t.v ? "" : manque > 0 ? `Il manque <b>${nf(manque)}</b> cellules pour finir les coques.` : `Assez pour finir les coques (il en restera ${nf(-manque)}).`}
        ${t.o ? (manqueO > 0 ? ` Pour l'objectif du mois, prévoir <b>${nf(manqueO)}</b> cellules de plus.` : " L'objectif du mois est couvert.") : ""}</div></div>`; }).join("")}</div>
    <p class="muted" style="margin:10px 0 0;font-size:12px">Reste à produire = objectif du mois − produits prêts − coques en stock. Les cellules par pièce viennent de la fiche du produit, sinon de sa nomenclature.</p>`;
  etiqueterTableaux(z);
}

async function reduirePhoto(fichier) {
  const img = await createImageBitmap(fichier);
  for (const hmax of [700, 560, 440]) { const k = Math.min(1, hmax / img.height), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); let url = c.toDataURL("image/webp", .85); if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
    if (url.length < 900000) return url; const jpg = c.toDataURL("image/jpeg", .85); if (jpg.length < 900000) return jpg; }
  throw new Error("photo trop lourde");
}
// =====================================================================  ACHATS : commandes, envois et transport, composants, prix unitaires
let ongletA = "commandes";
const STAT_ENV = { preparation: ["En préparation", "gris"], transit: ["En transit", "or"], arrive: ["Arrivé", ""] };
const groupes = () => { const g = {}; for (const a of ACH) (g[a.groupe || a.id] ||= []).push(a); return Object.entries(g).map(([id, L]) => ({ id, L, date: L[0].date, fournisseur: L[0].fournisseur || L[0].site || "", envoi: L.find(x => x.envoi)?.envoi || "" })).sort((a, b) => b.date.localeCompare(a.date)); };
async function persisterCouts(ids) {       // garde cout_u à jour dans la base (utilisé par l'e-mail mensuel)
  const L = ACH.filter(a => ids.includes(a.id)); for (let i = 0; i < L.length; i += 400) { const b = writeBatch(db); for (const a of L.slice(i, i + 400)) { a.cout_u = Math.round(coutRendu(a) * 100) / 100; b.update(doc(db, "achats", a.id), { cout_u: a.cout_u }); } await b.commit(); }
}
async function vAchats(arg) {
  if (["commandes", "envois", "composants", "prix"].includes(arg)) ongletA = arg;
  const tabs = [["commandes", "Commandes"], ["envois", "Envois et transport"], ["composants", "Composants et stock"], ["prix", "Prix unitaires"]];
  V.innerHTML = entete("Achats", "Commandes fournisseurs, transport réparti au poids, à la valeur ou à la quantité, et prix unitaires rendus Abidjan de chaque article.",
    `<button class="ghost" id="bX">${I("dl")} Excel</button><button class="ghost" id="bNE">${I("transfert")} Nouvel envoi</button><button class="vif" id="bNC">${I("plus")} Nouvelle commande</button>`) +
    bandeauImport() + `<div class="onglets">${tabs.map(([k, t]) => `<button data-o="${k}" class="${ongletA === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="za"></div>`;
  brancherImport();
  V.querySelectorAll("[data-o]").forEach(b => b.onclick = () => go("#/achats/" + b.dataset.o));
  $("bNC").onclick = () => formCommande(); $("bNE").onclick = () => formEnvoi();
  $("bX").onclick = exportAchats;
  const Z = $("za");
  if (ongletA === "commandes") {
    const G = groupes(), tot = g => g.L.reduce((s, a) => s + (a.qte > 0 ? a.qte * coutRendu(a) : 0), 0), mx = g => g.L.reduce((s, a) => s + (a.qte > 0 ? a.qte * enF(a.pu ?? a.cout_u, a.pu !== undefined && a.pu !== null ? a.devise : "FCFA", a.taux) : 0), 0);
    const mois = []; for (let m = cleMois(aujourdhui()), i = 0; i < 12; i++, m = moisPrecedent(m)) mois.unshift(m);
    Z.innerHTML = `<div class="grille g2" style="margin-bottom:16px"><div class="card"><div class="h">Achats par mois <small>coût rendu, transport compris</small></div>${gBarres(mois.map(m => ({ l: moisCourt(m), v: Math.round(G.filter(g => cleMois(g.date) === m).reduce((s, g) => s + tot(g), 0)) })))}</div>
      <div class="card"><div class="h">Où part l'argent des achats</div>${gDonut((() => { const o = {}; for (const a of ACH) if (a.qte > 0) { const k = typeA(a) === "composant" ? (COMP[a.code]?.categorie || "Composants") : "Produits / kits"; o[k] = (o[k] || 0) + a.qte * coutRendu(a); } return Object.entries(o).sort((a, b) => b[1] - a[1]); })())}</div></div>
      <div class="card"><div class="scroll"><table><thead><tr><th>Date</th><th>Fournisseur</th><th>Articles</th><th>Envoi</th><th class="d">Marchandise</th><th class="d">Transport et frais</th><th class="d">Coût rendu</th><th></th></tr></thead><tbody>
      ${G.map(g => { const t = tot(g), m = mx(g), e = ENV[g.envoi]; return `<tr><td>${dateFr(g.date)}</td><td><b>${esc(g.fournisseur || "—")}</b>${g.L[0].source === "import" ? '<br><span class="muted">Excel</span>' : ""}</td>
        <td style="white-space:normal;min-width:220px">${g.L.map(a => `${a.qte > 0 ? a.qte + " × " : '<span class="puce or">qté ?</span> '}${esc(nomArticle(typeA(a), a.code))}`).join("<br>")}</td>
        <td>${e ? `<span class="puce ${STAT_ENV[e.statut]?.[1] || ""}">${esc(e.mode)} · ${STAT_ENV[e.statut]?.[0] || ""}</span><br><span class="muted">${esc(e.ref || "")}</span>` : '<span class="muted">—</span>'}</td>
        <td class="d">${m ? F(m) : "—"}</td><td class="d">${t && m ? F(t - m) : "—"}</td><td class="d"><b>${t ? F(t) : "—"}</b></td><td><button class="ghost petit" data-g="${esc(g.id)}">Ouvrir</button></td></tr>`; }).join("") || `<tr><td class="muted" colspan="8">Aucune commande.</td></tr>`}</tbody></table></div></div>`;
    Z.querySelectorAll("[data-g]").forEach(b => b.onclick = () => formCommande(b.dataset.g));
  }
  if (ongletA === "envois") {
    const E = Object.values(ENV).sort((a, b) => (b.depart || "").localeCompare(a.depart || ""));
    Z.innerHTML = `<div class="card" style="margin-bottom:16px;border:2px solid ${forfaitMode() ? "var(--or)" : "var(--ligne, #E4E2DA)"}"><div class="h">Comment compter le transport dans les prix de revient ?</div>
      <div class="grille g2" style="gap:12px"><label class="choix" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;padding:12px;border-radius:12px;background:${!forfaitMode() ? "#EEF6F0" : "transparent"}"><input type="radio" name="tmode" value="envois" ${!forfaitMode() ? "checked" : ""} style="width:20px;min-height:20px;margin-top:2px;accent-color:var(--vert3)"><span><b>Réparti selon les envois</b><br><span class="muted">Les frais réels de chaque envoi (fret, douane…) sont répartis au poids, à la valeur ou à la quantité.</span></span></label>
      <label class="choix" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;padding:12px;border-radius:12px;background:${forfaitMode() ? "#FFF6E0" : "transparent"}"><input type="radio" name="tmode" value="forfait" ${forfaitMode() ? "checked" : ""} style="width:20px;min-height:20px;margin-top:2px;accent-color:var(--vert3)"><span><b>Forfait symbolique par pièce</b><br><span class="muted">Vous fixez un montant de transport par pièce dans chaque composant (ex. 25 F par cellule). Les envois ne servent plus qu'au suivi.</span></span></label></div></div>
      <div class="alerte info" style="margin:0 0 16px">${I("transfert")}<div>Un <b>envoi</b> regroupe ce qui voyage ensemble (avion, bateau…). Ses frais (fret, douane, transit, assurance, transport local) sont répartis sur chaque article <b>au poids</b>, <b>à la valeur</b> ou <b>à la quantité</b>, puis ajoutés à son prix unitaire rendu Abidjan.</div></div>
      ${E.length ? `<div class="grille g3">${E.map(e => { const L = ACH.filter(a => a.envoi === e.id), kg = L.reduce((s, a) => s + (a.qte || 0) * poidsLigne(a), 0) / 1000, fr = fraisEnvoi(e);
        return `<div class="card lot" data-e="${esc(e.id)}"><div class="haut"><div><div class="code">${esc(e.ref || e.id)}</div><h3 style="margin-top:6px">${esc(e.mode)}${e.transporteur ? " · " + esc(e.transporteur) : ""}</h3></div><span class="puce ${STAT_ENV[e.statut]?.[1] || ""}">${STAT_ENV[e.statut]?.[0] || ""}</span></div>
          <div class="infos"><span>Départ <b>${dateFr(e.depart)}</b></span><span>Arrivée <b>${dateFr(e.arrivee)}</b></span><span><b>${L.length}</b> ligne${L.length > 1 ? "s" : ""}</span><span><b>${nf(kg, 1)}</b> kg</span><span>Réparti <b>${BASES[e.base] || ""}</b></span></div>
          <div class="analyse" style="margin:0"><div><b>${F(fr)}</b><span>Frais totaux</span></div><div><b>${kg ? F(fr / kg) : "—"}</b><span>par kg</span></div></div>${e.note && !L.length ? `<p class="muted" style="margin:0;font-size:12px">${esc(e.note)}</p>` : ""}</div>`; }).join("")}</div>`
      : `<div class="card">${vide("transfert", "Aucun envoi", "Créez un envoi pour chaque colis ou conteneur : ses frais seront répartis sur les articles transportés.")}</div>`}`;
    Z.querySelectorAll("[data-e]").forEach(b => b.onclick = () => formEnvoi(ENV[b.dataset.e]));
    Z.querySelectorAll("[name=tmode]").forEach(r => r.onchange = async () => { if (!peut("achats")) return; await setDoc(doc(db, "config", "societe"), { transport_mode: r.value }, { merge: true }); CFG.transport_mode = r.value; await persisterCouts(ACH.map(a => a.id)); toast(r.value === "forfait" ? "Transport : forfait par pièce." : "Transport : réparti selon les envois."); afficher(); });
  }
  if (ongletA === "composants") {
    const util = c => Object.entries(NOM).filter(([, n]) => (n.lignes || []).some(l => l.comp === c)).map(([p]) => P[p]?.nom || p);
    Z.innerHTML = `<div class="actions" style="margin-bottom:14px"><button class="vif" id="bNK">${I("plus")} Nouveau composant</button><button class="ghost" id="bInvK">${I("inventaire")} Inventaire des composants</button></div>
      <p class="muted" style="margin:-4px 0 14px">Stock = inventaire de départ + commandes reçues saisies dans Pro − consommation (production, packs de l'atelier). Les achats importés de l'Excel servent aux prix, pas au stock : faites un inventaire pour démarrer.</p>` +
      CATS_COMP.map(cat => { const L = Object.values(COMP).filter(x => (x.categorie || "Autre") === cat).sort((a, b) => a.code.localeCompare(b.code)); if (!L.length) return "";
        return `<div class="card" style="margin-bottom:16px"><div class="h">${esc(cat)} <small>${L.length} article${L.length > 1 ? "s" : ""}</small></div><div class="scroll"><table><thead><tr><th>Réf.</th><th>Composant</th><th>Unité</th><th class="d">Poids</th><th class="d">Prix unitaire retenu</th><th class="d">Stock</th><th>Utilisé dans</th></tr></thead><tbody>
        ${L.map(x => { const p = prixArticle("composant", x.code), s = stockComp(x.code), u = util(x.code); return `<tr class="clic" data-k="${esc(x.code)}"><td class="muted" style="font-family:ui-monospace,monospace">${esc(x.code)}</td><td><b>${esc(x.nom)}</b></td><td>${esc(x.unite || "pièce")}</td><td class="d">${x.poids_g ? nf(x.poids_g) + " g" : "—"}</td>
          <td class="d">${p ? `<b>${F(p.f)}</b><br><span class="muted" style="font-size:11px">${esc(libPrix(p))}</span>` : '<span class="puce or">à renseigner</span>'}</td>
          <td class="d"><b class="${x.seuil && s.stock <= x.seuil ? "neg" : ""}">${nf(s.stock)}</b>${s.enRoute ? `<br><span class="muted">+${nf(s.enRoute)} en route</span>` : ""}</td><td style="white-space:normal;max-width:240px" class="muted">${esc(u.join(", ")) || "—"}</td></tr>`; }).join("")}</tbody></table></div></div>`; }).join("");
    $("bNK").onclick = () => formComposant();
    $("bInvK").onclick = inventaireComp;
    Z.querySelectorAll("[data-k]").forEach(x => x.onclick = () => formComposant(COMP[x.dataset.k]));
  }
  if (ongletA === "prix") {
    const arts = [...new Set(ACH.map(a => typeA(a) + "|" + a.code))].sort((a, b) => a.localeCompare(b)), moisL = [...new Set(ACH.map(a => cleMois(a.date)))].sort(), manq = ACH.filter(a => !(a.qte > 0)).length;
    Z.innerHTML = (manq ? `<div class="alerte info" style="margin:0 0 16px">${I("alerte")}<div><b>${manq} lignes d'achat sans quantité</b> (import de votre Excel, qui donnait les prix mois par mois mais seulement le total commandé). Tant qu'elles sont vides, le prix compte en moyenne simple. Remplissez les cases jaunes puis enregistrez : le prix devient une vraie moyenne pondérée.</div></div>` : "") +
      `<div class="card"><div class="h">Prix unitaire rendu Abidjan, par mois <small>F CFA · transport inclus · cliquez sur un article pour sa courbe</small></div><div class="scroll"><table><thead><tr><th>Article</th>${moisL.map(m => `<th class="d">${moisCourt(m)}</th>`).join("")}<th class="d">Prix retenu</th><th>Tendance</th></tr></thead><tbody>
      ${arts.map(k => { const [t, c] = k.split("|"), p = prixArticle(t, c), L = ACH.filter(a => a.code === c && typeA(a) === t).sort((a, b) => a.date.localeCompare(b.date)), pts = L.map(coutRendu), mx = Math.max(...pts), mn = Math.min(...pts);
        const sp = pts.length > 1 ? `<svg viewBox="0 0 90 26" width="90" height="26"><polyline fill="none" stroke="${pts[pts.length - 1] > pts[0] ? "#B4441C" : "#1E7A46"}" stroke-width="2" points="${pts.map((v, i) => (i * 88 / (pts.length - 1) + 1) + "," + (24 - (v - mn) / ((mx - mn) || 1) * 22)).join(" ")}"/></svg>` : "";
        return `<tr><td><button class="lien" data-h="${esc(k)}">${esc(nomArticle(t, c))}</button><br><span class="muted" style="font-size:11px">${t === "composant" ? "composant" : "produit / kit"}</span></td>${moisL.map(m => `<td class="d">${L.filter(a => cleMois(a.date) === m).map(a => `<div>${F(coutRendu(a))}${a.qte > 0 ? `<span class="muted"> ×${a.qte}</span>` : `<input class="qx" data-id="${esc(a.id)}" inputmode="numeric" placeholder="qté" style="width:58px;min-height:28px;padding:2px 6px;font-size:12px;margin-left:4px;background:#FBF2D5;border-color:#E2C46A">`}</div>`).join("")}</td>`).join("")}
          <td class="d"><b>${p ? F(p.f) : "—"}</b><br><span class="muted" style="font-size:11px">${p ? esc(libPrix(p)) : ""}</span></td><td>${sp}</td></tr>`; }).join("")}</tbody></table></div>
      ${manq ? `<p style="text-align:right;margin:12px 0 0"><button class="vif" id="bQ">${I("ok")} Enregistrer les quantités</button></p>` : ""}</div>`;
    Z.querySelectorAll("[data-h]").forEach(b => b.onclick = () => { const [t, c] = b.dataset.h.split("|"), p = prixArticle(t, c), L = (p?.lignes || []);
      fenetre(`<h2>${esc(nomArticle(t, c))}</h2><p class="muted" style="margin:0 0 12px">Prix retenu <b>${p ? F(p.f) : "—"}</b> · ${p ? MODE_ACHAT[p.mode] : ""}${p?.min !== undefined ? ` · min ${F(p.min)} · max ${F(p.max)}` : ""}</p>
        ${L.length > 1 ? gCourbes([{ nom: "Coût rendu unitaire", coul: "#1E7A46", v: L.map(a => Math.round(a.cu)) }], L.map(a => moisCourt(cleMois(a.date)))) : ""}
        <div class="scroll" style="margin-top:12px"><table><thead><tr><th>Date</th><th>Fournisseur</th><th class="d">Qté</th><th class="d">Prix</th><th class="d">Transport / u.</th><th class="d">Coût rendu</th></tr></thead><tbody>${L.map(a => `<tr><td>${dateFr(a.date)}</td><td>${esc(a.fournisseur || a.site || "")}</td><td class="d">${a.qte || "?"}</td><td class="d">${a.pu !== undefined && a.pu !== null ? (a.devise === "EUR" ? nf(a.pu, 2) + " €" : F(a.pu)) : "—"}</td><td class="d">${F(partTransport(a) + (+a.frais_u || 0))}</td><td class="d"><b>${F(a.cu)}</b></td></tr>`).join("")}</tbody></table></div>
        <div class="pied"><button data-fermer>Fermer</button></div>`); });
    if ($("bQ")) $("bQ").onclick = async () => { const xs = [...Z.querySelectorAll(".qx")].filter(x => num(x.value) > 0); if (!xs.length) return toast("Saisissez au moins une quantité.", 1);
      const b = writeBatch(db); for (const x of xs) { b.update(doc(db, "achats", x.dataset.id), { qte: num(x.value) }); ACH.find(a => a.id === x.dataset.id).qte = num(x.value); } await b.commit();
      await persisterCouts(ACH.filter(a => a.envoi && xs.some(x => ACH.find(y => y.id === x.dataset.id).envoi === a.envoi)).map(a => a.id)); toast(xs.length + " quantité(s) enregistrée(s)."); afficher(); };
  }
}
function exportAchats() {
  const G = groupes(); classeur("GreenBridge_achats_" + aujourdhui(), [
    ["Lignes d'achat", [["Date", "Commande", "Type", "Réf.", "Article", "Quantité", "Prix unitaire", "Devise", "Poids unitaire (g)", "Frais locaux / u. (F)", "Transport / u. (F)", "Coût rendu u. (F)", "Total rendu (F)", "Fournisseur", "Envoi", "Payé par"],
      ...G.flatMap(g => g.L.map(a => [a.date, g.id, typeA(a), a.code, nomArticle(typeA(a), a.code), a.qte || "", a.pu ?? "", a.devise || "", poidsLigne(a) || "", Math.round(+a.frais_u || 0), Math.round(partTransport(a)), Math.round(coutRendu(a)), a.qte > 0 ? Math.round(a.qte * coutRendu(a)) : "", a.fournisseur || "", ENV[a.envoi]?.ref || "", a.payeur || ""]))]],
    ["Envois", [["Réf.", "Mode", "Transporteur", "Départ", "Arrivée", "Statut", "Répartition", "Poids (kg)", "Frais totaux (F)", "Coût / kg (F)", ...FRAIS_ENVOI], ...Object.values(ENV).map(e => { const kg = ACH.filter(a => a.envoi === e.id).reduce((s, a) => s + (a.qte || 0) * poidsLigne(a), 0) / 1000;
      return [e.ref || e.id, e.mode, e.transporteur || "", e.depart || "", e.arrivee || "", STAT_ENV[e.statut]?.[0] || "", BASES[e.base] || "", +kg.toFixed(2), Math.round(fraisEnvoi(e)), kg ? Math.round(fraisEnvoi(e) / kg) : "", ...FRAIS_ENVOI.map(n => Math.round((e.frais || []).filter(f => f.libelle === n).reduce((s, f) => s + enF(f.montant, f.devise), 0)))]; })]],
    ["Prix retenus", [["Type", "Réf.", "Article", "Prix unitaire retenu (F)", "Méthode", "Quantité prise en compte", "Min", "Max"], ...[...new Set(ACH.map(a => typeA(a) + "|" + a.code)), ...Object.keys(COMP).map(c => "composant|" + c)].filter((v, i, s) => s.indexOf(v) === i).map(k => { const [t, c] = k.split("|"), p = prixArticle(t, c); return [t, c, nomArticle(t, c), p ? Math.round(p.f) : "", p ? MODE_ACHAT[p.mode] : "", p?.qte || "", p?.min !== undefined ? Math.round(p.min) : "", p?.max !== undefined ? Math.round(p.max) : ""]; })]],
    ["Composants", [["Réf.", "Composant", "Catégorie", "Unité", "Poids (g)", "Prix de référence (F)", "Stock", "En route", "Seuil"], ...Object.values(COMP).map(x => { const s = stockComp(x.code); return [x.code, x.nom, x.categorie, x.unite, x.poids_g || "", x.prix_ref || "", s.stock, s.enRoute, x.seuil || ""]; })]]]);
}

function formCommande(gid) {
  const L0 = gid ? ACH.filter(a => (a.groupe || a.id) === gid) : [], e = L0.length > 0, a0 = L0[0] || {}, t = taux();
  const ligne = (x = {}) => { const sel = x.code ? typeA(x) + "|" + x.code : ""; return `<div class="champs lA" data-id="${esc(x.id || "")}" style="grid-template-columns:minmax(0,2.2fr) .7fr 1fr 1fr .7fr .7fr auto;align-items:end;padding:10px;border:1px solid var(--line);border-radius:12px;background:#FBFAF6">
    <label>Article${selectArticle(sel)}</label><label>Quantité<input name="qte" inputmode="numeric" value="${esc(x.qte ?? "")}"></label>
    <label>Prix<select name="mp"><option value="u">à l'unité</option><option value="lot">pour toute la ligne</option></select></label><label>Montant <i class="unite-dv"></i><input name="pu" inputmode="decimal" value="${esc(x.pu_brut ?? x.pu ?? (x.cout_u && !x.pu ? Math.round(x.cout_u) : ""))}"></label>
    <label>Remise %<input name="rem" inputmode="decimal" value="${esc(x.remise_pct || "")}" placeholder="0"></label>
    <label>Poids u. (g)<input name="poids" inputmode="numeric" value="${esc(x.poids_g || "")}" placeholder="auto"></label><button type="button" class="ghost petit" data-rm aria-label="Retirer">✕</button></div>`; };
  const d = fenetre(`<h2>${e ? "Commande du " + dateFr(a0.date) : "Nouvelle commande fournisseur"}</h2><p class="muted" style="margin:0 0 14px">Achetez en gros : indiquez le prix à l'unité ou le prix total de la ligne. Les frais de port du fournisseur sont répartis à la valeur ; le transport international se règle dans l'<b>envoi</b>.</p>
  <form id="fC"><div class="champs"><label>Date<input name="date" type="date" value="${esc(a0.date || aujourdhui())}" required></label>
    <label>Fournisseur<input name="fournisseur" value="${esc(a0.fournisseur || "")}" placeholder="Nom de la boutique"></label><label>Site / pays<input name="site" value="${esc(a0.site || "Aliexpress")}"></label>
    <label>Devise des prix<select name="devise"><option value="EUR" ${(a0.devise || MEM.devise_achat || "EUR") === "EUR" ? "selected" : ""}>€ euro</option><option value="FCFA" ${(a0.devise || MEM.devise_achat) === "FCFA" ? "selected" : ""}>F CFA</option><option value="USD" disabled>$ (bientôt)</option></select></label>
    <label>Payé par<input name="payeur" list="la" value="${esc(a0.payeur || MOI.nom)}"><datalist id="la">${[...CFG.associes, "Caisse société"].map(x => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <label>Envoi (transport)<select name="envoi"><option value="">— aucun / déjà inclus</option>${Object.values(ENV).map(x => `<option value="${esc(x.id)}" ${a0.envoi === x.id ? "selected" : ""}>${esc(x.ref || x.id)} · ${esc(x.mode)}</option>`).join("")}</select></label>
    <label>Frais de port fournisseur <i class="unite-dv"></i><input name="frais" inputmode="decimal" value="${esc(e ? "0" : "0")}"><span class="aide">${e ? "Laissez 0 pour garder les frais déjà répartis" : "Réparti à la valeur entre les lignes"}</span></label>
    <label>Remise sur toute la commande<input name="remise" inputmode="decimal" value="${esc(a0.remise_cmd?.val || "")}" placeholder="0"><span class="aide">Code promo, réduction du vendeur… répartie à la valeur</span></label>
    <label>Type de remise<select name="remise_type"><option value="pct">en %</option><option value="mt" ${a0.remise_cmd?.type === "mt" ? "selected" : ""}>en montant (même devise)</option></select></label></div>
  <div id="lignes" style="display:grid;gap:8px;margin-top:14px">${(e ? L0 : [{}]).map(ligne).join("")}</div>
  <p><button type="button" class="ghost petit" id="bL">${I("plus")} Ajouter un article</button></p>
  ${e ? "" : `<label class="case"><input type="checkbox" name="dep" checked> Enregistrer aussi le montant dans les dépenses</label>`}
  <div class="scroll"><table id="apc"></table></div>
  <div class="pied">${e ? `<button type="button" class="danger" id="bDel">${I("poubelle")} Supprimer la commande</button>` : ""}<button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`, false, true);
  const f = d.querySelector("#fC");
  const lire = () => [...f.querySelectorAll(".lA")].map(x => { const [type, code] = x.querySelector("[name=art]").value.split("|"), q = num(x.querySelector("[name=qte]").value) || 0, m = num(x.querySelector("[name=pu]").value) || 0, lot = x.querySelector("[name=mp]").value === "lot";
    const brut = lot && q ? m / q : m, rp = Math.min(100, Math.max(0, num(x.querySelector("[name=rem]").value) || 0));
    return { id: x.dataset.id, type, code, qte: q, brut, rp, pu: brut * (1 - rp / 100), poids_g: num(x.querySelector("[name=poids]").value) || 0 }; }).filter(l => l.code);
  const calc = () => { f.querySelectorAll(".unite-dv").forEach(x => x.textContent = f.devise.value === "EUR" ? "(€)" : "(F)");
    const L = lire(), dv = f.devise.value, val1 = L.reduce((s, l) => s + l.qte * l.pu, 0), rv = num(f.remise.value) || 0;
    const G = Math.min(val1, f.remise_type.value === "pct" ? val1 * Math.min(rv, 100) / 100 : rv); if (G > 0 && val1) L.forEach(l => l.pu = l.pu * (1 - G / val1));
    const val = L.reduce((s, l) => s + l.qte * l.pu, 0), fr = num(f.frais.value) || 0, remTot = L.reduce((s, l) => s + l.qte * (l.brut - l.pu), 0);
    L.forEach(l => { const old = L0.find(x => x.id === l.id); l.frais_u = fr ? enF(fr * (l.qte * l.pu / (val || 1)), dv) / (l.qte || 1) : (old?.frais_u || 0); l.devise = dv; l.taux = t; l.envoi = f.envoi.value; l.cu = enF(l.pu, dv) + l.frais_u; });
    $("apc").innerHTML = L.length ? `<thead><tr><th>Article</th><th class="d">Qté</th><th class="d">Prix u.</th><th class="d">Port / u.</th><th class="d">Coût u. hors envoi</th><th class="d">Total</th></tr></thead><tbody>${L.map(l => `<tr><td>${esc(nomArticle(l.type, l.code))}</td><td class="d">${l.qte ? nf(l.qte) : "?"}</td><td class="d">${l.brut - l.pu > 0.0001 ? `<s class="muted" style="font-size:12px">${dv === "EUR" ? nf(l.brut, 2) + " €" : F(l.brut)}</s> ` : ""}${dv === "EUR" ? `<span class="muted">${nf(l.pu, 2)} € =</span> ` : ""}${F(enF(l.pu, dv))}</td><td class="d">${F(l.frais_u)}</td><td class="d"><b>${F(l.cu)}</b></td><td class="d">${F(l.cu * l.qte)}</td></tr>`).join("")}
      ${remTot > 0.0001 ? `<tr><td colspan="5" class="pos">Remises déduites (lignes + commande)</td><td class="d pos">− ${F(enF(remTot, dv))}${dv === "EUR" ? ` <span class="muted">(${nf(remTot, 2)} €)</span>` : ""}</td></tr>` : ""}
      <tr class="totaux"><td colspan="5">Total commande ${f.envoi.value ? "(+ part du transport de l'envoi)" : ""}</td><td class="d">${F(L.reduce((s, l) => s + l.cu * l.qte, 0))}</td></tr></tbody>` : ""; return L; };
  f.addEventListener("input", calc); f.addEventListener("change", calc); calc();
  $("bL").onclick = () => { $("lignes").insertAdjacentHTML("beforeend", ligne()); calc(); };
  $("lignes").addEventListener("click", ev => { if (ev.target.closest("[data-rm]")) { ev.target.closest(".lA").remove(); calc(); } });
  if (e) d.querySelector("#bDel").onclick = async () => { if (!confirm("Supprimer toute la commande ?")) return; const b = writeBatch(db); L0.forEach(a => b.delete(doc(db, "achats", a.id))); await b.commit(); ACH = ACH.filter(a => !L0.includes(a)); fermer(); toast("Commande supprimée."); afficher(); };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const L = calc(), fd = Object.fromEntries(new FormData(f)); if (fd.devise !== MEM.devise_achat) { MEM.devise_achat = fd.devise; garder(); } if (!L.length || L.some(l => !l.qte || !l.pu)) return toast("Chaque ligne doit avoir une quantité et un prix.", 1);
    const g = gid || nouvelId("CMD-"), b = writeBatch(db), now = new Date().toISOString(), gardes = [];
    L.forEach((l, i) => { const id = l.id || g + "-" + Date.now().toString(36) + i, o = { date: fd.date, type: l.type, code: l.code, nom: nomArticle(l.type, l.code), qte: l.qte, pu: Math.round(l.pu * 10000) / 10000, pu_brut: l.brut - l.pu > 0.0001 ? Math.round(l.brut * 10000) / 10000 : null, remise_pct: l.rp || null, remise_cmd: num(fd.remise) > 0 ? { val: num(fd.remise), type: fd.remise_type } : null, devise: l.devise, taux: t, frais_u: l.frais_u, poids_g: l.poids_g || null,
      envoi: fd.envoi || null, fournisseur: fd.fournisseur.trim(), site: fd.site.trim(), payeur: fd.payeur.trim(), groupe: g, saisi_par: MOI.nom, saisi_le: now, source: L0.find(x => x.id === l.id)?.source || "saisie" };
      b.set(doc(db, "achats", id), o); gardes.push(id); ACH = ACH.filter(x => x.id !== id).concat([{ id, ...o }]); });
    L0.filter(a => !gardes.includes(a.id)).forEach(a => { b.delete(doc(db, "achats", a.id)); ACH = ACH.filter(x => x.id !== a.id); });
    if (!e && fd.dep) b.set(doc(db, "depenses", "DEP-" + g), { date: fd.date, categorie: "Achat marchandises / composants", libelle: "Commande " + (fd.fournisseur || fd.site) + " : " + L.map(l => l.qte + " × " + nomArticle(l.type, l.code)).join(", "),
      personne: fd.payeur.trim(), montant: Math.round(L.reduce((s, l) => s + l.cu * l.qte, 0)), montant_eur: fd.devise === "EUR" ? Math.round(L.reduce((s, l) => s + l.cu * l.qte, 0) / t * 100) / 100 : null, site: fd.site.trim(), pays: "", achat: g, saisi_par: MOI.nom, saisi_le: now });
    await b.commit();
    await persisterCouts(ACH.filter(a => gardes.includes(a.id) || (fd.envoi && a.envoi === fd.envoi) || (a0.envoi && a.envoi === a0.envoi)).map(a => a.id));
    fermer(); toast("Commande enregistrée : prix unitaires recalculés."); afficher();
  });
}

function formEnvoi(e) {
  const ed = !!e; e = e || { id: nouvelId("ENV-"), ref: "", mode: "Avion", transporteur: "", depart: aujourdhui(), arrivee: "", statut: "preparation", base: "poids", frais: [{ libelle: "Fret", montant: "", devise: "FCFA" }], tarif: "", tarif_devise: "FCFA", poids_facture: "" };
  const limite = new Date(Date.now() - 150 * 864e5).toISOString().slice(0, 10);
  const candidats = ACH.filter(a => a.envoi === e.id || (!a.envoi && a.source !== "import" && a.date >= limite)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200);
  const fl = (x = {}) => `<div class="champs fr" style="grid-template-columns:1.6fr 1fr .8fr auto;align-items:end"><label>Frais<select name="lib">${FRAIS_ENVOI.map(n => `<option ${x.libelle === n ? "selected" : ""}>${n}</option>`).join("")}</select></label><label>Montant<input name="m" inputmode="decimal" value="${esc(x.montant ?? "")}"></label><label>Devise<select name="dv"><option ${x.devise !== "EUR" ? "selected" : ""}>FCFA</option><option value="EUR" ${x.devise === "EUR" ? "selected" : ""}>€</option></select></label><button type="button" class="ghost petit" data-rm>✕</button></div>`;
  const d = fenetre(`<h2>${ed ? "Envoi " + esc(e.ref || "") : "Nouvel envoi"}</h2><p class="muted" style="margin:0 0 14px">Colis, valise ou conteneur : cochez ce qu'il transporte. Ses frais sont répartis sur chaque article et entrent dans son prix unitaire.</p>
  <form id="fE"><div class="champs"><label>Référence<input name="ref" value="${esc(e.ref)}" placeholder="ex. AWB 176-1234, valise Sidya"></label><label>Mode<select name="mode">${MODES_ENVOI.map(m => `<option ${e.mode === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
    <label>Transporteur<input name="transporteur" value="${esc(e.transporteur || "")}" placeholder="DHL, Air France Cargo, transitaire…"></label><label>Statut<select name="statut">${Object.entries(STAT_ENV).map(([k, [t]]) => `<option value="${k}" ${e.statut === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label>Départ<input name="depart" type="date" value="${esc(e.depart || "")}"></label><label>Arrivée<input name="arrivee" type="date" value="${esc(e.arrivee || "")}"></label>
    <label>Répartir les frais<select name="base">${Object.entries(BASES).map(([k, t]) => `<option value="${k}" ${e.base === k ? "selected" : ""}>${t}</option>`).join("")}</select><span class="aide">Avion : au poids · conteneur : au poids ou à la valeur</span></label></div>
  <div class="card" style="margin-top:14px;box-shadow:none;background:#FBFAF6"><div class="h" style="font-size:15px">Calcul du fret au kilo <small id="pk"></small></div><div class="champs" style="grid-template-columns:1fr 1fr .8fr auto;align-items:end">
    <label>Poids facturé (kg)<input name="poids_facture" inputmode="decimal" value="${esc(e.poids_facture || "")}" placeholder="auto"><span class="aide">Si le poids volumétrique est plus élevé</span></label><label>Tarif par kg<input name="tarif" inputmode="decimal" value="${esc(e.tarif || "")}"></label>
    <label>Devise<select name="tarif_devise"><option>FCFA</option><option value="EUR" ${e.tarif_devise === "EUR" ? "selected" : ""}>€</option></select></label><button type="button" class="ghost" id="bFret">Calculer le fret</button></div></div>
  <div id="frais" style="display:grid;gap:8px;margin-top:14px">${(e.frais || []).map(fl).join("")}</div><p><button type="button" class="ghost petit" id="bF">${I("plus")} Ajouter des frais</button></p>
  <div class="h" style="font-size:15px;margin-top:8px">Articles transportés <small>commandes des 5 derniers mois pas encore rattachées</small></div>
  <div class="scroll" style="max-height:300px;overflow-y:auto"><table id="tE"></table></div>
  ${ed ? "" : `<label class="case"><input type="checkbox" name="dep" checked> Enregistrer les frais dans les dépenses (Transport Logistique)</label>`}
  <div class="pied">${ed ? `<button type="button" class="danger" id="bDel">${I("poubelle")} Supprimer</button>` : ""}<button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer l'envoi</button></div></form>`, false, true);
  const f = d.querySelector("#fE"), coches = new Set(ACH.filter(a => a.envoi === e.id).map(a => a.id));
  const lireFrais = () => [...f.querySelectorAll(".fr")].map(x => ({ libelle: x.querySelector("[name=lib]").value, montant: num(x.querySelector("[name=m]").value) || 0, devise: x.querySelector("[name=dv]").value })).filter(x => x.montant);
  const calc = () => {
    const tmp = { base: f.base.value, frais: lireFrais() }, sel = candidats.filter(a => coches.has(a.id) && a.qte > 0), S = sel.reduce((s, a) => s + baseEnvoi(tmp, a), 0), tot = fraisEnvoi(tmp), kg = sel.reduce((s, a) => s + a.qte * poidsLigne(a), 0) / 1000;
    $("pk").textContent = `poids des articles cochés : ${nf(kg, 2)} kg${sel.some(a => !poidsLigne(a)) && tmp.base === "poids" ? " · attention : certains articles n'ont pas de poids" : ""}`;
    $("tE").innerHTML = `<thead><tr><th></th><th>Article</th><th class="d">Qté</th><th class="d">Poids</th><th class="d">Valeur</th><th class="d">Part</th><th class="d">Transport / u.</th><th class="d">Coût rendu u.</th></tr></thead><tbody>${candidats.map(a => { const on = coches.has(a.id), part = on && S && a.qte > 0 ? baseEnvoi(tmp, a) / S : 0, tu = part ? tot * part / a.qte : 0;
      return `<tr><td><input type="checkbox" class="ce" value="${esc(a.id)}" ${on ? "checked" : ""} style="width:20px;min-height:20px"></td><td>${esc(nomArticle(typeA(a), a.code))}<br><span class="muted">${dateFr(a.date)} · ${esc(a.fournisseur || a.site || "")}</span></td><td class="d">${a.qte || "?"}</td><td class="d">${poidsLigne(a) ? nf(a.qte * poidsLigne(a) / 1000, 2) + " kg" : '<span class="neg">?</span>'}</td>
        <td class="d">${F(a.qte * enF(a.pu ?? a.cout_u, a.pu !== undefined && a.pu !== null ? a.devise : "FCFA", a.taux))}</td><td class="d">${part ? nf(part * 100, 1) + " %" : ""}</td><td class="d">${part ? F(tu) : ""}</td><td class="d">${part ? `<b>${F(enF(a.pu, a.devise, a.taux) + (+a.frais_u || 0) + tu)}</b>` : ""}</td></tr>`; }).join("")}
      <tr class="totaux"><td colspan="5">Frais totaux de l'envoi</td><td colspan="3" class="d">${F(tot)}${kg ? " · " + F(tot / kg) + " par kg" : ""}</td></tr></tbody>`;
  };
  f.addEventListener("input", ev => { if (!ev.target.closest(".ce")) calc(); }); calc();
  $("tE").addEventListener("change", ev => { const x = ev.target.closest(".ce"); if (x) { x.checked ? coches.add(x.value) : coches.delete(x.value); calc(); } });
  $("bF").onclick = () => { $("frais").insertAdjacentHTML("beforeend", fl()); };
  $("frais").addEventListener("click", ev => { if (ev.target.closest("[data-rm]")) { ev.target.closest(".fr").remove(); calc(); } });
  $("bFret").onclick = () => { const kg = num(f.poids_facture.value) || candidats.filter(a => coches.has(a.id)).reduce((s, a) => s + (a.qte || 0) * poidsLigne(a), 0) / 1000, tr = num(f.tarif.value) || 0;
    if (!kg || !tr) return toast("Indiquez le tarif par kg (et cochez des articles avec un poids).", 1);
    let x = [...f.querySelectorAll(".fr")].find(r => r.querySelector("[name=lib]").value === "Fret"); if (!x) { $("frais").insertAdjacentHTML("afterbegin", fl({ libelle: "Fret" })); x = f.querySelector(".fr"); }
    x.querySelector("[name=m]").value = Math.round(kg * tr * 100) / 100; x.querySelector("[name=dv]").value = f.tarif_devise.value; calc(); toast(`Fret : ${nf(kg, 2)} kg × ${nf(tr, 2)} = ${nf(kg * tr, 2)} ${f.tarif_devise.value === "EUR" ? "€" : "F"}`); };
  if (ed) d.querySelector("#bDel").onclick = async () => { if (!confirm("Supprimer cet envoi ? Les articles restent, sans frais de transport.")) return; const b = writeBatch(db); ACH.filter(a => a.envoi === e.id).forEach(a => { a.envoi = null; b.update(doc(db, "achats", a.id), { envoi: null }); }); b.delete(doc(db, "envois", e.id)); await b.commit(); delete ENV[e.id]; await persisterCouts(ACH.filter(a => coches.has(a.id)).map(a => a.id)); fermer(); toast("Envoi supprimé."); afficher(); };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), now = new Date().toISOString();
    const o = { ref: fd.ref.trim() || "Envoi " + dateFr(fd.depart), mode: fd.mode, transporteur: fd.transporteur.trim(), statut: fd.statut, depart: fd.depart, arrivee: fd.arrivee, base: fd.base, frais: lireFrais(), tarif: num(fd.tarif) || null, tarif_devise: fd.tarif_devise, poids_facture: num(fd.poids_facture) || null, maj_par: MOI.nom, maj_le: now };
    const b = writeBatch(db); b.set(doc(db, "envois", e.id), o); ENV[e.id] = { id: e.id, ...o };
    const touches = ACH.filter(a => a.envoi === e.id || coches.has(a.id)).map(a => a.id);
    for (const a of ACH) { const v = coches.has(a.id) ? e.id : (a.envoi === e.id ? null : a.envoi); if (v !== a.envoi) { a.envoi = v; b.update(doc(db, "achats", a.id), { envoi: v }); } }
    if (!ed && fd.dep && fraisEnvoi(o)) b.set(doc(db, "depenses", "DEP-" + e.id), { date: fd.depart || aujourdhui(), categorie: "Transport Logistique", libelle: `${o.mode} · ${o.ref} : ${o.frais.map(x => x.libelle).join(", ")}`, personne: MOI.nom, montant: Math.round(fraisEnvoi(o)), montant_eur: null, site: o.transporteur, pays: "", envoi: e.id, saisi_par: MOI.nom, saisi_le: now });
    await b.commit(); await persisterCouts(touches); fermer(); toast("Envoi enregistré : frais répartis sur " + coches.size + " ligne(s)."); go("#/achats/envois");
  });
}

function inventaireComp() { const L = Object.values(COMP).sort((a, b) => (a.categorie || "").localeCompare(b.categorie || "") || a.nom.localeCompare(b.nom));
      const d = fenetre(`<h2>Inventaire des composants</h2><p class="muted" style="margin:0 0 12px">Comptez ce que vous avez réellement et saisissez la quantité. Laissez vide ce que vous ne comptez pas. L'écart est enregistré.</p>
        <div class="scroll" style="max-height:60vh;overflow-y:auto"><table><thead><tr><th>Composant</th><th class="d">Stock actuel</th><th class="d">Compté</th></tr></thead><tbody>${L.map(c => `<tr><td>${esc(c.nom)}<br><span class="muted">${esc(c.categorie || "")}</span></td><td class="d">${nf(stockComp(c.code).stock)}</td><td class="d"><input class="iv" data-c="${esc(c.code)}" inputmode="numeric" style="width:90px;min-height:34px"></td></tr>`).join("")}</tbody></table></div>
        <div class="pied"><button class="ghost" data-fermer>Annuler</button><button class="vif" id="bIV">Enregistrer l'inventaire</button></div>`, false, true);
      d.querySelector("#bIV").onclick = async () => { const xs = [...d.querySelectorAll(".iv")].filter(x => x.value !== "" && num(x.value) !== null); if (!xs.length) return toast("Aucune quantité saisie.", 1);
        const b = writeBatch(db), id = nouvelId("INV-"), now = new Date().toISOString();
        xs.forEach((x, i) => { const c = x.dataset.c, e = num(x.value) - stockComp(c).stock; if (!e) return; const m = { date: aujourdhui(), le: now, code: c, qte: e, type: "inventaire", ref: id, par: MOI.nom }; b.set(doc(db, "mouvements_comp", id + "-" + i), m); CONSO.push({ id: id + "-" + i, ...m }); });
        await b.commit(); fermer(); toast("Inventaire enregistré."); afficher(); };}
function formComposant(x) {
  const ed = !!x, n = Object.keys(COMP).filter(k => /^CMP-\d+$/.test(k)).map(k => +k.slice(4)).reduce((a, b) => Math.max(a, b), 0) + 1;
  x = x || { code: "CMP-" + String(n).padStart(2, "0"), nom: "", categorie: "Électronique", unite: "pièce", poids_g: "", prix_ref: "", seuil: "", fournisseur: "", notes: "" };
  const d = fenetre(`<h2>${ed ? esc(x.nom) : "Nouveau composant"}</h2><form id="fK"><div class="champs" style="margin-top:14px">
    <label>Référence<input name="code" value="${esc(x.code)}" ${ed ? "readonly" : ""} required></label><label class="large">Désignation<input name="nom" value="${esc(x.nom)}" required></label>
    <label>Catégorie<select name="categorie">${CATS_COMP.map(c => `<option ${x.categorie === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label>Unité<select name="unite">${["pièce", "kit", "ensemble", "mètre", "kg", "lot"].map(u => `<option ${x.unite === u ? "selected" : ""}>${u}</option>`).join("")}</select></label>
    <label>Poids unitaire (g)<input name="poids_g" inputmode="numeric" value="${esc(x.poids_g || "")}"><span class="aide">Sert à répartir le transport au poids</span></label>
    ${ed ? (() => { const p = prixArticle("composant", x.code), pts = pointsPrix("composant", x.code).pts; return `<div class="large" style="background:#F4F2EC;border-radius:12px;padding:12px 14px"><b>Prix retenu aujourd'hui : ${p ? F(p.f) : "aucun"}</b>${p ? ` <span class="muted">(${esc(libPrix(p))}${p.transport ? ` + transport ${F(p.transport)}` : ""})</span>` : ""}
      ${pts.length ? `<div class="scroll" style="margin-top:8px;max-height:170px;overflow-y:auto"><table><tbody>${[...pts].reverse().map((t, i) => `<tr><td>${dateFr(t.date)}</td><td>${t.mode === "manuel" ? "Prix saisi" + (t.note ? " · " + esc(t.note) : "") : `Achats ${esc(moisDe(t.date.slice(0, 7)))}`}</td><td class="d"><b>${F(t.prix)}</b>${t.eur ? ` <span class="muted">(${nf(t.eur, 2)} €)</span>` : ""}</td><td>${t.mode === "manuel" ? `<button type="button" class="lien" data-suppr="${esc(t.date)}|${t.prix}">retirer</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : ""}</div>`; })() : ""}
    <label>${ed ? "Nouveau prix" : "Prix unitaire"} <i class="unite-dv"></i><input name="prix_ref" inputmode="decimal" placeholder="${ed ? "Laisser vide si inchangé" : ""}"><span class="aide" id="convK">Prix d'achat d'une pièce</span></label>
    <label>Devise<select name="devise_ref"><option value="FCFA">F CFA</option><option value="EUR" ${devisePref() === "EUR" ? "selected" : ""}>€ euro</option></select></label>
    <label>Valable à partir du<input name="date_px" type="date" value="${aujourdhui()}"><span class="aide">Les ventes d'avant cette date gardent l'ancien prix : vos marges passées ne bougent pas</span></label>
    <label>Transport forfait par pièce (F)<input name="transport_u" inputmode="decimal" value="${esc(x.transport_u || "")}"><span class="aide">${forfaitMode() ? "Ajouté au prix de chaque pièce" : "Utilisé seulement si vous choisissez le forfait (Achats › Envois)"}</span></label>
    <label>Alerte stock bas à<input name="seuil" inputmode="numeric" value="${esc(x.seuil || "")}"></label><label>Fournisseur habituel<input name="fournisseur" value="${esc(x.fournisseur || "")}"></label>
    <label class="large">Notes techniques<input name="notes" value="${esc(x.notes || "")}"></label></div>
    <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  const fK = d.querySelector("#fK"), cK = () => { fK.querySelector(".unite-dv").textContent = fK.devise_ref.value === "EUR" ? "(€)" : "(F)"; const v = num(fK.prix_ref.value); $("convK").innerHTML = v ? convTexte(v, fK.devise_ref.value) : "Prix d'achat d'une pièce"; };
  d.querySelectorAll("[data-suppr]").forEach(b => b.onclick = async () => { const [dt, px] = b.dataset.suppr.split("|"); if (!confirm(`Retirer le prix de ${F(+px)} du ${dateFr(dt)} ?`)) return;
    const h = (COMP[x.code].prix_hist || []).filter(e => !(e.date === dt && Math.abs(+e.prix - +px) < 0.01)); await updateDoc(doc(db, "composants", x.code), { prix_hist: h }); COMP[x.code].prix_hist = h; fermer(); toast("Prix retiré."); formComposant(COMP[x.code]); });
  fK.addEventListener("input", cK); fK.addEventListener("change", cK); cK();
  d.querySelector("#fK").addEventListener("submit", async ev => { ev.preventDefault(); const fd = Object.fromEntries(new FormData(ev.target)), code = fd.code.trim().toUpperCase();
    if (!ed && COMP[code]) return toast("Cette référence existe déjà.", 1);
    const v = num(fd.prix_ref), hist = [...(x.prix_hist || [])];
    if (v > 0) { hist.push({ date: fd.date_px || aujourdhui(), prix: Math.round(v * (fd.devise_ref === "EUR" ? taux() : 1) * 100) / 100, eur: fd.devise_ref === "EUR" ? v : null, par: MOI.nom, le: new Date().toISOString() }); retenirDevise(fd.devise_ref); }
    const o = { nom: fd.nom.trim(), categorie: fd.categorie, unite: fd.unite, poids_g: num(fd.poids_g) || 0, transport_u: num(fd.transport_u) || 0, prix_hist: hist, prix_ref: +x.prix_ref || 0, prix_ref_eur: x.prix_ref_eur || null, seuil: num(fd.seuil) || 0, fournisseur: fd.fournisseur.trim(), notes: fd.notes.trim() };
    await setDoc(doc(db, "composants", code), o); COMP[code] = { code, ...o }; fermer();
    toast(o.nom + " enregistré" + (v > 0 ? ` : ${F(hist[hist.length - 1].prix)} à partir du ${dateFr(hist[hist.length - 1].date)}.` : ".")); afficher(); });
}

// =====================================================================  PRODUITS ET MARGES (associes)
async function vProduits() {
  const ph = await photos(), prods = tri(P), atelierCodes = prods.filter(p => p.format).map(p => p.code);
  V.innerHTML = entete("Produits et marges", "Chaque prix de revient est détaillé : produit ou kit acheté, composants de la nomenclature (prix pondérés, transport compris), main d'œuvre. Cliquez sur un produit pour sa fiche de coût.", `<button class="vif" id="bN">${I("plus")} Nouveau produit</button>`) +
  `<div class="card" style="margin-bottom:16px"><div class="h">Évolution des marges <small>12 derniers mois · coût de chaque vente calculé avec les prix de son époque</small></div><div id="gMarges"><p class="charge">Calcul…</p></div></div>
  <div class="card"><div class="scroll"><table><thead><tr><th></th><th>Produit</th><th>Composition</th><th class="d">Prix de revient</th><th class="d">Prix conseillé</th><th class="d">Prix de vente</th><th class="d">Marge / pièce</th><th class="d">Stock</th></tr></thead><tbody>
  ${prods.map(p => { const fc = ficheCout(p.code), r = revient(p.code), c = conseille(p.code), m = r !== null && p.prix_vente ? p.prix_vente - r : null;
    return `<tr class="clic" data-href="#/produit/${esc(p.code)}"><td><div class="photo-prod" style="width:44px;height:44px;border-radius:10px;background-image:${ph[p.code] ? `url('${esc(ph[p.code])}')` : "none"}"></div></td>
    <td><b>${esc(p.nom)}</b><br><span class="muted">${esc(p.code)} · ${esc(p.categorie || "")}${p.en_vente === false ? " · hors vente" : ""}</span></td>
    <td style="white-space:normal;max-width:260px;font-size:13px">${fc.lignes.length ? fc.lignes.filter(l => l.type !== "mo" && l.type !== "autre" || l.lib.startsWith("Cellules")).map(l => (l.qte !== 1 ? l.qte + " × " : "") + esc(l.lib)).join(" + ") : '<span class="puce or">à définir</span>'}${fc.manque.length ? ` <span class="puce rouge">${fc.manque.length} sans prix</span>` : ""}</td>
    <td class="d">${r !== null ? `<b>${F(r)}</b>` : "—"}</td><td class="d muted">${c ? F(c) : "—"}</td><td class="d"><b>${p.prix_vente ? F(p.prix_vente) : "—"}</b></td>
    <td class="d">${m !== null ? `<b class="${m < 0 ? "neg" : "pos"}">${F(m)}</b><br><span class="muted">${nf(m / p.prix_vente * 100)} % du prix</span>` : "—"}</td><td class="d">${stockDe(p.code)}</td></tr>`; }).join("")}
  </tbody></table></div><p class="muted" style="margin:12px 0 0">Prix conseillé = prix de revient × (1 + marge cible du produit), arrondi à 50 F.</p></div>`;
  $("bN").onclick = () => formProduit(null, null, atelierCodes);
  let d12 = cleMois(aujourdhui()); for (let i = 0; i < 11; i++) d12 = moisPrecedent(d12); const mois = []; for (let mm = d12, i = 0; i < 12; i++, mm = moisSuivant(mm)) mois.push(mm);
  const vs = comptees(await ventesDepuis(d12 + "-01")), par = mois.map(mm => { const L = vs.filter(v => cleMois(v.date) === mm), ca = L.reduce((s, v) => s + v.total, 0), co = L.reduce((s, v) => s + coutVente(v), 0); return { ca, marge: ca - co, pct: ca ? Math.round((ca - co) / ca * 100) : 0 }; });
  if ($("gMarges")) $("gMarges").innerHTML = gBarres(mois.map((mm, i) => ({ l: moisCourt(mm), v: par[i].ca, v2: Math.max(0, par[i].marge) })), { h: 190 }) +
    `<div class="legende" style="margin-top:6px"><span><i style="background:var(--vert3)"></i>Chiffre d'affaires</span><span><i style="background:var(--energie)"></i>Marge brute</span></div>
    <div class="scroll" style="margin-top:10px"><table><thead><tr><th></th>${mois.map(mm => `<th class="d">${moisCourt(mm)}</th>`).join("")}</tr></thead><tbody><tr><td><b>Taux de marge</b></td>${par.map(x => `<td class="d ${x.ca && x.pct < 0 ? "neg" : ""}">${x.ca ? x.pct + " %" : "—"}</td>`).join("")}</tr>
    <tr><td><b>Marge</b></td>${par.map(x => `<td class="d ${x.marge < 0 ? "neg" : ""}" style="font-size:12px">${x.ca ? nf(Math.round(x.marge / 1000)) + " k" : "—"}</td>`).join("")}</tr>
    <tr><td></td>${mois.map((mm, i) => `<td class="d">${par[i].ca ? `<button class="${par[i].marge < 0 ? "danger" : "ghost"} petit" data-mm="${mm}">Détail</button>` : ""}</td>`).join("")}</tr></tbody></table></div>
    <p class="muted" style="margin:8px 0 0;font-size:12px">Cliquez sur « Détail » sous un mois pour voir chaque produit et chaque vente, et la cause d'une marge négative.</p>`;
  $("gMarges")?.querySelectorAll("[data-mm]").forEach(b => b.onclick = () => detailMarges(b.dataset.mm));
}
async function vProduit(code) {
  const p = P[code]; if (!p) { V.innerHTML = entete("Produit introuvable") + `<a class="btn ghost" href="#/produits">${I("retour")} Produits</a>`; return; }
  const ph = await photos(), fc = ficheCout(code), r = fc.lignes.length ? Math.round(fc.total) : null, pv = +p.prix_vente || 0, m = r !== null ? pv - r : null, mc = +margeCible(code);
  const n = NOM[code] || { lignes: [], mo: 0, autres: 0, marge: mc }, atelierCodes = tri(P).filter(x => x.format).map(x => x.code);
  let d12 = cleMois(aujourdhui()); for (let i = 0; i < 11; i++) d12 = moisPrecedent(d12);
  const vs = comptees(await ventesDepuis(d12 + "-01")), mois = []; for (let mm = d12, i = 0; i < 12; i++, mm = moisSuivant(mm)) mois.push(mm);
  const qm = mm => vs.filter(v => cleMois(v.date) === mm).reduce((s, v) => s + v.lignes.filter(l => l.code === code).reduce((a, l) => a + l.qte, 0), 0);
  const ca12 = vs.reduce((s, v) => s + v.lignes.filter(l => l.code === code).reduce((a, l) => a + l.qte * l.pu, 0), 0), q12 = mois.reduce((s, mm) => s + qm(mm), 0);
  const kit = n.sans_kit ? null : achatU(code), kitBrut = achatU(code), couleurs = ["#1E7A46", "#2563EB", "#7C3AED", "#0EA5E9", "#A16207", "#DB2777", "#64748B", "#E2C46A"];
  const base = Math.max(pv, r || 0) || 1;
  V.innerHTML = entete(esc(p.nom), `${esc(p.code)} · ${esc(p.categorie || "")} · garantie ${nf(p.garantie_mois)} mois${p.lien_atelier ? " · monté à l'atelier (" + esc(p.lien_atelier) + ")" : ""}`,
    `<a class="btn ghost" href="#/produits">${I("retour")} Produits</a><button class="ghost" id="bFiche">Fiche commerciale</button><button class="vif" id="bProd">${I("plus")} Produire / assembler</button>`) +
  `<div class="grille g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="photo-prod" style="width:56px;height:56px;background-image:${ph[code] ? `url('${esc(ph[code])}')` : "none"}"></div><div><span>Prix de vente</span><b>${pv ? F(pv) : "—"}</b><span>Conseillé : ${conseille(code) ? F(conseille(code)) : "—"} (marge ${nf(mc * 100)} %)</span></div></div>
    <div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Prix de revient</span><b>${r !== null ? F(r) : "—"}</b><span>${fc.complet ? "Tous les coûts sont connus" : fc.lignes.length ? `<b class="neg" style="font-size:12px;display:inline">${fc.manque.length} composant(s) sans prix</b>` : "Nomenclature à définir"}</span></div></div>
    <div class="card kpi"><div class="ic">${I("ok")}</div><div><span>Marge par pièce</span><b class="${m < 0 ? "neg" : "pos"}">${m !== null ? F(m) : "—"}</b><span>${m !== null && pv ? nf(m / pv * 100) + " % du prix · ×" + nf(pv / (r || 1), 2) + " le coût" : ""}</span></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ventes")}</div><div><span>Vendus sur 12 mois</span><b>${q12}</b><span>${F(ca12)} de CA · stock ${stockDe(code)}</span></div></div></div>
  <div class="grille" style="grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px;margin-bottom:16px" id="g1">
    <div class="card"><div class="h">Fiche de coût <small>d'où vient chaque franc</small></div>
      ${r !== null ? `<div style="display:flex;height:34px;border-radius:10px;overflow:hidden;margin-bottom:6px">${fc.lignes.map((l, i) => `<div title="${esc(l.lib)} : ${F(l.total)}" style="width:${l.total / base * 100}%;background:${couleurs[i % couleurs.length]}"></div>`).join("")}${m > 0 ? `<div title="Marge : ${F(m)}" style="width:${m / base * 100}%;background:repeating-linear-gradient(45deg,#3FE08F,#3FE08F 6px,#7EF0B6 6px,#7EF0B6 12px)"></div>` : ""}</div>
        <div class="legende" style="margin-bottom:14px">${fc.lignes.map((l, i) => `<span><i style="background:${couleurs[i % couleurs.length]}"></i>${esc(l.lib)} ${nf(l.total / base * 100)} %</span>`).join("")}${m > 0 ? `<span><i style="background:#3FE08F"></i>Marge ${nf(m / base * 100)} %</span>` : ""}</div>` : ""}
      <div class="scroll"><table><thead><tr><th>Élément</th><th class="d">Qté</th><th class="d">Coût unitaire</th><th class="d">Total</th><th>Origine du prix</th></tr></thead><tbody>
      ${fc.lignes.map(l => `<tr><td><b>${esc(l.lib)}</b>${l.code && l.type === "composant" ? `<br><span class="muted" style="font-family:ui-monospace,monospace">${esc(l.code)}</span>` : ""}${l.type === "produit" ? `<br><span class="muted" style="font-size:12px">vient de ${l.src?.n || 0} ligne(s) d'achat de ce produit fini</span><br><button type="button" class="danger petit" id="bSansKit" style="margin-top:6px">Ce produit n'est pas acheté : retirer cette ligne</button>` : ""}</td><td class="d">${nf(l.qte, l.qte % 1 ? 2 : 0)}</td><td class="d">${l.src || l.type === "mo" || l.type === "autre" ? F(l.pu) : '<span class="puce rouge">aucun prix</span>'}</td><td class="d"><b>${F(l.total)}</b></td>
        <td class="muted" style="white-space:normal;font-size:12px">${l.src ? (l.src.mode === "pondere" ? `achats de ${moisDe(l.src.date.slice(0, 7))} : moyenne pondérée (${nf(l.src.qte)} u.)${forfaitMode() ? "" : ", transport inclus"}` : l.src.mode === "simple" ? `achats de ${moisDe(l.src.date.slice(0, 7))} : moyenne simple, quantités à compléter` : l.src.mode === "manuel" ? `prix saisi, valable depuis le ${dateFr(l.src.date)}` : "prix de référence saisi") + (l.src.transport ? ` + transport forfait ${F(l.src.transport)}` : "") + (l.src.dernier ? ` · dernier achat ${F(coutRendu(l.src.dernier))} le ${dateFr(l.src.dernier.date)}` : "") : l.type === "mo" ? "saisi dans la nomenclature" : l.type === "autre" ? "saisi" : "ajoutez un achat ou un prix de référence"}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Ajoutez la nomenclature ci-dessous.</td></tr>`}
      ${r !== null ? `<tr class="totaux"><td colspan="3">Prix de revient</td><td class="d">${F(r)}</td><td></td></tr>${pv ? `<tr><td colspan="3">Prix de vente</td><td class="d"><b>${F(pv)}</b></td><td></td></tr><tr><td colspan="3"><b>Marge par pièce</b></td><td class="d"><b class="${m < 0 ? "neg" : "pos"}">${F(m)}</b></td><td></td></tr>` : ""}` : ""}</tbody></table></div></div>
    <div class="pile"><div class="card"><div class="h">Simulateur de prix</div><label>Si je vends à (F)<input id="sim" inputmode="numeric" value="${pv || conseille(code) || ""}"></label><div class="analyse" id="simR"></div></div>
      <div class="card"><div class="h">Ventes sur 12 mois <small>pièces</small></div>${gBarres(mois.map(mm => ({ l: moisCourt(mm), v: qm(mm) })), { obj: OBJ.produits?.[code] || 0, h: 170 })}</div>
      <div class="card"><div class="h">Coût et marge dans le temps <small>prix de revient à la fin de chaque mois</small></div>${(() => {
        const fin = mm => { const d = new Date(+mm.slice(0, 4), +mm.slice(5, 7), 0); return mm + "-" + String(d.getDate()).padStart(2, "0"); };
        const rv = mois.map(mm => revient(code, fin(mm)) ?? 0), pvm = mois.map(mm => { const L = vs.filter(v => cleMois(v.date) === mm).flatMap(v => v.lignes.filter(l => l.code === code)), q = L.reduce((s, l) => s + l.qte, 0); return q ? Math.round(L.reduce((s, l) => s + l.qte * l.pu, 0) / q) : pv; });
        const mg = mois.map((_, i) => pvm[i] - rv[i]);
        return gCourbes([{ nom: "Prix de vente moyen", coul: "#1E7A46", v: pvm }, { nom: "Prix de revient", coul: "#B4441C", v: rv }, { nom: "Marge par pièce", coul: "#C99A1E", v: mg }], mois.map(moisCourt), { h: 190 }) +
          `<p class="muted" style="margin:8px 0 0;font-size:12px">Quand un prix d'achat change, seules les ventes faites après sa date utilisent le nouveau prix : la marge des mois passés ne bouge pas.</p>`; })()}</div></div></div>
  <form class="card" id="fN"><div class="h">Nomenclature <small>ce qui compose une pièce</small></div>
    ${kit ? `<div class="alerte info" style="margin:0 0 12px">${I("achats")}<div>Ce produit est aussi <b>acheté tel quel ou en kit</b> (${kit.n} achat${kit.n > 1 ? "s" : ""}, ${F(kit.f)} l'unité). Ce prix est compté en plus des composants ci-dessous.</div></div>` : ""}
    ${kitBrut ? `<label class="case" style="margin-bottom:10px"><input type="checkbox" name="sans_kit" ${n.sans_kit ? "checked" : ""}> Assemblé ici avec les composants : ne pas compter les ${kitBrut.n} achat(s) du produit fini (${F(kitBrut.f)})</label>` : ""}
    <div id="nl" style="display:grid;gap:8px"></div><p><button type="button" class="ghost petit" id="bAL">${I("plus")} Ajouter un composant</button> <a href="#/achats/composants" class="btn ghost petit">Gérer les composants</a></p>
    <div class="champs"><label>Libellé du kit acheté<input name="kit_lib" value="${esc(n.kit_lib || "")}" placeholder="Coque + carte (kit)"></label><label>Main d'œuvre / pièce (F)<input name="mo" inputmode="numeric" value="${esc(n.mo || "")}"></label>
      <label>Autres frais / pièce (F)<input name="autres" inputmode="numeric" value="${esc(n.autres || "")}"></label><label>Libellé autres frais<input name="autres_lib" value="${esc(n.autres_lib || "")}" placeholder="QR, garantie, emballage…"></label>
      <label>Marge cible (%)<input name="marge" inputmode="decimal" value="${esc(nf(mc * 100))}"></label>
      ${!kit ? `<label>Prix d'achat du kit (€), si pas d'achat saisi<input name="achat_eur" inputmode="decimal" value="${esc(C[code]?.achat_eur || "")}"></label>` : ""}</div>
    <div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="vif">${I("ok")} Enregistrer la nomenclature</button></div></form>`;
  if (matchMedia("(max-width:1100px)").matches) $("g1").style.gridTemplateColumns = "1fr";
  const opt = sel => `<select name="comp"><option value="">— choisir —</option>${CATS_COMP.map(c => { const l = Object.values(COMP).filter(x => (x.categorie || "Autre") === c).sort((a, b) => a.nom.localeCompare(b.nom)); return l.length ? `<optgroup label="${esc(c)}">${l.map(x => `<option value="${esc(x.code)}" ${sel === x.code ? "selected" : ""}>${esc(x.nom)}</option>`).join("")}</optgroup>` : ""; }).join("")}</select>`;
  const ln = (l = {}) => `<div class="champs nL" style="grid-template-columns:minmax(0,3fr) 1fr auto;align-items:end"><label>Composant${opt(l.comp)}</label><label>Quantité / pièce<input name="q" inputmode="decimal" value="${esc(l.qte ?? 1)}"></label><button type="button" class="ghost petit" data-rm>✕</button></div>`;
  $("nl").innerHTML = (n.lignes || []).map(ln).join("") || ln();
  $("bAL").onclick = () => $("nl").insertAdjacentHTML("beforeend", ln());
  $("nl").addEventListener("click", ev => { if (ev.target.closest("[data-rm]")) ev.target.closest(".nL").remove(); });
  const sim = () => { const s = num($("sim").value) || 0; $("simR").innerHTML = r !== null ? `<div><b class="${s - r < 0 ? "neg" : "pos"}">${F(s - r)}</b><span>Marge par pièce</span></div><div><b>${s ? nf((s - r) / s * 100) : 0} %</b><span>du prix de vente</span></div><div><b>${OBJ.produits?.[code] ? F((s - r) * OBJ.produits[code]) : "—"}</b><span>Marge/mois à l'objectif (${OBJ.produits?.[code] || 0} pièces)</span></div>` : '<p class="muted">Définissez d\'abord la nomenclature.</p>'; };
  $("sim").oninput = sim; sim();
  if ($("bSansKit")) $("bSansKit").onclick = async () => {
    if (!confirm(`Ne plus compter d'achat de « ${p.nom} » fini ou en kit ?\nLe prix de revient sera calculé seulement avec les composants de la nomenclature.\n(Les lignes d'achat restent visibles dans Achats › Commandes, où vous pouvez les supprimer.)`)) return;
    await setDoc(doc(db, "nomenclatures", code), { sans_kit: true, maj_par: MOI.nom, maj_le: new Date().toISOString() }, { merge: true }); NOM[code] = { ...(NOM[code] || { lignes: [] }), sans_kit: true };
    toast("Ligne retirée : prix de revient recalculé avec les composants."); afficher(); };
  $("bFiche").onclick = () => formProduit(p, ph[code], atelierCodes);
  $("bProd").onclick = () => production(code);
  $("fN").addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = Object.fromEntries(new FormData(ev.target));
    const lignes = [...$("nl").querySelectorAll(".nL")].map(x => ({ comp: x.querySelector("[name=comp]").value, qte: num(x.querySelector("[name=q]").value) || 0 })).filter(l => l.comp && l.qte);
    const o = { lignes, sans_kit: !!fd.sans_kit, kit_lib: fd.kit_lib.trim(), mo: num(fd.mo) || 0, autres: num(fd.autres) || 0, autres_lib: fd.autres_lib.trim(), marge: (num(fd.marge) ?? 35) / 100, maj_par: MOI.nom, maj_le: new Date().toISOString() };
    await setDoc(doc(db, "nomenclatures", code), o); NOM[code] = o;
    if (fd.achat_eur !== undefined) { const cv = { ...(C[code] || {}), achat_eur: num(fd.achat_eur) || 0 }; await setDoc(doc(db, "couts", code), cv); C[code] = cv; }
    toast("Nomenclature enregistrée : prix de revient recalculé."); afficher();
  });
}
function production(code) {
  const n = NOM[code], p = P[code];
  const d = fenetre(`<h2>Produire : ${esc(p.nom)}</h2><p class="muted" style="margin:0 0 14px">Ajoute les pièces terminées au stock et retire leurs composants du stock composants. Les packs montés à l'atelier le font automatiquement.</p>
    <form id="fPr"><div class="champs"><label>Quantité produite<input name="q" inputmode="numeric" required></label><label>Lieu de stock<select name="emp">${CFG.emplacements.map(e => `<option ${e === CFG.emplacement_defaut ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label></div>
    <div id="cons" class="muted" style="margin-top:12px"></div><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Valider la production</button></div></form>`);
  const f = d.querySelector("#fPr"), maj = () => { const q = num(f.q.value) || 0; $("cons").innerHTML = (n?.lignes || []).length ? "Consommation : " + n.lignes.map(l => { const s = stockComp(l.comp).stock, besoin = l.qte * q; return `${esc(COMP[l.comp]?.nom || l.comp)} <b class="${besoin > s ? "neg" : ""}">${nf(besoin)}</b> (stock ${nf(s)})`; }).join(" · ") : "Aucune nomenclature : seul le stock du produit augmente."; };
  f.addEventListener("input", maj); maj();
  f.addEventListener("submit", async ev => { ev.preventDefault(); const q = num(f.q.value) || 0, emp = f.emp.value; if (q <= 0) return toast("Quantité invalide.", 1);
    const id = nouvelId("PRD-"), now = new Date().toISOString();
    await runTransaction(db, async tx => { const s = await tx.get(doc(db, "stocks", code)), st = etatStock(s); st.q[emp] = (st.q[emp] || 0) + q; ecrireStock(tx, code, st);
      tx.set(doc(db, "mouvements", id), { date: aujourdhui(), le: now, code, emplacement: emp, qte: q, type: "production", ref: id, par: MOI.nom });
      (n?.lignes || []).forEach((l, i) => { const m = { date: aujourdhui(), le: now, code: l.comp, qte: -l.qte * q, type: "production", produit: code, ref: id, par: MOI.nom }; tx.set(doc(db, "mouvements_comp", id + "-" + i), m); CONSO.push({ id: id + "-" + i, ...m }); }); });
    fermer(); toast(q + " × " + p.nom + " ajouté(s) au stock."); afficher(); });
}
function formProduit(p, photo, atelierCodes) {
  const e = !!p; p = p || { code: "", nom: "", categorie: "Powerbank", prix_vente: "", garantie_mois: 12, seuil: 5, en_vente: true, poids_g: "" };
  const cats = [...new Set([...Object.values(P).map(x => x.categorie).filter(Boolean), "Powerbank", "Powerbank Wi-Fi", "Powerbank ordinateur", "Batterie LiFePO4", "Station solaire", "Accessoire"])];
  const d = fenetre(`<h2>${e ? esc(p.nom) : "Nouveau produit"}</h2>
  <form id="fP"><div style="display:flex;gap:14px;align-items:center;margin:14px 0 16px"><div class="photo-prod" id="ap" style="width:90px;height:90px;background-image:${photo ? `url('${esc(photo)}')` : "none"}"></div>
    <label style="flex:1">Photo (fond transparent idéal)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label></div>
  <div class="champs">
    <label>Nom commercial<input name="nom" value="${esc(p.nom)}" required></label>
    <label>Code<input name="code" value="${esc(p.code)}" ${e ? "readonly" : 'placeholder="ex. CORE"'} required pattern="[A-Za-z0-9]{2,6}" title="2 à 6 lettres ou chiffres"></label>
    <label>Catégorie<input name="categorie" list="cats" value="${esc(p.categorie || "")}"><datalist id="cats">${cats.map(x => `<option value="${esc(x)}">`).join("")}</datalist></label>
    <label>Prix de vente boutique (F)<input name="prix_vente" inputmode="numeric" value="${esc(p.prix_vente)}" required></label>
    <label>Garantie (mois)<input name="garantie_mois" inputmode="numeric" value="${esc(p.garantie_mois ?? 12)}"></label>
    <label>Poids d'une pièce (g)<input name="poids_g" inputmode="numeric" value="${esc(p.poids_g || "")}"><span class="aide">Pour répartir le transport s'il est acheté fini</span></label>
    <label>Alerte stock bas à<input name="seuil" inputmode="numeric" value="${esc(p.seuil ?? "")}"></label>
    <label>Monté à l'atelier sous le code<select name="lien_atelier"><option value="">— non</option>${atelierCodes.filter(x => x !== p.code).map(x => `<option ${p.lien_atelier === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select><span class="aide">Le scan du QR en caisse vend ce produit</span></label>
    <label class="case"><input type="checkbox" name="en_vente" ${p.en_vente !== false ? "checked" : ""}> En vente à la caisse</label>
  </div>
  <div class="h" style="font-size:15px;margin:18px 0 10px">Cellules</div>
  <div class="champs"><label>Cellules par pièce<input name="cellules" inputmode="numeric" value="${esc(p.cellules || "")}" placeholder="${cellsDe(p.code).n || "ex. 3 ou 4"}"><span class="aide">Sert au besoin en cellules du stock</span></label>
    ${A() && cellComps().length ? `<label>Type de cellule<select name="cellule_comp"><option value="">— selon la nomenclature</option>${cellComps().map(x => `<option value="${esc(x.code)}" ${p.cellule_comp === x.code ? "selected" : ""}>${esc(x.nom)}</option>`).join("")}</select></label>` : ""}</div>
  <div class="h" style="font-size:15px;margin:18px 0 10px">Versions proposées <small>choisies à la caisse et suivies dans le stock</small></div>
  <div class="champs"><div class="large" style="display:flex;flex-wrap:wrap;gap:8px 18px">${PUISSANCES.map(x => `<label class="case"><input type="checkbox" name="pu" value="${esc(x)}" ${(p.puissances || []).includes(x) ? "checked" : ""}> ${esc(x)}</label>`).join("")}</div>
    <label class="large">Coloris<input name="coloris" value="${esc((p.coloris || []).join(", "))}" placeholder="Noir, Blanc, Vert"><span class="aide">Séparés par des virgules. Laissez vide s'il n'y a qu'un coloris.</span></label></div>
  <p class="muted">Le prix de revient se règle dans la fiche du produit (nomenclature) et dans Achats.</p>
  <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif" id="bP">Enregistrer</button></div></form>`);
  const f = d.querySelector("#fP");
  f.photo.onchange = () => { const x = f.photo.files[0]; if (x) $("ap").style.backgroundImage = `url('${URL.createObjectURL(x)}')`; };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = new FormData(f), code = String(fd.get("code")).trim().toUpperCase();
    if (!e && P[code]) return toast("Ce code existe déjà.", 1);
    const v = { nom: fd.get("nom").trim(), categorie: fd.get("categorie").trim(), prix_vente: num(fd.get("prix_vente")) || 0, garantie_mois: num(fd.get("garantie_mois")) ?? 12, seuil: num(fd.get("seuil")) || 0, poids_g: num(fd.get("poids_g")) || 0,
      lien_atelier: fd.get("lien_atelier") || "", en_vente: !!fd.get("en_vente"), ordre: p.ordre ?? 50,
      cellules: num(fd.get("cellules")) || 0, puissances: fd.getAll("pu"), coloris: String(fd.get("coloris") || "").split(",").map(x => x.trim()).filter(Boolean),
      ...(fd.has("cellule_comp") ? { cellule_comp: fd.get("cellule_comp") || "" } : {}) };
    $("bP").disabled = true;
    try {
      const x = f.photo.files[0]; if (x) { const u = await reduirePhoto(x); await setDoc(doc(db, "photos", code), { data: u, maj: new Date().toISOString() }); if (PH) PH[code] = u; }
      await setDoc(doc(db, "produits", code), v, { merge: true });
      P[code] = { ...(P[code] || {}), code, ...v }; fermer(); toast(v.nom + " enregistré."); e ? afficher() : go("#/produit/" + code);
    } catch (err) { toast("Échec : " + err.message, 1); $("bP").disabled = false; }
  });
}

// =====================================================================  DEPENSES ET APPORTS (associes)
let ongletD = "depenses", fD = { mois: "", cat: "", pers: "" };
async function vDepenses() {
  const col = ongletD, rows = (await toutes(col)).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const cats = col === "depenses" ? CFG.categories_depenses : CFG.categories_apports;
  const mois = [...new Set(rows.map(r => cleMois(r.date)))].sort().reverse(), pers = [...new Set(rows.map(r => r.personne).filter(Boolean))].sort();
  V.innerHTML = entete("Dépenses et apports", "Les mêmes catégories que votre « Synthèse financière ». Les montants en euros sont convertis automatiquement en francs CFA.",
    `<button class="ghost" id="bX">${I("dl")} Excel</button><button class="vif" id="bN">${I("plus")} ${col === "depenses" ? "Nouvelle dépense" : "Nouvel apport"}</button>`) +
  `<div class="onglets">${[["depenses", "Dépenses"], ["apports", "Apports des associés"]].map(([k, t]) => `<button data-o="${k}" class="${ongletD === k ? "on" : ""}">${t}</button>`).join("")}</div>
  <div class="grille" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px" id="gr">
    <div class="card"><div class="filtres">
      <label>Mois<select id="fm"><option value="">Tous</option>${mois.map(m => `<option value="${m}" ${fD.mois === m ? "selected" : ""}>${m.startsWith("2025") && m.endsWith("12") ? "Année 2025" : moisDe(m)}</option>`).join("")}</select></label>
      <label>Catégorie<select id="fc"><option value="">Toutes</option>${[...new Set([...cats, ...rows.map(r => r.categorie)])].map(c => `<option ${fD.cat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      <label>Personne<select id="fp"><option value="">Toutes</option>${pers.map(x => `<option ${fD.pers === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label></div>
      <div class="scroll"><table><thead><tr><th>Date</th><th>Catégorie</th><th>Libellé</th><th>Personne</th>${col === "depenses" ? "<th>Site</th>" : ""}<th class="d">€</th><th class="d">FCFA</th><th></th></tr></thead><tbody id="ld"></tbody></table></div></div>
    <div class="card"><div class="h">Par catégorie</div><div id="pc"></div><div class="h" style="margin-top:18px">Par personne</div><div id="pp"></div></div></div>`;
  if (matchMedia("(max-width:1100px)").matches) $("gr").style.gridTemplateColumns = "1fr";
  let sel = [];
  const dessiner = () => {
    fD = { mois: $("fm").value, cat: $("fc").value, pers: $("fp").value };
    sel = rows.filter(r => (!fD.mois || cleMois(r.date) === fD.mois) && (!fD.cat || r.categorie === fD.cat) && (!fD.pers || r.personne === fD.pers));
    const tot = sel.reduce((s, r) => s + r.montant, 0);
    $("ld").innerHTML = sel.map(r => `<tr><td>${r.date?.startsWith("2025-12-01") && r.source === "import" ? "2025" : dateFr(r.date)}</td><td><span class="puce gris">${esc(r.categorie)}</span></td><td style="white-space:normal">${esc(r.libelle)}</td><td>${esc(r.personne)}${col === "depenses" && r.finance_par ? `<br><span class="muted" style="font-size:12px">financé par ${esc(r.finance_par)}</span>` : ""}${col === "apports" && r.remis_a ? `<br><span class="muted" style="font-size:12px">remis à ${esc(r.remis_a)}</span>` : ""}${col === "apports" && r.doublon_de ? `<br><span class="puce gris">déjà compté en dépense</span>` : ""}</td>${col === "depenses" ? `<td>${esc(r.site || "")}</td>` : ""}<td class="d muted">${r.montant_eur ? nf(r.montant_eur, 2) : ""}</td><td class="d"><b>${F(r.montant)}</b></td><td><button class="ghost petit" data-e="${esc(r.id)}">Modifier</button></td></tr>`).join("")
      + `<tr class="totaux"><td colspan="${col === "depenses" ? 6 : 5}">${sel.length} ligne${sel.length > 1 ? "s" : ""}</td><td class="d">${F(tot)}</td><td></td></tr>`;
    const grp = k => { const o = {}; for (const r of sel) o[r[k] || "—"] = (o[r[k] || "—"] || 0) + r.montant; return Object.entries(o).sort((a, b) => b[1] - a[1]); };
    const hb = g => { const m = Math.max(1, ...g.map(x => x[1])); return g.map(([n, x]) => `<div class="hbar"><span style="font-size:13px">${esc(n)}</span><div class="barre"><i class="p" style="width:${x / m * 100}%"></i></div><b style="font-size:13px">${nf(x / tot * 100)} %</b></div>`).join("") || '<p class="muted">—</p>'; };
    $("pc").innerHTML = hb(grp("categorie")); $("pp").innerHTML = hb(grp("personne"));
    V.querySelectorAll("[data-e]").forEach(b => b.onclick = () => formFinance(col, rows.find(r => r.id === b.dataset.e)));
  };
  dessiner();
  for (const k of ["fm", "fc", "fp"]) $(k).addEventListener("input", dessiner);
  V.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { ongletD = b.dataset.o; fD = { mois: "", cat: "", pers: "" }; afficher(); });
  $("bN").onclick = () => formFinance(col);
  $("bX").onclick = () => classeur("GreenBridge_" + col, [[col === "depenses" ? "Dépenses" : "Apports", lignesFinance(sel, col)]]);
}
const lignesFinance = (rows, col) => [["Date", "Catégorie", "Libellé", "Personne", "Montant (€)", "Montant (FCFA)", ...(col === "depenses" ? ["Site d'achat", "Financé par"] : ["Remis à", "Déjà compté en dépense"]), "Pays"],
  ...rows.map(r => [r.date, r.categorie, r.libelle, r.personne, r.montant_eur || "", r.montant, ...(col === "depenses" ? [r.site || "", r.finance_par || ""] : [r.remis_a || "", r.doublon_de ? "oui" : ""]), r.pays || ""])];
function formFinance(col, r) {
  const e = !!r; r = r || { date: aujourdhui(), categorie: "", libelle: "", personne: MOI.nom, montant: "", devise: "FCFA", pays: "" };
  const cats = col === "depenses" ? CFG.categories_depenses : CFG.categories_apports;
  const devise = e ? (r.montant_eur ? "EUR" : "FCFA") : devisePref(), valeur = e ? (r.montant_eur || r.montant) : "";
  const d = fenetre(`<h2>${e ? "Modifier" : col === "depenses" ? "Nouvelle dépense" : "Nouvel apport d'associé"}</h2><form id="fF"><div class="champs" style="margin-top:14px">
    <label>Date<input name="date" type="date" value="${esc(r.date)}" required></label>
    <label>Catégorie<input name="categorie" list="lc" value="${esc(r.categorie)}" required><datalist id="lc">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
    <label class="large">Libellé<input name="libelle" value="${esc(r.libelle)}" placeholder="${col === "depenses" ? "Achat coques + accessoires" : "Achat power bank case"}"></label>
    <label>${col === "depenses" ? "Payé par" : "Associé qui apporte"}<input name="personne" list="la" value="${esc(r.personne)}" required><datalist id="la">${[...CFG.associes, "Caisse société"].map(a => `<option value="${esc(a)}">`).join("")}</datalist></label>
    ${col === "depenses" ? `<label>Financé par <small class="muted">(si l'argent vient d'un autre associé)</small><input name="finance_par" list="la" value="${esc(r.finance_par || "")}" placeholder="vide = payé avec son propre argent"></label>`
      : `<label>Argent remis à<select name="remis_a"><option value="">— à classer —</option>${[CAISSE, ...CFG.associes].map(a => `<option ${r.remis_a === a ? "selected" : ""}>${esc(a)}</option>`).join("")}</select><span class="aide">Si vous avez payé un achat vous-même, saisissez plutôt une dépense : elle compte automatiquement comme votre apport.</span></label>`}
    <label>Montant<input name="valeur" inputmode="decimal" value="${esc(valeur)}" required></label>
    <label>Devise<select name="devise"><option ${devise === "FCFA" ? "selected" : ""}>FCFA</option><option value="EUR" ${devise === "EUR" ? "selected" : ""}>€ euro</option></select></label>
    ${col === "depenses" ? `<label>Site d'achat<input name="site" value="${esc(r.site || "")}" placeholder="Aliexpress, Alibaba…"></label>` : ""}
    <label>Pays<input name="pays" value="${esc(r.pays || "")}"></label>
  </div><p class="conv-live" id="conv"></p><div class="pied">${e ? `<button type="button" class="danger" id="bDel">${I("poubelle")} Supprimer</button>` : ""}<button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  const f = d.querySelector("#fF"), conv = () => { const v = num(f.valeur.value) || 0; $("conv").innerHTML = v ? convTexte(v, f.devise.value) + ` <span class="muted">· taux fixe 1 € = ${nf(taux(), 3)} F</span>` : ""; };
  f.addEventListener("input", conv); conv();
  if (e) d.querySelector("#bDel").onclick = async () => { if (!confirm("Supprimer cette ligne ?")) return; await deleteDoc(doc(db, col, r.id)); fermer(); toast("Ligne supprimée."); afficher(); };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), v = num(fd.valeur); if (!v) return toast("Montant invalide.", 1);
    retenirDevise(fd.devise);
    const o = { date: fd.date, categorie: fd.categorie.trim(), libelle: fd.libelle.trim(), personne: fd.personne.trim(), montant: Math.round(fd.devise === "EUR" ? v * CFG.taux : v), montant_eur: fd.devise === "EUR" ? v : null, pays: fd.pays.trim(), saisi_par: MOI.nom, saisi_le: new Date().toISOString() };
    if (col === "depenses") { o.site = fd.site.trim(); const fp = (fd.finance_par || "").trim(); o.finance_par = fp && fp !== o.personne ? fp : null; }
    else o.remis_a = fd.remis_a || null;
    const base = e ? { ...r } : {}; delete base.id;
    await setDoc(doc(db, col, e ? r.id : nouvelId(col === "depenses" ? "D-" : "A-")), { ...base, ...o });
    fermer(); toast("Enregistré."); afficher();
  });
}

// =====================================================================  ASSOCIES
const DEF_ASSOC = `<div class="alerte info" style="margin:0 0 16px">${'<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v.01M12 11v6"/></svg>'}<div><b>Comment lire ces chiffres</b> (mêmes sources que votre « Synthèse financière ») :
  <b>Contribution nette</b> = ce que l'associé a réellement mis : les dépenses dont il a fourni l'argent (payées par lui, ou payées par un autre mais « financées par » lui) + l'argent qu'il a versé − l'argent qu'il a reçu d'un autre associé. Un même achat n'est jamais compté deux fois : un apport marqué « déjà compté en dépense » est ignoré.
  <b>Apports à classer</b> = apports dont on ne sait pas encore s'ils sont un achat (déjà en dépense ?) ou de l'argent remis : à traiter dans « À vérifier ».
  <b>Ventes encaissées</b> = l'argent des ventes qu'il a suivies et reçu. <b>À solder</b> = ventes livrées pas encore payées par le client. <b>Commandes en attente</b> = vendues mais pas encore fabriquées.</div></div>`;
function statsAssoc(n, app, dep, va, totApp, CT) {
  CT = CT || contributions(app, dep); const c = CT[n] || { dep: 0, verse: 0, recu: 0, aClasser: 0, net: 0 }, totNet = Object.entries(CT).filter(([k]) => CFG.associes.includes(k)).reduce((t, [, x]) => t + Math.max(0, x.net), 0);
  const a = app.filter(x => x.personne === n), d = dep.filter(x => financeur(x) === n || x.personne === n), v = va.filter(x => x.vendeur === n), s = (L, f) => L.reduce((t, x) => t + (+f(x) || 0), 0);
  return { a, d, v, c, apports: c.net, part: totNet ? Math.max(0, c.net) / totNet * 100 : 0, paye: c.dep, enc: s(v, x => x.paye), ca: s(v, x => x.total),
    attente: s(v.filter(x => x.statut === "commande"), x => x.reste), solder: s(v.filter(x => x.statut === "credit"), x => x.reste), nbV: v.length };
}
async function vAssocies() {
  const [app, dep, vs] = await Promise.all([toutes("apports"), toutes("depenses"), toutes("ventes")]);
  const va = comptees(vs), totApp = app.filter(apportCompte).reduce((s, a) => s + a.montant, 0), totDep = dep.reduce((s, d) => s + d.montant, 0), CT = contributions(app, dep);
  const noms = CFG.associes, S = noms.map(n => [n, statsAssoc(n, app, dep, va, totApp, CT)]), RP = peut("finances") ? rapprochements(app, dep) : [];
  const totNet = S.reduce((t, [, s]) => t + s.c.net, 0), aClasser = S.reduce((t, [, s]) => t + s.c.aClasser, 0);
  const parAn = {}; for (const a of app.filter(apportCompte)) { const k = !a.date ? "?" : a.date.startsWith("2025") ? "2025" : cleMois(a.date); parAn[k] = (parAn[k] || 0) + a.montant; }
  const ks = Object.keys(parAn).sort();
  V.innerHTML = entete("Espace associés", "Ce que chacun a réellement mis, vendu et encaissé. Cliquez sur un associé pour tout le détail.") + DEF_ASSOC + (RP.length ? `<div class="card" style="margin-bottom:16px"><div class="h">À vérifier : ${RP.length} apport${RP.length > 1 ? "s" : ""} à classer <small>pour que chaque paiement compte une seule fois</small></div>
    <p class="muted" style="margin:0 0 10px">Pour chaque apport, dites ce que c'est. « Même paiement » : l'achat est déjà dans les dépenses, l'apport ne sera plus compté une 2e fois. « Créer la dépense » : vous avez payé un achat avec, il devient une dépense (compté une fois, comme votre apport). « Remis à » : argent donné à la caisse ou à un autre associé.</p>
    <div class="scroll" style="max-height:460px;overflow-y:auto"><table><thead><tr><th>Apport</th><th>Associé</th><th class="d">Montant</th><th>Dépense qui lui ressemble</th><th>Action</th></tr></thead><tbody>
    ${RP.map(({ a, d }) => `<tr><td>${dateFr(a.date)}<br><span style="white-space:normal">${esc(a.libelle || a.categorie)}</span></td><td>${esc(a.personne)}</td><td class="d"><b>${F(a.montant)}</b></td>
      <td style="white-space:normal">${d ? `${dateFr(d.date)} · ${esc(d.libelle)} · <b>${F(d.montant)}</b>` : '<span class="muted">aucune</span>'}</td>
      <td style="white-space:nowrap">${d ? `<button class="vif petit" data-rp="dbl" data-a="${esc(a.id)}" data-d="${esc(d.id)}">Même paiement</button> <button class="ghost petit" data-rp="non" data-a="${esc(a.id)}">Ce n'est pas le même</button>`
        : `<button class="vif petit" data-rp="dep" data-a="${esc(a.id)}">Créer la dépense</button> <select class="petit" data-rp="remis" data-a="${esc(a.id)}"><option value="">Remis à…</option>${[CAISSE, ...noms.filter(n => n !== a.personne)].map(n => `<option>${esc(n)}</option>`).join("")}</select>`}</td></tr>`).join("")}</tbody></table></div></div>` : "") +
  `<div class="grille g4" style="margin-bottom:16px">${S.map(([n, s]) => `<div class="card assoc clic" data-href="#/associe/${encodeURIComponent(n)}" style="cursor:pointer"><div class="haut"><div class="avatar">${esc(n.slice(0, 1))}</div><div><b style="font-size:17px">${esc(n)}</b><div class="muted">${nf(s.part, 1)} % des contributions</div></div></div>
    <div class="barre"><i class="p" style="width:${s.part}%"></i></div>
    <dl><dt><b>Contribution nette</b></dt><dd><b>${F(s.c.net)}</b></dd><dt>Dépenses financées</dt><dd>${F(s.c.dep)}</dd><dt>+ Argent versé</dt><dd>${F(s.c.verse)}</dd><dt>− Argent reçu d'autres</dt><dd>${F(s.c.recu)}</dd>${s.c.aClasser ? `<dt>dont apports à classer</dt><dd class="neg">${F(s.c.aClasser)}</dd>` : ""}<dt>Ventes suivies</dt><dd>${s.nbV} · ${F(s.ca)}</dd><dt>Ventes encaissées</dt><dd>${F(s.enc)}</dd><dt>Commandes en attente</dt><dd>${F(s.attente)}</dd><dt>À solder (clients)</dt><dd class="${s.solder ? "neg" : ""}">${F(s.solder)}</dd></dl>
    <span class="btn ghost petit" style="justify-content:center">Voir le détail</span></div>`).join("")}</div>
  <div class="grille g2" style="margin-bottom:16px"><div class="card"><div class="h">Répartition des contributions</div>${gDonut(S.map(([n, s]) => [n, s.c.net]).filter(x => x[1] > 0))}
      <div class="analyse"><div><b>${F(totNet)}</b><span>Total des contributions nettes</span></div><div><b>${F(totDep)}</b><span>Total des dépenses</span></div><div><b class="${aClasser ? "neg" : "pos"}">${F(aClasser)}</b><span>Apports encore à classer</span></div></div></div>
    <div class="card"><div class="h">Apports par période</div>${gBarres(ks.map(k => ({ l: k === "2025" ? "2025" : k === "?" ? "?" : moisCourt(k), v: parAn[k] })))}</div></div>
  <div class="card"><div class="h">Tableau comparatif</div><div class="scroll"><table><thead><tr><th>Associé</th><th class="d">Contribution nette</th><th class="d">Part</th><th class="d">Dépenses financées</th><th class="d">Ventes suivies</th><th class="d">Encaissé</th><th class="d">À solder</th><th class="d">Commandes</th></tr></thead><tbody>
    ${S.map(([n, s]) => `<tr class="clic" data-href="#/associe/${encodeURIComponent(n)}"><td><b>${esc(n)}</b></td><td class="d">${F(s.apports)}</td><td class="d">${nf(s.part, 1)} %</td><td class="d">${F(s.paye)}</td><td class="d">${F(s.ca)}</td><td class="d">${F(s.enc)}</td><td class="d ${s.solder ? "neg" : ""}">${F(s.solder)}</td><td class="d">${F(s.attente)}</td></tr>`).join("")}
    <tr class="totaux"><td>Total</td><td class="d">${F(S.reduce((t, [, s]) => t + s.apports, 0))}</td><td class="d">${nf(S.reduce((t, [, s]) => t + s.part, 0), 1)} %</td><td class="d">${F(S.reduce((t, [, s]) => t + s.paye, 0))}</td><td class="d">${F(S.reduce((t, [, s]) => t + s.ca, 0))}</td><td class="d">${F(S.reduce((t, [, s]) => t + s.enc, 0))}</td><td class="d">${F(S.reduce((t, [, s]) => t + s.solder, 0))}</td><td class="d">${F(S.reduce((t, [, s]) => t + s.attente, 0))}</td></tr></tbody></table></div></div>`;
  // actions du rapprochement
  const maj = async (id, o, msg) => { try { await setDoc(doc(db, "apports", id), o, { merge: true }); toast(msg); afficher(); } catch (err) { toast("Échec : " + err.message, 1); } };
  V.querySelectorAll("[data-rp]").forEach(el => {
    const a = app.find(x => x.id === el.dataset.a); if (!a) return;
    if (el.dataset.rp === "dbl") el.onclick = () => maj(a.id, { doublon_de: el.dataset.d }, "Compté une seule fois (dans les dépenses).");
    if (el.dataset.rp === "non") el.onclick = () => maj(a.id, { rappro_ok: true }, "Noté : ce sont deux paiements différents.");
    if (el.dataset.rp === "remis") el.onchange = () => el.value && maj(a.id, { remis_a: el.value }, "Noté : argent remis à " + el.value + ".");
    if (el.dataset.rp === "dep") el.onclick = async () => { try {
      const id = nouvelId("D-"), b = writeBatch(db), now = new Date().toISOString();
      b.set(doc(db, "depenses", id), { date: a.date || aujourdhui(), categorie: a.categorie || "Achat marchandises / composants", libelle: a.libelle || "", personne: a.personne, montant: a.montant, montant_eur: a.montant_eur || null, site: "", pays: a.pays || "", source: "rapprochement", apport: a.id, saisi_par: MOI.nom, saisi_le: now });
      b.set(doc(db, "apports", a.id), { doublon_de: id }, { merge: true }); await b.commit(); toast("Dépense créée : l'achat compte une fois, comme apport de " + a.personne + "."); afficher();
    } catch (err) { toast("Échec : " + err.message, 1); } };
  });
}
async function vAssocie(nom) {
  const [app, dep, vs] = await Promise.all([toutes("apports"), toutes("depenses"), toutes("ventes")]);
  const va = comptees(vs), totApp = app.filter(apportCompte).reduce((s, a) => s + a.montant, 0), s = statsAssoc(nom, app, dep, va, totApp);
  const grp = (L, k) => { const o = {}; for (const x of L) o[x[k] || "—"] = (o[x[k] || "—"] || 0) + x.montant; return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const d0 = x => x.date?.startsWith("2025-12-01") && x.source === "import" ? "2025" : dateFr(x.date);
  const moisA = {}; for (const a of s.a) { const k = !a.date ? "?" : a.date.startsWith("2025") ? "2025" : cleMois(a.date); moisA[k] = (moisA[k] || 0) + a.montant; }
  const tab = (L, cols, row, tot) => L.length ? `<div class="scroll" style="max-height:420px;overflow-y:auto"><table><thead><tr>${cols.map((c, i) => `<th class="${i >= cols.length - 2 ? "d" : ""}">${c}</th>`).join("")}</tr></thead><tbody>${L.map(row).join("")}${tot || ""}</tbody></table></div>` : '<p class="muted">Aucune ligne.</p>';
  V.innerHTML = entete(esc(nom), `${nf(s.part, 1)} % des contributions`, `<a class="btn ghost" href="#/associes">${I("retour")} Associés</a><button class="ghost" id="bX">${I("dl")} Excel</button>`) + DEF_ASSOC +
  `<div class="grille g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic bleu">${I("associes")}</div><div><span>Contribution nette</span><b>${F(s.c.net)}</b><span>versé ${F(s.c.verse)} · reçu ${F(s.c.recu)}${s.c.aClasser ? ` · <span class="neg">${F(s.c.aClasser)} à classer</span>` : ""}</span></div></div>
    <div class="card kpi"><div class="ic rouge">${I("depenses")}</div><div><span>Dépenses financées</span><b>${F(s.c.dep)}</b><span>${s.c.nbDep} dépense${s.c.nbDep > 1 ? "s" : ""}</span></div></div>
    <div class="card kpi"><div class="ic">${I("ventes")}</div><div><span>Ventes suivies</span><b>${F(s.ca)}</b><span>${s.nbV} vente${s.nbV > 1 ? "s" : ""} · encaissé ${F(s.enc)}</span></div></div>
    <div class="card kpi"><div class="ic or">${I("credits")}</div><div><span>À solder + commandes</span><b class="${s.solder + s.attente ? "neg" : ""}">${F(s.solder + s.attente)}</b><span>à solder ${F(s.solder)} · commandes ${F(s.attente)}</span></div></div></div>
  <div class="grille g3" style="margin-bottom:16px"><div class="card"><div class="h">Apports par catégorie</div>${s.a.length ? gDonut(grp(s.a, "categorie")) : '<p class="muted">Aucun apport.</p>'}</div>
    <div class="card"><div class="h">Dépenses financées par catégorie</div>${s.d.length ? gDonut(grp(s.d.filter(x => financeur(x) === nom), "categorie")) : '<p class="muted">Aucune dépense.</p>'}</div>
    <div class="card"><div class="h">Apports dans le temps</div>${gBarres(Object.keys(moisA).sort().map(k => ({ l: k === "2025" || k === "?" ? k : moisCourt(k), v: moisA[k] })), { h: 190 })}</div></div>
  <div class="grille g2" style="margin-bottom:16px">
    <div class="card"><div class="h">Apports <small>${F(s.apports)}</small></div>${tab([...s.a].sort((x, y) => (y.date || "").localeCompare(x.date || "")), ["Date", "Catégorie", "Libellé", "€", "F CFA"], x => `<tr${x.doublon_de ? ' style="opacity:.5"' : ""}><td>${d0(x)}</td><td><span class="puce gris">${esc(x.categorie)}</span></td><td style="white-space:normal">${esc(x.libelle)}${x.doublon_de ? ' <span class="puce gris">déjà compté en dépense</span>' : ""}${x.remis_a ? ` <span class="muted">· remis à ${esc(x.remis_a)}</span>` : ""}</td><td class="d muted">${x.montant_eur ? nf(x.montant_eur, 2) : ""}</td><td class="d"><b>${F(x.montant)}</b></td></tr>`)}</div>
    <div class="card"><div class="h">Dépenses payées ou financées <small>${F(s.paye)} financés</small></div>${tab([...s.d].sort((x, y) => (y.date || "").localeCompare(x.date || "")), ["Date", "Catégorie", "Libellé", "Site", "F CFA"], x => `<tr><td>${d0(x)}</td><td><span class="puce gris">${esc(x.categorie)}</span></td><td style="white-space:normal">${esc(x.libelle)}${x.personne !== nom ? ` <span class="muted">· payé par ${esc(x.personne)}</span>` : ""}${financeur(x) !== nom ? ` <span class="puce gris">financé par ${esc(financeur(x))}</span>` : ""}</td><td class="muted">${esc(x.site || "")}</td><td class="d"><b>${F(x.montant)}</b></td></tr>`)}</div></div>
  <div class="card"><div class="h">Ventes suivies par ${esc(nom)} <small>${s.nbV} vente(s)</small></div>${tab([...s.v].sort((x, y) => y.date.localeCompare(x.date)), ["N°", "Date", "Produits", "Statut", "Total", "Reste"], x => `<tr class="clic" data-href="#/vente/${esc(x.id)}"><td><b>${esc(x.num || x.id)}</b></td><td>${dateFr(x.date)}</td><td style="white-space:normal">${esc(x.lignes.map(l => l.nom).join(", "))}${x.commentaire ? `<br><span class="muted">${esc(x.commentaire)}</span>` : ""}</td><td>${puceStatut(x.statut)}</td><td class="d">${F(x.total)}</td><td class="d ${x.reste ? "neg" : ""}">${x.reste ? F(x.reste) : "—"}</td></tr>`)}</div>`;
  $("bX").onclick = () => classeur("GreenBridge_associe_" + nom, [["Apports", lignesFinance(s.a, "apports")], ["Dépenses payées ou financées", lignesFinance(s.d, "depenses")], ...feuillesVentes(s.v)]);
}

// =====================================================================  COMPTE RENDU PDF (mise en page A4, « Enregistrer en PDF »)
async function compteRenduPDF(ms) {
  const w = window.open("", "_blank"); if (!w) return toast("Autorisez les fenêtres pop-up pour ce site.", 1);
  w.document.write('<p style="font:16px sans-serif;padding:40px">Préparation du compte rendu…</p>');
  const K = await chiffres(ms), S = sante(K), P1 = K.P1, P0 = K.P0, n = K.n, pm = P1.ca ? P1.marge / P1.ca * 100 : 0, obj = OBJ.ca_mensuel * n, mois = OBJ.reserve_mois ?? 3;
  const per = libPeriode(ms), titre = "Compte rendu de gestion", genere = new Date().toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  const ev = (a, b) => b ? `<span class="ev ${a >= b ? "up" : "down"}">${a >= b ? "▲" : "▼"} ${nf(Math.abs((a - b) / b * 100))} %</span>` : "";
  const evD = (a, b) => b ? `<span class="ev ${a <= b ? "up" : "down"}">${a >= b ? "▲" : "▼"} ${nf(Math.abs((a - b) / b * 100))} %</span>` : "";
  const mp = {}; for (const v of P1.v) for (const l of v.lignes) { const r = revient(l.code); mp[l.code] ||= { nom: l.nom, q: 0, ca: 0, m: 0, r }; mp[l.code].q += l.qte; mp[l.code].ca += l.qte * l.pu; mp[l.code].m += l.qte * (l.pu - (r ?? 0)); }
  const mpL = Object.entries(mp).sort((a, b) => b[1].ca - a[1].ca);
  const grp = (L, f, k) => { const o = {}; for (const x of L) o[f(x) || "—"] = (o[f(x) || "—"] || 0) + k(x); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const parVend = grp(P1.v, v => v.vendeur, v => v.total), parPays = grp(P1.v, v => v.pays, v => v.total);
  const depP = K.dep.filter(d => ms.includes(cleMois(d.date))), appP = K.app.filter(a => ms.includes(cleMois(a.date)));
  const depCat = grp(depP, d => d.categorie, d => d.montant);
  const L12 = listeMois(12).reverse(), serie = L12.map(m => { const x = K.va.filter(v => cleMois(v.date) === m); return { l: moisCourt(m), v: x.reduce((s, v) => s + v.total, 0), v2: x.reduce((s, v) => s + v.paye, 0), on: ms.includes(m) }; });
  let a0 = K.app.filter(x => (x.date || "") < L12[0] + "-01").reduce((s, x) => s + x.montant, 0), d0 = K.dep.filter(x => (x.date || "") < L12[0] + "-01").reduce((s, x) => s + x.montant, 0), e0 = K.va.filter(x => x.date < L12[0] + "-01").reduce((s, x) => s + x.paye, 0); const TR = [];
  for (const m of L12) { a0 += K.app.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.montant, 0); d0 += K.dep.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.montant, 0); e0 += K.va.filter(x => cleMois(x.date) === m).reduce((s, x) => s + x.paye, 0); TR.push(a0 - d0 + e0); }
  const assoc = CFG.associes.map(nm => [nm, statsAssoc(nm, K.app, K.dep, K.va, K.totApp)]);
  const vendu = c => P1.v.reduce((s, v) => s + v.lignes.filter(l => l.code === c).reduce((a, l) => a + l.qte, 0), 0);
  const objP = Object.entries(OBJ.produits || {}).filter(([, q]) => q > 0);
  const stock = [...K.stP.map(x => ({ ...x, t: "Produit" })), ...K.stC.map(x => ({ ...x, t: "Composant" }))].filter(x => x.val > 0).sort((a, b) => b.val - a.val);
  const coul = { ok: "#1E7A46", moyen: "#C79A1E", ko: "#B4441C" }, mot = S.score >= 70 ? "En bonne santé" : S.score >= 45 ? "À surveiller" : "En difficulté", cs = S.score >= 70 ? "#3FE08F" : S.score >= 45 ? "#E2C46A" : "#FF9A7A";
  const actions = S.I.filter(x => x[2] !== "ok" && x[4]).map(x => [x[2], x[0], x[4]]);
  const jg = (t, v, o) => { const p = o ? v / o * 100 : 0, c = p >= 100 ? "#1E7A46" : p >= 70 ? "#C79A1E" : "#B4441C"; return `<div class="jg"><div><span>${t}</span><b style="color:${c}">${o ? nf(p) + " %" : "—"}</b></div><i><u style="width:${Math.min(100, p)}%;background:${c}"></u></i></div>`; };
  const kp = (t, v, s) => `<div class="kp"><span>${t}</span><b>${v}</b><small>${s || "&nbsp;"}</small></div>`;
  const pied = (num, sec) => `<footer><span>GreenBridge Technologies · ${esc(titre)} · ${esc(per)}</span><span>${esc(sec)} · page ${num}</span></footer>`;
  const ent = (num, t, sous) => `<header><div class="lg">GREENBRIDGE<small>TECHNOLOGIES</small></div><div class="hr"><span>${String(num).padStart(2, "0")}</span>${t}</div></header><h1>${t}</h1>${sous ? `<p class="intro">${sous}</p>` : ""}`;
  const resume = [
    `Sur ${esc(per)}, GreenBridge a vendu <b>${nf(P1.art)} articles</b> pour <b>${F(P1.ca)}</b>${obj ? `, soit <b>${nf(P1.ca / obj * 100)} %</b> de l'objectif de ${F(obj)}` : ""}${P0.ca ? ` (${P1.ca >= P0.ca ? "+" : "−"}${nf(Math.abs((P1.ca - P0.ca) / P0.ca * 100))} % par rapport à la période précédente)` : ""}.`,
    `La marge brute atteint <b>${F(P1.marge)}</b>, soit <b>${nf(pm)} %</b> du chiffre d'affaires (objectif ${nf(OBJ.marge_pct || 35)} %), et couvre <b>${K.fixesM ? nf(P1.marge / (K.fixesM * n) * 100) : "—"} %</b> des charges fixes prévues.`,
    `<b>${F(P1.enc)}</b> ont été encaissés sur la période. Au total, <b>${F(K.totCred)}</b> restent dus par les clients, dont ${F(K.ages["+90 j"])} depuis plus de 90 jours.`,
    `La trésorerie (${K.tresoSource}) est de <b>${F(K.treso)}</b>, soit <b>${K.besoinMois ? nf(K.treso / K.besoinMois, 1) : "—"} mois</b> de charges, pour un objectif de ${mois} mois. Le stock représente ${F(K.valStock)} immobilisés.`];
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>GreenBridge · ${esc(titre)} · ${esc(per)}</title>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800;900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{--vert:#0F3B2A;--vert2:#1A5440;--vert3:#24704F;--or:#E2C46A;--energie:#3FE08F;--A:#1E7A46;--B:#C79A1E;--R:#B4441C}
@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#8a8f8b;font:10pt/1.45 Inter,Arial,sans-serif;color:#0F2A1F}
.page{width:210mm;height:297mm;margin:10mm auto;background:#fff;position:relative;padding:16mm 16mm 20mm;overflow:hidden;page-break-after:always;box-shadow:0 6px 30px rgba(0,0,0,.25)}
@media print{body{background:#fff}.page{margin:0;box-shadow:none}.barre-outils{display:none}}
h1{font:800 22pt/1.1 Archivo,Arial;margin:4mm 0 2mm;letter-spacing:-.01em}h2{font:800 12.5pt Archivo,Arial;margin:6mm 0 2.5mm;color:#0F3B2A}
.intro{color:#5E6B64;margin:0 0 4mm;font-size:10pt}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #0F3B2A;padding-bottom:3mm}
.lg{font:800 10pt Archivo,Arial,sans-serif;letter-spacing:.24em}.lg small{display:block;font-size:6pt;letter-spacing:.5em;color:#B8962E}
.hr{font:700 8.5pt Inter,Arial,sans-serif;color:#5E6B64;display:flex;gap:6px;align-items:center}.hr span{background:#0F3B2A;color:#fff;border-radius:4px;padding:1px 6px;font-weight:800}
footer{position:absolute;left:16mm;right:16mm;bottom:9mm;display:flex;justify-content:space-between;font-size:7.5pt;color:#8A948E;border-top:1px solid #E4DFD0;padding-top:2.5mm}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:5mm}.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.kp{border:1px solid #E4DFD0;border-radius:3mm;padding:3mm 3.5mm;display:grid;gap:.5mm;background:#FBFAF6}.kp span{font-size:7.5pt;color:#5E6B64;text-transform:uppercase;letter-spacing:.05em}
.kp b{font:800 13.5pt Archivo,Arial,sans-serif;white-space:nowrap}.kp small{font-size:7.5pt;color:#5E6B64}
.ev{font-weight:700;font-size:7.5pt}.ev.up{color:#1E7A46}.ev.down{color:#B4441C}
.box{border:1px solid #E4DFD0;border-radius:3mm;padding:4mm}
.jg{margin-bottom:2.6mm}.jg div{display:flex;justify-content:space-between;font-size:8.5pt;margin-bottom:1mm}.jg i{display:block;height:2.2mm;border-radius:2mm;background:#ECE8DC;overflow:hidden}.jg u{display:block;height:100%;text-decoration:none}
table{width:100%;border-collapse:collapse;font-size:8.5pt}th{background:#0F3B2A;color:#fff;text-align:left;padding:1.8mm 2mm;font-size:7.3pt;text-transform:uppercase;letter-spacing:.04em;font-weight:700}
td{padding:1.6mm 2mm;border-bottom:1px solid #EFEBE0}tr:nth-child(even) td{background:#FBFAF6}.d{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr.tot td{font-weight:800;border-top:1.5px solid #0F3B2A;background:#F1F8F3}
.neg{color:#B4441C}.pos{color:#1E7A46}.muted{color:#5E6B64}
.resume p{margin:0 0 2.6mm;font-size:10.5pt;line-height:1.55}
.sante{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}.st{border-radius:3mm;padding:3mm;border-top:1.2mm solid;background:#FBFAF6}.st span{font-size:7.5pt;color:#5E6B64}.st b{display:block;font:800 13pt Archivo,Arial,sans-serif;margin:1mm 0}.st small{font-size:7.5pt;line-height:1.35;display:block}
.prio{display:flex;gap:3mm;align-items:flex-start;padding:2.6mm 3mm;border-radius:2.5mm;margin-bottom:2mm}.prio b.n{font:900 12pt Archivo,Arial,sans-serif;min-width:5mm}
.legende{display:flex;flex-wrap:wrap;gap:2mm 5mm;font-size:7.5pt;color:#5E6B64;margin-top:1.5mm}.legende i{display:inline-block;width:2.4mm;height:2.4mm;border-radius:.6mm;margin-right:1mm;vertical-align:-.2mm}
/* couverture */
.cover{background:linear-gradient(160deg,#0F3B2A 0%,#123F2E 55%,#1A5440 100%);color:#fff;padding:22mm 20mm}
.cover .lg{font-size:15pt}.cover h1,.cover .per,.cover b{font-family:Archivo,Arial,sans-serif}.cover .lg small{font-size:7.5pt;color:#E2C46A}
.cover .t{position:absolute;left:20mm;right:20mm;top:88mm}.cover .t span{font-size:9pt;letter-spacing:.3em;text-transform:uppercase;color:#E2C46A}
.cover h1{font-size:38pt;margin:5mm 0 4mm;line-height:1.02}.cover .per{font:700 15pt Archivo,Arial,sans-serif;color:#CFE3D6}
.cover .score{position:absolute;left:20mm;right:20mm;bottom:38mm;display:flex;gap:8mm;align-items:center;border-top:1px solid rgba(255,255,255,.18);padding-top:8mm}
.cover .score b{font:900 30pt Archivo,Arial,sans-serif}.cover .meta{position:absolute;left:20mm;right:20mm;bottom:16mm;font-size:8pt;color:#9FB3A6;display:flex;justify-content:space-between}
.cover .orbe{position:absolute;right:-40mm;top:-30mm;width:150mm;height:150mm;border-radius:50%;background:radial-gradient(circle,rgba(63,224,143,.28),transparent 65%)}
@media print{.barre-outils{display:none!important}}
.barre-outils{position:fixed;top:12px;right:12px;display:flex;gap:8px;z-index:9}.barre-outils button{font:700 14px Inter;padding:10px 16px;border-radius:10px;border:0;background:#3FE08F;color:#0F3B2A;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25)}
</style></head><body>
<div class="barre-outils"><button onclick="window.print()">Enregistrer en PDF / imprimer</button></div>

<section class="page cover"><div class="orbe"></div><div class="lg">GREENBRIDGE<small>TECHNOLOGIES</small></div>
  <div class="t"><span>Confidentiel · associés</span><h1>${titre}</h1><div class="per">${esc(per)}</div></div>
  <div class="score"><svg viewBox="0 0 120 120" width="105" height="105"><circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="11"/><circle cx="60" cy="60" r="50" fill="none" stroke="${cs}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${S.score * 3.14} 400" transform="rotate(-90 60 60)"/><text x="60" y="69" text-anchor="middle" font-size="31" font-weight="900" fill="#fff" font-family="Archivo,Arial">${S.score}</text></svg>
    <div><div style="font-size:8.5pt;color:#CFE3D6;letter-spacing:.2em;text-transform:uppercase">Santé de l'entreprise</div><b>${mot}</b><div style="color:#CFE3D6;font-size:9.5pt">Chiffre d'affaires ${F(P1.ca)} · marge ${nf(pm)} % · trésorerie ${K.besoinMois ? nf(K.treso / K.besoinMois, 1) : "—"} mois</div></div></div>
  <div class="meta"><span>${esc(CFG.adresse)} · ${esc(CFG.site)}</span><span>Généré le ${genere} par ${esc(MOI.nom)}</span></div></section>

<section class="page">${ent(1, "Synthèse", "L'essentiel de la période en quatre phrases, les chiffres clés et l'atteinte des objectifs.")}
  <div class="box resume" style="background:#F1F8F3;border-color:#CFE3D6">${resume.map(p => `<p>${p}</p>`).join("")}</div>
  <h2>Chiffres clés</h2><div class="g4">
    ${kp("Chiffre d'affaires", F(P1.ca), ev(P1.ca, P0.ca) + " vs période préc.")}${kp("Marge brute", `<i style="font-style:normal" class="${P1.marge < 0 ? "neg" : ""}">${F(P1.marge)}</i>`, nf(pm) + " % du CA")}${kp("Encaissé", F(P1.enc), P1.ca ? nf(P1.enc / P1.ca * 100) + " % des ventes" : "")}${kp("Articles vendus", nf(P1.art), ev(P1.art, P0.art) + (P1.v.length ? " · panier " + F(P1.ca / P1.v.length) : ""))}
    ${kp("Dépenses", F(P1.dep), evD(P1.dep, P0.dep))}${kp("Apports associés", F(P1.app), "sur la période")}${kp("Reste à encaisser", F(K.totCred), K.ages["+90 j"] ? F(K.ages["+90 j"]) + " à +90 j" : "")}${kp("Trésorerie", F(K.treso), K.tresoSource + " · " + (K.besoinMois ? nf(K.treso / K.besoinMois, 1) + " mois de charges" : ""))}</div>
  <h2>Objectifs</h2><div class="g2"><div>${obj ? jg(`Chiffre d'affaires · ${F(P1.ca)} / ${F(obj)}`, P1.ca, obj) : ""}${OBJ.marge_pct ? jg(`Taux de marge · ${nf(pm)} % / ${nf(OBJ.marge_pct)} %`, pm, OBJ.marge_pct) : ""}${K.fixesM ? jg(`Marge / charges fixes · ${F(P1.marge)} / ${F(K.fixesM * n)}`, P1.marge, K.fixesM * n) : ""}${jg(`Réserve ${mois} mois · ${F(K.treso)} / ${F(K.reserveObj)}`, K.treso, K.reserveObj)}</div>
    <div>${objP.slice(0, 8).map(([c, q]) => jg(`${esc(P[c]?.nom || c)} · ${vendu(c)} / ${q * n}`, vendu(c), q * n)).join("")}</div></div>
  ${pied(1, "Synthèse")}</section>

<section class="page">${ent(2, "Ventes et rentabilité", "Ce qui a été vendu, à quel prix, et ce que chaque produit a rapporté une fois son prix de revient déduit.")}
  <h2>Ventes sur 12 mois</h2>${gBarres(serie, { obj: OBJ.ca_mensuel, h: 150 })}<div class="legende"><span><i style="background:#3FE08F"></i>Vendu</span><span><i style="background:#24704F"></i>Encaissé</span><span><i style="background:#B4441C"></i>Objectif mensuel</span><span>Mois en gras : période du rapport</span></div>
  <h2>Marge par produit</h2><table><thead><tr><th>Produit</th><th class="d">Vendus</th><th class="d">CA</th><th class="d">Prix moyen</th><th class="d">Revient u.</th><th class="d">Marge u.</th><th class="d">Marge totale</th><th class="d">Taux</th></tr></thead><tbody>
  ${mpL.slice(0, 12).map(([c, x]) => { const pu = x.ca / x.q; return `<tr><td><b>${esc(x.nom)}</b></td><td class="d">${x.q}</td><td class="d">${F(x.ca)}</td><td class="d">${F(pu)}</td><td class="d">${x.r !== null ? F(x.r) : "—"}</td><td class="d ${x.r !== null && pu - x.r < 0 ? "neg" : "pos"}">${x.r !== null ? F(pu - x.r) : "—"}</td><td class="d"><b>${F(x.m)}</b></td><td class="d">${x.ca ? nf(x.m / x.ca * 100) + " %" : ""}</td></tr>`; }).join("") || '<tr><td colspan="8" class="muted">Aucune vente sur la période.</td></tr>'}
  <tr class="tot"><td>Total</td><td class="d">${nf(P1.art)}</td><td class="d">${F(P1.ca)}</td><td></td><td></td><td></td><td class="d">${F(P1.marge)}</td><td class="d">${nf(pm)} %</td></tr></tbody></table>
  <div class="g2" style="margin-top:2mm"><div><h2>Par vendeur</h2><table><tbody>${parVend.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="d">${F(v)}</td><td class="d muted">${P1.ca ? nf(v / P1.ca * 100) + " %" : ""}</td></tr>`).join("") || '<tr><td class="muted">—</td></tr>'}</tbody></table></div><div><h2>Par pays</h2><table><tbody>${parPays.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="d">${F(v)}</td><td class="d muted">${P1.ca ? nf(v / P1.ca * 100) + " %" : ""}</td></tr>`).join("") || '<tr><td class="muted">—</td></tr>'}</tbody></table></div></div>
  ${pied(2, "Ventes et rentabilité")}</section>

<section class="page">${ent(3, "Trésorerie et fonds de roulement", `Objectif des associés : garder ${mois} mois de charges d'avance, en plus de l'argent bloqué dans le stock et chez les clients.`)}
  <div class="g4">${kp("Trésorerie", F(K.treso), K.tresoSource)}${kp(`Objectif ${mois} mois`, F(K.reserveObj), F(K.besoinMois) + " par mois")}${kp("Couverture", (K.besoinMois ? nf(K.treso / K.besoinMois, 1) : "—") + " mois", `<span class="${K.treso >= K.reserveObj ? "pos" : "neg"}">${K.treso >= K.reserveObj ? "objectif atteint" : "manque " + F(K.reserveObj - K.treso)}</span>`)}${kp("Autonomie", K.runway ? nf(K.runway, 1) + " mois" : "∞", K.runway ? "au rythme actuel" : "encaissements ≥ dépenses")}</div>
  <h2>Évolution de la trésorerie</h2>${gCourbes([{ nom: "Trésorerie", coul: "#1E7A46", v: TR }, { nom: `Objectif ${mois} mois`, coul: "#B4441C", v: TR.map(() => K.reserveObj) }], L12.map(moisCourt), { h: 175 })}
  <div class="g2"><div><h2>Besoin en fonds de roulement</h2><table><tbody><tr><td>Stock au prix de revient</td><td class="d">${F(K.valStock)}</td></tr><tr><td>+ Créances clients</td><td class="d">${F(K.totCred)}</td></tr><tr><td>− Dettes fournisseurs</td><td class="d">0 F</td></tr><tr class="tot"><td>BFR</td><td class="d">${F(K.bfr)}</td></tr><tr><td>Marchandises en route</td><td class="d">${F(K.valRoute)}</td></tr><tr><td>Jours de stock</td><td class="d">${K.joursStock !== null ? nf(K.joursStock) + " j" : "—"}</td></tr></tbody></table></div>
    <div><h2>Créances clients par ancienneté</h2><table><tbody>${Object.entries(K.ages).map(([k, v]) => `<tr><td>${k}</td><td class="d ${v && /90|61/.test(k) ? "neg" : ""}">${F(v)}</td></tr>`).join("")}<tr class="tot"><td>Total dû</td><td class="d">${F(K.totCred)}</td></tr></tbody></table>
      <p class="muted" style="font-size:8pt;margin-top:2mm">Les ventes de plus de 60 jours doivent être relancées en priorité.</p></div></div>
  ${pied(3, "Trésorerie")}</section>

<section class="page">${ent(4, "Stock, dépenses et associés")}
  <h2>Valeur du stock <span class="muted" style="font:500 9pt Inter">${F(K.valStock)}${K.valRoute ? " · + " + F(K.valRoute) + " en route" : ""}</span></h2>
  <table><thead><tr><th>Article</th><th>Type</th><th class="d">Quantité</th><th class="d">Coût unitaire</th><th class="d">Valeur</th><th class="d">Part</th></tr></thead><tbody>
  ${stock.slice(0, 10).map(x => `<tr><td><b>${esc(x.nom)}</b></td><td class="muted">${x.t}</td><td class="d">${nf(x.q)}</td><td class="d">${F(x.cu)}</td><td class="d"><b>${F(x.val)}</b></td><td class="d">${K.valStock ? nf(x.val / K.valStock * 100) + " %" : ""}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Aucun stock valorisé.</td></tr>'}</tbody></table>
  <div class="g2"><div><h2>Dépenses de la période <span class="muted" style="font:500 9pt Inter">${F(P1.dep)}</span></h2>${depCat.length ? gDonut(depCat) : '<p class="muted">Aucune dépense.</p>'}</div>
    <div><h2>Apports de la période <span class="muted" style="font:500 9pt Inter">${F(P1.app)}</span></h2><table><tbody>${grp(appP, a => a.personne, a => a.montant).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="d">${F(v)}</td></tr>`).join("") || '<tr><td class="muted">Aucun apport.</td></tr>'}</tbody></table></div></div>
  <h2>Associés (depuis le début)</h2><table><thead><tr><th>Associé</th><th class="d">Contribution nette</th><th class="d">Part</th><th class="d">Dépenses financées</th><th class="d">Ventes suivies</th><th class="d">Encaissé</th><th class="d">À solder</th></tr></thead><tbody>
  ${assoc.map(([nm, s]) => `<tr><td><b>${esc(nm)}</b></td><td class="d">${F(s.apports)}</td><td class="d">${nf(s.part, 1)} %</td><td class="d">${F(s.paye)}</td><td class="d">${F(s.ca)}</td><td class="d">${F(s.enc)}</td><td class="d ${s.solder ? "neg" : ""}">${F(s.solder)}</td></tr>`).join("")}
  <tr class="tot"><td>Total</td><td class="d">${F(assoc.reduce((t, [, s]) => t + s.apports, 0))}</td><td class="d">100 %</td><td class="d">${F(assoc.reduce((t, [, s]) => t + s.paye, 0))}</td><td class="d">${F(assoc.reduce((t, [, s]) => t + s.ca, 0))}</td><td class="d">${F(assoc.reduce((t, [, s]) => t + s.enc, 0))}</td><td class="d">${F(assoc.reduce((t, [, s]) => t + s.solder, 0))}</td></tr></tbody></table>
  ${pied(4, "Stock, dépenses et associés")}</section>

<section class="page">${ent(5, "Santé et priorités", "Note calculée sur 7 indicateurs ; les priorités sont classées de la plus urgente à la moins urgente.")}
  <div class="sante">${S.I.map(([t, v, s, e]) => `<div class="st" style="border-color:${coul[s]}"><span>${t}</span><b style="color:${coul[s]}">${v}</b><small>${e}</small></div>`).join("")}
    <div class="st" style="border-color:${cs};background:#0F3B2A;color:#fff"><span style="color:#CFE3D6">Note globale</span><b style="color:#fff">${S.score} / 100</b><small style="color:#CFE3D6">${mot}</small></div></div>
  <h2>Priorités pour la période suivante</h2>${actions.length ? actions.map(([s, t, c], i) => `<div class="prio" style="background:${s === "ko" ? "#FBE6DC" : "#FBF2D5"}"><b class="n" style="color:${coul[s]}">${i + 1}</b><div><b>${t}</b><div style="font-size:9pt">${c}</div></div></div>`).join("") : '<div class="prio" style="background:#E6F5EC"><b class="n">✓</b><div>Tous les indicateurs sont au vert.</div></div>'}
  <div class="box" style="margin-top:6mm;font-size:8pt;color:#5E6B64"><b style="color:#0F2A1F">Méthode.</b> Prix de revient : moyenne pondérée des achats (transport compris) et nomenclature de chaque produit. Trésorerie : argent réellement compté (caisse, Mobile Money, banque, argent en main des associés) ; à défaut, estimation apports − dépenses + ventes encaissées, signalée comme non vérifiée. Contribution d'un associé : dépenses dont il a fourni l'argent + argent versé − argent reçu d'un autre associé. Besoin mensuel : le plus élevé entre les charges fixes prévues et la moyenne des dépenses des 3 derniers mois complets. Montants en francs CFA (1 € = ${nf(CFG.taux, 3)} F).</div>
  <div style="display:flex;justify-content:space-between;margin-top:14mm;font-size:9pt"><div>Établi par <b>${esc(MOI.nom)}</b><br><span class="muted">${genere}</span></div><div style="text-align:right">Visa des associés<br><span class="muted">${CFG.associes.map(esc).join(" · ")}</span></div></div>
  ${pied(5, "Santé et priorités")}</section>
<script>document.fonts && document.fonts.ready.then(()=>setTimeout(()=>window.print(),400));</script>
</body></html>`;
  w.document.open(); w.document.write(html); w.document.close();
}

// =====================================================================  RAPPORTS (Excel mensuel obligatoire)
const COLS_V = ["N°", "Date", "Vendeur", "Point de vente", "Pays", "Client", "Téléphone", "Produits", "Total (F)", "Payé (F)", "Reste (F)", "Statut", "Modes de paiement", "Commentaire"];
function feuillesVentes(vs) {
  const l1 = [COLS_V, ...vs.map(v => [v.num || v.id, v.date, v.vendeur, v.emplacement || "", v.pays || "", v.client?.nom || "", v.client?.tel || "", v.lignes.map(l => l.qte + " × " + l.nom).join(", "), v.total, v.paye, v.reste, (STATUTS[v.statut] || [v.statut])[0], [...new Set((v.paiements || []).map(p => p.mode))].join(", "), v.commentaire || ""])];
  const l2 = [["N° vente", "Date", "Produit", "Code", "N° de série", "Qté", "Prix unitaire", "Total", ...(A() ? ["Coût de revient", "Marge"] : [])],
    ...vs.flatMap(v => v.lignes.map(l => [v.num || v.id, v.date, l.nom, l.code, l.serie || "", l.qte, l.pu, l.qte * l.pu, ...(A() ? [(revient(l.code) || 0) * l.qte, l.qte * l.pu - (revient(l.code) || 0) * l.qte] : [])]))];
  return [["Ventes", l1], ["Lignes de vente", l2]];
}
async function rapportMois(k) {
  const deb = k + "-01", fin = moisSuivant(k) + "-01";
  const [vs, dep, app, cred] = await Promise.all([ventesDepuis(deb, fin), toutes("depenses"), toutes("apports"), getDocs(query(collection(db, "ventes"), where("reste", ">", 0)))]);
  const va = comptees(vs), dm = dep.filter(d => cleMois(d.date) === k), am = app.filter(a => cleMois(a.date) === k);
  const ca = va.reduce((s, v) => s + v.total, 0), enc = va.reduce((s, v) => s + v.paye, 0), cout = va.reduce((s, v) => s + coutVente(v), 0);
  const parP = {}; for (const v of va) for (const l of v.lignes) { parP[l.nom] ||= [0, 0]; parP[l.nom][0] += l.qte; parP[l.nom][1] += l.qte * l.pu; }
  const res = [["GreenBridge Technologies · Rapport financier"], ["Mois", moisDe(k)], ["Généré le", new Date().toLocaleString("fr-FR")], ["Par", MOI.nom], [],
    ["VENTES"], ["Nombre de ventes", va.length], ["Chiffre d'affaires (F)", ca], ["Encaissé (F)", enc], ["Coût de revient estimé (F)", cout], ["Marge brute estimée (F)", ca - cout], [],
    ["DÉPENSES ET APPORTS DU MOIS"], ["Dépenses (F)", dm.reduce((s, d) => s + d.montant, 0)], ["Apports des associés (F)", am.reduce((s, a) => s + a.montant, 0)], [],
    ["CUMUL DEPUIS LE DÉBUT"], ["Apports (F)", app.reduce((s, a) => s + a.montant, 0)], ["Dépenses (F)", dep.reduce((s, d) => s + d.montant, 0)], ["Reste à encaisser (F)", cred.docs.map(d => d.data()).filter(v => v.statut !== "annulee").reduce((s, v) => s + v.reste, 0)], [],
    ["PRODUITS VENDUS", "Quantité", "Montant (F)"], ...Object.entries(parP).sort((a, b) => b[1][1] - a[1][1]).map(([n, [q, m]]) => [n, q, m])];
  const stock = [["Produit", ...CFG.emplacements, "Total", "Prix de revient", "Valeur (F)"], ...tri(P).filter(p => STK[p.code]).map(p => [p.nom, ...CFG.emplacements.map(e => stockDe(p.code, e)), stockDe(p.code), revient(p.code) || "", Math.max(0, stockDe(p.code)) * (revient(p.code) || 0)])];
  const prixF = [["Produit", "Prix d'achat unitaire (F)", "Méthode", "Prix de revient (F)", "Prix de vente (F)", "Marge unitaire (F)", "Marge (%)", "Objectif / mois", "Vendus ce mois"],
    ...tri(P).filter(p => p.prix_vente > 0).map(p => { const a = achatU(p.code), r = revient(p.code); return [p.nom, a ? Math.round(a.f) : "", a ? MODE_ACHAT[a.mode] : "", r ?? "", p.prix_vente, r !== null ? p.prix_vente - r : "", r ? Math.round((p.prix_vente - r) / r * 100) : "", OBJ.produits?.[p.code] || "", va.reduce((s, v) => s + v.lignes.filter(l => l.code === p.code).reduce((a2, l) => a2 + l.qte, 0), 0)]; })];
  res.splice(12, 0, ["Objectif de CA (F)", OBJ.ca_mensuel || ""], ["Atteinte de l'objectif", OBJ.ca_mensuel ? Math.round(ca / OBJ.ca_mensuel * 100) + " %" : ""]);
  await classeur("GreenBridge_finances_" + k, [["Résumé", res], ["Prix et marges", prixF], ...feuillesVentes(vs), ["Dépenses", lignesFinance(dm, "depenses")], ["Apports", lignesFinance(am, "apports")], ["Stock fin de mois", stock]]);
  await setDoc(doc(db, "exports", "pro-" + k), { mois: k, par: MOI.nom, le: new Date().toISOString(), ventes: va.length, ca });
  if (rapportDu === k) { rapportDu = null; menu(location.hash.split("/")[1] || "accueil"); }
}
function chargerXlsx() { if (window.XLSX) return Promise.resolve(window.XLSX); return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = XLSX_URL; s.onload = () => ok(window.XLSX); s.onerror = () => ko(new Error("Excel indisponible")); document.head.appendChild(s); }); }
async function classeur(nom, feuilles) {
  try { const X = await chargerXlsx(), wb = X.utils.book_new();
    for (const [n, rows] of feuilles) { const ws = X.utils.aoa_to_sheet(rows); ws["!cols"] = (rows[0] || []).map((_, i) => ({ wch: Math.min(45, Math.max(10, ...rows.map(r => String(r[i] ?? "").length + 2))) })); X.utils.book_append_sheet(wb, ws, n.slice(0, 31)); }
    X.writeFile(wb, nom + ".xlsx"); toast("Fichier Excel téléchargé.");
  } catch (e) { for (const [n, rows] of feuilles) { const b = new Blob(["\ufeff" + rows.map(l => l.map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(";")).join("\r\n")], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nom + "_" + n.replace(/\W+/g, "_") + ".csv"; a.click(); } toast("Excel indisponible : fichiers CSV téléchargés."); }
}
async function verifierRapport() {
  const cur = cleMois(aujourdhui()), prev = moisPrecedent(cur);
  try {
    if ((await getDoc(doc(db, "exports", "pro-" + prev))).exists()) return;
    const n = (await getCountFromServer(query(collection(db, "ventes"), where("date", "<", cur + "-01")))).data().count; if (!n) return;
    rapportDu = prev; menu((location.hash.split("/")[1] || "accueil").split("?")[0]);
    const d = fenetre(`<h2>Rapport financier de ${moisDe(prev)}</h2><p>Nouveau mois : le rapport Excel de <b>${moisDe(prev)}</b> (ventes, marges, dépenses, apports, stock) doit être téléchargé avant de continuer.</p><p class="muted">Rangez-le dans le dossier partagé des associés : c'est aussi votre sauvegarde.</p>
      <div class="pied"><button class="ghost" id="bPdfI" style="min-height:52px">${I("rapports")} Compte rendu PDF</button><button class="vif" id="bRap" style="min-height:52px">${I("dl")} Télécharger le rapport</button></div>`, true);
    d.querySelector("#bPdfI").onclick = () => compteRenduPDF([prev]);
    d.querySelector("#bRap").onclick = async ev => { ev.target.disabled = true; try { await rapportMois(prev); fermer(); afficher(); } catch (e) { toast("Échec : " + e.message, 1); ev.target.disabled = false; } };
  } catch (e) { console.warn(e); }
}
async function vRapports(arg) {
  const cur = cleMois(aujourdhui()), k = /^\d{4}-\d{2}$/.test(arg) ? arg : moisPrecedent(cur);
  const ex = {}; (await toutes("exports")).filter(x => x.id.startsWith("pro-")).forEach(x => ex[x.id.slice(4)] = x);
  const liste = []; for (let m = cur, i = 0; i < 12; i++, m = moisPrecedent(m)) liste.push(m);
  V.innerHTML = entete("Rapports", "Chaque début de mois, le rapport financier du mois précédent est obligatoire.", `<button class="ghost" id="bTout">${I("dl")} Sauvegarde complète</button>`) +
  `<div class="grille g2"><div class="card"><div style="display:grid;gap:4px">${liste.map(m => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px;border-bottom:1px solid var(--line2)"><b>${moisDe(m)}</b><span>${m === cur ? '<span class="puce bleu">en cours</span>' : ex[m] ? `<span class="puce">${I("ok")} ${dateFr(ex[m].le)} · ${esc(ex[m].par)}</span>` : '<span class="puce or">à faire</span>'} <button class="ghost petit" data-m="${m}">${I("dl")} Excel</button> <button class="vif petit" data-pdf="${m}">${I("rapports")} PDF</button></span></div>`).join("")}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button class="ghost petit" data-pdfs="3">PDF des 3 derniers mois</button><button class="ghost petit" data-pdfs="12">PDF des 12 derniers mois</button><button class="ghost petit" data-pdfs="an">PDF de l'année ${cur.slice(0, 4)}</button></div></div>
  <div class="card"><div class="h">Compte rendu PDF</div><p style="margin:0 0 10px">Document de 6 pages mis en page pour les associés : couverture, synthèse, ventes et rentabilité, trésorerie et BFR, stock, dépenses et associés, santé et priorités. Bouton <b>PDF</b> à côté de chaque mois, puis « Enregistrer au format PDF ».</p>
    <div class="h">Contenu du fichier Excel</div><ul style="line-height:1.9;margin:0"><li><b>Résumé</b> : CA, encaissé, marge brute, dépenses, apports, cumul, produits vendus</li><li><b>Ventes</b> et <b>Lignes de vente</b> avec coûts et marges</li><li><b>Dépenses</b> et <b>Apports</b> du mois</li><li><b>Stock</b> en fin de mois et sa valeur</li></ul>
    <p class="muted">La sauvegarde complète contient tout l'historique : ventes, dépenses, apports, produits et stock.</p></div></div>`;
  V.querySelectorAll("[data-m]").forEach(b => b.onclick = async () => { b.disabled = true; await rapportMois(b.dataset.m); afficher(); });
  V.querySelectorAll("[data-pdf]").forEach(b => b.onclick = () => compteRenduPDF([b.dataset.pdf]));
  V.querySelectorAll("[data-pdfs]").forEach(b => b.onclick = () => { const k = b.dataset.pdfs, L = listeMois(13).slice(1).reverse(); compteRenduPDF(k === "an" ? listeMois(12).filter(m => m.startsWith(cur.slice(0, 4))).reverse() : L.slice(-(+k))); });
  $("bTout").onclick = async () => { const [vs, dep, app] = await Promise.all([toutes("ventes"), toutes("depenses"), toutes("apports")]);
    await classeur("GreenBridge_sauvegarde_" + aujourdhui(), [...feuillesVentes(vs.sort((a, b) => a.date.localeCompare(b.date))), ["Dépenses", lignesFinance(dep, "depenses")], ["Apports", lignesFinance(app, "apports")],
      ["Produits", [["Code", "Nom", "Catégorie", "Prix de vente", "Prix de revient", "Achat (€)", "Cellules", "Garantie"], ...tri(P).map(p => [p.code, p.nom, p.categorie, p.prix_vente || "", revient(p.code) || "", C[p.code]?.achat_eur || "", C[p.code]?.nb_cellules || "", p.garantie_mois || ""])]]]); };
}

// =====================================================================  REGLAGES (associes)
let ongletR = "objectifs";
async function vReglages(arg) {
  if (arg) { ongletR = arg; history.replaceState(null, "", "#/reglages"); }
  V.innerHTML = entete("Réglages") + `<div class="onglets">${[["objectifs", "Objectifs"], ["societe", "Société et reçus"], ["equipe", "Équipe et accès"], ["listes", "Listes"], ["charges", "Charges fixes"], ["import", "Importer l'historique"]].map(([k, t]) => `<button data-o="${k}" class="${ongletR === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="reg"></div>`;
  V.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { ongletR = b.dataset.o; afficher(); });
  const R = $("reg"), sauver = async (o, msg) => { await setDoc(doc(db, "config", "societe"), o, { merge: true }); Object.assign(CFG, o); toast(msg || "Réglages enregistrés."); };
  if (ongletR === "objectifs") {
    const prods = tri(P).filter(p => p.en_vente !== false && p.prix_vente > 0);
    R.innerHTML = `<form class="card" id="fO" style="max-width:820px"><div class="h">Objectifs mensuels <small>affichés sur le tableau de bord et dans l'e-mail aux associés</small></div>
      <div class="champs"><label>Chiffre d'affaires par mois (F)<input name="ca_mensuel" inputmode="numeric" value="${esc(OBJ.ca_mensuel || "")}"><span class="aide">Votre fichier « Déploiement 2027 » prévoit 1 542 000 F</span></label>
        <label>Taux de marge visé (%)<input name="marge_pct" inputmode="decimal" value="${esc(OBJ.marge_pct || "")}"><span class="aide">Marge brute ÷ chiffre d'affaires</span></label>
        <label>Réserve de trésorerie (mois d'avance)<input name="reserve_mois" inputmode="numeric" value="${esc(OBJ.reserve_mois ?? 3)}"><span class="aide">Objectif des associés : 3 mois de charges couverts</span></label></div>
      <div class="h" style="margin:20px 0 10px;font-size:15px">Ventes visées par produit et par mois</div>
      <div class="champs" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">${prods.map(p => `<label>${esc(p.nom)}<input name="p_${esc(p.code)}" inputmode="numeric" value="${esc(OBJ.produits?.[p.code] || "")}" placeholder="0"></label>`).join("")}</div>
      <p class="muted" id="oc"></p><div style="display:flex;justify-content:flex-end"><button class="vif">Enregistrer les objectifs</button></div></form>`;
    const f = $("fO"), oc = () => { const t = prods.reduce((s, p) => s + (num(f["p_" + p.code].value) || 0) * p.prix_vente, 0); $("oc").textContent = t ? `Les ventes visées par produit représentent ${F(t)} de chiffre d'affaires par mois.` : ""; };
    f.addEventListener("input", oc); oc();
    f.addEventListener("submit", async e => { e.preventDefault(); const o = { ca_mensuel: num(f.ca_mensuel.value) || 0, marge_pct: num(f.marge_pct.value) || 0, reserve_mois: num(f.reserve_mois.value) ?? 3, produits: {} };
      for (const p of prods) { const n = num(f["p_" + p.code].value); if (n) o.produits[p.code] = n; }
      if (OBJ.tresorerie_comptee) o.tresorerie_comptee = OBJ.tresorerie_comptee; await setDoc(doc(db, "config", "objectifs"), o); OBJ = o; toast("Objectifs enregistrés."); });
  }
  if (ongletR === "societe") {
    R.innerHTML = `<form class="card" id="fS" style="max-width:760px"><div class="h">Informations imprimées sur les reçus et factures</div><div class="champs">
      ${[["nom", "Raison sociale"], ["slogan", "Slogan"], ["adresse", "Adresse de la boutique"], ["tel", "Téléphone / WhatsApp"], ["site", "Site web"], ["taux", "Taux € → FCFA"]].map(([k, t]) => `<label>${t}<input name="${k}" value="${esc(CFG[k])}"></label>`).join("")}</div>
      <div class="h" style="margin-top:20px">Mentions légales <small>Côte d'Ivoire</small></div><div class="champs">
      <label>Forme juridique<select name="forme">${["", "Entreprise individuelle", "Entreprenant", "SARL", "SARLU", "SAS", "SASU", "SA"].map(x => `<option ${CFG.forme === x ? "selected" : ""} value="${x}">${x || "—"}</option>`).join("")}</select></label>
      <label>Capital social<input name="capital" value="${esc(CFG.capital)}" placeholder="Ex. 1 000 000 F CFA"></label>
      <label>N° RCCM<input name="rccm" value="${esc(CFG.rccm)}" placeholder="CI-ABJ-…"></label><label>N° compte contribuable (NCC)<input name="cc" value="${esc(CFG.cc)}"></label>
      <label>Régime fiscal<select name="regime">${Object.entries(REGIMES).map(([k, t]) => `<option value="${k}" ${CFG.regime === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label>Centre des impôts<input name="centre_impots" value="${esc(CFG.centre_impots)}" placeholder="Ex. Cocody"></label>
      <label>Taux de TVA (%)<input name="tva" inputmode="decimal" value="${esc(CFG.tva ?? 18)}"><span class="aide">Utilisé seulement au réel (RSI / RNI) : HT et TVA détaillés sur les reçus</span></label>
      <label class="large">Siège social<input name="siege" value="${esc(CFG.siege)}" placeholder="Laisser vide = adresse de la boutique"></label>
      <label class="large">Message en bas du reçu<input name="pied" value="${esc(CFG.pied)}"></label>
      <label class="large">Autres mentions (garantie, conditions…)<input name="mentions" value="${esc(CFG.mentions)}" placeholder="Ex. Garantie valable sur présentation de ce reçu, hors casse et oxydation."></label></div>
      <div style="display:flex;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap"><button type="button" class="ghost" id="bApe">${I("impr")} Aperçu d'un reçu</button><button class="vif">Enregistrer</button></div></form>`;
    $("fS").addEventListener("submit", e => { e.preventDefault(); const o = Object.fromEntries(new FormData(e.target)); o.taux = num(o.taux) || 655.957; o.tva = num(o.tva) ?? 18; sauver(o); });
    $("bApe").onclick = () => fenetre(`<h2>Aperçu</h2><div class="apercu">${htmlTicket({ num: "V-0000-0000", date: aujourdhui(), le: new Date().toISOString(), vendeur: MOI.nom, client: { nom: "Client test" }, lignes: [{ nom: "GreenCore", qte: 1, pu: 6000, serie: "10K-2612-001", garantie_mois: 12 }], total: 6000, paye: 6000, reste: 0, paiements: [{ mode: "Espèces", montant: 6000, recu: 10000 }] })}</div><div class="pied"><button data-fermer>Fermer</button></div>`);
  }
  if (ongletR === "equipe") {
    if (!MOI.admin) { R.innerHTML = `<div class="card">${vide("cadenas", "Réservé à l'administrateur", "Seul l'administrateur gère les comptes et les droits. Pour obtenir un droit d'écriture, utilisez le bouton « Demander le droit d'écrire » sur la page concernée.")}<p style="text-align:center"><b>Vos droits d'écriture :</b> ${Object.entries(MODULES).filter(([k]) => peut(k)).map(([, t]) => esc(t)).join(", ") || "aucun (lecture seule)"}</p></div>`; return; }
    const [pr, dm] = await Promise.all([toutes("profils"), toutes("demandes")]), att = dm.filter(x => x.statut === "attente"), hist = dm.filter(x => x.statut !== "attente").sort((x, y) => (y.repondu_le || "").localeCompare(x.repondu_le || "")).slice(0, 15);
    const mods = Object.entries(MODULES);
    R.innerHTML = `${att.length ? `<div class="card" style="margin-bottom:16px;border:2px solid var(--or)"><div class="h">Demandes en attente <small>${att.length}</small></div><div class="scroll"><table><tbody>${att.map(x => `<tr><td><b>${esc(x.nom)}</b><br><span class="muted">${esc(x.email || "")}</span></td><td><b>${esc(MODULES[x.module] || x.module)}</b>${x.motif ? `<br><span class="muted">« ${esc(x.motif)} »</span>` : ""}</td><td class="muted">${dateFr((x.le || "").slice(0, 10))}</td><td style="white-space:nowrap"><button class="vif petit" data-ok="${esc(x.id)}">${I("ok")} Accorder</button> <button class="danger petit" data-non="${esc(x.id)}">Refuser</button></td></tr>`).join("")}</tbody></table></div></div>` : ""}
    <div class="card" style="margin-bottom:16px"><div class="h">Droits d'écriture par onglet <small>vous (administrateur) avez tous les droits</small></div>
      <p class="muted" style="margin-top:-6px">Tous les associés peuvent <b>consulter</b> toutes les pages. Cochez ce que chacun peut <b>modifier</b>. Les vendeurs ont toujours la caisse et le stock, les techniciens l'atelier et le stock.</p>
      <div class="scroll"><table><thead><tr><th>Personne</th><th>Rôle</th>${mods.map(([, t]) => `<th style="text-align:center;white-space:normal;min-width:90px;font-size:11px">${esc(t)}</th>`).join("")}<th></th></tr></thead><tbody>
      ${pr.map(p => { const adm = p.id === MOI.uid; return `<tr><td><input data-nom="${esc(p.id)}" value="${esc(p.nom || "")}" style="min-height:36px;min-width:120px"><br><span class="muted" style="font-size:12px">${esc(p.email || "")}</span></td>
        <td><select data-role="${esc(p.id)}" style="min-height:36px" ${adm ? "disabled" : ""}><option value="">— aucun accès</option>${Object.entries(ROLES).map(([k, t]) => `<option value="${k}" ${p.role === k ? "selected" : ""}>${t}</option>`).join("")}</select>${adm ? '<br><span class="puce">administrateur</span>' : ""}</td>
        ${mods.map(([k]) => `<td style="text-align:center"><input type="checkbox" data-dr="${esc(p.id)}" value="${k}" style="width:20px;min-height:20px;accent-color:var(--vert3)" ${adm || p.droits?.[k] ? "checked" : ""} ${adm ? "disabled" : ""}></td>`).join("")}
        <td>${adm ? "" : `<button class="ghost petit" data-sv="${esc(p.id)}">Enregistrer</button>`}</td></tr>`; }).join("")}</tbody></table></div>
      <p class="muted" style="margin:12px 0 0">Ajouter une personne : console Firebase › Authentication › Ajouter un utilisateur. Elle se connecte une fois, puis apparaît ici.</p></div>
    ${hist.length ? `<div class="card"><div class="h">Historique des demandes</div><table><tbody>${hist.map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(MODULES[x.module] || x.module)}</td><td>${x.statut === "accordee" ? '<span class="puce">accordée</span>' : '<span class="puce rouge">refusée</span>'}</td><td class="muted">${dateFr((x.repondu_le || "").slice(0, 10))}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    const repondre = async (id, ok) => { const x = dm.find(y => y.id === id), b = writeBatch(db), now = new Date().toISOString();
      b.update(doc(db, "demandes", id), { statut: ok ? "accordee" : "refusee", repondu_le: now, repondu_par: MOI.nom });
      if (ok) { const pp = pr.find(y => y.id === x.uid) || {}; b.set(doc(db, "profils", x.uid), { droits: { ...(pp.droits || {}), [x.module]: true } }, { merge: true }); }
      await b.commit(); DEMANDES = DEMANDES.filter(y => y.id !== id); toast(ok ? "Droit accordé." : "Demande refusée."); afficher(); };
    R.querySelectorAll("[data-ok]").forEach(b => b.onclick = () => repondre(b.dataset.ok, true));
    R.querySelectorAll("[data-non]").forEach(b => b.onclick = () => repondre(b.dataset.non, false));
    R.querySelectorAll("[data-sv]").forEach(b => b.onclick = async () => { const id = b.dataset.sv, dr = {}; R.querySelectorAll(`[data-dr="${id}"]`).forEach(c => dr[c.value] = c.checked);
      await setDoc(doc(db, "profils", id), { nom: R.querySelector(`[data-nom="${id}"]`).value.trim(), role: R.querySelector(`[data-role="${id}"]`).value, droits: dr }, { merge: true }); toast("Droits enregistrés."); });
  }
  if (ongletR === "listes") {
    const L = [["emplacements", "Points de vente / lieux de stock"], ["modes", "Modes de paiement"], ["associes", "Associés (noms courts utilisés dans les fichiers)"], ["pays", "Pays"], ["categories_depenses", "Catégories de dépenses"], ["categories_apports", "Catégories d'apports"]];
    R.innerHTML = `<form class="card" id="fL" style="max-width:760px"><p class="muted" style="margin-top:0">Une valeur par ligne.</p><div class="champs">${L.map(([k, t]) => `<label>${t}<textarea name="${k}" rows="5">${esc((CFG[k] || []).join("\n"))}</textarea></label>`).join("")}
      <label>Point de vente par défaut (atelier et caisse)<select name="emplacement_defaut">${CFG.emplacements.map(e => `<option ${e === CFG.emplacement_defaut ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label></div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px"><button class="vif">Enregistrer</button></div></form>`;
    $("fL").addEventListener("submit", e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)), o = { emplacement_defaut: fd.emplacement_defaut };
      for (const [k] of L) o[k] = fd[k].split("\n").map(x => x.trim()).filter(Boolean); sauver(o); });
  }
  if (ongletR === "charges") {
    const ch = CFG.charges_fixes || [];
    R.innerHTML = `<form class="card" id="fC" style="max-width:640px"><div class="h">Charges fixes mensuelles <small>servent au seuil de rentabilité</small></div><div id="lc" style="display:grid;gap:8px">${ch.map(c => `<div class="champs" style="grid-template-columns:2fr 1fr"><input name="p" value="${esc(c.poste)}"><input name="m" inputmode="numeric" value="${esc(c.montant)}"></div>`).join("")}</div>
      <p><button type="button" class="ghost petit" id="bAj">${I("plus")} Ajouter une ligne</button></p><p>Total : <b id="tc"></b> par mois</p><div style="display:flex;justify-content:flex-end"><button class="vif">Enregistrer</button></div></form>`;
    const tot = () => $("tc").textContent = F([...R.querySelectorAll("[name=m]")].reduce((s, x) => s + (num(x.value) || 0), 0)); tot();
    R.addEventListener("input", tot);
    $("bAj").onclick = () => { $("lc").insertAdjacentHTML("beforeend", `<div class="champs" style="grid-template-columns:2fr 1fr"><input name="p" placeholder="Poste"><input name="m" inputmode="numeric" placeholder="0"></div>`); };
    $("fC").addEventListener("submit", e => { e.preventDefault(); const ps = [...R.querySelectorAll("[name=p]")], ms = [...R.querySelectorAll("[name=m]")];
      sauver({ charges_fixes: ps.map((p, i) => ({ poste: p.value.trim(), montant: num(ms[i].value) || 0 })).filter(c => c.poste) }); });
  }
  if (ongletR === "import" && !MOI.admin) { R.innerHTML = `<div class="card">${vide("cadenas", "Réservé à l'administrateur", "L'import remplace des données dans tous les onglets : seul l'administrateur peut le faire.")}</div>`; }
  if (ongletR === "import" && MOI.admin) {
    R.innerHTML = `<div class="card" style="max-width:760px"><div class="h">Importer l'historique de vos fichiers Excel</div>
      <p>Choisissez le fichier Excel <b>GreenBridge_donnees_a_importer.xlsx</b> (préremplie avec vos données ; vous pouvez le corriger et le réimporter). Il contient, déjà nettoyés :</p>
      <ul style="line-height:1.8"><li>les <b>16 produits</b> et leurs prix (onglet « Prix de Ventes »)</li><li>les <b>prix d'achat unitaires mois par mois</b> (onglet « Achats produits »)</li><li>vos <b>objectifs</b>, les <b>composants</b> de votre nomenclature (CMP-01 à CMP-43 + cellules) et la composition de chaque produit (fichier « Déploiement 2027 »)</li><li>les <b>123 ventes</b> de mars à octobre 2026 (« données_ventes »)</li><li>les <b>46 apports</b> des associés et les <b>52 dépenses</b> (« Synthèse financière »)</li></ul>
      <p class="muted">Vous pouvez l'importer plusieurs fois sans créer de doublons. Les produits déjà modifiés dans le site gardent leur photo.</p>
      <label>Fichier Excel (ou .json)<input type="file" id="fj" accept=".xlsx,.json"></label><p id="res" class="muted"></p></div>`;
    $("fj").onchange = async () => { const f = $("fj").files[0]; if (!f) return; $("res").textContent = "Import en cours…";
      try { const n = await importer(await lireFichier(f)); $("res").innerHTML = `<b style="color:var(--A)">Import terminé :</b> ${n.p} produits, ${n.k} composants, ${n.x} lignes d'achat, ${n.e} envois, ${n.v} ventes, ${n.a} apports, ${n.d} dépenses.`; await chargerBase(); }
      catch (e) { $("res").innerHTML = `<b class="neg">Échec :</b> ${esc(e.message)}`; } };
  }
}
// lecture du fichier Excel « GreenBridge_donnees_a_importer.xlsx » (memes onglets que l'export)
async function lireFichier(f) {
  if (!/\.xlsx?$/i.test(f.name)) return JSON.parse(await f.text());
  const X = await chargerXlsx(), wb = X.read(await f.arrayBuffer(), { type: "array" });
  const T = n => wb.Sheets[n] ? X.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true }) : [];
  const p2 = n => String(n).padStart(2, "0"), d = v => { if (v === null || v === "") return null; if (typeof v === "number") { const o = X.SSF.parse_date_code(v); return o.y + "-" + p2(o.m) + "-" + p2(o.d); } const t = String(v).trim(); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); return m ? m[3] + "-" + p2(m[2]) + "-" + p2(m[1]) : t.slice(0, 10); };
  const n = v => v === null || v === "" || isNaN(String(v).replace(",", ".")) ? null : +String(v).replace(",", "."), t = v => v === null ? "" : String(v).trim(), oui = v => /^o/i.test(t(v));
  const J = { produits: [], composants: [], nomenclatures: {}, achats: [], envois: [], ventes: [], apports: [], depenses: [], objectifs: null };
  if (!wb.Sheets["Produits"] && !wb.Sheets["Achats"]) throw new Error("ce fichier Excel n'a pas les onglets attendus (Produits, Achats…)");
  T("Produits").filter(r => r["Code"]).forEach((r, i) => J.produits.push({ code: t(r["Code"]).toUpperCase(), nom: t(r["Nom"]), categorie: t(r["Catégorie"]), prix_vente: n(r["Prix de vente (F)"]) || 0, ordre: n(r["Ordre"]) ?? 10 + i, en_vente: r["En vente"] === undefined || r["En vente"] === null ? true : !/^n/i.test(t(r["En vente"])), cout: n(r["Prix d'achat kit (€)"]) !== null ? { achat_eur: n(r["Prix d'achat kit (€)"]) } : null }));
  T("Composants").filter(r => r["Réf."]).forEach(r => J.composants.push({ code: t(r["Réf."]).toUpperCase(), nom: t(r["Désignation"]), categorie: t(r["Catégorie"]) || "Autre", unite: t(r["Unité"]) || "pièce", poids_g: n(r["Poids (g)"]) || 0, prix_ref: n(r["Prix de référence (F)"]) || 0, seuil: n(r["Seuil d'alerte"]) || 0, notes: t(r["Notes"]) }));
  J.stock_initial = {}; T("Composants").filter(r => r["Réf."] && n(r["Stock initial"])).forEach(r => J.stock_initial[t(r["Réf."]).toUpperCase()] = n(r["Stock initial"]));
  for (const r of T("Nomenclatures").filter(r => r["Produit"] && r["Composant"])) (J.nomenclatures[t(r["Produit"]).toUpperCase()] ||= { lignes: [], kit_lib: "", mo: 0, autres: 0, autres_lib: "", marge: 0.35 }).lignes.push({ comp: t(r["Composant"]).toUpperCase(), qte: n(r["Quantité par pièce"]) || 0 });
  for (const r of T("Coûts produits").filter(r => r["Produit"])) Object.assign(J.nomenclatures[t(r["Produit"]).toUpperCase()] ||= { lignes: [] }, { sans_kit: /^n/i.test(t(r["Compter l'achat du produit fini"])), kit_lib: t(r["Libellé du kit acheté"]), mo: n(r["Main d'œuvre / pièce (F)"]) || 0, autres: n(r["Autres frais / pièce (F)"]) || 0, autres_lib: t(r["Libellé autres frais"]), marge: (n(r["Marge cible (%)"]) ?? 35) / 100 });
  T("Achats").filter(r => r["Réf."] && r["Date"]).forEach(r => J.achats.push({ date: d(r["Date"]), type: /^c/i.test(t(r["Type"])) ? "composant" : "produit", code: t(r["Réf."]).toUpperCase(), nom: t(r["Article"]), qte: n(r["Quantité"]), pu: n(r["Prix unitaire"] ?? r["Prix unitaire (€)"]) || 0, devise: /^F/i.test(t(r["Devise"])) ? "FCFA" : "EUR", fournisseur: t(r["Fournisseur"]) }));
  T("Envois").filter(r => r["Référence"]).forEach(r => J.envois.push({ ref: t(r["Référence"]), mode: t(r["Mode"]) || "Avion", depart: d(r["Départ"]), arrivee: d(r["Arrivée"]), montant_eur: n(r["Frais (€)"]) || 0, payeur: t(r["Payé par"]) }));
  T("Ventes").filter(r => r["Produit"] && r["Date"]).forEach(r => J.ventes.push({ date: d(r["Date"]), code: t(r["Produit"]).toUpperCase(), nom: t(r["Désignation"]) || t(r["Produit"]), montant: n(r["Montant (F)"]) || 0, vendeur: t(r["Vendeur"]), pays: t(r["Pays"]), commentaire: t(r["Commentaire"]), concu: !/^n/i.test(t(r["Conçu"])), encaisse: oui(r["Encaissé"]) }));
  const fin = (nom, site) => T(nom).filter(r => r["Personne"] && (r["Montant (F)"] !== null || r["Montant (€)"] !== null)).map(r => ({ date: d(r["Date"]), categorie: t(r["Catégorie"]), libelle: t(r["Libellé"]), personne: t(r["Personne"]), montant_eur: n(r["Montant (€)"]), montant: Math.round(n(r["Montant (F)"]) ?? (n(r["Montant (€)"]) || 0) * CFG.taux), pays: t(r["Pays"]), ...(site ? { site: t(r["Site"]) } : {}) }));
  J.apports = fin("Apports"); J.depenses = fin("Dépenses", true);
  const ob = T("Objectifs"); if (ob.length) { J.objectifs = { ca_mensuel: 0, marge_pct: 0, produits: {} }; for (const r of ob) { const k = t(r["Objectif"]), v = n(r["Valeur"]) || 0; if (/^CA/i.test(k)) J.objectifs.ca_mensuel = v; else if (/^Marge/i.test(k)) J.objectifs.marge_pct = v; else if (/^R[ée]serve/i.test(k)) J.objectifs.reserve_mois = v; else if (/:/.test(k)) J.objectifs.produits[k.split(":").pop().trim().toUpperCase()] = v; } J.objectifs.remplacer = true; }
  J.remplacer = true; return J;
}
async function importer(J) {
  if (!J.produits || !J.ventes) throw new Error("ce fichier n'est pas un historique GreenBridge");
  const ops = [];
  for (const p of J.produits) { ops.push([doc(db, "produits", p.code), { nom: p.nom, categorie: p.categorie, prix_vente: p.prix_vente, ordre: p.ordre, en_vente: p.en_vente !== false, garantie_mois: P[p.code]?.garantie_mois ?? 12 }, true]);
    if (p.cout && p.cout.achat_eur != null) { const cv = {}; for (const k of ["achat_eur", "nb_cellules", "cout_cellule_eur", "valo_cellule_eur", "marge"]) if (p.cout[k] != null) cv[k] = +p.cout[k]; ops.push([doc(db, "couts", p.code), cv, true]); } }
  J.ventes.forEach((v, i) => { const id = "H-" + String(i + 1).padStart(4, "0"), paye = v.encaisse ? v.montant : 0;
    ops.push([doc(db, "ventes", id), { num: id, date: v.date, le: v.date + "T12:00:00", vendeur: v.vendeur, pays: v.pays, client: { nom: "", tel: "" }, commentaire: v.commentaire, lignes: [{ code: v.code, nom: v.nom, qte: 1, pu: v.montant, serie: null, garantie_mois: 0 }],
      total: v.montant, paye, reste: v.montant - paye, paiements: paye ? [{ le: v.date + "T12:00:00", mode: "Historique Excel", montant: paye, par: v.vendeur }] : [], statut: !v.concu ? "commande" : v.encaisse ? "payee" : "credit", source: "import" }, false]); });
  J.apports.forEach((a, i) => ops.push([doc(db, "apports", "HA-" + String(i + 1).padStart(4, "0")), { ...a, montant_eur: a.montant_eur || null, source: "import" }, false]));
  J.depenses.forEach((a, i) => ops.push([doc(db, "depenses", "HD-" + String(i + 1).padStart(4, "0")), { ...a, montant_eur: a.montant_eur || null, source: "import" }, false]));
  for (const k of (J.composants || [])) if (J.remplacer || !COMP[k.code]) ops.push([doc(db, "composants", k.code), { nom: k.nom, categorie: k.categorie, unite: k.unite, poids_g: k.poids_g || 0, prix_ref: k.prix_ref || 0, seuil: k.seuil || 0, fournisseur: "", notes: k.notes || "" }, false]);
  for (const [c, n] of Object.entries(J.nomenclatures || {})) if (J.remplacer || !NOM[c]) ops.push([doc(db, "nomenclatures", c), { lignes: n.lignes || [], sans_kit: !!n.sans_kit, kit_lib: n.kit_lib || "", mo: +n.mo || 0, autres: +n.autres || 0, autres_lib: n.autres_lib || "", marge: n.marge ?? 0.35 }, false]);
  (J.achats || []).forEach((a, i) => ops.push([doc(db, "achats", "HX-" + String(i + 1).padStart(4, "0")), { type: a.type || "produit", groupe: "XL-" + a.date + (a.fournisseur ? "-" + a.fournisseur.length : ""), fournisseur: a.fournisseur || "Excel « Achats produits » (" + moisDe(a.date.slice(0, 7)) + ")", date: a.date, code: a.code, nom: a.nom, qte: a.qte ?? null, pu: a.pu ?? a.pu_eur, devise: a.devise || "EUR", taux: CFG.taux, frais_u: 0,
    cout_u: Math.round((a.pu ?? a.pu_eur) * ((a.devise || "EUR") === "EUR" ? CFG.taux : 1) * 100) / 100, site: "Aliexpress", payeur: "", note: "Excel « Achats produits » : livraison mutualisée incluse", source: "import" }, true]));
  for (const [c, q] of Object.entries(J.stock_initial || {})) ops.push([doc(db, "mouvements_comp", "INIT-" + c), { date: "2026-10-01", le: new Date().toISOString(), code: c, qte: +q, type: "stock initial", ref: "Classeur gestion des stocks", par: MOI.nom }, false]);
  (J.envois || []).forEach((e, i) => ops.push([doc(db, "envois", "HE-" + String(i + 1).padStart(3, "0")), { ref: e.ref, mode: e.mode, transporteur: "", statut: "arrive", depart: e.depart, arrivee: e.arrivee, base: "poids",
    frais: [{ libelle: "Fret", montant: e.montant_eur, devise: "EUR" }], note: "Importé de la Synthèse financière (payé par " + e.payeur + "). Cochez les articles transportés pour répartir ses frais.", source: "import" }, true]));
  if (J.objectifs && (J.objectifs.remplacer || !(await getDoc(doc(db, "config", "objectifs"))).exists())) ops.push([doc(db, "config", "objectifs"), { ca_mensuel: J.objectifs.ca_mensuel, marge_pct: J.objectifs.marge_pct, reserve_mois: J.objectifs.reserve_mois ?? 3, produits: J.objectifs.produits }, false]);
  const garder = new Set(ops.map(o => o[0].path || (o[0].name + "/" + o[0].id)));
  for (const [col, pre] of [["achats", "HX-"], ["ventes", "H-"], ["apports", "HA-"], ["depenses", "HD-"], ["envois", "HE-"]]) for (const x of await toutes(col)) if (x.id.startsWith(pre) && !garder.has(col + "/" + x.id)) ops.push([doc(db, col, x.id), null, "suppr"]);
  for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(db); for (const [r, d, m] of ops.slice(i, i + 400)) m === "suppr" ? b.delete(r) : m ? b.set(r, d, { merge: true }) : b.set(r, d); await b.commit(); }
  await setDoc(doc(db, "config", "societe"), { associes: CFG.associes, emplacements: CFG.emplacements }, { merge: true });
  return { p: J.produits.length, v: J.ventes.length, a: J.apports.length, d: J.depenses.length, x: (J.achats || []).length, k: (J.composants || []).length, e: (J.envois || []).length };
}

// ---------- scanner QR (camera) ----------
let flux = null, boucle = 0;
function arreterCamera() { cancelAnimationFrame(boucle); if (flux) { flux.getTracks().forEach(t => t.stop()); flux = null; } }
async function scanner(cb) {
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) { fenetre(`<h2>Scanner un QR</h2><p>Ce navigateur ne lit pas les QR. Tapez le numéro gravé au dos du carré QR dans le champ « N° de série », ou utilisez Chrome sur Android.</p><div class="pied"><button data-fermer>Compris</button></div>`); return; }
  const d = fenetre(`<h2>Scanner un QR</h2><video id="cam" playsinline muted></video><div class="pied"><button class="ghost" data-fermer>Fermer</button></div>`);
  try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); const v = d.querySelector("#cam"); v.srcObject = flux; await v.play();
    const det = new BarcodeDetector({ formats: ["qr_code"] });
    const tour = async () => { if (!flux) return; try { const r = await det.detect(v), t = r[0]?.rawValue || "", m = /\/P\/([A-Z0-9-]+)/i.exec(t) || /^([A-Z0-9]{2,6}-\d{4}-\d{3,4})$/i.exec(t); if (m && serie(m[1])) { fermer(); cb(serie(m[1]).serie); return; } } catch (e) {} boucle = requestAnimationFrame(tour); }; tour();
  } catch (e) { d.querySelector("#cam").outerHTML = `<div class="alerte ko">${I("alerte")}<div>Caméra non disponible : autorisez l'accès à la caméra.</div></div>`; }
}
