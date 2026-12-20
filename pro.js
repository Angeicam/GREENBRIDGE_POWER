// GreenBridge PRO : caisse, ventes, credits, stock, produits et prix, depenses, apports, associes, rapports, reglages
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit,
  runTransaction, writeBatch, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { db, auth, serie, esc, nf, aujourdhui, MOIS } from "./gb-commun.js";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const CFG_DEFAUT = {
  nom: "GreenBridge Technologies", slogan: "Énergie fiable, conçue à Abidjan", adresse: "Abatta, Abidjan · Côte d'Ivoire", tel: "01 72 61 15 37",
  site: "www.greenbridge-technologies.com", rccm: "", cc: "", pied: "Merci pour votre confiance ! Conservez ce reçu : il fait office de garantie.",
  taux: 655.957, emplacements: ["Boutique Abatta", "Sénégal", "France"], emplacement_defaut: "Boutique Abatta",
  modes: ["Espèces", "Wave", "Orange Money", "MTN MoMo", "Moov Money", "Virement / carte"], associes: ["Ange", "Ibrahima", "Sidya", "Kelly"],
  pays: ["Côte d'Ivoire", "Sénégal", "Autres"],
  categories_depenses: ["Powerbank TELEPHONE", "Batterie LIFEPO4", "Powerbank WIFI", "Powerbank ORDINATEUR", "Powerbank TELEVISION", "Powerbank FRIGO", "Transport Logistique", "Exploitation", "Administratif", "Divers"],
  categories_apports: ["Achat_marchandises", "Transport_logistique", "Société_administration", "Exploitation", "Divers", "Apport en capital"],
  charges_fixes: [{ poste: "Bureau / local", montant: 120000 }, { poste: "Électricité", montant: 40000 }, { poste: "Eau", montant: 10000 }, { poste: "Salaire (1 employé)", montant: 160000 },
    { poste: "Charges patronales CNPS", montant: 34000 }, { poste: "Transport personnel", montant: 100000 }, { poste: "Wifi, téléphone, divers", montant: 50000 }],
};
const ROLES = { associe: "Associé", vendeur: "Vendeur", technicien: "Technicien" };
const STATUTS = { payee: ["Payée", ""], credit: ["À solder", "or"], commande: ["Commande", "bleu"], annulee: ["Annulée", "gris"] };

const $ = id => document.getElementById(id), V = $("vue");
let MOI = {}, CFG = { ...CFG_DEFAUT }, P = {}, C = {}, STK = {}, PH = null;
const MEM = (() => { try { return JSON.parse(localStorage.getItem("gb_pro") || "{}"); } catch (e) { return {}; } })();
const garder = () => { try { localStorage.setItem("gb_pro", JSON.stringify(MEM)); } catch (e) {} };
const A = () => MOI.role === "associe";
const F = v => nf(Math.round(+v || 0)) + " F";
const num = v => { v = String(v ?? "").replace(",", ".").replace(/\s/g, ""); return v === "" || isNaN(v) ? null : +v; };
const cleMois = d => (d || "").slice(0, 7);
const moisDe = k => MOIS[+k.slice(5, 7) - 1] + " " + k.slice(0, 4);
const moisCourt = k => MOIS[+k.slice(5, 7) - 1].slice(0, 4).replace(/\.$/, "") + ". " + k.slice(2, 4);
const moisSuivant = k => { let [a, m] = k.split("-").map(Number); m++; if (m > 12) { m = 1; a++; } return a + "-" + String(m).padStart(2, "0"); };
const moisPrecedent = k => { let [a, m] = k.split("-").map(Number); m--; if (m < 1) { m = 12; a--; } return a + "-" + String(m).padStart(2, "0"); };
const dateFr = d => d ? new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";
const tri = o => Object.values(o).sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99) || a.nom.localeCompare(b.nom));
const enVente = () => tri(P).filter(p => p.en_vente !== false && (p.prix_vente > 0 || p.en_vente));
const stockDe = (code, emp) => { const q = STK[code]?.q || {}; return emp ? (q[emp] || 0) : Object.values(q).reduce((a, b) => a + b, 0); };
const nouvelId = p => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
// prix de revient : meme formule que le fichier Excel « Prix de Ventes »
function revient(code) {
  const c = C[code]; if (!c) return null;
  const t = CFG.taux || 655.957;
  if (c.revient_fcfa) return +c.revient_fcfa;
  return Math.round(((+c.achat_eur || 0) + (+c.nb_cellules || 0) * (+c.cout_cellule_eur || 0)) * t + (+c.autres_fcfa || 0));
}
function conseille(code) {
  const c = C[code]; if (!c) return null; const t = CFG.taux || 655.957;
  return Math.ceil(((+c.achat_eur || 0) + (+c.nb_cellules || 0) * (+c.valo_cellule_eur || 0)) * (1 + (+c.marge || 0)) * t + (+c.autres_fcfa || 0));
}

