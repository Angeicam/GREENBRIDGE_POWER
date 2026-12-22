// GreenBridge - ATELIER : lots de cellules, tests, montage des packs, rapports mensuels, catalogue
import { collection, doc, getDoc, getDocs, query, where, orderBy, limit, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { setDoc, updateDoc, deleteDoc, runTransaction, writeBatch, demarrerJournal, pageVue } from "./journal.js?v=2";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { db, auth, serie, grade, pct, esc, nf, aujourdhui, MOIS, PRODUITS_DEFAUT, FORMATS_DEFAUT } from "./gb-commun.js";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const CATEGORIES = ["Powerbank", "Powerbank Wi-Fi", "Powerbank ordinateur", "Batterie LiFePO4", "Lampe", "Autre"];
const STATUTS = { stock: ["En stock", "gris"], vendu: ["Vendu", ""], sav: ["En SAV", "or"], retour: ["Retourné", "rouge"] };

const $ = id => document.getElementById(id);
const V = $("vue");
let P = {}, F = {}, L = {}, MOI = { nom: "", uid: "" };
const MEM = (() => { try { return JSON.parse(localStorage.getItem("gb_mem") || "{}"); } catch (e) { return {}; } })();
const garder = () => { try { localStorage.setItem("gb_mem", JSON.stringify(MEM)); } catch (e) {} };
const cid = n => "C-" + String(n).padStart(5, "0");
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
const badge = g => `<span class="g g${g === "Rebut" ? "R" : esc(g)}">${g === "Rebut" ? "R" : esc(g)}</span>`;
const tri = o => Object.values(o).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.code.localeCompare(b.code));
const cleMois = d => d.slice(0, 7);
const moisDe = k => MOIS[+k.slice(5, 7) - 1] + " " + k.slice(0, 4);
const moisSuivant = k => { let [a, m] = k.split("-").map(Number); m++; if (m > 12) { m = 1; a++; } return a + "-" + String(m).padStart(2, "0"); };
const moisPrecedent = k => { let [a, m] = k.split("-").map(Number); m--; if (m < 1) { m = 12; a--; } return a + "-" + String(m).padStart(2, "0"); };
const dateFr = d => d ? new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";
// configuration d'un produit : S cellules en serie, P en parallele
const cfg = p => { const s = Math.max(1, +p.serie_s || (p.montage === "S" ? +p.nb_cellules : 1) || 1), pp = Math.max(1, +p.para_p || (p.montage === "S" ? 1 : +p.nb_cellules) || 1); return { s, p: pp, n: s * pp, txt: (s > 1 ? s + "S" : "") + (pp > 1 || s === 1 ? pp + "P" : "") }; };

const I = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${({
  accueil: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  lots: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
  tester: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  monter: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4M14 10v4"/>',
  packs: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  rapports: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>',
  reglages: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  scan: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><path d="M7 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', sortir: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11"/>',
  dl: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', ok: '<path d="M20 6L9 17l-5-5"/>', alerte: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18v.01"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', stock: '<path d="M4 7h16v13H4zM2 4h20v3H2z"/><path d="M10 11h4"/>',
  photo: '<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/>', retour: '<path d="M15 18l-6-6 6-6"/>',
})[n] || ""}</svg>`;

// ---------- petits outils d'interface ----------
let tT;
function toast(t, ko) { const e = $("toast"); e.textContent = t; e.className = "vu" + (ko ? " ko" : ""); clearTimeout(tT); tT = setTimeout(() => e.className = "", 3200); }
const dlg = $("dlg");
function fenetre(html, fixe) { $("dlgC").innerHTML = html; dlg.dataset.fixe = fixe ? "1" : ""; if (!dlg.open) dlg.showModal(); return $("dlgC"); }
const fermer = () => { dlg.close(); arreterCamera(); };
dlg.addEventListener("cancel", e => { if (dlg.dataset.fixe) e.preventDefault(); else arreterCamera(); });
dlg.addEventListener("click", e => { if (e.target === dlg && !dlg.dataset.fixe) fermer(); if (e.target.closest("[data-fermer]")) fermer(); });
const go = h => { if (location.hash === h) afficher(); else location.hash = h; };

// ---------- connexion ----------
$("fLogin").addEventListener("submit", async e => {
  e.preventDefault(); $("bLogin").disabled = true; $("loginErr").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("em").value.trim(), $("mdp").value); }
  catch (err) { $("loginErr").textContent = "E-mail ou mot de passe incorrect."; }
  $("bLogin").disabled = false;
});
$("bSortir").innerHTML = I("sortir");
for (const b of ["bSortir", "bSortir2"]) $(b).addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async user => {
  $("login").hidden = !!user; $("app").hidden = !user;
  if (!user) return;
  try { localStorage.setItem("gb_atelier", location.pathname); } catch (e) {}
  const pk = serie(new URLSearchParams(location.search).get("pack"));        // arrivee depuis un scan de QR
  if (pk) history.replaceState(null, "", location.pathname + "#/pack/" + pk.serie);
  try {
    const pr = await getDoc(doc(db, "profils", user.uid));
    MOI = { uid: user.uid, email: user.email, nom: pr.exists() && pr.data().nom ? pr.data().nom : user.email.split("@")[0], role: pr.exists() ? pr.data().role || "" : "", droits: pr.exists() ? pr.data().droits || {} : {} };
    try { const pp = await getDoc(doc(db, "config", "proprietaire")); MOI.admin = pp.exists() && pp.data().uid === user.uid; } catch (e) { MOI.admin = false; }
    MOI.ecrit = MOI.admin || MOI.role === "technicien" || !!MOI.droits.atelier;
    if (!["associe", "technicien"].includes(MOI.role)) {
      if (!pr.exists()) { try { await setDoc(doc(db, "profils", user.uid), { nom: MOI.nom, email: user.email, role: "" }); } catch (e) {} }
      $("menu").innerHTML = "";
      V.innerHTML = `<div class="card" style="max-width:560px;margin:10vh auto;text-align:center"><h1 style="margin-bottom:10px">Accès à l'atelier en attente</h1><p>Le compte <b>${esc(user.email)}</b> n'a pas encore le rôle Technicien ou Associé.</p><p class="muted">Un associé l'attribue dans GreenBridge Pro › Réglages › Équipe. Premier lancement : ouvrez d'abord GreenBridge Pro.</p><p><a class="btn vif" href="/pro.html">Ouvrir GreenBridge Pro</a> <button class="ghost" onclick="location.reload()">Actualiser</button></p></div>`;
      return;
    }
    await chargerCatalogue();
  } catch (e) { V.innerHTML = `<div class="card"><b>Connexion à la base impossible.</b><p class="muted">${esc(e.message)}</p></div>`; return; }
  $("avatar").textContent = MOI.nom.slice(0, 1).toUpperCase(); $("moiNom").textContent = MOI.nom; $("moiMail").textContent = user.email;
  demarrerJournal({ uid: MOI.uid, nom: MOI.nom, email: user.email }, "atelier", () => (location.hash || "#/accueil").slice(2));
  afficher();
  verifierRapport();
});

async function chargerCatalogue() {
  let [ps, fs, ls] = await Promise.all([getDocs(collection(db, "produits")), getDocs(collection(db, "formats")), getDocs(collection(db, "lots"))]);
  if (fs.empty) { const b = writeBatch(db); for (const [k, v] of Object.entries(FORMATS_DEFAUT)) b.set(doc(db, "formats", k), v); await b.commit(); fs = await getDocs(collection(db, "formats")); }
  if (ps.empty) { const b = writeBatch(db); for (const [k, v] of Object.entries(PRODUITS_DEFAUT)) b.set(doc(db, "produits", k), v); await b.commit(); ps = await getDocs(collection(db, "produits")); }
  P = {}; ps.forEach(d => P[d.id] = { code: d.id, ...d.data() });
  F = {}; fs.forEach(d => F[d.id] = { code: d.id, ...d.data() });
  L = {}; ls.forEach(d => L[d.id] = { code: d.id, ...d.data() });
  try { const c = await getDoc(doc(db, "config", "societe")); EMP_DEF = c.exists() && c.data().emplacement_defaut || EMP_DEF; } catch (e) {}
  if (MOI.role === "associe") { try { (await getDocs(collection(db, "couts_lots"))).forEach(d => { if (L[d.id]) L[d.id].prix = d.data().prix; }); } catch (e) {} }
}
let EMP_DEF = "Boutique Abatta";

// ---------- navigation ----------
const PAGES = [["accueil", "Accueil"], ["lots", "Lots"], ["tester", "Tester"], ["monter", "Monter"], ["packs", "Packs"], ["rapports", "Rapports"], ["reglages", "Réglages"]];
let rapportDu = null;
function menu(actif) {
  $("menu").innerHTML = PAGES.map(([k, n]) => `<a href="#/${k}" class="${k === actif ? "on" : ""}">${I(k)}<span>${n}</span>${k === "rapports" && rapportDu ? '<b class="pastille">1</b>' : ""}</a>`).join("")
    + `<div style="height:1px;background:rgba(255,255,255,.08);margin:8px 6px"></div><a href="/pro.html">${I("packs")}<span>GreenBridge Pro</span></a>`;
}
window.addEventListener("hashchange", afficher);
async function afficher() {
  let [, page = "accueil", arg = ""] = (location.hash || "#/accueil").split("/").map(decodeURIComponent); page = page.split("?")[0];
  const actif = { lot: "lots", pack: "monter" }[page] || page;
  menu(actif); arreterCamera(); pageVue(page + (arg ? "/" + arg : ""));
  V.innerHTML = '<p class="charge">Chargement…</p>';
  const f = { accueil: vAccueil, lots: vLots, lot: vLot, tester: vTester, monter: vMonter, pack: vPack, packs: vPacks, rapports: vRapports, reglages: vReglages }[page] || vAccueil;
  try { await f(arg); } catch (e) { console.error(e); V.innerHTML = `<div class="card"><b>Une erreur est survenue.</b><p class="muted">${esc(e.message || e)}</p></div>`; }
  document.body.classList.toggle("lecture", !MOI.ecrit);
  if (!MOI.ecrit) { V.insertAdjacentHTML("afterbegin", `<div class="alerte info" style="margin:0 0 16px;align-items:center;flex-wrap:wrap">${I("alerte")}<div style="flex:1"><b>Lecture seule.</b> Vous pouvez consulter l'atelier mais pas le modifier. Seul l'administrateur peut vous donner ce droit.</div><button class="vif petit" id="bDemande">Demander le droit d'écrire</button></div>`);
    $("bDemande").onclick = async () => { await setDoc(doc(db, "demandes", MOI.uid + "-atelier"), { uid: MOI.uid, nom: MOI.nom, email: MOI.email, module: "atelier", motif: "", le: new Date().toISOString(), statut: "attente" }); toast("Demande envoyée à l'administrateur."); }; }
  window.scrollTo(0, 0);
}
const entete = (titre, sous, actions = "") => `<div class="entete"><div><h1>${titre}</h1>${sous ? `<p>${sous}</p>` : ""}</div><div class="actions">${actions}</div></div>`;
const libres = async () => (await getDocs(query(collection(db, "cellules"), where("pack", "==", null)))).docs.map(d => ({ id: d.id, ...d.data() }));
const cellulesDuLot = async code => (await getDocs(query(collection(db, "cellules"), where("lot", "==", code)))).docs.map(d => ({ id: d.id, ...d.data() }));
const compter = async q => (await getCountFromServer(q)).data().count;
const lotsOuverts = () => Object.values(L).filter(l => !l.clos).sort((a, b) => (b.cree_le || "").localeCompare(a.cree_le || ""));
const lotTitre = l => `${esc(l.marque)} ${esc(l.reference || "")}`.trim();

// =====================================================================  ACCUEIL
async function vAccueil() {
  const m = cleMois(aujourdhui()), deb = m + "-01", fin = moisSuivant(m) + "-01";
  const ouverts = lotsOuverts();
  const [nbPacks, cellsMois, stock, derniers, testes] = await Promise.all([
    compter(query(collection(db, "packs"), where("monte_le", ">=", deb), where("monte_le", "<", fin))),
    getDocs(query(collection(db, "cellules"), where("teste_le", ">=", deb), where("teste_le", "<", fin))),
    libres(), getDocs(query(collection(db, "packs"), orderBy("modifie_le", "desc"), limit(6))),
    Promise.all(ouverts.map(l => compter(query(collection(db, "cellules"), where("lot", "==", l.code)))))]);
  const cm = cellsMois.docs.map(d => d.data()), nA = cm.filter(c => grade(c, F) === "A").length;
  const ok = stock.filter(c => grade(c, F) !== "Rebut");
  const parF = {}; for (const c of stock) { const g = grade(c, F); (parF[c.format] ||= { A: 0, B: 0, Rebut: 0 })[g] = (parF[c.format][g] || 0) + 1; }
  const h = new Date().getHours();
  V.innerHTML = entete(`${h < 18 ? "Bonjour" : "Bonsoir"} ${esc(MOI.nom)}`, new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    `<button class="ghost" id="bScan">${I("scan")} Scanner un QR</button>`) +
  (rapportDu ? `<div class="alerte info" style="margin:0 0 16px">${I("cal")}<div>Le rapport de <b>${moisDe(rapportDu)}</b> doit être téléchargé. <a href="#/rapports"><b>Ouvrir les rapports</b></a></div></div>` : "") +
  `<div class="grille g3" style="margin-bottom:16px">
    <a class="raccourci" href="#/lots?nouveau"><div class="ic">${I("plus")}</div><div><b>Nouveau lot</b><span>Cellules reçues d'un fournisseur</span></div></a>
    <a class="raccourci" href="#/tester"><div class="ic">${I("tester")}</div><div><b>Tester des cellules</b><span>Saisir capacité et résistance</span></div></a>
    <a class="raccourci" href="#/monter"><div class="ic">${I("monter")}</div><div><b>Monter un pack</b><span>Associer les cellules à un QR</span></div></a>
  </div>
  <div class="grille g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic">${I("monter")}</div><div><span>Packs montés ce mois</span><b>${nf(nbPacks)}</b></div></div>
    <div class="card kpi"><div class="ic bleu">${I("tester")}</div><div><span>Cellules testées ce mois</span><b>${nf(cm.length)}</b></div></div>
    <div class="card kpi"><div class="ic or">${I("ok")}</div><div><span>Taux de tri A ce mois</span><b>${cm.length ? nf(nA / cm.length * 100) + " %" : "—"}</b></div></div>
    <div class="card kpi"><div class="ic">${I("stock")}</div><div><span>Cellules prêtes en stock</span><b>${nf(ok.length)}</b></div></div>
  </div>
  <div class="grille g2">
    <div class="pile">
      <div class="card"><div class="h">Lots en cours <a class="btn ghost petit" href="#/lots">Tous les lots</a></div>
        ${ouverts.length ? ouverts.slice(0, 5).map((l, i) => ligneLot(l, testes[i])).join('<div style="height:14px"></div>') :
          `<div class="vide">${I("lots")}<b>Aucun lot en cours</b>Créez un lot à chaque réception de cellules.</div>`}</div>
      <div class="card"><div class="h">Stock de cellules prêtes</div>
        ${Object.keys(parF).length ? Object.entries(parF).map(([fc, n]) => { const t = n.A + n.B + n.Rebut || 1;
          const poss = tri(P).filter(p => p.actif && p.format === fc).map(p => `<span class="puce">${Math.floor((n.A + n.B) / cfg(p).n)} × ${esc(p.nom)}</span>`).join(" ");
          return `<div style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><b>${esc(F[fc]?.nom || fc)}</b><span class="muted">${n.A} A · ${n.B} B · ${n.Rebut} rebut</span></div>
            <div class="barre"><i class="a" style="width:${n.A / t * 100}%"></i><i class="b" style="width:${n.B / t * 100}%"></i><i class="r" style="width:${n.Rebut / t * 100}%"></i></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${poss || '<span class="muted">Aucun produit actif avec ce format</span>'}</div></div>`; }).join("")
          : `<div class="vide">${I("stock")}<b>Stock vide</b>Les cellules testées et non montées apparaissent ici.</div>`}</div>
    </div>
    <div class="card"><div class="h">Derniers packs <a class="btn ghost petit" href="#/packs">Tous les packs</a></div>
      ${derniers.empty ? `<div class="vide">${I("monter")}<b>Aucun pack monté</b>Scannez un QR pour commencer.</div>` :
      `<div class="scroll"><table><tbody>${derniers.docs.map(d => { const p = d.data(); return `<tr class="clic" data-href="#/pack/${esc(d.id)}"><td><b>${esc(d.id)}</b><br><span class="muted">${esc(P[p.modele]?.nom || p.modele)}</span></td><td>${statutPuce(p.statut)}</td><td class="d muted">${dateFr(p.monte_le)}<br>${esc(p.technicien || "")}</td></tr>`; }).join("")}</tbody></table></div>`}
    </div>
  </div>`;
  $("bScan").onclick = scanner;
}
const statutPuce = s => { const [t, c] = STATUTS[s || "stock"] || STATUTS.stock; return `<span class="puce ${c}">${t}</span>`; };
function ligneLot(l, n) {
  const q = +l.quantite || 0, pc = q ? Math.min(100, n / q * 100) : 0;
  return `<div class="clic" data-href="#/lot/${esc(l.code)}" style="cursor:pointer"><div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:6px">
    <div><b>${lotTitre(l)}</b> <span class="muted">· ${esc(F[l.format]?.nom || l.format)} · ${nf(l.cap_nominale)} mAh</span><br><span class="muted" style="font-family:ui-monospace,monospace">${esc(l.code)}</span></div>
    <div class="d"><b>${nf(n)}</b><span class="muted"> / ${q ? nf(q) : "?"}</span></div></div>
    <div class="barre"><i class="p" style="width:${pc}%"></i></div></div>`;
}
V.addEventListener("click", e => { const r = e.target.closest("[data-href]"); if (r && !e.target.closest("button,a,input")) go(r.dataset.href); });

// =====================================================================  LOTS
let filtreLots = "cours";
async function vLots() {
  const nouveau = location.hash.includes("?nouveau");
  const tous = Object.values(L).sort((a, b) => (b.cree_le || "").localeCompare(a.cree_le || ""));
  const liste = tous.filter(l => filtreLots === "tous" || (filtreLots === "cours" ? !l.clos : l.clos));
  const nb = await Promise.all(liste.map(l => compter(query(collection(db, "cellules"), where("lot", "==", l.code)))));
  V.innerHTML = entete("Lots de cellules", "Un lot = une livraison de cellules identiques (même marque, même référence, même fournisseur).", `<button class="vif" id="bNouveau">${I("plus")} Nouveau lot</button>`) +
  `<div class="puces-filtre">${[["cours", "En cours"], ["clos", "Terminés"], ["tous", "Tous"]].map(([k, t]) => `<button data-f="${k}" class="${filtreLots === k ? "on" : ""}">${t} (${tous.filter(l => k === "tous" || (k === "cours" ? !l.clos : l.clos)).length})</button>`).join("")}</div>` +
  (liste.length ? `<div class="grille g3">${liste.map((l, i) => { const q = +l.quantite || 0;
    return `<div class="card lot" data-href="#/lot/${esc(l.code)}"><div class="haut"><div><div class="code">${esc(l.code)}</div><h3 style="margin-top:6px">${lotTitre(l)}</h3></div>${l.clos ? '<span class="puce gris">Terminé</span>' : '<span class="puce">En cours</span>'}</div>
      <div class="infos"><span><b>${esc(F[l.format]?.nom || l.format)}</b></span><span><b>${nf(l.cap_nominale)}</b> mAh annoncés</span><span>Test à <b>${nf(l.courant_test)}</b> mA</span>${l.fournisseur ? `<span>${esc(l.fournisseur)}</span>` : ""}<span>Reçu le ${dateFr(l.recu_le)}</span></div>
      <div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px"><span class="muted">Testées</span><b>${nf(nb[i])} / ${q ? nf(q) : "?"}</b></div><div class="barre"><i class="p" style="width:${q ? Math.min(100, nb[i] / q * 100) : 0}%"></i></div></div>
      ${l.clos ? "" : `<a class="btn petit" href="#/tester/${esc(l.code)}">${I("tester")} Tester ce lot</a>`}</div>`; }).join("")}</div>`
  : `<div class="card vide">${I("lots")}<b>${filtreLots === "cours" ? "Aucun lot en cours" : "Aucun lot"}</b>Cliquez sur « Nouveau lot » à chaque réception de cellules.</div>`);
  V.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { filtreLots = b.dataset.f; afficher(); });
  $("bNouveau").onclick = () => formLot();
  if (nouveau) { history.replaceState(null, "", "#/lots"); formLot(); }
}