const I = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${({
  bord: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>', caisse: '<rect x="3" y="9" width="18" height="11" rx="2"/><path d="M7 9V5h10v4M7 14h2M11 14h2M15 14h2"/>',
  ventes: '<path d="M6 2l1.5 3h9L18 2M5 5h14l-1 15H6L5 5z"/><path d="M9 10a3 3 0 006 0"/>', credits: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stock: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>', produits: '<path d="M20 12l-8 8-9-9V3h8l9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  depenses: '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4"/>', associes: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14c3 0 5 2 5 5"/>',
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
function fenetre(html, fixe) { $("dlgC").innerHTML = html; dlg.dataset.fixe = fixe ? "1" : ""; if (!dlg.open) dlg.showModal(); return $("dlgC"); }
const fermer = () => { dlg.close(); arreterCamera(); };
dlg.addEventListener("cancel", e => { if (dlg.dataset.fixe) e.preventDefault(); else arreterCamera(); });
dlg.addEventListener("click", e => { if (e.target === dlg && !dlg.dataset.fixe) fermer(); if (e.target.closest("[data-fermer]")) fermer(); });
const go = h => { if (location.hash === h) afficher(); else location.hash = h; };
const entete = (t, s, a = "") => `<div class="entete"><div><h1>${t}</h1>${s ? `<p>${s}</p>` : ""}</div><div class="actions">${a}</div></div>`;
const vide = (ic, t, s) => `<div class="vide">${I(ic)}<b>${t}</b>${s || ""}</div>`;
const puceStatut = s => { const [t, c] = STATUTS[s] || [s, "gris"]; return `<span class="puce ${c}">${t}</span>`; };
V.addEventListener("click", e => { const r = e.target.closest("[data-href]"); if (r && !e.target.closest("button,a,input,select")) go(r.dataset.href); });

// ---------- connexion et roles ----------
$("fLogin").addEventListener("submit", async e => {
  e.preventDefault(); $("bLogin").disabled = true; $("loginErr").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("em").value.trim(), $("mdp").value); } catch (err) { $("loginErr").textContent = "E-mail ou mot de passe incorrect."; }
  $("bLogin").disabled = false;
});
$("bSortir").innerHTML = I("sortir");
for (const b of ["bSortir", "bSortir2"]) $(b).addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async user => {
  $("login").hidden = !!user; $("app").hidden = !user; if (!user) return;
  try {
    const pr = await getDoc(doc(db, "profils", user.uid));
    const d = pr.exists() ? pr.data() : {};
    MOI = { uid: user.uid, email: user.email, nom: d.nom || user.email.split("@")[0], role: d.role || "" };
    if (!MOI.role) return accesEnAttente(pr.exists());
    await chargerBase();
  } catch (e) { console.error(e); V.innerHTML = `<div class="card"><b>Connexion à la base impossible.</b><p class="muted">${esc(e.message)}</p></div>`; return; }
  $("avatar").textContent = MOI.nom.slice(0, 1).toUpperCase(); $("moiNom").textContent = MOI.nom; $("moiRole").textContent = ROLES[MOI.role] || MOI.role;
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
async function chargerBase() {
  const [cfg, ps, st, cs] = await Promise.all([getDoc(doc(db, "config", "societe")), getDocs(collection(db, "produits")), getDocs(collection(db, "stocks")),
    A() ? getDocs(collection(db, "couts")) : Promise.resolve(null)]);
  CFG = { ...CFG_DEFAUT, ...(cfg.exists() ? cfg.data() : {}) };
  P = {}; ps.forEach(d => P[d.id] = { code: d.id, ...d.data() });
  STK = {}; st.forEach(d => STK[d.id] = d.data());
  C = {}; if (cs) cs.forEach(d => C[d.id] = d.data());
}
async function photos() { if (PH) return PH; PH = {}; (await getDocs(collection(db, "photos"))).forEach(d => PH[d.id] = d.data().data); return PH; }

// ---------- navigation ----------
const PAGES = [
  ["accueil", "Tableau de bord", "bord", ["associe"]], ["caisse", "Caisse", "caisse", ["associe", "vendeur"]], ["ventes", "Ventes", "ventes", ["associe", "vendeur"]],
  ["credits", "À encaisser", "credits", ["associe", "vendeur"]], ["stock", "Stock", "stock", ["associe", "vendeur", "technicien"]],
  ["produits", "Produits et prix", "produits", ["associe"]], ["depenses", "Dépenses et apports", "depenses", ["associe"]], ["associes", "Associés", "associes", ["associe"]],
  ["rapports", "Rapports", "rapports", ["associe"]], ["reglages", "Réglages", "reglages", ["associe"]]];
let rapportDu = null;
function menu(actif) {
  $("menu").innerHTML = PAGES.filter(p => p[3].includes(MOI.role)).map(([k, n, ic]) => `<a href="#/${k}" class="${k === actif ? "on" : ""}">${I(ic)}<span>${n}</span>${k === "rapports" && rapportDu ? '<b class="pastille">1</b>' : ""}</a>`).join("")
    + (["associe", "technicien"].includes(MOI.role) ? `<div class="sep"></div><a href="/atelier.html" class="ext">${I("atelier")}<span>Atelier</span></a>` : "");
}
window.addEventListener("hashchange", afficher);
async function afficher() {
  if (!MOI.role) return;
  let [, page = "", arg = ""] = (location.hash || "#/").split("/").map(decodeURIComponent); page = page.split("?")[0];
  const autorise = PAGES.filter(p => p[3].includes(MOI.role)).map(p => p[0]);
  if (page === "vente") page = autorise.includes("ventes") ? "vente" : "";
  if (page !== "vente" && !autorise.includes(page)) page = autorise[0];
  menu(page === "vente" ? "ventes" : page); arreterCamera();
  V.innerHTML = '<p class="charge">Chargement…</p>';
  try { await ({ accueil: vAccueil, caisse: vCaisse, ventes: vVentes, vente: vVente, credits: vCredits, stock: vStock, produits: vProduits, depenses: vDepenses, associes: vAssocies, rapports: vRapports, reglages: vReglages })[page](arg); }
  catch (e) { console.error(e); V.innerHTML = `<div class="card"><b>Une erreur est survenue.</b><p class="muted">${esc(e.message || e)}</p></div>`; }
  window.scrollTo(0, 0);
}

// ---------- donnees ----------
const ventesDepuis = async (deb, fin) => (await getDocs(fin ? query(collection(db, "ventes"), where("date", ">=", deb), where("date", "<", fin)) : query(collection(db, "ventes"), where("date", ">=", deb)))).docs.map(d => ({ id: d.id, ...d.data() }));
const toutes = async col => (await getDocs(collection(db, col))).docs.map(d => ({ id: d.id, ...d.data() }));
const actives = vs => vs.filter(v => v.statut !== "annulee");
const coutVente = v => (v.lignes || []).reduce((s, l) => s + (revient(l.code) ?? 0) * (l.qte || 1), 0);
const sansCout = v => (v.lignes || []).some(l => revient(l.code) === null);

// =====================================================================  TABLEAU DE BORD (associes)
async function vAccueil(arg) {
  const cur = cleMois(aujourdhui()), k = /^\d{4}-\d{2}$/.test(arg) ? arg : cur;
  let deb12 = k; for (let i = 0; i < 11; i++) deb12 = moisPrecedent(deb12);
  const [vs12, dep, app, tousCredits] = await Promise.all([ventesDepuis(deb12 + "-01", moisSuivant(k) + "-01"), toutes("depenses"), toutes("apports"),
    getDocs(query(collection(db, "ventes"), where("reste", ">", 0)))]);
  const vm = actives(vs12.filter(v => cleMois(v.date) === k));
  const ca = vm.reduce((s, v) => s + v.total, 0), enc = vm.reduce((s, v) => s + (v.paye || 0), 0), cout = vm.reduce((s, v) => s + coutVente(v), 0);
  const marge = ca - cout, depM = dep.filter(d => cleMois(d.date) === k).reduce((s, d) => s + d.montant, 0);
  const reste = tousCredits.docs.map(d => d.data()).filter(v => v.statut !== "annulee").reduce((s, v) => s + v.reste, 0);
  const totApp = app.reduce((s, a) => s + a.montant, 0), totDep = dep.reduce((s, d) => s + d.montant, 0);
  const encTotal = (await getDocs(collection(db, "ventes"))).docs.map(d => d.data()).filter(v => v.statut !== "annulee").reduce((s, v) => s + (v.paye || 0), 0);
  const tresor = totApp - totDep + encTotal;
  const fixes = (CFG.charges_fixes || []).reduce((s, c) => s + (+c.montant || 0), 0);
  const nbArt = vm.reduce((s, v) => s + v.lignes.reduce((a, l) => a + (l.qte || 1), 0), 0), margeU = nbArt ? marge / nbArt : 0;
  // 12 mois
  const mois = []; for (let m = deb12, i = 0; i < 12; i++, m = moisSuivant(m)) mois.push(m);
  const parM = mois.map(m => { const x = actives(vs12.filter(v => cleMois(v.date) === m)); return { m, ca: x.reduce((s, v) => s + v.total, 0), enc: x.reduce((s, v) => s + (v.paye || 0), 0) }; });
  const mx = Math.max(1, ...parM.map(x => x.ca));
  // repartitions du mois
  const grp = (f, val) => { const o = {}; for (const v of vm) for (const [kk, x] of f(v)) o[kk] = (o[kk] || 0) + x; return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const parProd = grp(v => v.lignes.map(l => [l.code, (l.qte || 1)])), parVend = grp(v => [[v.vendeur || "—", v.total]]), parPays = grp(v => [[v.pays || "—", v.total]]);
  const alertes = enVente().filter(p => p.seuil > 0 && stockDe(p.code) <= p.seuil);
  const hb = (rows, fmt, max) => rows.length ? rows.slice(0, 7).map(([n, x]) => `<div class="hbar"><span>${esc(n)}</span><div class="barre"><i class="p" style="width:${x / max * 100}%"></i></div><b>${fmt(x)}</b></div>`).join("") : '<p class="muted">Aucune vente sur ce mois.</p>';
  const moisOpt = []; for (let m = cur, i = 0; i < 24; i++, m = moisPrecedent(m)) moisOpt.push(m);

  V.innerHTML = entete("Tableau de bord", "Vue d'ensemble pour les associés. Montants en francs CFA.",
    `<select id="selM" style="width:auto">${moisOpt.map(m => `<option value="${m}" ${m === k ? "selected" : ""}>${moisDe(m)}</option>`).join("")}</select><a class="btn vif" href="#/caisse">${I("caisse")} Caisse</a>`) +
  (rapportDu ? `<div class="alerte info" style="margin:0 0 16px">${I("rapports")}<div>Le rapport financier de <b>${moisDe(rapportDu)}</b> doit être téléchargé. <a href="#/rapports"><b>Ouvrir les rapports</b></a></div></div>` : "") +
  `<div class="grille g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic">${I("ventes")}</div><div><span>Chiffre d'affaires</span><b>${F(ca)}</b><span>${vm.length} vente${vm.length > 1 ? "s" : ""} · ${nbArt} article${nbArt > 1 ? "s" : ""}</span></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ok")}</div><div><span>Encaissé</span><b>${F(enc)}</b><span>${ca ? nf(enc / ca * 100) + " % du CA" : ""}</span></div></div>
    <div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Marge brute estimée</span><b class="${marge < 0 ? "neg" : ""}">${F(marge)}</b><span>${ca ? nf(marge / ca * 100) + " % du CA" : ""}${vm.some(sansCout) ? " · coûts incomplets" : ""}</span></div></div>
    <div class="card kpi"><div class="ic rouge">${I("depenses")}</div><div><span>Dépenses du mois</span><b>${F(depM)}</b><span>Charges fixes prévues : ${F(fixes)}</span></div></div>
  </div>
  <div class="grille g2" style="margin-bottom:16px">
    <div class="card"><div class="h">Ventes sur 12 mois <small><span style="color:var(--vert)">■</span> encaissé · <span style="color:var(--energie)">■</span> à encaisser</small></div>
      <div class="graph">${parM.map(x => `<div class="col" title="${moisDe(x.m)} : ${F(x.ca)} (encaissé ${F(x.enc)})"><span class="v">${x.ca ? nf(x.ca / 1000) + "k" : ""}</span><div class="b" style="height:${x.ca / mx * 150}px"><div class="b enc" style="height:${x.ca ? x.enc / x.ca * 100 : 0}%"></div></div><small style="${x.m === k ? "color:var(--ink);font-weight:800" : ""}">${moisCourt(x.m)}</small></div>`).join("")}</div></div>
    <div class="pile">
      <div class="card"><div class="h">Trésorerie estimée <small>depuis le début</small></div><div class="gros ${tresor < 0 ? "neg" : ""}">${F(tresor)}</div>
        <dl class="infos" style="display:grid;grid-template-columns:1fr auto;gap:6px 12px;margin:12px 0 0;font-size:14px"><dt>Apports des associés</dt><dd style="margin:0;text-align:right"><b>+ ${F(totApp)}</b></dd><dt>Ventes encaissées</dt><dd style="margin:0;text-align:right"><b>+ ${F(encTotal)}</b></dd><dt>Dépenses</dt><dd style="margin:0;text-align:right"><b>− ${F(totDep)}</b></dd><dt>Reste à encaisser (crédits)</dt><dd style="margin:0;text-align:right"><a href="#/credits"><b>${F(reste)}</b></a></dd></dl></div>
      <div class="card"><div class="h">Seuil de rentabilité</div>${margeU > 0 ? `<p style="margin:0">Pour couvrir <b>${F(fixes)}</b> de charges fixes par mois, il faut vendre environ <b class="gros" style="font-size:22px">${nf(Math.ceil(fixes / margeU))}</b> articles par mois, à la marge moyenne de ce mois (${F(margeU)} par article).</p><div class="barre" style="margin-top:12px"><i class="p" style="width:${Math.min(100, nbArt / Math.ceil(fixes / margeU) * 100)}%"></i></div><p class="muted" style="margin:6px 0 0">${nbArt} vendus ce mois.</p>` : '<p class="muted" style="margin:0">Renseignez les coûts des produits (Produits et prix) pour calculer la marge et le seuil.</p>'}</div>
    </div>
  </div>
  <div class="grille g3">
    <div class="card"><div class="h">Produits vendus <small>${moisDe(k)}</small></div>${hb(parProd.map(([c, n]) => [P[c]?.nom || c, n]), x => nf(x), Math.max(1, ...parProd.map(x => x[1])))}</div>
    <div class="card"><div class="h">Par vendeur</div>${hb(parVend, F, Math.max(1, ...parVend.map(x => x[1])))}<div class="h" style="margin-top:16px">Par pays</div>${hb(parPays, F, Math.max(1, ...parPays.map(x => x[1])))}</div>
    <div class="card"><div class="h">Alertes de stock <a class="btn ghost petit" href="#/stock">Stock</a></div>${alertes.length ? alertes.map(p => `<div class="hbar" style="grid-template-columns:1fr auto"><span>${esc(p.nom)}</span><span class="puce rouge">${stockDe(p.code)} / seuil ${p.seuil}</span></div>`).join("") : '<p class="muted" style="margin:0">Aucun produit sous son seuil d\'alerte.</p>'}</div>
  </div>`;
  $("selM").onchange = e => go("#/accueil/" + e.target.value);
}

// =====================================================================  CAISSE
let PANIER = [], MODE = null, filtreCat = "";
async function vCaisse() {
  const ph = await photos(); const emps = CFG.emplacements; if (!emps.includes(MEM.emp)) MEM.emp = CFG.emplacement_defaut || emps[0];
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
  <div class="card panier"><div class="tete"><b style="font-size:17px">Vente en cours</b><button class="lien" id="bVider">Vider</button></div>
    <div class="lignes" id="lignes"></div>
    <div class="total" id="zoneTotal">
      <div class="t"><span>Total</span><b id="tot">0 F</b></div>
      <div class="modes" id="modes">${CFG.modes.map(m => `<button data-m="${esc(m)}" class="${m === MODE ? "on" : ""}">${esc(m)}</button>`).join("")}</div>
      <div class="champs" style="grid-template-columns:1fr 1fr;gap:10px">
        <label>Montant reçu<input id="recu" inputmode="numeric" placeholder="= total"></label>
        <label>Pays<select id="pays">${CFG.pays.map(p => `<option ${p === (MEM.pays || CFG.pays[0]) ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        <label>Client<input id="cli" placeholder="Nom (facultatif)" autocomplete="off"></label>
        <label>Téléphone<input id="tel" inputmode="tel" placeholder="Pour le reçu WhatsApp" autocomplete="off"></label>
      </div>
      <div class="rendu" id="rendu"></div>
      <button class="vif" id="bEnc" style="width:100%;min-height:58px;margin-top:14px;font-size:18px">${I("ok")} Encaisser</button>
    </div></div></div><button id="flot" hidden><span id="flotN"></span><span id="flotT"></span></button>`;
  $("flot").onclick = () => $("zoneTotal").scrollIntoView({ behavior: "smooth", block: "start" });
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
  $("bVider").onclick = () => { PANIER = []; dessinerPanier(); };
  $("ser").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); ajouterSerie($("ser").value); } });
  $("bScan").onclick = () => scanner(s => ajouterSerie(s));
  $("lignes").addEventListener("click", e => { const b = e.target.closest("[data-q]"); if (!b) return; const l = PANIER[+b.dataset.i]; l.qte += +b.dataset.q; if (l.qte <= 0 || l.serie) PANIER.splice(+b.dataset.i, 1); dessinerPanier(); });
  $("lignes").addEventListener("change", e => { const x = e.target.closest("[data-pu]"); if (x) { PANIER[+x.dataset.pu].pu = num(x.value) ?? 0; dessinerPanier(); } });
  $("bEnc").onclick = encaisser;
}
function ajouter(code, serieN) {
  const p = P[code]; if (!p) return;
  const l = !serieN && PANIER.find(x => x.code === code && !x.serie);
  if (l) l.qte++; else PANIER.push({ code, nom: p.nom, qte: 1, pu: +p.prix_vente || 0, serie: serieN || null, garantie_mois: +p.garantie_mois || 0 });
  dessinerPanier();
}
async function ajouterSerie(txt) {
  const s = serie(txt); if (!s) return toast("Numéro de série invalide (ex. 10K-2612-001).", 1);
  if (PANIER.some(l => l.serie === s.serie)) return toast("Ce pack est déjà dans la vente.", 1);
  const pk = await getDoc(doc(db, "packs", s.serie));
  if (!pk.exists()) return toast(s.serie + " n'est pas enregistré à l'atelier.", 1);
  if (pk.data().statut === "vendu") return toast(s.serie + " est déjà vendu (vente " + (pk.data().vente || "?") + ").", 1);
  const prod = Object.values(P).find(p => p.lien_atelier === s.modele && p.en_vente !== false) || P[s.modele];
  if (!prod) return toast("Aucun produit lié au modèle " + s.modele + ".", 1);
  ajouter(prod.code, s.serie); if ($("ser")) $("ser").value = ""; toast(s.serie + " ajouté.");
}
function dessinerPanier() {
  const tot = PANIER.reduce((s, l) => s + l.qte * l.pu, 0);
  $("lignes").innerHTML = PANIER.length ? PANIER.map((l, i) => `<div class="ligne"><div><div class="n">${esc(l.nom)}</div>${l.serie ? `<div class="s">${esc(l.serie)}</div>` : ""}</div><b>${F(l.qte * l.pu)}</b>
    <div class="qte"><button data-q="-1" data-i="${i}" aria-label="Moins">−</button><b>${l.qte}</b>${l.serie ? "" : `<button data-q="1" data-i="${i}" aria-label="Plus">+</button>`}</div>
    <label class="qte" style="font-weight:500;color:var(--soft)">prix <input data-pu="${i}" inputmode="numeric" value="${l.pu}"></label></div>`).join("")
    : `<div class="vide" style="padding:24px 0">${I("caisse")}<b>Panier vide</b>Touchez un produit ou scannez un QR.</div>`;
  $("tot").textContent = F(tot);
  const nArt = PANIER.reduce((s, l) => s + l.qte, 0); $("flot").hidden = !nArt; $("flotN").textContent = `Panier · ${nArt} article${nArt > 1 ? "s" : ""}`; $("flotT").textContent = F(tot) + " ›";
  const r = num($("recu").value), e = $("rendu");
  if (!PANIER.length || r === null) { e.className = "rendu"; e.innerHTML = ""; }
  else if (r >= tot) { e.className = "rendu"; e.innerHTML = `<span>Monnaie à rendre</span><b>${F(r - tot)}</b>`; }
  else { e.className = "rendu credit"; e.innerHTML = `<span>Paiement partiel : reste à solder</span><b>${F(tot - r)}</b>`; }
}
async function encaisser() {
  if (!PANIER.length) return toast("Le panier est vide.", 1);
  const tot = PANIER.reduce((s, l) => s + l.qte * l.pu, 0), r = num($("recu").value), paye = r === null ? tot : Math.min(r, tot), reste = tot - paye;
  const cli = { nom: $("cli").value.trim(), tel: $("tel").value.trim() };
  if (reste > 0 && !cli.nom) return toast("Vente à crédit : indiquez le nom du client.", 1);
  $("bEnc").disabled = true;
  const now = new Date(), date = aujourdhui(), aamm = date.slice(2, 4) + date.slice(5, 7), emp = MEM.emp;
  const lignes = PANIER.map(l => ({ code: l.code, nom: l.nom, qte: l.qte, pu: l.pu, serie: l.serie, garantie_mois: l.garantie_mois }));
  try {
    const v = await runTransaction(db, async tx => {
      const cr = doc(db, "compteurs", "ventes"), cs = await tx.get(cr);
      const codes = [...new Set(lignes.map(l => l.code))], ss = await Promise.all(codes.map(c => tx.get(doc(db, "stocks", c))));
      const series = lignes.filter(l => l.serie).map(l => l.serie), ps = await Promise.all(series.map(s => tx.get(doc(db, "packs", s))));
      for (const p of ps) if (!p.exists() || p.data().statut === "vendu") throw new Error(p.id + " n'est plus disponible.");
      const n = cs.exists() && cs.data().aamm === aamm ? cs.data().n + 1 : 1, id = "V-" + aamm + "-" + String(n).padStart(4, "0");
      const v = { num: id, date, le: now.toISOString(), vendeur: MOI.nom, vendeur_uid: MOI.uid, emplacement: emp, pays: $("pays").value, client: cli, lignes, total: tot,
        paiements: paye > 0 ? [{ le: now.toISOString(), mode: MODE, montant: paye, recu: r ?? paye, par: MOI.nom }] : [], paye, reste, statut: reste > 0 ? "credit" : "payee", source: "caisse" };
      tx.set(cr, { aamm, n }); tx.set(doc(db, "ventes", id), v);
      codes.forEach((c, i) => { const q = { ...(ss[i].exists() ? ss[i].data().q || {} : {}) }; q[emp] = (q[emp] || 0) - lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0); tx.set(doc(db, "stocks", c), { q }); STK[c] = { q };
        tx.set(doc(db, "mouvements", id + "-" + c), { date, le: now.toISOString(), code: c, emplacement: emp, qte: -lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0), type: "vente", ref: id, par: MOI.nom }); });
      for (const s of series) tx.update(doc(db, "packs", s), { statut: "vendu", vendu_le: date, vente: id, modifie_le: now.toISOString() });
      return v;
    });
    PANIER = []; $("recu").value = ""; $("cli").value = ""; $("tel").value = ""; dessinerPanier();
    toast("Vente " + v.num + " enregistrée."); recu(v);
  } catch (err) { toast("Échec : " + err.message, 1); }
  $("bEnc").disabled = false;
}