function formLot(l) {
  const e = !!l; l = l || { format: MEM.format || "18650", courant_test: MEM.courant || 1000, appareil: MEM.appareil || "Opus BT-C3100", recu_le: aujourdhui() };
  const c = fenetre(`<h2>${e ? "Modifier le lot " + esc(l.code) : "Nouveau lot de cellules"}</h2><p class="muted" style="margin:0 0 16px">${e ? "Les cellules déjà testées gardent ces informations à jour." : "Renseignez ce qui est écrit sur les cellules et la facture. Le numéro du lot est donné automatiquement."}</p>
  <form id="fLot"><div class="champs">
    <label>Format<select name="format">${tri(F).map(f => `<option value="${esc(f.code)}" ${l.format === f.code ? "selected" : ""}>${esc(f.nom)}</option>`).join("")}</select></label>
    <label>Marque<input name="marque" value="${esc(l.marque || "")}" placeholder="Samsung, LG, EVE…" required></label>
    <label>Référence<input name="reference" value="${esc(l.reference || "")}" placeholder="INR18650-35E"></label>
    <label>Capacité annoncée (mAh)<input name="cap_nominale" inputmode="numeric" value="${esc(l.cap_nominale ?? "")}" required></label>
    <label>Quantité reçue<input name="quantite" inputmode="numeric" value="${esc(l.quantite ?? "")}" required></label>
    <label>Date de réception<input name="recu_le" type="date" value="${esc(l.recu_le || "")}"></label>
    <label>Fournisseur<input name="fournisseur" value="${esc(l.fournisseur || "")}"></label>
    ${MOI.role === "associe" ? `<label>Prix unitaire (FCFA)<input name="prix" inputmode="numeric" value="${esc(l.prix ?? "")}"><span class="aide">Visible par les associés seulement</span></label>` : ""}
    <label>Courant de décharge du test (mA)<input name="courant_test" inputmode="numeric" value="${esc(l.courant_test ?? "")}" required><span class="aide">Le même pour tout le lot : il change la capacité mesurée</span></label>
    <label>Appareil de test<input name="appareil" value="${esc(l.appareil || "")}"></label>
    <label class="large">Notes<textarea name="notes" rows="2">${esc(l.notes || "")}</textarea></label>
  </div><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button id="bLot" class="vif">${e ? "Enregistrer" : "Créer le lot et tester"}</button></div></form>`);
  c.querySelector("#fLot").addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = new FormData(ev.target), d = Object.fromEntries(fd);
    for (const k of ["cap_nominale", "quantite", "prix", "courant_test"]) d[k] = num(d[k]);
    const prixLot = d.prix; delete d.prix;
    if (!d.cap_nominale || !d.quantite || !d.courant_test) return toast("Capacité, quantité et courant de test sont obligatoires.", 1);
    Object.assign(MEM, { format: d.format, courant: d.courant_test, appareil: d.appareil }); garder();
    $("bLot").disabled = true;
    try {
      if (e) {
        await updateDoc(doc(db, "lots", l.code), d);
        if (MOI.role === "associe") await setDoc(doc(db, "couts_lots", l.code), { prix: prixLot });
        const cs = await cellulesDuLot(l.code), b = writeBatch(db);       // les cellules du lot suivent les corrections
        for (const x of cs) b.update(doc(db, "cellules", x.id), { format: d.format, marque: d.marque, reference: d.reference, cap_nominale: d.cap_nominale, courant_test: d.courant_test, appareil: d.appareil });
        await b.commit(); L[l.code] = { ...l, ...d, prix: prixLot }; fermer(); toast("Lot " + l.code + " modifié."); afficher();
      } else {
        const aamm = aujourdhui().slice(2, 4) + aujourdhui().slice(5, 7);
        const code = await runTransaction(db, async tx => {
          const r = doc(db, "compteurs", "lots"), s = await tx.get(r), n = s.exists() && s.data().aamm === aamm ? s.data().n + 1 : 1;
          const code = "L-" + aamm + "-" + String(n).padStart(2, "0");
          tx.set(r, { aamm, n }); tx.set(doc(db, "lots", code), { ...d, clos: false, cree_par: MOI.nom, cree_le: new Date().toISOString() }); return code;
        });
        L[code] = { code, ...d, prix: prixLot, clos: false, cree_par: MOI.nom, cree_le: new Date().toISOString() };
        if (MOI.role === "associe" && prixLot) await setDoc(doc(db, "couts_lots", code), { prix: prixLot });
        MEM.lot = code; garder(); fermer(); toast("Lot " + code + " créé."); go("#/tester/" + code);
      }
    } catch (err) { toast("Échec : " + err.message, 1); $("bLot").disabled = false; }
  });
}

async function vLot(code) {
  const l = L[code]; if (!l) { V.innerHTML = entete("Lot introuvable") + `<a class="btn ghost" href="#/lots">${I("retour")} Retour aux lots</a>`; return; }
  const cs = (await cellulesDuLot(code)).sort((a, b) => a.num - b.num), q = +l.quantite || 0;
  const n = { A: 0, B: 0, Rebut: 0 }; for (const c of cs) n[grade(c, F)] = (n[grade(c, F)] || 0) + 1;
  const moy = k => cs.length ? cs.reduce((s, c) => s + (+c[k] || 0), 0) / cs.length : null;
  const pcts = cs.map(pct).filter(x => x !== null), mp = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
  const montees = cs.filter(c => c.pack).length, t = cs.length || 1;
  V.innerHTML = entete(lotTitre(l), `<span style="font-family:ui-monospace,monospace">${esc(l.code)}</span> · ${esc(F[l.format]?.nom || l.format)} · ${nf(l.cap_nominale)} mAh annoncés · reçu le ${dateFr(l.recu_le)}${l.fournisseur ? " · " + esc(l.fournisseur) : ""}`,
    `<a class="btn ghost" href="#/lots">${I("retour")} Lots</a><button class="ghost" id="bMod">Modifier</button><button class="ghost" id="bClos">${l.clos ? "Rouvrir le lot" : "Terminer le lot"}</button>${l.clos ? "" : `<a class="btn vif" href="#/tester/${esc(code)}">${I("tester")} Tester</a>`}`) +
  `<div class="grille g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="ic">${I("tester")}</div><div><span>Testées</span><b>${nf(cs.length)}<small class="muted" style="font-size:15px"> / ${q ? nf(q) : "?"}</small></b></div></div>
    <div class="card kpi"><div class="ic bleu">${I("ok")}</div><div><span>Capacité moyenne</span><b>${nf(moy("capacite"))}<small class="muted" style="font-size:14px"> mAh</small></b><span>${mp !== null ? nf(mp, 1) + " % de l'annoncé" : ""}</span></div></div>
    <div class="card kpi"><div class="ic or">${I("tester")}</div><div><span>Résistance moyenne</span><b>${nf(moy("resistance"), 1)}<small class="muted" style="font-size:14px"> mΩ</small></b><span>à ${nf(l.courant_test)} mA · ${esc(l.appareil || "")}</span></div></div>
    <div class="card kpi"><div class="ic">${I("monter")}</div><div><span>Montées dans un pack</span><b>${nf(montees)}</b><span>${nf(cs.length - montees - n.Rebut)} en stock</span></div></div>
  </div>
  <div class="card" style="margin-bottom:16px"><div class="h">Qualité du lot <small>${l.prix ? "Coût : " + nf(l.prix) + " F / cellule" : ""}</small></div>
    <div class="barre" style="height:14px"><i class="a" style="width:${n.A / t * 100}%"></i><i class="b" style="width:${n.B / t * 100}%"></i><i class="r" style="width:${n.Rebut / t * 100}%"></i></div>
    <div class="legende"><span><i style="background:var(--A)"></i>Tri A : ${n.A} (${nf(n.A / t * 100)} %)</span><span><i style="background:var(--B)"></i>Tri B : ${n.B} (${nf(n.B / t * 100)} %)</span><span><i style="background:var(--R)"></i>Rebut : ${n.Rebut} (${nf(n.Rebut / t * 100)} %)</span></div>
    ${l.notes ? `<p class="muted" style="margin:12px 0 0">${esc(l.notes)}</p>` : ""}</div>
  <div class="card"><div class="h">Cellules du lot</div>${tableCellules(cs, true)}</div>`;
  $("bMod").onclick = () => formLot(l);
  $("bClos").onclick = async () => { await updateDoc(doc(db, "lots", code), { clos: !l.clos }); l.clos = !l.clos; toast(l.clos ? "Lot terminé." : "Lot rouvert."); afficher(); };
}
function tableCellules(cs, actions) {
  if (!cs.length) return `<div class="vide">${I("tester")}<b>Aucune cellule</b>Les cellules testées apparaissent ici.</div>`;
  return `<div class="scroll"><table><thead><tr><th>N°</th><th>Tri</th><th class="d">Mesurée</th><th class="d">%</th><th class="d">Résistance</th><th class="d">Tension</th><th>Testée</th><th>Où</th>${actions ? "<th></th>" : ""}</tr></thead><tbody>
  ${cs.map(c => `<tr><td><b>${cid(c.num)}</b></td><td>${badge(grade(c, F))}</td><td class="d">${nf(c.capacite)} mAh</td><td class="d">${pct(c) !== null ? nf(pct(c), 1) + " %" : "—"}</td><td class="d">${nf(c.resistance, 1)} mΩ</td><td class="d">${c.tension ? nf(c.tension, 2) + " V" : "—"}</td>
    <td class="muted">${dateFr(c.teste_le)} · ${esc(c.technicien || "")}</td><td>${c.pack ? `<a href="#/pack/${esc(c.pack)}"><b>${esc(c.pack)}</b></a>` : c.rebut ? '<span class="puce rouge">Écartée</span>' : '<span class="puce gris">Stock</span>'}</td>
    ${actions ? `<td>${c.pack ? "" : `<button class="ghost petit" data-rebut="${esc(c.id)}">${c.rebut ? "Remettre" : "Écarter"}</button> <button class="danger petit" data-suppr="${esc(c.id)}" aria-label="Supprimer ${cid(c.num)}">Suppr.</button>`}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}
V.addEventListener("click", async e => {
  const r = e.target.closest("[data-rebut]"), s = e.target.closest("[data-suppr]"); if (!r && !s) return;
  try {
    if (r) { const d = await getDoc(doc(db, "cellules", r.dataset.rebut)); if (d.exists() && !d.data().pack) { await updateDoc(d.ref, { rebut: !d.data().rebut }); toast(r.dataset.rebut + (d.data().rebut ? " remise en stock." : " écartée.")); } }
    if (s) { if (!confirmer(`Supprimer définitivement ${s.dataset.suppr} ?`)) return; const d = await getDoc(doc(db, "cellules", s.dataset.suppr)); if (d.exists() && !d.data().pack) { await deleteDoc(d.ref); toast(s.dataset.suppr + " supprimée."); } }
    afficher();
  } catch (err) { toast("Action impossible : " + err.message, 1); }
});
const confirmer = t => window.confirm(t);
// lecture seule : on bloque les enregistrements, on garde la navigation
const LIBRE = "#bDemande,#bRap,#bTout,[data-href],[data-lot],[data-f],[data-o],[data-fermer],#bScan,a";
function bloquer(e) {
  if (!document.body.classList.contains("lecture")) return;
  if (e.type === "submit") { e.preventDefault(); e.stopImmediatePropagation(); return toast("Lecture seule : demandez le droit d'écrire à l'administrateur.", 1); }
  const b = e.target.closest("button"); if (!b || b.matches(LIBRE) || b.closest(LIBRE) || b.closest(".onglets") || b.closest(".puces-filtre")) return;
  e.preventDefault(); e.stopImmediatePropagation(); toast("Lecture seule : demandez le droit d'écrire à l'administrateur.", 1);
}
for (const el of [V, $("dlgC")]) { el.addEventListener("click", bloquer, true); el.addEventListener("submit", bloquer, true); }

// =====================================================================  TESTER
async function vTester(code, derniere) {
  const ouverts = lotsOuverts();
  if (!ouverts.length) { V.innerHTML = entete("Tester des cellules") + `<div class="card vide">${I("lots")}<b>Aucun lot en cours</b>Créez d'abord le lot des cellules reçues : marque, capacité annoncée, courant de test.<div style="margin-top:16px"><button class="vif" id="bN">${I("plus")} Nouveau lot</button></div></div>`; $("bN").onclick = () => formLot(); return; }
  const l = L[code] && !L[code].clos ? L[code] : L[MEM.lot] && !L[MEM.lot].clos ? L[MEM.lot] : ouverts[0];
  MEM.lot = l.code; garder();
  const cs = (await cellulesDuLot(l.code)).sort((a, b) => b.num - a.num), q = +l.quantite || 0;
  const fini = q && cs.length >= q;
  V.innerHTML = entete("Tester des cellules", "Choisissez le lot, puis saisissez les valeurs lues sur le testeur. Touche Entrée pour passer au champ suivant.",
    `<button class="ghost" id="bN">${I("plus")} Nouveau lot</button>`) +
  `<div class="selecteur" style="margin-bottom:16px">${ouverts.map(o => `<button data-lot="${esc(o.code)}" class="${o.code === l.code ? "on" : ""}"><b>${lotTitre(o)}</b><small>${esc(o.code)} · ${nf(o.cap_nominale)} mAh · ${esc(F[o.format]?.nom || o.format)}</small></button>`).join("")}</div>
  <div class="grille g2">
    <div class="pile">
      ${derniere ? `<div class="resultat anim"><div style="flex:1"><p>Écrivez ce numéro au marqueur sur la cellule</p><div class="num">${cid(derniere.num)}</div><p>${nf(derniere.capacite)} mAh · ${pct(derniere) !== null ? nf(pct(derniere), 1) + " % de l'annoncé" : ""} · ${nf(derniere.resistance, 1)} mΩ</p></div>${badge(grade(derniere, F))}</div>` : ""}
      <div class="card">
        <div class="h">Cellule n° ${cs.length + 1}${q ? " sur " + nf(q) : ""}<small>Test à ${nf(l.courant_test)} mA · ${esc(l.appareil || "")}</small></div>
        <div class="barre" style="margin-bottom:18px"><i class="p" style="width:${q ? Math.min(100, cs.length / q * 100) : 0}%"></i></div>
        ${fini ? `<div class="alerte okk" style="margin:0 0 14px">${I("ok")}<div>Toutes les cellules du lot sont testées. <button class="lien" id="bFin">Terminer le lot</button></div></div>` : ""}
        <form id="fCell" class="saisie" autocomplete="off"><div class="champs" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
          <label>Capacité (mAh)<input id="cap" inputmode="decimal" enterkeyhint="next" required></label>
          <label>Résistance (mΩ)<input id="res" inputmode="decimal" enterkeyhint="next" required></label>
          <label>Tension (V)<input id="ten" inputmode="decimal" enterkeyhint="done" placeholder="facultatif"></label>
        </div><button id="bCell" class="vif" style="width:100%;min-height:56px;margin-top:16px;font-size:17px">${I("ok")} Enregistrer la cellule</button></form>
        <p class="muted" style="margin:12px 0 0">Tri automatique : <b>A</b> ≥ ${nf(F[l.format]?.pct_a)} % de l'annoncé et ≤ ${nf(F[l.format]?.ir_max)} mΩ · <b>B</b> ≥ ${nf(F[l.format]?.pct_b)} % · sinon rebut.</p>
      </div>
    </div>
    <div class="card"><div class="h">Dernières cellules du lot <a class="btn ghost petit" href="#/lot/${esc(l.code)}">Voir le lot</a></div>${tableCellules(cs.slice(0, 12), true)}</div>
  </div>`;
  V.querySelectorAll("[data-lot]").forEach(b => b.onclick = () => go("#/tester/" + b.dataset.lot));
  $("bN").onclick = () => formLot();
  if ($("bFin")) $("bFin").onclick = async () => { await updateDoc(doc(db, "lots", l.code), { clos: true }); l.clos = true; toast("Lot " + l.code + " terminé."); go("#/lot/" + l.code); };
  const suiv = { cap: "res", res: "ten" };
  for (const [a, b] of Object.entries(suiv)) $(a).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $(b).focus(); } });
  $("cap").focus();
  $("fCell").addEventListener("submit", async e => {
    e.preventDefault();
    const c = { lot: l.code, format: l.format, marque: l.marque, reference: l.reference || "", cap_nominale: l.cap_nominale, courant_test: l.courant_test, appareil: l.appareil || "",
      capacite: num($("cap").value), resistance: num($("res").value), tension: num($("ten").value), technicien: MOI.nom, teste_le: new Date().toISOString(), pack: null, position: null, rebut: false };
    if (c.capacite === null || c.resistance === null) return toast("Indiquez la capacité et la résistance.", 1);
    if (c.capacite > l.cap_nominale * 1.3) return toast("Capacité anormale (plus de 130 % de l'annoncé) : vérifiez la saisie.", 1);
    $("bCell").disabled = true;
    try {
      c.num = await runTransaction(db, async tx => { const r = doc(db, "compteurs", "cellules"), s = await tx.get(r), n = (s.exists() ? s.data().n : 0) + 1; tx.set(r, { n }); tx.set(doc(db, "cellules", cid(n)), { ...c, num: n }); return n; });
      await vTester(l.code, c); $("cap").focus();
    } catch (err) { toast("Échec de l'enregistrement : " + err.message, 1); $("bCell").disabled = false; }
  });
}

// =====================================================================  MONTER
async function vMonter() {
  const rec = await getDocs(query(collection(db, "packs"), orderBy("modifie_le", "desc"), limit(5)));
  V.innerHTML = entete("Monter un pack", "Scannez le QR du boîtier, ou tapez le numéro gravé au dos du carré QR.") +
  `<div class="grille g2"><div class="card">
    <button class="vif" id="bScan" style="width:100%;min-height:64px;font-size:17px">${I("scan")} Scanner le QR avec ce téléphone</button>
    <p class="muted" style="text-align:center;margin:14px 0">ou</p>
    <form id="fOuv" class="champs" style="grid-template-columns:1fr auto;align-items:end"><label>Numéro de série<input id="pk" placeholder="10K-2612-001" autocapitalize="characters" required style="font-family:ui-monospace,monospace;font-size:18px"></label><button>Ouvrir</button></form>
    <p class="muted" style="margin:14px 0 0">Astuce : sur un téléphone connecté à l'atelier, scanner le QR avec l'appareil photo ouvre directement la fiche de montage.</p>
  </div>
  <div class="card"><div class="h">Modèles et besoins en cellules</div><div class="scroll"><table><tbody>${tri(P).filter(p => p.actif).map(p => `<tr><td><b>${esc(p.code)}</b></td><td>${esc(p.nom)}</td><td>${cfg(p).n} × ${esc(F[p.format]?.nom || p.format)}</td><td><span class="puce">${cfg(p).txt}</span></td></tr>`).join("")}</tbody></table></div>
  ${rec.empty ? "" : `<div class="h" style="margin-top:18px">Récemment</div><div style="display:flex;gap:8px;flex-wrap:wrap">${rec.docs.map(d => `<a class="btn ghost petit" href="#/pack/${esc(d.id)}">${esc(d.id)}</a>`).join("")}</div>`}</div></div>`;
  $("bScan").onclick = scanner;
  $("fOuv").addEventListener("submit", e => { e.preventDefault(); const s = serie($("pk").value); if (!s) return toast("Numéro invalide. Format : 10K-2612-001", 1); go("#/pack/" + s.serie); });
}

// regroupement des cellules : S groupes en serie de P cellules en parallele, sommes de capacite equilibrees
function repartir(cells, c) {
  const g = Array.from({ length: c.s }, () => []);
  for (const x of [...cells].sort((a, b) => b.capacite - a.capacite)) {
    const libres = g.filter(t => t.length < c.p); if (!libres.length) break;
    libres.sort((a, b) => a.reduce((s, y) => s + y.capacite, 0) - b.reduce((s, y) => s + y.capacite, 0) || a.length - b.length)[0].push(x);
  }
  return g;
}
function analyse(cells, prod) {
  const c = cfg(prod), f = F[prod.format] || { ecart_cap: 8, ecart_ir: 15 };
  if (!cells.length) return null;
  const cap = cells.map(x => +x.capacite), ir = cells.map(x => +x.resistance);
  const groupes = Array.from({ length: c.s }, (_, i) => cells.filter(x => (x.groupe ?? 0) === i));
  const capPack = c.s > 1 ? Math.min(...groupes.map(g => g.reduce((s, x) => s + +x.capacite, 0))) : cap.reduce((a, b) => a + b, 0);
  const sp = (Math.max(...cap) - Math.min(...cap)) / Math.max(...cap) * 100, si = Math.max(...ir) - Math.min(...ir), al = [];
  if (sp > f.ecart_cap) al.push(`écart de capacité ${nf(sp, 1)} % (maximum ${nf(f.ecart_cap)} %)`);
  if (si > f.ecart_ir) al.push(`écart de résistance ${nf(si, 1)} mΩ (maximum ${nf(f.ecart_ir)} mΩ)`);
  if (new Set(cells.map(x => (x.marque + "|" + x.reference).toUpperCase())).size > 1) al.push("marques ou références mélangées");
  if (new Set(cells.map(x => x.courant_test)).size > 1) al.push("cellules testées à des courants différents");
  for (const x of cells) if (grade(x, F) !== "A") al.push(`${cid(x.num)} est en tri ${grade(x, F)}`);
  if (cells.some(x => x.format !== prod.format)) al.push("format de cellule différent de celui du produit");
  return { capPack, sp, si, al, f, wh: c.s * 3.6 * capPack / 1000 };
}
function suggestion(lib, n, f) {
  const gr = {}; for (const c of lib) if (grade(c, F) !== "Rebut") (gr[(c.marque + "|" + c.reference + "|" + c.courant_test).toUpperCase()] ||= []).push(c);
  let best = [], score = Infinity;
  for (const g of Object.values(gr)) { g.sort((a, b) => a.capacite - b.capacite);
    for (let i = 0; i + n <= g.length; i++) { const s = g.slice(i, i + n), c = s.map(x => x.capacite), r = s.map(x => x.resistance);
      let sc = (Math.max(...c) - Math.min(...c)) / Math.max(...c) * 100 / Math.max(f.ecart_cap, .1) + (Math.max(...r) - Math.min(...r)) / Math.max(f.ecart_ir, .1);
      sc += s.filter(x => grade(x, F) === "B").length; if (sc < score) { score = sc; best = s.map(x => x.id); } } }
  return best;
}