// ---------- recu / facture ----------
const finGarantie = (v, l) => { if (!l.garantie_mois) return ""; const d = new Date(v.date + "T12:00"); d.setMonth(d.getMonth() + l.garantie_mois); return d.toLocaleDateString("fr-FR"); };
function htmlTicket(v) {
  const rendu = v.paiements?.[0] && v.paiements[0].recu > v.paiements[0].montant ? v.paiements[0].recu - v.paiements[0].montant : 0;
  return `<div class="ticket"><div class="c"><h1>GREENBRIDGE</h1><div>${esc(CFG.slogan)}</div><div>${esc(CFG.adresse)}</div><div>Tél. ${esc(CFG.tel)}</div>${CFG.rccm ? `<div>RCCM ${esc(CFG.rccm)}</div>` : ""}${CFG.cc ? `<div>N° CC ${esc(CFG.cc)}</div>` : ""}</div><hr>
  <div>Reçu <b>${esc(v.num)}</b></div><div>${new Date(v.le || v.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${esc(v.vendeur)}</div>${v.client?.nom ? `<div>Client : ${esc(v.client.nom)}</div>` : ""}<hr>
  <table style="width:100%">${v.lignes.map(l => `<tr><td colspan="2">${esc(l.nom)}${l.serie ? `<br>N° ${esc(l.serie)}` : ""}</td></tr><tr><td>${l.qte} × ${nf(l.pu)}</td><td class="r">${nf(l.qte * l.pu)}</td></tr>`).join("")}</table><hr>
  <table style="width:100%"><tr><td class="gt">TOTAL</td><td class="r gt">${nf(v.total)} F</td></tr>
  ${(v.paiements || []).map(p => `<tr><td>${esc(p.mode)}</td><td class="r">${nf(p.recu ?? p.montant)}</td></tr>`).join("")}
  ${rendu ? `<tr><td>Rendu</td><td class="r">${nf(rendu)}</td></tr>` : ""}${v.reste > 0 ? `<tr><td><b>RESTE À PAYER</b></td><td class="r"><b>${nf(v.reste)} F</b></td></tr>` : ""}</table>
  ${v.lignes.some(l => l.garantie_mois) ? `<hr>${v.lignes.filter(l => l.garantie_mois).map(l => `<div>Garantie ${esc(l.nom)}${l.serie ? " " + esc(l.serie) : ""} : jusqu'au ${finGarantie(v, l)}</div>`).join("")}` : ""}
  <hr><div class="c">${esc(CFG.pied)}</div><div class="c">${esc(CFG.site)} · WhatsApp ${esc(CFG.tel)}</div></div>`;
}
function htmlFacture(v) {
  return `<div class="facture"><div class="en"><div><h1>GREENBRIDGE</h1><div style="color:#666;font-size:11px;letter-spacing:.3em">TECHNOLOGIES</div><div style="margin-top:8px">${esc(CFG.adresse)}<br>Tél. ${esc(CFG.tel)} · ${esc(CFG.site)}${CFG.rccm ? `<br>RCCM ${esc(CFG.rccm)}` : ""}${CFG.cc ? ` · N° CC ${esc(CFG.cc)}` : ""}</div></div>
  <div style="text-align:right"><div style="font:900 20px Archivo,Arial;color:#0F3B2A">FACTURE</div><div>N° <b>${esc(v.num)}</b></div><div>Date : ${dateFr(v.date)}</div><div>Vendeur : ${esc(v.vendeur)}</div></div></div>
  <div style="margin-bottom:14px"><b>Client :</b> ${esc(v.client?.nom || "Client comptoir")}${v.client?.tel ? " · " + esc(v.client.tel) : ""}</div>
  <table style="width:100%"><thead><tr><th>Désignation</th><th>N° de série</th><th>Garantie</th><th style="text-align:right">Qté</th><th style="text-align:right">Prix unitaire</th><th style="text-align:right">Total</th></tr></thead><tbody>
  ${v.lignes.map(l => `<tr><td>${esc(l.nom)}</td><td>${esc(l.serie || "")}</td><td>${l.garantie_mois ? "jusqu'au " + finGarantie(v, l) : ""}</td><td style="text-align:right">${l.qte}</td><td style="text-align:right">${F(l.pu)}</td><td style="text-align:right">${F(l.qte * l.pu)}</td></tr>`).join("")}</tbody></table>
  <table class="tot"><tr><td>Total</td><td style="text-align:right"><b>${F(v.total)}</b></td></tr><tr><td>Payé</td><td style="text-align:right">${F(v.paye)}</td></tr><tr><td><b>Reste à payer</b></td><td style="text-align:right"><b>${F(v.reste)}</b></td></tr></table>
  <p style="margin-top:24px;font-size:12px;color:#555">${(v.paiements || []).map(p => `${dateFr(p.le.slice(0, 10))} : ${esc(p.mode)} ${F(p.montant)}`).join(" · ")}</p>
  <p style="margin-top:30px;font-size:12px;color:#555;border-top:1px solid #ddd;padding-top:10px">${esc(CFG.pied)} Montants en francs CFA.</p></div>`;
}
function imprimer(html) { $("impr").innerHTML = html; setTimeout(() => window.print(), 50); }
function recu(v) {
  const d = fenetre(`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><h2 style="margin:0">${v.reste > 0 ? "Vente à crédit" : "Vente encaissée"} · ${esc(v.num)}</h2>${puceStatut(v.statut)}</div>
    <div class="apercu">${htmlTicket(v)}</div>
    <div class="pied"><button class="ghost" id="bWa">${I("wa")} WhatsApp</button><button class="ghost" id="bA4">${I("impr")} Facture A4</button><button id="bTk">${I("impr")} Imprimer le reçu</button><button class="vif" data-fermer>Nouvelle vente</button></div>`);
  d.querySelector("#bTk").onclick = () => imprimer(htmlTicket(v));
  d.querySelector("#bA4").onclick = () => imprimer(htmlFacture(v));
  d.querySelector("#bWa").onclick = () => {
    const t = `${CFG.nom}\nReçu ${v.num} du ${dateFr(v.date)}\n${v.lignes.map(l => `${l.qte} × ${l.nom}${l.serie ? " (" + l.serie + ")" : ""} : ${nf(l.qte * l.pu)} F`).join("\n")}\nTotal : ${nf(v.total)} F${v.reste > 0 ? `\nReste à payer : ${nf(v.reste)} F` : ""}\n${v.lignes.filter(l => l.garantie_mois).map(l => `Garantie ${l.nom} jusqu'au ${finGarantie(v, l)}`).join("\n")}\nMerci ! ${CFG.site}`;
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
  `<div class="card"><div class="filtres">
    <label>Rechercher<input id="q" value="${esc(fV.q)}" placeholder="N° de vente, client, produit, n° de série…"></label>
    <label>Mois<select id="fm"><option value="tout" ${fV.mois === "tout" ? "selected" : ""}>Tout l'historique</option>${moisOpt.map(m => `<option value="${m}" ${fV.mois === m ? "selected" : ""}>${moisDe(m)}</option>`).join("")}</select></label>
    <label>Vendeur<select id="fv"><option value="">Tous</option>${vendeurs.map(x => `<option ${fV.vendeur === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    <label>Statut<select id="fs"><option value="">Tous</option>${Object.entries(STATUTS).map(([k, [t]]) => `<option value="${k}" ${fV.statut === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
  </div><div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Produits</th><th>Vendeur</th><th>Statut</th><th class="d">Total</th><th class="d">Payé</th><th class="d">Reste</th></tr></thead><tbody id="lv"></tbody></table></div></div>`;
  let sel = [];
  const dessiner = () => {
    fV = { mois: $("fm").value, vendeur: $("fv").value, statut: $("fs").value, q: $("q").value.trim() }; const q = fV.q.toLowerCase();
    sel = vs.filter(v => (!fV.vendeur || v.vendeur === fV.vendeur) && (!fV.statut || v.statut === fV.statut) && (!q || [v.num, v.client?.nom, v.client?.tel, v.commentaire, ...v.lignes.map(l => l.nom + " " + (l.serie || ""))].join(" ").toLowerCase().includes(q)));
    const a = actives(sel);
    $("lv").innerHTML = sel.map(v => `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num || v.id)}</b></td><td>${dateFr(v.date)}</td><td>${esc(v.client?.nom || (v.source === "import" ? v.commentaire : "") || "—")}</td><td style="white-space:normal;min-width:180px">${esc(v.lignes.map(l => (l.qte > 1 ? l.qte + " × " : "") + l.nom).join(", "))}</td><td>${esc(v.vendeur || "")}</td><td>${puceStatut(v.statut)}</td><td class="d">${F(v.total)}</td><td class="d">${F(v.paye)}</td><td class="d ${v.reste > 0 && v.statut !== "annulee" ? "neg" : ""}">${v.reste > 0 ? F(v.reste) : "—"}</td></tr>`).join("")
      + (sel.length ? `<tr class="totaux"><td colspan="6">${a.length} vente${a.length > 1 ? "s" : ""} (hors annulées)</td><td class="d">${F(a.reduce((s, v) => s + v.total, 0))}</td><td class="d">${F(a.reduce((s, v) => s + v.paye, 0))}</td><td class="d">${F(a.reduce((s, v) => s + v.reste, 0))}</td></tr>` : `<tr><td colspan="9" class="muted">Aucune vente.</td></tr>`);
  };
  dessiner();
  for (const k of ["q", "fv", "fs"]) $(k).addEventListener("input", dessiner);
  $("fm").onchange = () => { fV.mois = $("fm").value; afficher(); };
  $("bX").onclick = () => classeur("GreenBridge_ventes_" + (fV.mois || "tout"), feuillesVentes(sel));
}
async function vVente(id) {
  const s = await getDoc(doc(db, "ventes", id)); if (!s.exists()) { V.innerHTML = entete("Vente introuvable") + `<a class="btn ghost" href="#/ventes">${I("retour")} Ventes</a>`; return; }
  const v = { id, ...s.data() }, cout = A() ? coutVente(v) : null;
  V.innerHTML = entete(`Vente ${esc(v.num || id)}`, `${dateFr(v.date)} · ${esc(v.vendeur || "")} · ${esc(v.emplacement || v.pays || "")}${v.source === "import" ? " · historique Excel" : ""}`,
    `<a class="btn ghost" href="#/ventes">${I("retour")} Ventes</a><button class="ghost" id="bTk">${I("impr")} Reçu</button><button class="ghost" id="bA4">${I("impr")} Facture A4</button>`) +
  `<div class="grille g2"><div class="card"><div class="h">Détail ${puceStatut(v.statut)}</div>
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
    await runTransaction(db, async tx => {
      const codes = [...new Set(v.lignes.map(l => l.code))], ss = await Promise.all(codes.map(c => tx.get(doc(db, "stocks", c))));
      const emp = v.emplacement || CFG.emplacement_defaut;
      if (v.source !== "import") codes.forEach((c, i) => { const q = { ...(ss[i].exists() ? ss[i].data().q || {} : {}) }; const n = v.lignes.filter(l => l.code === c).reduce((s, l) => s + l.qte, 0); q[emp] = (q[emp] || 0) + n; tx.set(doc(db, "stocks", c), { q }); STK[c] = { q };
        tx.set(doc(db, "mouvements", v.id + "-ANN-" + c), { date: aujourdhui(), le: new Date().toISOString(), code: c, emplacement: emp, qte: n, type: "annulation", ref: v.id, par: MOI.nom }); });
      for (const l of v.lignes.filter(l => l.serie)) tx.update(doc(db, "packs", l.serie), { statut: "stock", vendu_le: null, vente: null });
      tx.update(doc(db, "ventes", v.id), { statut: "annulee", annulee_le: new Date().toISOString(), annulee_par: MOI.nom });
    });
    toast("Vente annulée."); afficher();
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

// =====================================================================  A ENCAISSER (credits et commandes)
async function vCredits() {
  const vs = actives((await getDocs(query(collection(db, "ventes"), where("reste", ">", 0)))).docs.map(d => ({ id: d.id, ...d.data() }))).sort((a, b) => a.date.localeCompare(b.date));
  const tot = vs.reduce((s, v) => s + v.reste, 0), parV = {}; for (const v of vs) parV[v.vendeur || "—"] = (parV[v.vendeur || "—"] || 0) + v.reste;
  V.innerHTML = entete("À encaisser", "Ventes à crédit, acomptes et commandes pas encore soldées.") +
  `<div class="grille g4" style="margin-bottom:16px"><div class="card kpi"><div class="ic rouge">${I("credits")}</div><div><span>Total à encaisser</span><b>${F(tot)}</b><span>${vs.length} vente${vs.length > 1 ? "s" : ""}</span></div></div>
    ${Object.entries(parV).map(([n, x]) => `<div class="card kpi"><div class="avatar" style="width:44px;height:44px">${esc(n.slice(0, 1))}</div><div><span>Suivi par ${esc(n)}</span><b>${F(x)}</b></div></div>`).join("")}</div>
  <div class="card">${vs.length ? `<div class="scroll"><table><thead><tr><th>N°</th><th>Date</th><th>Client / note</th><th>Produits</th><th>Vendeur</th><th>Statut</th><th class="d">Total</th><th class="d">Reste</th><th></th></tr></thead><tbody>
    ${vs.map(v => { const j = Math.floor((Date.now() - new Date(v.date + "T12:00")) / 864e5); return `<tr class="clic" data-href="#/vente/${esc(v.id)}"><td><b>${esc(v.num || v.id)}</b></td><td>${dateFr(v.date)}<br><span class="muted ${j > 30 ? "neg" : ""}">il y a ${j} j</span></td><td>${esc(v.client?.nom || v.commentaire || "—")}${v.client?.tel ? `<br><span class="muted">${esc(v.client.tel)}</span>` : ""}</td><td style="white-space:normal">${esc(v.lignes.map(l => l.nom).join(", "))}</td><td>${esc(v.vendeur || "")}</td><td>${puceStatut(v.statut)}</td><td class="d">${F(v.total)}</td><td class="d neg"><b>${F(v.reste)}</b></td><td><button class="vif petit" data-pay="${esc(v.id)}">Encaisser</button></td></tr>`; }).join("")}</tbody></table></div>`
    : vide("ok", "Rien à encaisser", "Toutes les ventes sont soldées.")}</div>`;
  V.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => paiement(vs.find(v => v.id === b.dataset.pay)));
}

// =====================================================================  STOCK
async function vStock() {
  const emps = CFG.emplacements, prods = tri(P).filter(p => p.en_vente !== false && (p.prix_vente > 0 || STK[p.code]));
  const mv = (await getDocs(query(collection(db, "mouvements"), orderBy("le", "desc"), limit(40)))).docs.map(d => d.data());
  const val = A() ? prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)) * (revient(p.code) || 0), 0) : 0;
  const valV = prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)) * (+p.prix_vente || 0), 0);
  V.innerHTML = entete("Stock des produits finis", "Quantités par point de vente. Les packs montés à l'atelier entrent ici automatiquement ; chaque vente les retire.",
    `<button class="ghost" id="bInv">${I("inventaire")} Inventaire</button><button class="ghost" id="bTr">${I("transfert")} Transfert</button><button class="vif" id="bEnt">${I("plus")} Entrée de stock</button>`) +
  `<div class="grille g4" style="margin-bottom:16px"><div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Articles en stock</span><b>${nf(prods.reduce((s, p) => s + Math.max(0, stockDe(p.code)), 0))}</b></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ventes")}</div><div><span>Valeur au prix de vente</span><b>${F(valV)}</b></div></div>
    ${A() ? `<div class="card kpi"><div class="ic or">${I("produits")}</div><div><span>Valeur au prix de revient</span><b>${F(val)}</b><span>Argent immobilisé</span></div></div>` : ""}</div>
  <div class="card" style="margin-bottom:16px"><div class="scroll"><table><thead><tr><th>Produit</th>${emps.map(e => `<th class="d">${esc(e)}</th>`).join("")}<th class="d">Total</th><th class="d">Seuil</th></tr></thead><tbody>
    ${prods.map(p => { const t = stockDe(p.code); return `<tr><td><b>${esc(p.nom)}</b><br><span class="muted">${esc(p.categorie || "")}</span></td>${emps.map(e => `<td class="d ${stockDe(p.code, e) < 0 ? "neg" : ""}">${stockDe(p.code, e) || "—"}</td>`).join("")}<td class="d"><b>${t}</b></td><td class="d">${p.seuil ? (t <= p.seuil ? `<span class="puce rouge">${p.seuil}</span>` : p.seuil) : "—"}</td></tr>`; }).join("") || `<tr><td class="muted">Aucun produit.</td></tr>`}
  </tbody></table></div><p class="muted" style="margin:12px 0 0">Un chiffre négatif veut dire que des ventes ont été faites avant l'entrée du stock : faites un inventaire pour corriger.</p></div>
  <div class="card"><div class="h">Derniers mouvements</div>${mv.length ? `<div class="scroll"><table><tbody>${mv.map(m => `<tr><td>${dateFr(m.date)}</td><td><b>${esc(P[m.code]?.nom || m.code)}</b></td><td>${esc(m.emplacement)}</td><td><span class="puce ${m.qte < 0 ? "or" : ""}">${esc({ vente: "Vente", entree: "Entrée", atelier: "Atelier", transfert: "Transfert", inventaire: "Inventaire", annulation: "Annulation" }[m.type] || m.type)}</span></td><td class="d"><b class="${m.qte < 0 ? "neg" : "pos"}">${m.qte > 0 ? "+" : ""}${m.qte}</b></td><td class="muted">${esc(m.ref || m.note || "")} · ${esc(m.par || "")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="muted">Aucun mouvement.</p>'}</div>`;
  const optP = prods.map(p => `<option value="${esc(p.code)}">${esc(p.nom)}</option>`).join(""), optE = sel => emps.map(e => `<option ${e === sel ? "selected" : ""}>${esc(e)}</option>`).join("");
  const formStock = (type) => {
    const t = { entree: ["Entrée de stock", "Réception d'une commande, retour fournisseur, produits terminés hors atelier…"], transfert: ["Transfert", "Déplacer des produits d'un point de vente à un autre."], inventaire: ["Inventaire", "Indiquez la quantité réellement comptée : l'écart est enregistré."] }[type];
    const d = fenetre(`<h2>${t[0]}</h2><p class="muted" style="margin:0 0 14px">${t[1]}</p><form id="fS"><div class="champs">
      <label class="large">Produit<select name="code">${optP}</select></label>
      ${type === "transfert" ? `<label>De<select name="de">${optE(MEM.emp)}</select></label><label>Vers<select name="vers">${optE(emps.find(e => e !== MEM.emp))}</select></label>` : `<label>Point de vente<select name="emp">${optE(MEM.emp || CFG.emplacement_defaut)}</select></label>`}
      <label>${type === "inventaire" ? "Quantité comptée" : "Quantité"}<input name="qte" inputmode="numeric" required></label><label class="large">Note<input name="note" placeholder="${type === "entree" ? "Commande AliExpress du…" : ""}"></label>
    </div><p class="muted" id="info"></p><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Valider</button></div></form>`);
    const f = d.querySelector("#fS"), info = () => { const e = f.emp?.value || f.de.value; $("info").textContent = `En stock actuellement : ${stockDe(f.code.value, e)} à ${e}.`; };
    f.code.onchange = info; (f.emp || f.de).onchange = info; info();
    f.addEventListener("submit", async ev => {
      ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), q = num(fd.qte); if (q === null || (type !== "inventaire" && q <= 0)) return toast("Quantité invalide.", 1);
      if (type === "transfert" && fd.de === fd.vers) return toast("Choisissez deux points de vente différents.", 1);
      const now = new Date().toISOString(), id = nouvelId("M-");
      await runTransaction(db, async tx => {
        const r = doc(db, "stocks", fd.code), s = await tx.get(r), qq = { ...(s.exists() ? s.data().q || {} : {}) };
        const mvt = (emp, n, k) => tx.set(doc(db, "mouvements", id + k), { date: aujourdhui(), le: now, code: fd.code, emplacement: emp, qte: n, type, note: fd.note, par: MOI.nom });
        if (type === "entree") { qq[fd.emp] = (qq[fd.emp] || 0) + q; mvt(fd.emp, q, ""); }
        if (type === "transfert") { qq[fd.de] = (qq[fd.de] || 0) - q; qq[fd.vers] = (qq[fd.vers] || 0) + q; mvt(fd.de, -q, "a"); mvt(fd.vers, q, "b"); }
        if (type === "inventaire") { const ec = q - (qq[fd.emp] || 0); qq[fd.emp] = q; mvt(fd.emp, ec, ""); }
        tx.set(r, { q: qq }); STK[fd.code] = { q: qq };
      });
      fermer(); toast("Stock mis à jour."); afficher();
    });
  };
  $("bEnt").onclick = () => formStock("entree"); $("bTr").onclick = () => formStock("transfert"); $("bInv").onclick = () => formStock("inventaire");
}

// =====================================================================  PRODUITS ET PRIX (associes)
async function vProduits() {
  const ph = await photos(), prods = tri(P);
  const atelierCodes = prods.filter(p => p.format).map(p => p.code);
  V.innerHTML = entete("Produits et prix", `Prix de revient calculé comme dans votre fichier Excel : (prix d'achat + cellules) × ${nf(CFG.taux, 3)} F/€, puis prix conseillé avec la marge cible.`, `<button class="vif" id="bN">${I("plus")} Nouveau produit</button>`) +
  `<div class="card"><div class="scroll"><table><thead><tr><th></th><th>Produit</th><th class="d">Achat (€)</th><th class="d">Cellules</th><th class="d">Prix de revient</th><th class="d">Prix conseillé</th><th class="d">Prix de vente</th><th class="d">Marge</th><th class="d">Stock</th></tr></thead><tbody>
  ${prods.map(p => { const r = revient(p.code), c = conseille(p.code), m = r && p.prix_vente ? (p.prix_vente - r) : null;
    return `<tr class="clic" data-p="${esc(p.code)}"><td><div class="photo-prod" style="width:44px;height:44px;border-radius:10px;background-image:${ph[p.code] ? `url('${esc(ph[p.code])}')` : "none"}"></div></td>
    <td><b>${esc(p.nom)}</b><br><span class="muted">${esc(p.code)} · ${esc(p.categorie || "")}${p.lien_atelier ? " · atelier " + esc(p.lien_atelier) : ""}${p.en_vente === false ? " · hors vente" : ""}</span></td>
    <td class="d">${C[p.code]?.achat_eur ? nf(C[p.code].achat_eur, 2) + " €" : "—"}</td><td class="d">${C[p.code]?.nb_cellules || "—"}</td><td class="d">${r ? F(r) : "—"}</td><td class="d muted">${c ? F(c) : "—"}</td>
    <td class="d"><b>${p.prix_vente ? F(p.prix_vente) : "—"}</b></td><td class="d">${m !== null ? `<b class="${m < 0 ? "neg" : "pos"}">${nf(m / r * 100)} %</b><br><span class="muted">${F(m)}</span>` : "—"}</td><td class="d">${stockDe(p.code)}</td></tr>`; }).join("")}
  </tbody></table></div><p class="muted" style="margin:12px 0 0">Marge = (prix de vente − prix de revient) ÷ prix de revient, comme la colonne « Marge brut » de votre fichier. Cliquez sur un produit pour le modifier.</p></div>`;
  $("bN").onclick = () => formProduit(null, null, atelierCodes);
  V.querySelectorAll("[data-p]").forEach(x => x.onclick = () => formProduit(P[x.dataset.p], ph[x.dataset.p], atelierCodes));
}
async function reduirePhoto(fichier) {
  const img = await createImageBitmap(fichier);
  for (const hmax of [700, 560, 440]) { const k = Math.min(1, hmax / img.height), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); let url = c.toDataURL("image/webp", .85); if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
    if (url.length < 900000) return url; const jpg = c.toDataURL("image/jpeg", .85); if (jpg.length < 900000) return jpg; }
  throw new Error("photo trop lourde");
}
function formProduit(p, photo, atelierCodes) {
  const e = !!p; p = p || { code: "", nom: "", categorie: "Powerbank", prix_vente: "", garantie_mois: 12, seuil: 5, en_vente: true };
  const c = C[p.code] || { achat_eur: "", nb_cellules: 3, cout_cellule_eur: 0.33, valo_cellule_eur: 1, autres_fcfa: 0, marge: 0.35 };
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
    <label>Alerte stock bas à<input name="seuil" inputmode="numeric" value="${esc(p.seuil ?? "")}"></label>
    <label>Monté à l'atelier sous le code<select name="lien_atelier"><option value="">— non (produit acheté fini)</option>${atelierCodes.filter(x => x !== p.code).map(x => `<option ${p.lien_atelier === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select><span class="aide">Le scan du QR en caisse vend ce produit</span></label>
    <label class="case"><input type="checkbox" name="en_vente" ${p.en_vente !== false ? "checked" : ""}> En vente à la caisse</label>
  </div>
  <h3 style="font-size:15px;margin:22px 0 10px">Prix de revient <span class="muted">(visible uniquement par les associés)</span></h3>
  <div class="champs">
    <label>Prix d'achat moyen (€)<input name="achat_eur" inputmode="decimal" value="${esc(c.achat_eur)}"><span class="aide">Coque + carte, livraison mutualisée incluse</span></label>
    <label>Nombre de cellules<input name="nb_cellules" inputmode="numeric" value="${esc(c.nb_cellules)}"></label>
    <label>Coût réel d'une cellule (€)<input name="cout_cellule_eur" inputmode="decimal" value="${esc(c.cout_cellule_eur)}"><span class="aide">« Cours moyen cellules »</span></label>
    <label>Valorisation cellule pour le prix (€)<input name="valo_cellule_eur" inputmode="decimal" value="${esc(c.valo_cellule_eur)}"></label>
    <label>Autres frais par unité (F)<input name="autres_fcfa" inputmode="numeric" value="${esc(c.autres_fcfa || 0)}"><span class="aide">Emballage, QR, transport…</span></label>
    <label>Marge cible<input name="marge" inputmode="decimal" value="${esc(c.marge)}"><span class="aide">0,35 = 35 %</span></label>
  </div><div class="analyse" id="calc"></div>
  <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif" id="bP">Enregistrer</button></div></form>`);
  const f = d.querySelector("#fP"), t = CFG.taux;
  const calc = () => { const g = k => num(f[k].value) || 0, r = Math.round((g("achat_eur") + g("nb_cellules") * g("cout_cellule_eur")) * t + g("autres_fcfa")), cs = Math.ceil((g("achat_eur") + g("nb_cellules") * g("valo_cellule_eur")) * (1 + g("marge")) * t + g("autres_fcfa")), pv = g("prix_vente");
    $("calc").innerHTML = `<div><b>${F(r)}</b><span>Prix de revient</span></div><div><b>${F(cs)}</b><span>Prix conseillé</span></div><div><b class="${pv - r < 0 ? "neg" : "pos"}">${r ? nf((pv - r) / r * 100) + " %" : "—"}</b><span>Marge au prix de vente</span></div><div><b>${F(pv - r)}</b><span>Gain par unité</span></div>`; };
  f.addEventListener("input", calc); calc();
  f.photo.onchange = () => { const x = f.photo.files[0]; if (x) $("ap").style.backgroundImage = `url('${URL.createObjectURL(x)}')`; };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = new FormData(f), code = String(fd.get("code")).trim().toUpperCase();
    if (!e && P[code]) return toast("Ce code existe déjà.", 1);
    const v = { nom: fd.get("nom").trim(), categorie: fd.get("categorie").trim(), prix_vente: num(fd.get("prix_vente")) || 0, garantie_mois: num(fd.get("garantie_mois")) ?? 12, seuil: num(fd.get("seuil")) || 0,
      lien_atelier: fd.get("lien_atelier") || "", en_vente: !!fd.get("en_vente"), ordre: p.ordre ?? 50 };
    const cv = {}; for (const k of ["achat_eur", "nb_cellules", "cout_cellule_eur", "valo_cellule_eur", "autres_fcfa", "marge"]) cv[k] = num(fd.get(k)) ?? 0;
    $("bP").disabled = true;
    try {
      const x = f.photo.files[0]; if (x) { const u = await reduirePhoto(x); await setDoc(doc(db, "photos", code), { data: u, maj: new Date().toISOString() }); if (PH) PH[code] = u; }
      await setDoc(doc(db, "produits", code), v, { merge: true }); await setDoc(doc(db, "couts", code), cv);
      P[code] = { ...(P[code] || {}), code, ...v }; C[code] = cv; fermer(); toast(v.nom + " enregistré."); afficher();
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
    $("ld").innerHTML = sel.map(r => `<tr><td>${r.date?.startsWith("2025-12-01") && r.source === "import" ? "2025" : dateFr(r.date)}</td><td><span class="puce gris">${esc(r.categorie)}</span></td><td style="white-space:normal">${esc(r.libelle)}</td><td>${esc(r.personne)}</td>${col === "depenses" ? `<td>${esc(r.site || "")}</td>` : ""}<td class="d muted">${r.montant_eur ? nf(r.montant_eur, 2) : ""}</td><td class="d"><b>${F(r.montant)}</b></td><td><button class="ghost petit" data-e="${esc(r.id)}">Modifier</button></td></tr>`).join("")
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
const lignesFinance = (rows, col) => [["Date", "Catégorie", "Libellé", "Personne", "Montant (€)", "Montant (FCFA)", ...(col === "depenses" ? ["Site d'achat"] : []), "Pays"],
  ...rows.map(r => [r.date, r.categorie, r.libelle, r.personne, r.montant_eur || "", r.montant, ...(col === "depenses" ? [r.site || ""] : []), r.pays || ""])];
function formFinance(col, r) {
  const e = !!r; r = r || { date: aujourdhui(), categorie: "", libelle: "", personne: MOI.nom, montant: "", devise: "FCFA", pays: "" };
  const cats = col === "depenses" ? CFG.categories_depenses : CFG.categories_apports;
  const devise = r.montant_eur ? "EUR" : "FCFA", valeur = r.montant_eur || r.montant;
  const d = fenetre(`<h2>${e ? "Modifier" : col === "depenses" ? "Nouvelle dépense" : "Nouvel apport d'associé"}</h2><form id="fF"><div class="champs" style="margin-top:14px">
    <label>Date<input name="date" type="date" value="${esc(r.date)}" required></label>
    <label>Catégorie<input name="categorie" list="lc" value="${esc(r.categorie)}" required><datalist id="lc">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
    <label class="large">Libellé<input name="libelle" value="${esc(r.libelle)}" placeholder="${col === "depenses" ? "Achat coques + accessoires" : "Achat power bank case"}"></label>
    <label>${col === "depenses" ? "Payé par" : "Associé"}<input name="personne" list="la" value="${esc(r.personne)}" required><datalist id="la">${[...CFG.associes, "Caisse société"].map(a => `<option value="${esc(a)}">`).join("")}</datalist></label>
    <label>Montant<input name="valeur" inputmode="decimal" value="${esc(valeur)}" required></label>
    <label>Devise<select name="devise"><option ${devise === "FCFA" ? "selected" : ""}>FCFA</option><option value="EUR" ${devise === "EUR" ? "selected" : ""}>€ (converti)</option></select></label>
    ${col === "depenses" ? `<label>Site d'achat<input name="site" value="${esc(r.site || "")}" placeholder="Aliexpress, Alibaba…"></label>` : ""}
    <label>Pays<input name="pays" value="${esc(r.pays || "")}"></label>
  </div><p class="muted" id="conv"></p><div class="pied">${e ? `<button type="button" class="danger" id="bDel">${I("poubelle")} Supprimer</button>` : ""}<button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  const f = d.querySelector("#fF"), conv = () => { const v = num(f.valeur.value) || 0; $("conv").textContent = f.devise.value === "EUR" ? `= ${F(v * CFG.taux)} (taux ${nf(CFG.taux, 3)})` : ""; };
  f.addEventListener("input", conv); conv();
  if (e) d.querySelector("#bDel").onclick = async () => { if (!confirm("Supprimer cette ligne ?")) return; await deleteDoc(doc(db, col, r.id)); fermer(); toast("Ligne supprimée."); afficher(); };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = Object.fromEntries(new FormData(f)), v = num(fd.valeur); if (!v) return toast("Montant invalide.", 1);
    const o = { date: fd.date, categorie: fd.categorie.trim(), libelle: fd.libelle.trim(), personne: fd.personne.trim(), montant: Math.round(fd.devise === "EUR" ? v * CFG.taux : v), montant_eur: fd.devise === "EUR" ? v : null, pays: fd.pays.trim(), saisi_par: MOI.nom, saisi_le: new Date().toISOString() };
    if (col === "depenses") o.site = fd.site.trim();
    const base = e ? { ...r } : {}; delete base.id;
    await setDoc(doc(db, col, e ? r.id : nouvelId(col === "depenses" ? "D-" : "A-")), { ...base, ...o });
    fermer(); toast("Enregistré."); afficher();
  });
}

// =====================================================================  ASSOCIES
async function vAssocies() {
  const [app, dep, vs] = await Promise.all([toutes("apports"), toutes("depenses"), toutes("ventes")]);
  const va = actives(vs), totApp = app.reduce((s, a) => s + a.montant, 0), totDep = dep.reduce((s, d) => s + d.montant, 0);
  const noms = [...new Set([...CFG.associes, ...app.map(a => a.personne).filter(p => CFG.associes.includes(p))])];
  const st = n => { const a = app.filter(x => x.personne === n).reduce((s, x) => s + x.montant, 0), v = va.filter(x => x.vendeur === n);
    return { a, pct: totApp ? a / totApp * 100 : 0, enc: v.reduce((s, x) => s + (x.paye || 0), 0), attente: v.filter(x => x.statut === "commande").reduce((s, x) => s + x.reste, 0), solder: v.filter(x => x.statut === "credit").reduce((s, x) => s + x.reste, 0), dep: dep.filter(x => x.personne === n).reduce((s, x) => s + x.montant, 0) }; };
  const parAn = {}; for (const a of app) { const k = !a.date ? "?" : a.date.startsWith("2025") ? "2025" : cleMois(a.date); parAn[k] = (parAn[k] || 0) + a.montant; }
  const ks = Object.keys(parAn).sort(), mx = Math.max(1, ...Object.values(parAn));
  V.innerHTML = entete("Espace associés", "Apports, ventes suivies et encaissements de chacun, comme l'onglet « Résumé » de vos fichiers.") +
  `<div class="grille g4" style="margin-bottom:16px">${noms.map(n => { const s = st(n); return `<div class="card assoc"><div class="haut"><div class="avatar">${esc(n.slice(0, 1))}</div><div><b style="font-size:17px">${esc(n)}</b><div class="muted">${nf(s.pct, 1)} % des apports</div></div></div>
    <div class="barre"><i class="p" style="width:${s.pct}%"></i></div>
    <dl><dt>Apports</dt><dd>${F(s.a)}</dd><dt>Dépenses avancées</dt><dd>${F(s.dep)}</dd><dt>Ventes encaissées</dt><dd>${F(s.enc)}</dd><dt>Commandes en attente</dt><dd>${F(s.attente)}</dd><dt>Reste à solder</dt><dd class="${s.solder ? "neg" : ""}">${F(s.solder)}</dd></dl></div>`; }).join("")}</div>
  <div class="grille g2"><div class="card"><div class="h">Bilan des apports</div>
      <div class="analyse"><div><b>${F(totApp)}</b><span>Total des apports</span></div><div><b>${F(totDep)}</b><span>Total des dépenses</span></div><div><b class="${totApp - totDep < 0 ? "neg" : "pos"}">${F(totApp - totDep)}</b><span>Reste (apports − dépenses)</span></div></div>
      ${app.some(a => !CFG.associes.includes(a.personne)) ? `<p class="muted" style="margin:12px 0 0">Inclut aussi : ${[...new Set(app.filter(a => !CFG.associes.includes(a.personne)).map(a => a.personne))].map(p => esc(p) + " " + F(app.filter(a => a.personne === p).reduce((s, a) => s + a.montant, 0))).join(", ")}.</p>` : ""}</div>
    <div class="card"><div class="h">Apports par période</div><div class="graph" style="height:170px">${ks.map(k => `<div class="col" title="${k} : ${F(parAn[k])}"><span class="v">${nf(parAn[k] / 1000)}k</span><div class="b" style="height:${parAn[k] / mx * 130}px"></div><small>${k === "2025" || k === "?" ? (k === "?" ? "sans date" : "2025") : moisCourt(k)}</small></div>`).join("")}</div></div></div>`;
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
  const va = actives(vs), dm = dep.filter(d => cleMois(d.date) === k), am = app.filter(a => cleMois(a.date) === k);
  const ca = va.reduce((s, v) => s + v.total, 0), enc = va.reduce((s, v) => s + v.paye, 0), cout = va.reduce((s, v) => s + coutVente(v), 0);
  const parP = {}; for (const v of va) for (const l of v.lignes) { parP[l.nom] ||= [0, 0]; parP[l.nom][0] += l.qte; parP[l.nom][1] += l.qte * l.pu; }
  const res = [["GreenBridge Technologies · Rapport financier"], ["Mois", moisDe(k)], ["Généré le", new Date().toLocaleString("fr-FR")], ["Par", MOI.nom], [],
    ["VENTES"], ["Nombre de ventes", va.length], ["Chiffre d'affaires (F)", ca], ["Encaissé (F)", enc], ["Coût de revient estimé (F)", cout], ["Marge brute estimée (F)", ca - cout], [],
    ["DÉPENSES ET APPORTS DU MOIS"], ["Dépenses (F)", dm.reduce((s, d) => s + d.montant, 0)], ["Apports des associés (F)", am.reduce((s, a) => s + a.montant, 0)], [],
    ["CUMUL DEPUIS LE DÉBUT"], ["Apports (F)", app.reduce((s, a) => s + a.montant, 0)], ["Dépenses (F)", dep.reduce((s, d) => s + d.montant, 0)], ["Reste à encaisser (F)", cred.docs.map(d => d.data()).filter(v => v.statut !== "annulee").reduce((s, v) => s + v.reste, 0)], [],
    ["PRODUITS VENDUS", "Quantité", "Montant (F)"], ...Object.entries(parP).sort((a, b) => b[1][1] - a[1][1]).map(([n, [q, m]]) => [n, q, m])];
  const stock = [["Produit", ...CFG.emplacements, "Total", "Prix de revient", "Valeur (F)"], ...tri(P).filter(p => STK[p.code]).map(p => [p.nom, ...CFG.emplacements.map(e => stockDe(p.code, e)), stockDe(p.code), revient(p.code) || "", Math.max(0, stockDe(p.code)) * (revient(p.code) || 0)])];
  await classeur("GreenBridge_finances_" + k, [["Résumé", res], ...feuillesVentes(vs), ["Dépenses", lignesFinance(dm, "depenses")], ["Apports", lignesFinance(am, "apports")], ["Stock fin de mois", stock]]);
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
      <div class="pied"><button class="vif" id="bRap" style="min-height:52px">${I("dl")} Télécharger le rapport</button></div>`, true);
    d.querySelector("#bRap").onclick = async ev => { ev.target.disabled = true; try { await rapportMois(prev); fermer(); afficher(); } catch (e) { toast("Échec : " + e.message, 1); ev.target.disabled = false; } };
  } catch (e) { console.warn(e); }
}
async function vRapports(arg) {
  const cur = cleMois(aujourdhui()), k = /^\d{4}-\d{2}$/.test(arg) ? arg : moisPrecedent(cur);
  const ex = {}; (await toutes("exports")).filter(x => x.id.startsWith("pro-")).forEach(x => ex[x.id.slice(4)] = x);
  const liste = []; for (let m = cur, i = 0; i < 12; i++, m = moisPrecedent(m)) liste.push(m);
  V.innerHTML = entete("Rapports", "Chaque début de mois, le rapport financier du mois précédent est obligatoire.", `<button class="ghost" id="bTout">${I("dl")} Sauvegarde complète</button>`) +
  `<div class="grille g2"><div class="card"><div style="display:grid;gap:4px">${liste.map(m => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px;border-bottom:1px solid var(--line2)"><b>${moisDe(m)}</b><span>${m === cur ? '<span class="puce bleu">en cours</span>' : ex[m] ? `<span class="puce">${I("ok")} ${dateFr(ex[m].le)} · ${esc(ex[m].par)}</span>` : '<span class="puce or">à faire</span>'} <button class="ghost petit" data-m="${m}">${I("dl")} Excel</button></span></div>`).join("")}</div></div>
  <div class="card"><div class="h">Contenu du rapport</div><ul style="line-height:1.9;margin:0"><li><b>Résumé</b> : CA, encaissé, marge brute, dépenses, apports, cumul, produits vendus</li><li><b>Ventes</b> et <b>Lignes de vente</b> avec coûts et marges</li><li><b>Dépenses</b> et <b>Apports</b> du mois</li><li><b>Stock</b> en fin de mois et sa valeur</li></ul>
    <p class="muted">La sauvegarde complète contient tout l'historique : ventes, dépenses, apports, produits et stock.</p></div></div>`;
  V.querySelectorAll("[data-m]").forEach(b => b.onclick = async () => { b.disabled = true; await rapportMois(b.dataset.m); afficher(); });
  $("bTout").onclick = async () => { const [vs, dep, app] = await Promise.all([toutes("ventes"), toutes("depenses"), toutes("apports")]);
    await classeur("GreenBridge_sauvegarde_" + aujourdhui(), [...feuillesVentes(vs.sort((a, b) => a.date.localeCompare(b.date))), ["Dépenses", lignesFinance(dep, "depenses")], ["Apports", lignesFinance(app, "apports")],
      ["Produits", [["Code", "Nom", "Catégorie", "Prix de vente", "Prix de revient", "Achat (€)", "Cellules", "Garantie"], ...tri(P).map(p => [p.code, p.nom, p.categorie, p.prix_vente || "", revient(p.code) || "", C[p.code]?.achat_eur || "", C[p.code]?.nb_cellules || "", p.garantie_mois || ""])]]]); };
}

// =====================================================================  REGLAGES (associes)
let ongletR = "societe";
async function vReglages() {
  V.innerHTML = entete("Réglages") + `<div class="onglets">${[["societe", "Société et reçus"], ["equipe", "Équipe et accès"], ["listes", "Listes"], ["charges", "Charges fixes"], ["import", "Importer l'historique"]].map(([k, t]) => `<button data-o="${k}" class="${ongletR === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="reg"></div>`;
  V.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { ongletR = b.dataset.o; afficher(); });
  const R = $("reg"), sauver = async (o, msg) => { await setDoc(doc(db, "config", "societe"), o, { merge: true }); Object.assign(CFG, o); toast(msg || "Réglages enregistrés."); };
  if (ongletR === "societe") {
    R.innerHTML = `<form class="card" id="fS" style="max-width:760px"><div class="h">Informations imprimées sur les reçus et factures</div><div class="champs">
      ${[["nom", "Raison sociale"], ["slogan", "Slogan"], ["adresse", "Adresse"], ["tel", "Téléphone / WhatsApp"], ["site", "Site web"], ["rccm", "N° RCCM"], ["cc", "N° compte contribuable"], ["taux", "Taux € → FCFA"]].map(([k, t]) => `<label>${t}<input name="${k}" value="${esc(CFG[k])}"></label>`).join("")}
      <label class="large">Message en bas du reçu<input name="pied" value="${esc(CFG.pied)}"></label></div>
      <div style="display:flex;justify-content:space-between;gap:10px;margin-top:16px;flex-wrap:wrap"><button type="button" class="ghost" id="bApe">${I("impr")} Aperçu d'un reçu</button><button class="vif">Enregistrer</button></div></form>`;
    $("fS").addEventListener("submit", e => { e.preventDefault(); const o = Object.fromEntries(new FormData(e.target)); o.taux = num(o.taux) || 655.957; sauver(o); });
    $("bApe").onclick = () => fenetre(`<h2>Aperçu</h2><div class="apercu">${htmlTicket({ num: "V-0000-0000", date: aujourdhui(), le: new Date().toISOString(), vendeur: MOI.nom, client: { nom: "Client test" }, lignes: [{ nom: "GreenCore", qte: 1, pu: 6000, serie: "10K-2612-001", garantie_mois: 12 }], total: 6000, paye: 6000, reste: 0, paiements: [{ mode: "Espèces", montant: 6000, recu: 10000 }] })}</div><div class="pied"><button data-fermer>Fermer</button></div>`);
  }
  if (ongletR === "equipe") {
    const pr = await toutes("profils");
    R.innerHTML = `<div class="card"><div class="h">Comptes et rôles</div><p class="muted" style="margin-top:-6px">Pour ajouter une personne : console Firebase › Authentication › Ajouter un utilisateur (e-mail + mot de passe). Elle se connecte une première fois ici ou à l'atelier, puis apparaît dans cette liste : choisissez son rôle.</p>
      <div class="scroll"><table><thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th></th></tr></thead><tbody>${pr.map(p => `<tr><td><input data-nom="${esc(p.id)}" value="${esc(p.nom || "")}" style="min-height:38px"></td><td>${esc(p.email || "")}</td>
        <td><select data-role="${esc(p.id)}" style="min-height:38px" ${p.id === MOI.uid ? "disabled" : ""}><option value="">— aucun accès</option>${Object.entries(ROLES).map(([k, t]) => `<option value="${k}" ${p.role === k ? "selected" : ""}>${t}</option>`).join("")}</select></td><td><button class="ghost petit" data-sv="${esc(p.id)}">Enregistrer</button></td></tr>`).join("")}</tbody></table></div>
      <div class="grille g3" style="margin-top:18px"><div class="alerte okk" style="margin:0"><div><b>Associé</b> : tout, y compris finances, prix d'achat, marges, réglages et rôles.</div></div><div class="alerte info" style="margin:0"><div><b>Vendeur</b> : caisse, ventes, crédits, stock. Aucun prix d'achat ni marge.</div></div><div class="alerte info" style="margin:0"><div><b>Technicien</b> : atelier (cellules, packs, SAV) et stock. Aucun montant.</div></div></div></div>`;
    R.querySelectorAll("[data-sv]").forEach(b => b.onclick = async () => { const id = b.dataset.sv, o = { nom: R.querySelector(`[data-nom="${id}"]`).value.trim() }; if (id !== MOI.uid) o.role = R.querySelector(`[data-role="${id}"]`).value;
      await setDoc(doc(db, "profils", id), o, { merge: true }); toast("Compte mis à jour."); if (id === MOI.uid) { MOI.nom = o.nom; $("moiNom").textContent = o.nom; } });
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
  if (ongletR === "import") {
    R.innerHTML = `<div class="card" style="max-width:760px"><div class="h">Importer l'historique de vos fichiers Excel</div>
      <p>Choisissez le fichier <b>historique_greenbridge.json</b> fourni avec le site. Il contient, déjà nettoyés :</p>
      <ul style="line-height:1.8"><li>les <b>16 produits</b> et leurs prix (onglet « Prix de Ventes »)</li><li>les <b>123 ventes</b> de mars à octobre 2026 (« données_ventes »)</li><li>les <b>46 apports</b> des associés et les <b>52 dépenses</b> (« Synthèse financière »)</li></ul>
      <p class="muted">Vous pouvez l'importer plusieurs fois sans créer de doublons. Les produits déjà modifiés dans le site gardent leur photo.</p>
      <label>Fichier<input type="file" id="fj" accept=".json,application/json"></label><p id="res" class="muted"></p></div>`;
    $("fj").onchange = async () => { const f = $("fj").files[0]; if (!f) return; $("res").textContent = "Import en cours…";
      try { const n = await importer(JSON.parse(await f.text())); $("res").innerHTML = `<b style="color:var(--A)">Import terminé :</b> ${n.p} produits, ${n.v} ventes, ${n.a} apports, ${n.d} dépenses.`; await chargerBase(); }
      catch (e) { $("res").innerHTML = `<b class="neg">Échec :</b> ${esc(e.message)}`; } };
  }
}
async function importer(J) {
  if (!J.produits || !J.ventes) throw new Error("ce fichier n'est pas un historique GreenBridge");
  const ops = [];
  for (const p of J.produits) { ops.push([doc(db, "produits", p.code), { nom: p.nom, categorie: p.categorie, prix_vente: p.prix_vente, ordre: p.ordre, en_vente: true, garantie_mois: P[p.code]?.garantie_mois ?? 12 }, true]);
    if (p.cout && p.cout.achat_eur !== undefined) ops.push([doc(db, "couts", p.code), { achat_eur: p.cout.achat_eur, nb_cellules: p.cout.nb_cellules, cout_cellule_eur: p.cout.cout_cellule_eur, valo_cellule_eur: p.cout.valo_cellule_eur, marge: p.cout.marge, autres_fcfa: 0 }, false]); }
  J.ventes.forEach((v, i) => { const id = "H-" + String(i + 1).padStart(4, "0"), paye = v.encaisse ? v.montant : 0;
    ops.push([doc(db, "ventes", id), { num: id, date: v.date, le: v.date + "T12:00:00", vendeur: v.vendeur, pays: v.pays, client: { nom: "", tel: "" }, commentaire: v.commentaire, lignes: [{ code: v.code, nom: v.nom, qte: 1, pu: v.montant, serie: null, garantie_mois: 0 }],
      total: v.montant, paye, reste: v.montant - paye, paiements: paye ? [{ le: v.date + "T12:00:00", mode: "Historique Excel", montant: paye, par: v.vendeur }] : [], statut: !v.concu ? "commande" : v.encaisse ? "payee" : "credit", source: "import" }, false]); });
  J.apports.forEach((a, i) => ops.push([doc(db, "apports", "HA-" + String(i + 1).padStart(4, "0")), { ...a, montant_eur: a.montant_eur || null, source: "import" }, false]));
  J.depenses.forEach((a, i) => ops.push([doc(db, "depenses", "HD-" + String(i + 1).padStart(4, "0")), { ...a, montant_eur: a.montant_eur || null, source: "import" }, false]));
  for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(db); for (const [r, d, m] of ops.slice(i, i + 400)) m ? b.set(r, d, { merge: true }) : b.set(r, d); await b.commit(); }
  await setDoc(doc(db, "config", "societe"), { associes: CFG.associes, emplacements: CFG.emplacements }, { merge: true });
  return { p: J.produits.length, v: J.ventes.length, a: J.apports.length, d: J.depenses.length };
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