const CHOIX_MOD = {};   // numeros neutres GB : modele choisi au montage
async function vPack(id) {
  const u = serie(id), pd0 = u ? await getDoc(doc(db, "packs", u.serie)) : null;
  const modEff = pd0?.exists() ? pd0.data().modele : P[u?.modele] ? u.modele : CHOIX_MOD[u?.serie] || null;
  const prod = modEff ? P[modEff] : null;
  if (u && !prod && u.modele === "GB") {
    const L = tri(P).filter(x => x.actif !== false);
    V.innerHTML = entete(esc(u.serie), "QR neutre : choisissez le produit dans lequel vous montez ce QR.", `<a class="btn ghost" href="#/monter">${I("retour")} Monter</a>`) +
      `<div class="card"><div class="h">Quel produit montez-vous ?</div><div class="alerte info" style="margin:0 0 14px">${I("ok")}<div>Ce choix est définitif une fois le pack enregistré : le QR <b>${esc(u.serie)}</b> restera lié à ce produit (page client, garantie, caisse).</div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px">${L.map(x => `<button type="button" class="ghost" data-mod="${esc(x.code)}" style="min-height:64px;text-align:left;display:block"><b>${esc(x.nom)}</b><br><span class="muted">${esc(x.code)}${x.capacite_txt ? " · " + esc(x.capacite_txt) : ""}</span></button>`).join("")}</div></div>`;
    V.querySelectorAll("[data-mod]").forEach(b => b.onclick = () => { CHOIX_MOD[u.serie] = b.dataset.mod; afficher(); });
    return;
  }
  if (!prod) { V.innerHTML = entete("Pack " + esc(id || "")) + `<div class="card"><div class="alerte ko" style="margin:0">${I("alerte")}<div>${u ? `Le modèle <b>${esc(u.modele)}</b> n'existe pas encore : ajoutez-le dans Réglages › Produits.` : "Numéro de série invalide."}</div></div><p><a class="btn ghost" href="#/monter">${I("retour")} Retour</a></p></div>`; return; }
  const c = cfg(prod), f = F[prod.format] || { nom: prod.format, ecart_cap: 8, ecart_ir: 15 };
  const [pd, cs0, lib0, ph] = await Promise.all([Promise.resolve(pd0), getDocs(query(collection(db, "cellules"), where("pack", "==", u.serie))), libres(), getDoc(doc(db, "photos", prod.code))]);
  const p = pd.exists() ? pd.data() : null, cs = cs0.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.position || 0) - (b.position || 0));
  const lib = lib0.filter(x => x.format === prod.format && grade(x, F) !== "Rebut").sort((a, b) => a.num - b.num);
  const manque = c.n - cs.length, sug = manque > 0 ? suggestion(lib, manque, f) : [];
  const photo = ph.exists() ? ph.data().data : "";

  V.innerHTML = entete(esc(u.serie), "", `<a class="btn ghost" href="#/monter">${I("retour")} Monter</a><a class="btn ghost" href="/produit.html?id=${encodeURIComponent(u.serie)}&client=1" target="_blank" rel="noopener">Page client</a>`) +
  `<div class="card" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
    <div class="photo-prod" style="background-image:${photo ? `url('${esc(photo)}')` : "none"}"></div>
    <div style="flex:1 1 220px"><h2 style="font-size:20px">${esc(prod.nom)}</h2><div class="infos" style="margin-top:6px"><span><b>${c.n}</b> cellules ${esc(f.nom)}</span><span>Montage <b>${c.txt}</b></span><span>Garantie <b>${nf(prod.garantie_mois)}</b> mois</span></div></div>
    <div>${p ? statutPuce(p.statut) + `<div class="muted" style="margin-top:6px">Monté le ${dateFr(p.monte_le)} · ${esc(p.technicien || "")}</div>` : '<span class="puce bleu">Nouveau pack</span>' + (u.modele === "GB" ? '<div style="margin-top:8px"><button type="button" class="ghost petit" id="bChMod">Changer de produit</button></div>' : "")}</div>
  </div>
  <div class="grille g2">
    <div class="pile">
      <div class="card"><div class="h">Cellules du pack <small>${cs.length} / ${c.n}</small></div><div id="schema"></div><div id="ana"></div></div>
      ${manque > 0 ? `<div class="card"><div class="h">Ajouter ${manque} cellule${manque > 1 ? "s" : ""}<small>${lib.length} prête${lib.length > 1 ? "s" : ""} en ${esc(f.nom)}</small></div>
        ${sug.length ? `<div class="alerte info" style="margin:0 0 12px">${I("ok")}<div>Le meilleur groupe est coché : même lot, même courant de test, capacités et résistances les plus proches.</div></div>`
          : `<div class="alerte ko" style="margin:0 0 12px">${I("alerte")}<div>Pas assez de cellules ${esc(f.nom)} identiques en stock. Testez d'abord un lot.</div></div>`}
        ${lib.length ? `<div class="scroll" style="max-height:420px;overflow-y:auto"><table><thead><tr><th></th><th>N°</th><th>Tri</th><th>Lot</th><th class="d">Mesurée</th><th class="d">Rés.</th></tr></thead><tbody>
          ${lib.map(x => `<tr><td><input type="checkbox" class="ck" value="${esc(x.id)}" aria-label="${cid(x.num)}" style="width:22px;min-height:22px;accent-color:var(--vert3)" ${sug.includes(x.id) ? "checked" : ""}></td><td><b>${cid(x.num)}</b></td><td>${badge(grade(x, F))}</td><td class="muted">${esc(x.lot || "")}<br>${esc(x.marque || "")}</td><td class="d">${nf(x.capacite)} mAh<br><span class="muted">${pct(x) !== null ? nf(pct(x), 1) + " %" : ""}</span></td><td class="d">${nf(x.resistance, 1)} mΩ</td></tr>`).join("")}
        </tbody></table></div>` : ""}</div>` : ""}
    </div>
    <div class="pile">
      <form class="card" id="fPack"><div class="h">Fiche du pack</div><div class="champs">
        <label>Version de la carte<input id="carte" value="${esc(p?.carte || MEM.carte || "")}" placeholder="V2"></label>
        <label>Date de montage<input id="monte" type="date" value="${esc(p?.monte_le || aujourdhui())}"></label>
        <label>Statut<select id="statut">${Object.entries(STATUTS).map(([k, [t]]) => `<option value="${k}" ${(p?.statut || "stock") === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Technicien<input id="tech" value="${esc(p?.technicien || MOI.nom)}"></label>
        <label class="large">Notes<textarea id="notes" rows="2">${esc(p?.notes || "")}</textarea></label>
      </div><button id="bPack" class="vif" style="width:100%;min-height:54px;margin-top:16px;font-size:16px">${I("ok")} Enregistrer le pack</button></form>
      ${p ? `<div class="card"><div class="h">Suivi SAV <button class="ghost petit" id="bSav">${I("plus")} Intervention</button></div>
        ${(p.sav || []).length ? `<div class="sav">${[...p.sav].reverse().map(s => `<div><small>${dateFr(s.le)} · ${esc(s.par)}</small>${esc(s.txt)}</div>`).join("")}</div>` : '<p class="muted" style="margin:0">Aucune intervention. Notez ici chaque retour client, diagnostic ou réparation.</p>'}</div>` : ""}
    </div>
  </div>`;

  const dessiner = () => {
    const ids = [...V.querySelectorAll(".ck:checked")].map(x => x.value), nouv = lib.filter(x => ids.includes(x.id));
    // cellules deja montees + cellules cochees, reparties en groupes
    let groupes;
    if (!cs.length) groupes = repartir(nouv, c);
    else { groupes = Array.from({ length: c.s }, (_, i) => cs.filter(x => (x.groupe ?? 0) === i)); for (const x of [...nouv].sort((a, b) => b.capacite - a.capacite)) { const t = groupes.filter(g => g.length < c.p).sort((a, b) => a.reduce((s, y) => s + y.capacite, 0) - b.reduce((s, y) => s + y.capacite, 0))[0]; if (t) t.push(x); } }
    groupes.forEach((g, i) => g.forEach(x => x._g = i));
    const tout = groupes.flat().map(x => ({ ...x, groupe: x._g }));
    $("schema").innerHTML = `<div class="schema">${groupes.map((g, i) => `<div class="groupe">${c.s > 1 ? `<small>Groupe ${i + 1}</small>` : ""}<div style="display:flex;gap:8px;flex-wrap:wrap;${c.s > 1 ? "flex-direction:column" : ""}">
      ${Array.from({ length: c.p }, (_, k) => { const x = g[k]; return x ? `<div class="cel ${esc(grade(x, F))} ${cs.some(y => y.id === x.id) ? "" : "nouv"}" title="${cid(x.num)}">${cid(x.num).slice(2)}<span>${nf(x.capacite)}</span></div>` : '<div class="cel libre">libre</div>'; }).join("")}</div></div>`).join("")}</div>
      <div class="legende"><span><i style="background:var(--A)"></i>Tri A</span><span><i style="background:var(--B)"></i>Tri B</span>${nouv.length ? '<span><i style="background:var(--energie)"></i>Cochée, pas encore enregistrée</span>' : ""}</div>`;
    const a = analyse(tout, prod);
    $("ana").innerHTML = a ? `<div class="analyse"><div><b>${nf(a.capPack)} mAh</b><span>Capacité du pack${c.s > 1 ? " (groupe le plus faible)" : ""}</span></div><div><b>${nf(a.wh, 1)} Wh</b><span>Énergie (${nf(c.s * 3.6, 1)} V nominal)</span></div>
      <div><b style="color:${a.sp > a.f.ecart_cap ? "var(--R)" : "var(--A)"}">${nf(a.sp, 1)} %</b><span>Écart de capacité</span></div><div><b style="color:${a.si > a.f.ecart_ir ? "var(--R)" : "var(--A)"}">${nf(a.si, 1)} mΩ</b><span>Écart de résistance</span></div></div>
      ${a.al.length ? `<div class="alerte ko">${I("alerte")}<div><b>À vérifier :</b> ${esc(a.al.join(" · "))}</div></div>` : tout.length >= c.n ? `<div class="alerte okk">${I("ok")}<div><b>Pack complet et bien appairé.</b></div></div>` : ""}` : "";
    return tout;
  };
  dessiner();
  if ($("bChMod")) $("bChMod").onclick = () => { delete CHOIX_MOD[u.serie]; afficher(); };
  V.querySelectorAll(".ck").forEach(x => x.addEventListener("change", () => {
    if (V.querySelectorAll(".ck:checked").length > manque) { x.checked = false; return toast(`Ce produit prend ${c.n} cellules : ${manque} de plus au maximum.`, 1); }
    dessiner(); }));
  if ($("bSav")) $("bSav").onclick = () => {
    const d = fenetre(`<h2>Intervention SAV · ${esc(u.serie)}</h2><form id="fSav"><div class="champs"><label>Date<input name="le" type="date" value="${aujourdhui()}"></label>
      <label class="large">Problème, diagnostic, réparation<textarea name="txt" rows="4" required placeholder="Ex. : ne charge plus. Carte remplacée par V3, cellules OK."></textarea></label></div>
      <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button>Ajouter</button></div></form>`);
    d.querySelector("#fSav").addEventListener("submit", async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target));
      await updateDoc(doc(db, "packs", u.serie), { sav: [...(p.sav || []), { le: fd.le, txt: fd.txt.trim(), par: MOI.nom }], statut: "sav", modifie_le: new Date().toISOString() });
      fermer(); toast("Intervention ajoutée."); afficher(); });
  };
  $("fPack").addEventListener("submit", async e => {
    e.preventDefault(); $("bPack").disabled = true;
    const tout = dessiner(), monte = $("monte").value || aujourdhui(), now = new Date().toISOString();
    MEM.carte = $("carte").value.trim(); garder();
    try {
      await runTransaction(db, async tx => {
        const ajout = tout.filter(x => !cs.some(y => y.id === x.id)), snaps = await Promise.all(ajout.map(x => tx.get(doc(db, "cellules", x.id))));
        const vendu = Object.values(P).find(x => x.lien_atelier === modEff && x.en_vente !== false), codeStock = vendu ? vendu.code : modEff;
        const stk = !p ? await tx.get(doc(db, "stocks", codeStock)) : null;
        const nomc = !p ? await tx.get(doc(db, "nomenclatures", codeStock)).catch(() => null) : null;
        for (const s of snaps) if (!s.exists() || s.data().pack) throw new Error((s.id || "") + " vient d'être prise dans un autre pack. Rechargez la page.");
        tx.set(doc(db, "packs", u.serie), { modele: modEff, carte: $("carte").value.trim(), technicien: $("tech").value.trim(), notes: $("notes").value.trim(), statut: $("statut").value,
          monte_le: monte, modifie_le: now, cree_le: p?.cree_le || now, sav: p?.sav || [], vendu_le: p?.vendu_le || null, vente: p?.vente || null });
        tx.set(doc(db, "packs_public", u.serie), { modele: modEff, monte_le: monte });
        if (stk) { const sd = stk.exists() ? stk.data() : {}, q = { ...(sd.q || {}) }, vide = { ...(sd.vide || {}) }; q[EMP_DEF] = (q[EMP_DEF] || 0) + 1;
          const ev = (vide[EMP_DEF] || 0) > 0 ? EMP_DEF : Object.keys(vide).find(k => vide[k] > 0); if (ev) vide[ev] -= 1;   // une coque vide en stock devient ce pack
          tx.set(stk.ref, { q, vide }, { merge: true });
          tx.set(doc(db, "mouvements", "AT-" + u.serie), { date: monte, le: now, code: codeStock, emplacement: EMP_DEF, qte: 1, type: "atelier", ref: u.serie, par: $("tech").value.trim() }); }
        if (nomc && nomc.exists()) (nomc.data().lignes || []).forEach((l, i) => tx.set(doc(db, "mouvements_comp", "AT-" + u.serie + "-" + i), { date: monte, le: now, code: l.comp, qte: -(+l.qte || 0), type: "atelier", produit: codeStock, ref: u.serie, par: $("tech").value.trim() }));
        const pos = {}; tout.forEach(x => { pos[x.groupe] = (pos[x.groupe] || 0) + 1; });
        const cpt = {}; for (const x of [...tout].sort((a, b) => a.groupe - b.groupe)) { cpt[x.groupe] = (cpt[x.groupe] || 0) + 1; x.position = x.groupe * c.p + cpt[x.groupe]; }
        for (const x of ajout) tx.update(doc(db, "cellules", x.id), { pack: u.serie, groupe: x.groupe, position: x.position });
      });
      toast("Pack " + u.serie + " enregistré."); afficher();
    } catch (err) { toast("Échec : " + err.message, 1); $("bPack").disabled = false; }
  });
  // retirer une cellule (clic sur la pastille d'une cellule montee)
  $("schema").addEventListener("click", async e => {
    const el = e.target.closest(".cel:not(.libre):not(.nouv)"); if (!el) return;
    const x = cs.find(y => cid(y.num) === el.title); if (!x || !confirmer(`Retirer ${el.title} de ce pack ? Elle revient dans le stock.`)) return;
    await updateDoc(doc(db, "cellules", x.id), { pack: null, position: null, groupe: null }); toast(el.title + " retirée."); afficher();
  });
}

// ---------- scanner de QR (camera du telephone) ----------
let flux = null, boucle = 0;
function arreterCamera() { cancelAnimationFrame(boucle); if (flux) { flux.getTracks().forEach(t => t.stop()); flux = null; } }
async function scanner() {
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
    fenetre(`<h2>Scanner un QR</h2><p>Ce navigateur ne sait pas lire les QR directement. Ouvrez l'<b>appareil photo</b> du téléphone et visez le QR : comme vous êtes connecté à l'atelier, la fiche du pack s'ouvre toute seule.</p><div class="pied"><button data-fermer>Compris</button></div>`); return;
  }
  const d = fenetre(`<h2>Scanner un QR</h2><p class="muted" style="margin:0 0 12px">Visez le carré QR du boîtier.</p><video id="cam" playsinline muted></video><div class="pied"><button class="ghost" data-fermer>Fermer</button></div>`);
  try {
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = d.querySelector("#cam"); v.srcObject = flux; await v.play();
    const det = new BarcodeDetector({ formats: ["qr_code"] });
    const tour = async () => { if (!flux) return;
      try { const r = await det.detect(v); const t = r[0]?.rawValue || ""; const m = /\/P\/([A-Z0-9-]+)/i.exec(t) || /^([A-Z0-9]{2,6}-\d{4}-\d{3,4})$/i.exec(t);
        if (m && serie(m[1])) { fermer(); go("#/pack/" + serie(m[1]).serie); return; } } catch (e) {}
      boucle = requestAnimationFrame(tour); };
    tour();
  } catch (e) { d.querySelector("#cam").outerHTML = `<div class="alerte ko">${I("alerte")}<div>Caméra non disponible : autorisez l'accès à la caméra pour ce site.</div></div>`; }
}

// =====================================================================  PACKS
let fPk = { q: "", modele: "", mois: "", statut: "" };
async function vPacks() {
  const s = await getDocs(query(collection(db, "packs"), orderBy("modifie_le", "desc"), limit(1000)));
  const rows = s.docs.map(d => ({ serie: d.id, ...d.data() }));
  const mois = [...new Set(rows.map(r => cleMois(r.monte_le || "")).filter(Boolean))].sort().reverse();
  V.innerHTML = entete("Packs", `${rows.length} pack${rows.length > 1 ? "s" : ""} enregistré${rows.length > 1 ? "s" : ""}`, `<button class="ghost" id="bCsv">${I("dl")} Exporter la sélection</button>`) +
  `<div class="card"><div class="filtres">
    <label>Rechercher<input id="q" value="${esc(fPk.q)}" placeholder="N° de série, cellule C-00012, carte, note…"></label>
    <label>Produit<select id="fm"><option value="">Tous</option>${tri(P).map(p => `<option value="${esc(p.code)}" ${fPk.modele === p.code ? "selected" : ""}>${esc(p.nom)}</option>`).join("")}</select></label>
    <label>Mois<select id="fmo"><option value="">Tous</option>${mois.map(m => `<option value="${m}" ${fPk.mois === m ? "selected" : ""}>${moisDe(m)}</option>`).join("")}</select></label>
    <label>Statut<select id="fs"><option value="">Tous</option>${Object.entries(STATUTS).map(([k, [t]]) => `<option value="${k}" ${fPk.statut === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
  </div><div class="scroll"><table><thead><tr><th>N° de série</th><th>Produit</th><th>Statut</th><th>Carte</th><th>Monté le</th><th>Technicien</th></tr></thead><tbody id="lp"></tbody></table></div><p id="vide0" class="muted"></p></div>`;
  let sel = [];
  const dessiner = () => {
    fPk = { q: $("q").value.trim(), modele: $("fm").value, mois: $("fmo").value, statut: $("fs").value }; const q = fPk.q.toLowerCase();
    sel = rows.filter(r => (!fPk.modele || r.modele === fPk.modele) && (!fPk.mois || cleMois(r.monte_le || "") === fPk.mois) && (!fPk.statut || (r.statut || "stock") === fPk.statut)
      && (!q || [r.serie, r.carte, r.notes, r.technicien, ...(r.sav || []).map(x => x.txt)].join(" ").toLowerCase().includes(q)));
    $("lp").innerHTML = sel.map(r => `<tr class="clic" data-href="#/pack/${esc(r.serie)}"><td><b>${esc(r.serie)}</b></td><td>${esc(P[r.modele]?.nom || r.modele)}</td><td>${statutPuce(r.statut)}${(r.sav || []).length ? ` <span class="puce or">${r.sav.length} SAV</span>` : ""}</td><td>${esc(r.carte || "")}</td><td>${dateFr(r.monte_le)}</td><td>${esc(r.technicien || "")}</td></tr>`).join("");
    $("vide0").textContent = sel.length ? "" : "Aucun pack ne correspond.";
  };
  dessiner();
  for (const k of ["q", "fm", "fmo", "fs"]) $(k).addEventListener("input", dessiner);
  $("q").addEventListener("keydown", async e => { if (e.key !== "Enter") return; const t = $("q").value.trim().toUpperCase();
    if (/^C-?\d+$/.test(t)) { const c = await getDoc(doc(db, "cellules", cid(+t.replace(/\D/g, "")))); if (!c.exists()) return toast("Cellule introuvable.", 1);
      if (!c.data().pack) return toast(cid(+t.replace(/\D/g, "")) + " n'est dans aucun pack (lot " + (c.data().lot || "?") + ").", 1); go("#/pack/" + c.data().pack); }
    else if (serie(t)) go("#/pack/" + serie(t).serie); });
  $("bCsv").onclick = async () => { const cells = (await getDocs(query(collection(db, "cellules"), where("pack", "!=", null)))).docs.map(d => d.data());
    await classeur("GreenBridge_packs_" + aujourdhui(), feuillesPacks(sel, cells)); };
}

// =====================================================================  RAPPORTS (Excel, un par mois, obligatoire)
const COLS_C = ["Cellule", "Lot", "Format", "Marque", "Référence", "Cap. annoncée (mAh)", "Cap. mesurée (mAh)", "% de l'annoncé", "Résistance (mΩ)", "Tension (V)", "Courant de test (mA)", "Appareil", "Technicien", "Testée le", "Tri", "Pack", "Groupe", "Position"];
const ligneC = c => [cid(c.num), c.lot || "", c.format, c.marque, c.reference, c.cap_nominale, c.capacite, pct(c) !== null ? +pct(c).toFixed(1) : "", c.resistance, c.tension ?? "", c.courant_test, c.appareil, c.technicien, (c.teste_le || "").slice(0, 16).replace("T", " "), grade(c, F), c.pack || "", c.pack ? (c.groupe ?? 0) + 1 : "", c.position ?? ""];
function feuillesPacks(packs, cells) {
  const par = {}; for (const c of cells) if (c.pack) (par[c.pack] ||= []).push(c);
  const resume = [["N° de série", "Produit", "Statut", "Monté le", "Technicien", "Carte", "Nb cellules", "Capacité pack (mAh)", "Écart cap. (%)", "Écart rés. (mΩ)", "Lots", "Interventions SAV", "Notes"]];
  const det = [["Pack", ...COLS_C]];
  for (const r of [...packs].sort((a, b) => a.serie.localeCompare(b.serie))) {
    const cs = (par[r.serie] || []).sort((a, b) => (a.position || 0) - (b.position || 0)), pr = P[r.modele], a = pr && cs.length ? analyse(cs, pr) : null;
    resume.push([r.serie, pr?.nom || r.modele, (STATUTS[r.statut || "stock"] || STATUTS.stock)[0], r.monte_le, r.technicien, r.carte, cs.length, a ? Math.round(a.capPack) : "", a ? +a.sp.toFixed(1) : "", a ? +a.si.toFixed(1) : "",
      [...new Set(cs.map(c => c.lot).filter(Boolean))].join(", "), (r.sav || []).map(s => s.le + " : " + s.txt).join(" | "), r.notes || ""]);
    for (const c of cs) det.push([r.serie, ...ligneC(c)]);
  }
  return [["Packs", resume], ["Cellules des packs", det]];
}
async function donneesMois(k) {
  const deb = k + "-01", fin = moisSuivant(k) + "-01";
  const [pk, ct] = await Promise.all([getDocs(query(collection(db, "packs"), where("monte_le", ">=", deb), where("monte_le", "<", fin))),
    getDocs(query(collection(db, "cellules"), where("teste_le", ">=", deb), where("teste_le", "<", fin)))]);
  const packs = pk.docs.map(d => ({ serie: d.id, ...d.data() })), testees = ct.docs.map(d => ({ id: d.id, ...d.data() }));
  const cellsPacks = (await Promise.all(packs.map(p => getDocs(query(collection(db, "cellules"), where("pack", "==", p.serie)))))).flatMap(s => s.docs.map(d => d.data()));
  return { packs, testees, cellsPacks };
}
function statsMois(d) {
  const n = { A: 0, B: 0, Rebut: 0 }; for (const c of d.testees) n[grade(c, F)] = (n[grade(c, F)] || 0) + 1;
  const parProd = {}; for (const p of d.packs) parProd[p.modele] = (parProd[p.modele] || 0) + 1;
  const parLot = {}; for (const c of d.testees) (parLot[c.lot || "—"] ||= []).push(c);
  const parTech = {}; for (const c of d.testees) parTech[c.technicien || "—"] = (parTech[c.technicien || "—"] || 0) + 1;
  return { n, parProd, parLot, parTech, sav: d.packs.filter(p => (p.sav || []).length).length };
}
async function rapportMois(k) {
  const d = await donneesMois(k), s = statsMois(d), t = d.testees.length || 1;
  const res = [["GreenBridge Technologies · Rapport de production"], ["Mois", moisDe(k)], ["Généré le", new Date().toLocaleString("fr-FR")], ["Par", MOI.nom + " (" + MOI.email + ")"], [],
    ["PRODUCTION"], ["Packs montés", d.packs.length], ...Object.entries(s.parProd).map(([m, n]) => ["   " + (P[m]?.nom || m), n]), [],
    ["TESTS DE CELLULES"], ["Cellules testées", d.testees.length], ["Tri A", s.n.A, +(s.n.A / t * 100).toFixed(1) + " %"], ["Tri B", s.n.B, +(s.n.B / t * 100).toFixed(1) + " %"], ["Rebut", s.n.Rebut, +(s.n.Rebut / t * 100).toFixed(1) + " %"], [],
    ["PAR TECHNICIEN (cellules testées)"], ...Object.entries(s.parTech), []];
  const lots = [["Lot", "Marque", "Référence", "Format", "Cap. annoncée", "Fournisseur", "Reçu le", "Quantité", "Prix unitaire (F)", "Testées ce mois", "Tri A", "Tri B", "Rebut", "Cap. moyenne (mAh)", "% moyen", "Rés. moyenne (mΩ)"]];
  for (const [code, cs] of Object.entries(s.parLot)) { const l = L[code] || {}, g = k2 => cs.filter(c => grade(c, F) === k2).length, m = f => cs.reduce((a, c) => a + (+f(c) || 0), 0) / cs.length;
    lots.push([code, l.marque || cs[0].marque, l.reference || cs[0].reference, l.format || cs[0].format, l.cap_nominale || cs[0].cap_nominale, l.fournisseur || "", l.recu_le || "", l.quantite || "", l.prix || "", cs.length, g("A"), g("B"), g("Rebut"), Math.round(m(c => c.capacite)), +m(c => pct(c) || 0).toFixed(1), +m(c => c.resistance).toFixed(1)]); }
  const fp = feuillesPacks(d.packs, d.cellsPacks);
  await classeur(`GreenBridge_rapport_${k}`, [["Résumé", res], fp[0], fp[1], ["Cellules testées", [COLS_C, ...d.testees.sort((a, b) => a.num - b.num).map(ligneC)]], ["Lots", lots]]);
  await setDoc(doc(db, "exports", k), { mois: k, par: MOI.nom, email: MOI.email, le: new Date().toISOString(), packs: d.packs.length, cellules: d.testees.length });
  if (rapportDu === k) { rapportDu = null; menu((location.hash.split("/")[1] || "accueil")); }
}
function chargerXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = XLSX_URL; s.onload = () => ok(window.XLSX); s.onerror = () => ko(new Error("module Excel indisponible")); document.head.appendChild(s); });
}
async function classeur(nom, feuilles) {
  try {
    const X = await chargerXlsx(), wb = X.utils.book_new();
    for (const [n, rows] of feuilles) { const ws = X.utils.aoa_to_sheet(rows); ws["!cols"] = (rows[0] || []).map((_, i) => ({ wch: Math.min(40, Math.max(10, ...rows.map(r => String(r[i] ?? "").length + 2))) })); X.utils.book_append_sheet(wb, ws, n.slice(0, 31)); }
    X.writeFile(wb, nom + ".xlsx"); toast("Fichier Excel téléchargé.");
  } catch (e) {     // secours : un CSV par feuille
    for (const [n, rows] of feuilles) { const b = new Blob(["\ufeff" + rows.map(l => l.map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(";")).join("\r\n")], { type: "text/csv" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nom + "_" + n.replace(/\W+/g, "_") + ".csv"; a.click(); }
    toast("Excel indisponible : fichiers CSV téléchargés.");
  }
}
// au demarrage : le rapport du mois precedent est obligatoire
async function verifierRapport() {
  const cur = cleMois(aujourdhui()), prev = moisPrecedent(cur);
  try {
    if ((await getDoc(doc(db, "exports", prev))).exists()) return;
    const avant = await compter(query(collection(db, "cellules"), where("teste_le", "<", cur + "-01"))) + await compter(query(collection(db, "packs"), where("monte_le", "<", cur + "-01")));
    if (!avant) return;
    rapportDu = prev; menu((location.hash.split("/")[1] || "accueil").split("?")[0]);
    const d = fenetre(`<div style="display:flex;gap:14px;align-items:center;margin-bottom:10px"><div class="kpi"><div class="ic or">${I("cal")}</div></div><h2 style="margin:0">Rapport de ${moisDe(prev)}</h2></div>
      <p>Nouveau mois : le rapport de production de <b>${moisDe(prev)}</b> doit être téléchargé avant de continuer. Il contient les packs montés, chaque cellule avec ses mesures, les lots et le tri.</p>
      <p class="muted">Rangez-le dans votre dossier « Rapports GreenBridge » : c'est aussi votre sauvegarde.</p>
      <div class="pied"><button class="vif" id="bRap" style="min-height:52px">${I("dl")} Télécharger le rapport (Excel)</button></div>`, true);
    d.querySelector("#bRap").onclick = async ev => { ev.target.disabled = true; ev.target.textContent = "Préparation…"; try { await rapportMois(prev); fermer(); toast("Rapport de " + moisDe(prev) + " téléchargé. Merci !"); afficher(); } catch (e) { toast("Échec : " + e.message, 1); ev.target.disabled = false; ev.target.textContent = "Réessayer"; } };
  } catch (e) { console.warn(e); }
}
async function vRapports(arg) {
  const cur = cleMois(aujourdhui()), k = /^\d{4}-\d{2}$/.test(arg) ? arg : moisPrecedent(cur);
  const [ex, d] = await Promise.all([getDocs(collection(db, "exports")), donneesMois(k)]);
  const faits = {}; ex.forEach(x => faits[x.id] = x.data());
  const s = statsMois(d), t = d.testees.length || 1;
  const dates = [...Object.values(L).flatMap(l => [l.cree_le, l.recu_le]), ...Object.keys(faits)].filter(Boolean).map(x => x.slice(0, 7)).sort();
  const debut = dates[0] || cur;                       // premier mois d'utilisation de l'atelier
  const liste = []; for (let m = cur, i = 0; i < 12 && m >= debut; i++, m = moisPrecedent(m)) liste.push(m);
  V.innerHTML = entete("Rapports mensuels", "Chaque début de mois, le rapport Excel du mois précédent est obligatoire : il sert de bilan et de sauvegarde.",
    `<button class="ghost" id="bTout">${I("dl")} Sauvegarde complète</button>`) +
  `<div class="grille" style="grid-template-columns:minmax(0,260px) 1fr;gap:16px" id="gr">
    <div class="card" style="padding:12px"><div style="display:grid;gap:4px">${liste.map(m => `<a href="#/rapports/${m}" class="btn ${m === k ? "" : "ghost"}" style="justify-content:space-between;border:0">${moisDe(m)}${m === cur ? '<span class="puce bleu">en cours</span>' : faits[m] ? `<span style="color:${m === k ? "var(--energie)" : "var(--A)"}">${I("ok")}</span>` : '<span class="puce or">à faire</span>'}</a>`).join("")}</div></div>
    <div class="pile">
      <div class="card"><div class="h">${moisDe(k)} ${k === cur ? '<small>mois en cours, chiffres provisoires</small>' : faits[k] ? `<small>Téléchargé le ${dateFr(faits[k].le)} par ${esc(faits[k].par)}</small>` : ""}</div>
        <div class="grille" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
          <div class="kpi"><div class="ic">${I("monter")}</div><div><span>Packs montés</span><b>${d.packs.length}</b></div></div>
          <div class="kpi"><div class="ic bleu">${I("tester")}</div><div><span>Cellules testées</span><b>${d.testees.length}</b></div></div>
          <div class="kpi"><div class="ic or">${I("ok")}</div><div><span>Tri A</span><b>${d.testees.length ? nf(s.n.A / t * 100) + " %" : "—"}</b></div></div>
          <div class="kpi"><div class="ic rouge">${I("alerte")}</div><div><span>Packs avec SAV</span><b>${s.sav}</b></div></div>
        </div>
        ${d.testees.length ? `<div class="barre" style="height:12px;margin-top:18px"><i class="a" style="width:${s.n.A / t * 100}%"></i><i class="b" style="width:${s.n.B / t * 100}%"></i><i class="r" style="width:${s.n.Rebut / t * 100}%"></i></div>
          <div class="legende"><span><i style="background:var(--A)"></i>A : ${s.n.A}</span><span><i style="background:var(--B)"></i>B : ${s.n.B}</span><span><i style="background:var(--R)"></i>Rebut : ${s.n.Rebut}</span></div>` : ""}
        <div style="margin-top:18px"><button class="${faits[k] || k === cur ? "ghost" : "vif"}" id="bRap">${I("dl")} ${faits[k] ? "Retélécharger" : "Télécharger"} le rapport Excel</button></div>
      </div>
      <div class="grille g2">
        <div class="card"><div class="h">Packs par produit</div>${Object.keys(s.parProd).length ? `<table><tbody>${Object.entries(s.parProd).map(([m, n]) => `<tr><td>${esc(P[m]?.nom || m)}</td><td class="d"><b>${n}</b></td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aucun pack ce mois.</p>'}</div>
        <div class="card"><div class="h">Cellules par lot</div>${Object.keys(s.parLot).length ? `<table><tbody>${Object.entries(s.parLot).map(([c, cs]) => `<tr><td><b>${esc(c)}</b><br><span class="muted">${esc(cs[0].marque || "")} ${esc(cs[0].reference || "")}</span></td><td class="d">${cs.length}<br><span class="muted">${nf(cs.filter(x => grade(x, F) === "A").length / cs.length * 100)} % A</span></td></tr>`).join("")}</tbody></table>` : '<p class="muted">Aucun test ce mois.</p>'}</div>
      </div>
    </div></div>`;
  if (matchMedia("(max-width:899px)").matches) $("gr").style.gridTemplateColumns = "1fr";
  $("bRap").onclick = async e => { e.target.disabled = true; try { await rapportMois(k); afficher(); } catch (er) { toast("Échec : " + er.message, 1); e.target.disabled = false; } };
  $("bTout").onclick = async () => {
    const [pk, cl] = await Promise.all([getDocs(collection(db, "packs")), getDocs(collection(db, "cellules"))]);
    const cells = cl.docs.map(x => x.data()).sort((a, b) => a.num - b.num), fp = feuillesPacks(pk.docs.map(x => ({ serie: x.id, ...x.data() })), cells);
    await classeur("GreenBridge_sauvegarde_" + aujourdhui(), [fp[0], ["Toutes les cellules", [COLS_C, ...cells.map(ligneC)]],
      ["Lots", [["Lot", "Marque", "Référence", "Format", "Cap. annoncée", "Quantité", "Fournisseur", "Reçu le", "Prix", "Courant test", "Appareil", "Terminé"], ...Object.values(L).map(l => [l.code, l.marque, l.reference, l.format, l.cap_nominale, l.quantite, l.fournisseur, l.recu_le, l.prix, l.courant_test, l.appareil, l.clos ? "oui" : "non"])]]]);
  };
}

// =====================================================================  REGLAGES
let ongletR = "produits";
const ongletsR = () => MOI.role === "associe" ? [["produits", "Produits"], ["formats", "Formats et seuils"], ["profil", "Mon profil"]] : [["formats", "Formats et seuils"], ["profil", "Mon profil"]];
async function reduirePhoto(fichier) {
  const img = await createImageBitmap(fichier);
  for (const hmax of [700, 560, 440]) {
    const k = Math.min(1, hmax / img.height), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", .85); if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/png");
    if (url.length < 900000) return url;
    const jpg = c.toDataURL("image/jpeg", .85); if (jpg.length < 900000) return jpg;
  }
  throw new Error("photo trop lourde");
}
async function vReglages() {
  if (MOI.role !== "associe" && ongletR === "produits") ongletR = "formats";
  const ph = {}; if (ongletR === "produits") (await getDocs(collection(db, "photos"))).forEach(d => ph[d.id] = d.data().data);
  V.innerHTML = entete("Réglages", "Produits, formats de cellules, seuils de tri et profil.") +
  `<div class="onglets">${ongletsR().map(([k, t]) => `<button data-o="${k}" class="${ongletR === k ? "on" : ""}">${t}</button>`).join("")}</div><div id="reg"></div>`;
  V.querySelectorAll("[data-o]").forEach(b => b.onclick = () => { ongletR = b.dataset.o; afficher(); });
  const R = $("reg");
  if (ongletR === "produits") {
    const parCat = {}; for (const p of tri(P)) (parCat[p.categorie || "Autre"] ||= []).push(p);
    R.innerHTML = `<div class="actions" style="margin-bottom:16px"><button class="vif" id="bNP">${I("plus")} Nouveau produit</button></div>` +
      Object.entries(parCat).map(([cat, ps]) => `<h3 style="font-size:15px;color:var(--soft);margin:6px 0 10px;text-transform:uppercase;letter-spacing:.06em">${esc(cat)}</h3><div class="grille g3" style="margin-bottom:20px">
      ${ps.map(p => `<div class="card produit" data-p="${esc(p.code)}"><div class="photo-prod" style="background-image:${ph[p.code] ? `url('${esc(ph[p.code])}')` : "none"}">${ph[p.code] ? "" : `<div style="display:grid;place-items:center;height:100%;color:#B8C4BC">${I("photo")}</div>`}</div>
        <div style="flex:1"><h3>${esc(p.nom)}</h3><div class="infos"><span style="font-family:ui-monospace,monospace"><b>${esc(p.code)}</b></span><span>${cfg(p).n} × ${esc(F[p.format]?.nom || p.format)} · ${cfg(p).txt}</span><span>${nf(p.garantie_mois)} mois</span></div>
        <div style="margin-top:8px">${p.actif ? '<span class="puce">Actif</span>' : '<span class="puce gris">Inactif</span>'}</div></div></div>`).join("")}</div>`).join("");
    $("bNP").onclick = () => formProduit();
    R.querySelectorAll("[data-p]").forEach(x => x.onclick = () => formProduit(P[x.dataset.p], ph[x.dataset.p]));
  }
  if (ongletR === "formats") {
    R.innerHTML = `<div class="card"><div class="h">Formats de cellules et seuils de tri <button class="vif petit" id="bNF">${I("plus")} Nouveau format</button></div>
      <p class="muted" style="margin-top:-6px">Tri A : capacité ≥ « % A » de l'annoncée et résistance ≤ max. Tri B : ≥ « % B » et résistance ≤ 1,25 × max. Les écarts maximum servent au contrôle d'appairage des packs.</p>
      <div class="scroll"><table><thead><tr><th>Format</th><th>Chimie</th><th class="d">% A</th><th class="d">% B</th><th class="d">Rés. max</th><th class="d">Écart cap.</th><th class="d">Écart rés.</th></tr></thead><tbody>
      ${tri(F).map(f => `<tr class="clic" data-f="${esc(f.code)}"><td><b>${esc(f.nom)}</b><br><span class="muted">${esc(f.code)}</span></td><td>${esc(f.chimie || "")}</td><td class="d">${nf(f.pct_a)} %</td><td class="d">${nf(f.pct_b)} %</td><td class="d">${nf(f.ir_max)} mΩ</td><td class="d">${nf(f.ecart_cap)} %</td><td class="d">${nf(f.ecart_ir)} mΩ</td></tr>`).join("")}</tbody></table></div></div>`;
    $("bNF").onclick = () => formFormat();
    R.querySelectorAll("[data-f]").forEach(x => x.onclick = () => formFormat(F[x.dataset.f]));
  }
  if (ongletR === "profil") {
    R.innerHTML = `<form class="card" id="fProf" style="max-width:560px"><div class="h">Mon profil</div><div class="champs">
      <label class="large">Nom affiché (technicien)<input name="nom" value="${esc(MOI.nom)}" required><span class="aide">Enregistré automatiquement sur chaque cellule testée et chaque pack monté.</span></label>
      <label class="large">E-mail<input value="${esc(MOI.email)}" disabled></label></div>
      <div class="pied" style="display:flex;justify-content:flex-end;margin-top:16px"><button>Enregistrer</button></div>
      <p class="muted" style="margin:16px 0 0">Ajouter un technicien : console Firebase › Authentication › Ajouter un utilisateur. Il choisit ensuite son nom ici.</p></form>`;
    $("fProf").addEventListener("submit", async e => { e.preventDefault(); const nom = new FormData(e.target).get("nom").trim(); await setDoc(doc(db, "profils", MOI.uid), { nom, email: MOI.email }, { merge: true });
      MOI.nom = nom; $("moiNom").textContent = nom; $("avatar").textContent = nom.slice(0, 1).toUpperCase(); toast("Profil enregistré."); });
  }
}
function formProduit(p, photo) {
  const e = !!p; p = p || { code: "", nom: "", categorie: "Powerbank", capacite_txt: "", format: "18650", garantie_mois: 12, actif: true, ordre: Object.keys(P).length + 1, serie_s: 1, para_p: 3 };
  const c = cfg(p);
  const d = fenetre(`<h2>${e ? esc(p.nom) : "Nouveau produit"}</h2><p class="muted" style="margin:0 0 16px">Le code est le début du numéro de série gravé sur le QR (ex. <b>10K</b>-2612-001).</p>
  <form id="fP"><div style="display:flex;gap:14px;align-items:center;margin-bottom:16px"><div class="photo-prod" id="apercu" style="width:96px;height:96px;background-image:${photo ? `url('${esc(photo)}')` : "none"}"></div>
    <label style="flex:1">Photo (fond transparent idéal)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"><span class="aide">Affichée au centre de la page client</span></label></div>
  <div class="champs">
    <label>Code<input name="code" value="${esc(p.code)}" ${e ? "readonly" : 'placeholder="ex. GW1"'} required pattern="[A-Za-z0-9]{2,6}" title="2 à 6 lettres ou chiffres"></label>
    <label>Nom<input name="nom" value="${esc(p.nom)}" required></label>
    <label>Catégorie<input name="categorie" list="cats" value="${esc(p.categorie || "")}"><datalist id="cats">${CATEGORIES.map(x => `<option value="${x}">`).join("")}</datalist></label>
    <label>Capacité affichée au client<input name="capacite_txt" value="${esc(p.capacite_txt || "")}" placeholder="10 000 mAh"></label>
    <label>Format des cellules<select name="format">${tri(F).map(f => `<option value="${esc(f.code)}" ${p.format === f.code ? "selected" : ""}>${esc(f.nom)}</option>`).join("")}</select></label>
    <label>Cellules en série (S)<input name="serie_s" inputmode="numeric" value="${c.s}"><span class="aide">1 pour un powerbank 3,7 V</span></label>
    <label>Cellules en parallèle (P)<input name="para_p" inputmode="numeric" value="${c.p}"><span class="aide">par groupe série</span></label>
    <label>Garantie (mois)<input name="garantie_mois" inputmode="numeric" value="${esc(p.garantie_mois)}"></label>
    <label>Ordre d'affichage<input name="ordre" inputmode="numeric" value="${esc(p.ordre)}"></label>
    <label class="case"><input type="checkbox" name="actif" ${p.actif ? "checked" : ""}> Produit actif</label>
  </div><p class="muted" id="resume"></p>
  <div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button id="bP" class="vif">${e ? "Enregistrer" : "Ajouter le produit"}</button></div></form>`);
  const f = d.querySelector("#fP"), maj = () => { const s = +f.serie_s.value || 1, pp = +f.para_p.value || 1; $("resume").textContent = `${s * pp} cellules par pack · montage ${s > 1 ? s + "S" : ""}${pp}P · ${nf(s * 3.6, 1)} V nominal`; };
  f.serie_s.oninput = f.para_p.oninput = maj; maj();
  f.photo.onchange = () => { const x = f.photo.files[0]; if (x) $("apercu").style.backgroundImage = `url('${URL.createObjectURL(x)}')`; };
  f.addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = new FormData(f), code = String(fd.get("code")).trim().toUpperCase();
    if (!e && P[code]) return toast("Ce code existe déjà.", 1);
    const s = Math.max(1, num(fd.get("serie_s")) || 1), pp = Math.max(1, num(fd.get("para_p")) || 1);
    const v = { nom: fd.get("nom").trim(), categorie: fd.get("categorie").trim(), capacite_txt: fd.get("capacite_txt").trim(), format: fd.get("format"), serie_s: s, para_p: pp, nb_cellules: s * pp,
      montage: s > 1 && pp > 1 ? "SP" : s > 1 ? "S" : "P", garantie_mois: num(fd.get("garantie_mois")) ?? 12, ordre: num(fd.get("ordre")) ?? 99, actif: !!fd.get("actif") };
    $("bP").disabled = true;
    try {
      const x = f.photo.files[0]; if (x) await setDoc(doc(db, "photos", code), { data: await reduirePhoto(x), maj: new Date().toISOString() });
      await setDoc(doc(db, "produits", code), v); P[code] = { code, ...v }; fermer(); toast(v.nom + " enregistré."); afficher();
    } catch (err) { toast("Échec : " + err.message, 1); $("bP").disabled = false; }
  });
}
function formFormat(f) {
  const e = !!f; f = f || { code: "", nom: "", chimie: "Li-ion", ir_max: 50, pct_a: 90, pct_b: 80, ecart_cap: 8, ecart_ir: 12, ordre: Object.keys(F).length + 1 };
  const d = fenetre(`<h2>${e ? "Format " + esc(f.nom) : "Nouveau format de cellule"}</h2><form id="fF"><div class="champs" style="margin-top:14px">
    <label>Code<input name="code" value="${esc(f.code)}" ${e ? "readonly" : 'placeholder="ex. LFP-280"'} required></label><label>Nom<input name="nom" value="${esc(f.nom)}" required></label><label>Chimie<input name="chimie" value="${esc(f.chimie || "")}"></label>
    ${[["pct_a", "% minimum pour A"], ["pct_b", "% minimum pour B"], ["ir_max", "Résistance max (mΩ)"], ["ecart_cap", "Écart de capacité max dans un pack (%)"], ["ecart_ir", "Écart de résistance max (mΩ)"], ["ordre", "Ordre"]].map(([k, t]) => `<label>${t}<input name="${k}" inputmode="decimal" value="${esc(f[k])}"></label>`).join("")}
  </div><div class="pied"><button type="button" class="ghost" data-fermer>Annuler</button><button class="vif">Enregistrer</button></div></form>`);
  d.querySelector("#fF").addEventListener("submit", async ev => {
    ev.preventDefault(); const fd = Object.fromEntries(new FormData(ev.target)), code = fd.code.trim().toUpperCase();
    const v = { nom: fd.nom.trim(), chimie: fd.chimie.trim() }; for (const k of ["pct_a", "pct_b", "ir_max", "ecart_cap", "ecart_ir", "ordre"]) v[k] = num(fd[k]);
    await setDoc(doc(db, "formats", code), v); F[code] = { code, ...v }; fermer(); toast("Format " + v.nom + " enregistré."); afficher();
  });
}
