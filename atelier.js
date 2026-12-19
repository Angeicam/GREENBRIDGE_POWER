// GreenBridge - ATELIER : tests des cellules, montage des packs, historique, catalogue
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit,
  runTransaction, writeBatch, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { db, auth, serie, grade, pct, esc, nf, aujourdhui, PRODUITS_DEFAUT, FORMATS_DEFAUT } from "./gb-commun.js";

const $ = id => document.getElementById(id);
const V = $("vue");
let P = {}, F = {}, vue = "tableau", serie_ouverte = null;
const S = JSON.parse(sessionStorage.getItem("gb_serie") || "{}");          // parametres de la serie de test en cours
const garderSerie = () => sessionStorage.setItem("gb_serie", JSON.stringify(S));
const cid = n => "C-" + String(n).padStart(5, "0");
const badge = g => `<span class="${g === "A" ? "gA" : g === "B" ? "gB" : "gR"}">${esc(g)}</span>`;
const num = v => { v = String(v ?? "").replace(",", ".").replace(/\s/g, ""); return v === "" || isNaN(v) ? null : +v; };
function dire(t, mauvais) { $("msg").className = mauvais ? "bad" : "ok"; $("msg").textContent = t; if (t) $("msg").scrollIntoView({ block: "nearest" }); }

// ---------------- connexion ----------------
$("fLogin").addEventListener("submit", async e => {
  e.preventDefault(); $("bLogin").disabled = true; $("loginErr").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("em").value.trim(), $("mdp").value); }
  catch (err) { $("loginErr").textContent = "E-mail ou mot de passe incorrect."; }
  $("bLogin").disabled = false;
});
onAuthStateChanged(auth, async user => {
  $("login").hidden = !!user; $("tabs").hidden = !user; V.hidden = !user;
  if (!user) { $("qui").textContent = ""; return; }
  $("qui").textContent = user.email;
  try { localStorage.setItem("gb_atelier", location.pathname); } catch (e) {}
  await chargerCatalogue();
  const pk = serie(new URLSearchParams(location.search).get("pack"));
  if (pk) { serie_ouverte = pk.serie; vue = "pack"; }
  onglets(); afficher();
});

async function chargerCatalogue() {
  let ps = await getDocs(collection(db, "produits")), fs = await getDocs(collection(db, "formats"));
  if (fs.empty) { const b = writeBatch(db); for (const [k, v] of Object.entries(FORMATS_DEFAUT)) b.set(doc(db, "formats", k), v); await b.commit(); fs = await getDocs(collection(db, "formats")); }
  if (ps.empty) { const b = writeBatch(db); for (const [k, v] of Object.entries(PRODUITS_DEFAUT)) b.set(doc(db, "produits", k), v); await b.commit(); ps = await getDocs(collection(db, "produits")); }
  P = {}; ps.forEach(d => P[d.id] = { code: d.id, ...d.data() });
  F = {}; fs.forEach(d => F[d.id] = { code: d.id, ...d.data() });
}
const tri = o => Object.values(o).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.code.localeCompare(b.code));

function onglets() {
  const t = [["tableau", "Tableau de bord"], ["cellules", "Cellules"], ["pack", "Monter un pack"], ["liste", "Packs"], ["catalogue", "Catalogue"]];
  $("tabs").innerHTML = t.map(([k, n]) => `<button class="${vue === k ? "" : "ghost"}" data-vue="${k}">${n}</button>`).join("") + `<button class="ghost" data-sortir="1">Se déconnecter</button>`;
}
$("tabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.sortir) { signOut(auth); return; }
  vue = b.dataset.vue; if (vue === "pack") serie_ouverte = null; dire(""); onglets(); afficher();
});
async function afficher() {
  V.innerHTML = '<p class="muted">Chargement…</p>';
  try { await ({ tableau: vTableau, cellules: vCellules, pack: vPack, liste: vListe, catalogue: vCatalogue })[vue](); }
  catch (e) { console.error(e); V.innerHTML = `<p class="bad">Erreur : ${esc(e.message || e)}</p>`; }
}
const libres = async () => { const s = await getDocs(query(collection(db, "cellules"), where("pack", "==", null))); return s.docs.map(d => ({ id: d.id, ...d.data() })); };

// ---------------- tableau de bord ----------------
async function vTableau() {
  const mois = aujourdhui().slice(0, 7) + "-01";
  const [tot, cemois, nb, stock] = await Promise.all([
    getCountFromServer(collection(db, "packs")), getCountFromServer(query(collection(db, "packs"), where("monte_le", ">=", mois))),
    getCountFromServer(collection(db, "cellules")), libres()]);
  const parF = {}; for (const c of stock) { const g = grade(c, F); (parF[c.format] ||= {})[g] = (parF[c.format][g] || 0) + 1; }
  const derniers = await getDocs(query(collection(db, "packs"), orderBy("modifie_le", "desc"), limit(8)));
  V.innerHTML = `<section class="card"><h2>Production</h2><div class="facts">
    <div class="fact"><b>${cemois.data().count}</b><span>packs montés ce mois</span></div>
    <div class="fact"><b>${tot.data().count}</b><span>packs au total</span></div>
    <div class="fact"><b>${nb.data().count}</b><span>cellules testées</span></div>
    <div class="fact"><b>${stock.length}</b><span>cellules en stock</span></div></div></section>
  <section class="card"><h2>Stock de cellules libres</h2>${Object.keys(parF).length ? "" : '<p class="muted">Aucune cellule en stock : enregistrez les cellules testées dans l\'onglet Cellules.</p>'}
  <div class="scroll"><table><thead><tr><th>Format</th><th>Tri A</th><th>Tri B</th><th>Rebut</th><th>Packs possibles</th></tr></thead><tbody>
  ${Object.entries(parF).map(([fc, n]) => { const ok = (n.A || 0) + (n.B || 0); const poss = tri(P).filter(p => p.actif && p.format === fc).map(p => Math.floor(ok / Math.max(1, p.nb_cellules)) + " × " + p.code);
    return `<tr><td><b>${esc(F[fc]?.nom || fc)}</b></td><td>${n.A || 0}</td><td>${n.B || 0}</td><td>${n.Rebut || 0}</td><td>${esc(poss.join(" ou "))}</td></tr>`; }).join("")}
  </tbody></table></div></section>
  <section class="card"><h2>Derniers packs</h2><div class="scroll"><table><tbody>
  ${derniers.docs.map(d => { const p = d.data(); return `<tr><td><a href="#" data-pack="${esc(d.id)}"><b>${esc(d.id)}</b></a></td><td>${esc(P[p.modele]?.nom || p.modele)}</td><td>${esc(p.monte_le)}</td><td>${esc(p.technicien)}</td></tr>`; }).join("")}
  </tbody></table></div></section>`;
}
V.addEventListener("click", e => { const a = e.target.closest("[data-pack]"); if (!a) return; e.preventDefault(); serie_ouverte = a.dataset.pack; vue = "pack"; dire(""); onglets(); afficher(); });

// ---------------- cellules ----------------
async function vCellules(derniere) {
  const st = (await libres()).sort((a, b) => b.num - a.num);
  const optF = k => tri(F).map(f => `<option value="${esc(f.code)}" ${k === f.code ? "selected" : ""}>${esc(f.nom)}</option>`).join("");
  V.innerHTML = (derniere ? `<section class="card" style="text-align:center"><p class="muted" style="margin:0">Cellule enregistrée : écrivez ce numéro au marqueur sur la cellule</p>
    <p style="font-family:Archivo,sans-serif;font-size:44px;font-weight:900;margin:4px 0">${cid(derniere.num)} ${badge(grade(derniere, F))}</p>
    ${pct(derniere) !== null ? `<p class="muted" style="margin:0">${nf(pct(derniere), 1)} % de la capacité annoncée</p>` : ""}</section>` : "") +
  `<section class="card"><h2>Enregistrer une cellule testée</h2><form id="fCell">
  <details ${S.marque ? "" : "open"}><summary style="cursor:pointer;font-weight:700;min-height:44px;display:flex;align-items:center">Série en cours : ${esc(((S.marque || "") + " " + (S.reference || "")).trim() || "—")} · ${nf(S.nom)} mAh annoncés · test à ${nf(S.courant ?? 1000)} mA (modifier)</summary>
  <div class="g" style="margin:8px 0 14px">
    <div><label for="format">Format</label><select id="format">${optF(S.format || "18650")}</select></div>
    <div><label for="marque">Marque</label><input id="marque" value="${esc(S.marque || "")}" placeholder="Samsung, LG, EVE…"></div>
    <div><label for="reference">Référence</label><input id="reference" value="${esc(S.reference || "")}" placeholder="INR18650-35E"></div>
    <div><label for="nom">Capacité annoncée (mAh)</label><input id="nom" inputmode="decimal" value="${esc(S.nom ?? "")}"></div>
    <div><label for="courant">Courant de décharge du test (mA)</label><input id="courant" inputmode="decimal" value="${esc(S.courant ?? 1000)}"></div>
    <div><label for="appareil">Appareil de test</label><input id="appareil" value="${esc(S.appareil ?? "Opus BT-C3100")}"></div>
    <div><label for="lot">Lot / fournisseur</label><input id="lot" value="${esc(S.lot || "")}"></div>
    <div><label for="tech">Technicien</label><input id="tech" value="${esc(S.tech || "")}"></div>
  </div></details>
  <div class="g">
    <div><label for="cap">Capacité mesurée (mAh)</label><input id="cap" inputmode="decimal" required></div>
    <div><label for="res">Résistance interne (mΩ)</label><input id="res" inputmode="decimal" required></div>
    <div><label for="ten">Tension au repos (V)</label><input id="ten" inputmode="decimal"></div>
    <div><button id="bCell">Enregistrer la cellule</button></div>
  </div></form>
  <p class="muted">Le tri A / B / Rebut compare la capacité mesurée à l'annoncée (au courant de test indiqué) et la résistance aux seuils du format, réglables dans Catalogue.</p></section>
  <section class="card"><h2>Stock de cellules libres (${st.length})</h2><div class="scroll"><table><thead><tr><th>N°</th><th>Tri</th><th>Marque / réf.</th><th>Annoncée</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Tension</th><th>Test</th><th>Lot</th><th></th></tr></thead><tbody>
  ${st.map(c => `<tr><td><b>${cid(c.num)}</b></td><td>${badge(grade(c, F))}</td><td>${esc((c.marque || "") + " " + (c.reference || ""))}</td><td>${nf(c.cap_nominale)}</td><td>${nf(c.capacite)} mAh</td><td>${pct(c) !== null ? nf(pct(c), 1) + " %" : "—"}</td><td>${nf(c.resistance, 1)} mΩ</td><td>${nf(c.tension, 2)}</td><td>${nf(c.courant_test)} mA</td><td>${esc(c.lot)}</td>
    <td><button class="ghost" data-rebut="${esc(c.id)}">${c.rebut ? "Remettre" : "Rebut"}</button> <button class="ghost" data-suppr="${esc(c.id)}" aria-label="Supprimer ${cid(c.num)}">Suppr.</button></td></tr>`).join("")}
  </tbody></table></div></section>`;
  if (derniere || S.marque) $("cap").focus();
  $("fCell").addEventListener("submit", async e => {
    e.preventDefault();
    Object.assign(S, { format: $("format").value, marque: $("marque").value.trim(), reference: $("reference").value.trim(), nom: num($("nom").value), courant: num($("courant").value), appareil: $("appareil").value.trim(), lot: $("lot").value.trim(), tech: $("tech").value.trim() }); garderSerie();
    const c = { format: S.format, marque: S.marque, reference: S.reference, cap_nominale: S.nom, capacite: num($("cap").value), resistance: num($("res").value), tension: num($("ten").value),
      courant_test: S.courant, appareil: S.appareil, lot: S.lot, technicien: S.tech, teste_le: new Date().toISOString(), pack: null, position: null, rebut: false };
    if (c.capacite === null || c.resistance === null) return dire("Indiquez au moins la capacité mesurée et la résistance.", 1);
    if (c.courant_test === null) return dire("Indiquez le courant de décharge du test (mA) : il change le résultat.", 1);
    $("bCell").disabled = true;
    try {
      c.num = await runTransaction(db, async tx => { const r = doc(db, "compteurs", "cellules"); const s = await tx.get(r); const n = (s.exists() ? s.data().n : 0) + 1; tx.set(r, { n }); tx.set(doc(db, "cellules", cid(n)), { ...c, num: n }); return n; });
      dire(""); await vCellules(c);
    } catch (err) { dire("Échec de l'enregistrement : " + err.message, 1); $("bCell").disabled = false; }
  });
}
V.addEventListener("click", async e => {
  const r = e.target.closest("[data-rebut]"), s = e.target.closest("[data-suppr]"), t = e.target.closest("[data-retirer]");
  try {
    if (r) { const d = await getDoc(doc(db, "cellules", r.dataset.rebut)); if (d.exists() && !d.data().pack) { await updateDoc(d.ref, { rebut: !d.data().rebut }); dire("Statut de " + r.dataset.rebut + " changé."); afficher(); } }
    if (s) { const d = await getDoc(doc(db, "cellules", s.dataset.suppr)); if (d.exists() && !d.data().pack) { await deleteDoc(d.ref); dire(s.dataset.suppr + " supprimée."); afficher(); } }
    if (t) { await updateDoc(doc(db, "cellules", t.dataset.retirer), { pack: null, position: null }); dire("Cellule retirée : elle revient dans le stock."); afficher(); }
  } catch (err) { dire("Action impossible : " + err.message, 1); }
});

// ---------------- monter un pack ----------------
function analyse(cs, prod) {
  const f = F[prod.format] || { ecart_cap: 8, ecart_ir: 15 }; if (!cs.length) return { txt: "", alertes: [] };
  const cap = cs.map(c => +c.capacite), ir = cs.map(c => +c.resistance);
  const tot = prod.montage === "S" ? Math.min(...cap) : cap.reduce((a, b) => a + b, 0);
  const sp = (Math.max(...cap) - Math.min(...cap)) / Math.max(...cap) * 100, si = Math.max(...ir) - Math.min(...ir), al = [];
  if (sp > f.ecart_cap) al.push(`écart de capacité ${nf(sp, 1)} % (seuil ${nf(f.ecart_cap)} %)`);
  if (si > f.ecart_ir) al.push(`écart de résistance ${nf(si, 1)} mΩ (seuil ${nf(f.ecart_ir)} mΩ)`);
  if (new Set(cs.map(c => (c.marque + "|" + c.reference).toUpperCase())).size > 1) al.push("marques ou références mélangées");
  if (new Set(cs.map(c => c.courant_test)).size > 1) al.push("cellules testées à des courants différents");
  for (const c of cs) if (grade(c, F) !== "A") al.push(`cellule ${cid(c.num)} classée ${grade(c, F)}`);
  return { txt: `Capacité ${prod.montage === "S" ? "du pack (série)" : "totale"} <b>${nf(tot)} mAh</b> · écart capacité <b class="${sp > f.ecart_cap ? "bad" : "ok"}">${nf(sp, 1)} %</b> · écart résistance <b class="${si > f.ecart_ir ? "bad" : "ok"}">${nf(si, 1)} mΩ</b>`, alertes: al };
}
function suggestion(lib, n, f) {   // meme marque + reference + courant de test, capacites et resistances les plus proches, A d'abord
  const gr = {}; for (const c of lib) if (grade(c, F) !== "Rebut") (gr[(c.marque + "|" + c.reference + "|" + c.courant_test).toUpperCase()] ||= []).push(c);
  let best = [], score = Infinity;
  for (const g of Object.values(gr)) { g.sort((a, b) => a.capacite - b.capacite);
    for (let i = 0; i + n <= g.length; i++) { const s = g.slice(i, i + n), c = s.map(x => x.capacite), r = s.map(x => x.resistance);
      let sc = (Math.max(...c) - Math.min(...c)) / Math.max(...c) * 100 / Math.max(f.ecart_cap, .1) + (Math.max(...r) - Math.min(...r)) / Math.max(f.ecart_ir, .1);
      sc += s.filter(x => grade(x, F) === "B").length; if (sc < score) { score = sc; best = s.map(x => x.id); } } }
  return best;
}
async function vPack() {
  const u = serie(serie_ouverte), prod = u ? P[u.modele] : null;
  if (!prod) {
    V.innerHTML = `<section class="card"><h2>Monter un pack</h2><p class="muted">Scannez le QR du boîtier avec ce téléphone (la fiche s'ouvre toute seule), ou tapez le numéro gravé au dos du carré QR.</p>
      ${u ? `<p class="bad">Le modèle ${esc(u.modele)} n'existe pas dans le catalogue.</p>` : ""}
      <form id="fOuv" class="g"><div><label for="pk">Numéro de série</label><input id="pk" placeholder="10K-2612-001" required></div><div><button>Ouvrir</button></div></form></section>`;
    $("fOuv").addEventListener("submit", e => { e.preventDefault(); serie_ouverte = $("pk").value.trim().toUpperCase(); afficher(); });
    return;
  }
  const f = F[prod.format] || { nom: prod.format, ecart_cap: 8, ecart_ir: 15 };
  const [pd, cs0, lib0] = await Promise.all([getDoc(doc(db, "packs", u.serie)), getDocs(query(collection(db, "cellules"), where("pack", "==", u.serie))), libres()]);
  const p = pd.exists() ? pd.data() : null, cs = cs0.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.position - b.position);
  const lib = lib0.filter(c => c.format === prod.format && grade(c, F) !== "Rebut").sort((a, b) => a.num - b.num);
  const manque = prod.nb_cellules - cs.length, sug = manque > 0 ? suggestion(lib, manque, f) : [], an = analyse(cs, prod);
  const ligne = (c, avecRetirer) => `<td><b>${cid(c.num)}</b></td><td>${badge(grade(c, F))}</td><td>${esc((c.marque || "") + " " + (c.reference || ""))}</td><td>${nf(c.capacite)} mAh</td><td>${pct(c) !== null ? nf(pct(c), 1) + " %" : "—"}</td><td>${nf(c.resistance, 1)} mΩ</td><td>${nf(c.courant_test)} mA</td><td>${esc(c.lot)}</td>${avecRetirer ? `<td><button class="ghost" data-retirer="${esc(c.id)}">Retirer</button></td>` : ""}`;
  V.innerHTML = `<section class="card"><h2>${esc(u.serie)} · ${esc(prod.nom)}</h2>
  <p class="muted">${p ? `Monté le ${esc(p.monte_le)} par ${esc(p.technicien || "—")}.` : "Nouveau pack, pas encore enregistré."} Il faut ${prod.nb_cellules} cellules ${esc(f.nom)} en ${prod.montage === "S" ? "série" : "parallèle"}.</p>
  ${cs.length ? `<div class="scroll"><table><thead><tr><th>Pos.</th><th>Cellule</th><th>Tri</th><th>Marque / réf.</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Test</th><th>Lot</th><th></th></tr></thead><tbody>
    ${cs.map(c => `<tr><td>${c.position}</td>${ligne(c, true)}</tr>`).join("")}</tbody></table></div><p>${an.txt}</p>
    ${an.alertes.length ? `<p class="bad">À vérifier : ${esc(an.alertes.join(" · "))}</p>` : manque <= 0 ? '<p class="ok">Pack complet et bien appairé.</p>' : ""}` : ""}
  <form id="fPack">
  ${manque > 0 ? `<h3 style="font-size:18px;margin-top:10px">Ajouter ${manque} cellule${manque > 1 ? "s" : ""}</h3>
    <p class="muted">${sug.length ? "Le meilleur groupe est déjà coché : même marque, même référence, même courant de test, capacités et résistances les plus proches." : `Pas assez de cellules ${esc(f.nom)} identiques en stock : enregistrez d'abord les cellules testées.`}</p>
    <div class="scroll"><table><thead><tr><th></th><th>Cellule</th><th>Tri</th><th>Marque / réf.</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Test</th><th>Lot</th></tr></thead><tbody>
    ${lib.map(c => `<tr><td><input type="checkbox" class="ck" value="${esc(c.id)}" aria-label="${cid(c.num)}" style="width:24px;min-height:24px" ${sug.includes(c.id) ? "checked" : ""}></td>${ligne(c, false)}</tr>`).join("")}</tbody></table></div>` : ""}
  <div class="g" style="margin-top:12px">
    <div><label for="carte">Version de la carte</label><input id="carte" value="${esc(p?.carte || "")}" placeholder="V2"></div>
    <div><label for="tech2">Technicien</label><input id="tech2" value="${esc(p?.technicien || S.tech || "")}"></div>
    <div><label for="monte">Date de montage</label><input id="monte" type="date" value="${esc(p?.monte_le || aujourdhui())}"></div>
  </div>
  <div style="margin-top:10px"><label for="notes">Notes et interventions SAV</label><textarea id="notes" rows="3">${esc(p?.notes || "")}</textarea></div>
  <p><button id="bPack">Enregistrer le pack</button> <a class="btn ghost" href="/produit.html?id=${encodeURIComponent(u.serie)}&client=1">Voir la page client</a></p>
  </form></section>`;
  $("fPack").addEventListener("submit", async e => {
    e.preventDefault(); $("bPack").disabled = true;
    try {
      const monte = $("monte").value || aujourdhui(), now = new Date().toISOString(), tech = $("tech2").value.trim(); S.tech = tech; garderSerie();
      await runTransaction(db, async tx => {
        const ids = [...document.querySelectorAll(".ck:checked")].map(x => x.value);
        const snaps = await Promise.all(ids.map(id => tx.get(doc(db, "cellules", id))));
        let pos = cs.reduce((m, c) => Math.max(m, c.position || 0), 0);
        tx.set(doc(db, "packs", u.serie), { modele: u.modele, carte: $("carte").value.trim(), technicien: tech, notes: $("notes").value.trim(), monte_le: monte, modifie_le: now });
        tx.set(doc(db, "packs_public", u.serie), { modele: u.modele, monte_le: monte });
        for (const s of snaps) if (s.exists() && !s.data().pack) tx.update(s.ref, { pack: u.serie, position: ++pos });
      });
      dire("Pack " + u.serie + " enregistré."); afficher();
    } catch (err) { dire("Échec de l'enregistrement : " + err.message, 1); $("bPack").disabled = false; }
  });
}

// ---------------- liste des packs + exports ----------------
async function vListe() {
  const s = await getDocs(query(collection(db, "packs"), orderBy("modifie_le", "desc"), limit(500)));
  const rows = s.docs.map(d => ({ serie: d.id, ...d.data() }));
  V.innerHTML = `<section class="card"><h2>Packs (${rows.length}${rows.length === 500 ? " derniers" : ""})</h2>
  <form id="fCh" class="g"><div><label for="qq">N° de série, n° de cellule (C-00012), technicien, carte</label><input id="qq"></div><div><button>Chercher</button></div></form>
  <p><button class="ghost" id="csvP">Packs en CSV (Excel)</button> <button class="ghost" id="csvC">Toutes les cellules en CSV</button></p>
  <div class="scroll"><table><thead><tr><th>N° de série</th><th>Modèle</th><th>Monté le</th><th>Technicien</th><th>Carte</th></tr></thead><tbody id="lp"></tbody></table></div></section>`;
  const dessiner = q => { q = q.toLowerCase(); $("lp").innerHTML = rows.filter(r => !q || [r.serie, r.technicien, r.carte, r.notes].join(" ").toLowerCase().includes(q))
    .map(r => `<tr><td><a href="#" data-pack="${esc(r.serie)}"><b>${esc(r.serie)}</b></a></td><td>${esc(P[r.modele]?.nom || r.modele)}</td><td>${esc(r.monte_le)}</td><td>${esc(r.technicien)}</td><td>${esc(r.carte)}</td></tr>`).join(""); };
  dessiner("");
  $("fCh").addEventListener("submit", async e => { e.preventDefault(); const q = $("qq").value.trim().toUpperCase();
    if (/^C-?\d+$/.test(q)) { const c = await getDoc(doc(db, "cellules", cid(+q.replace(/\D/g, "")))); if (!c.exists()) return dire("Cellule introuvable.", 1);
      if (!c.data().pack) return dire(q + " n'est montée dans aucun pack (elle est en stock).", 1); serie_ouverte = c.data().pack; vue = "pack"; onglets(); return afficher(); }
    if (serie(q) && (await getDoc(doc(db, "packs", q))).exists()) { serie_ouverte = q; vue = "pack"; onglets(); return afficher(); }
    dessiner(q); });
  const telecharger = (nom, lignes) => { const b = new Blob(["\ufeff" + lignes.map(l => l.map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"').join(";")).join("\r\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const colsC = ["cellule", "format", "marque", "reference", "cap_annoncee_mAh", "cap_mesuree_mAh", "pct_annonce", "resistance_mOhm", "tension_V", "courant_test_mA", "appareil", "lot", "technicien_test", "teste_le", "tri", "pack", "position"];
  const ligneC = c => [cid(c.num), c.format, c.marque, c.reference, c.cap_nominale, c.capacite, pct(c) !== null ? pct(c).toFixed(1) : "", c.resistance, c.tension, c.courant_test, c.appareil, c.lot, c.technicien, c.teste_le, grade(c, F), c.pack, c.position];
  $("csvC").addEventListener("click", async () => { const all = (await getDocs(collection(db, "cellules"))).docs.map(d => d.data()).sort((a, b) => a.num - b.num); telecharger("greenbridge_cellules_" + aujourdhui() + ".csv", [colsC, ...all.map(ligneC)]); });
  $("csvP").addEventListener("click", async () => { const all = (await getDocs(collection(db, "cellules"))).docs.map(d => d.data()).filter(c => c.pack);
    const out = [["serie", "modele", "monte_le", "technicien", "carte", "notes", ...colsC]];
    for (const r of [...rows].sort((a, b) => a.serie.localeCompare(b.serie))) { const cs = all.filter(c => c.pack === r.serie).sort((a, b) => a.position - b.position); const base = [r.serie, r.modele, r.monte_le, r.technicien, r.carte, r.notes];
      if (!cs.length) out.push(base); for (const c of cs) out.push([...base, ...ligneC(c)]); }
    telecharger("greenbridge_packs_" + aujourdhui() + ".csv", out); });
}

// ---------------- catalogue : produits, photos, formats et seuils ----------------
async function reduirePhoto(fichier) {   // photo reduite (700 px de haut max) pour tenir dans la base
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
async function vCatalogue() {
  const photos = {}; (await getDocs(collection(db, "photos"))).forEach(d => photos[d.id] = d.data().data);
  const vide = { code: "", nom: "", categorie: "", capacite_txt: "", format: "18650", nb_cellules: 1, montage: "P", garantie_mois: 12, actif: true, ordre: Object.keys(P).length + 1 };
  const optF = k => tri(F).map(f => `<option value="${esc(f.code)}" ${k === f.code ? "selected" : ""}>${esc(f.nom)}</option>`).join("");
  const formP = r => `<form class="g fProd" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px">
    <div style="grid-column:1/-1;display:flex;gap:14px;align-items:center;flex-wrap:wrap">${photos[r.code] ? `<img src="${esc(photos[r.code])}" alt="Photo de ${esc(r.nom)}" style="height:110px;width:auto;border-radius:10px;background:var(--bg)">` : '<span class="muted">Pas encore de photo</span>'}
      <label style="flex:1 1 220px">Photo du produit (JPG, PNG ou WEBP ; fond transparent idéal)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label></div>
    <div><label>Code<input name="code" value="${esc(r.code)}" ${r.code ? "readonly" : 'placeholder="ex. GW"'} required></label></div>
    <div><label>Nom<input name="nom" value="${esc(r.nom)}" required></label></div>
    <div><label>Catégorie<input name="categorie" value="${esc(r.categorie)}" placeholder="Powerbank, Powerbank Wi-Fi…"></label></div>
    <div><label>Capacité affichée<input name="capacite_txt" value="${esc(r.capacite_txt)}"></label></div>
    <div><label>Format cellules<select name="format">${optF(r.format)}</select></label></div>
    <div><label>Nb cellules<input name="nb_cellules" inputmode="numeric" value="${esc(r.nb_cellules)}"></label></div>
    <div><label>Montage<select name="montage"><option value="P" ${r.montage !== "S" ? "selected" : ""}>Parallèle</option><option value="S" ${r.montage === "S" ? "selected" : ""}>Série</option></select></label></div>
    <div><label>Garantie (mois)<input name="garantie_mois" inputmode="numeric" value="${esc(r.garantie_mois)}"></label></div>
    <div><label>Ordre<input name="ordre" inputmode="numeric" value="${esc(r.ordre)}"></label></div>
    <div><label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="actif" style="width:22px;min-height:22px" ${r.actif ? "checked" : ""}> Actif</label></div>
    <div><button>${r.code ? "Enregistrer" : "Ajouter le produit"}</button></div></form>`;
  const formF = r => `<form class="g fFmt" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px">
    <div><label>Code<input name="code" value="${esc(r.code)}" ${r.code ? "readonly" : 'placeholder="ex. LFP-280"'} required></label></div>
    <div><label>Nom<input name="nom" value="${esc(r.nom)}" required></label></div><div><label>Chimie<input name="chimie" value="${esc(r.chimie)}"></label></div>
    ${[["ir_max", "Rés. max (mΩ)"], ["pct_a", "% A"], ["pct_b", "% B"], ["ecart_cap", "Écart cap. max (%)"], ["ecart_ir", "Écart rés. max (mΩ)"], ["ordre", "Ordre"]].map(([k, l]) => `<div><label>${l}<input name="${k}" inputmode="decimal" value="${esc(r[k])}"></label></div>`).join("")}
    <div><button>${r.code ? "Enregistrer" : "Ajouter le format"}</button></div></form>`;
  V.innerHTML = `<section class="card"><h2>Produits</h2><p class="muted">Le code est le début du numéro de série (10K-2612-001). Ajoutez ici les futurs produits (powerbank Wi-Fi, ordinateur, 21700, LiFePO4…) et leur photo, affichée au centre de la page client.</p>
    ${[...tri(P), vide].map(formP).join("")}</section>
    <section class="card"><h2>Formats de cellules et seuils de tri</h2><p class="muted">Tri A : au moins « % A » de la capacité annoncée et résistance ≤ « Rés. max ». Tri B : au moins « % B » et résistance ≤ 1,25 × « Rés. max ». Les écarts servent à l'alerte au montage. Valeurs de départ à ajuster selon vos mesures.</p>
    ${[...tri(F), { code: "", nom: "", chimie: "Li-ion", ir_max: 60, pct_a: 90, pct_b: 80, ecart_cap: 8, ecart_ir: 15, ordre: Object.keys(F).length + 1 }].map(formF).join("")}</section>`;
  V.querySelectorAll(".fProd").forEach(fm => fm.addEventListener("submit", async e => {
    e.preventDefault(); const d = new FormData(fm), code = String(d.get("code")).trim().toUpperCase(); const b = fm.querySelector("button"); b.disabled = true;
    if (!/^[A-Z0-9]{2,6}$/.test(code)) { b.disabled = false; return dire("Code produit : 2 à 6 lettres ou chiffres (ex. GW, LFP12).", 1); }
    try {
      await setDoc(doc(db, "produits", code), { nom: String(d.get("nom")).trim(), categorie: String(d.get("categorie")).trim(), capacite_txt: String(d.get("capacite_txt")).trim(), format: d.get("format"),
        nb_cellules: Math.max(1, num(d.get("nb_cellules")) || 1), montage: d.get("montage") === "S" ? "S" : "P", garantie_mois: Math.max(0, num(d.get("garantie_mois")) ?? 12), actif: d.get("actif") === "on", ordre: num(d.get("ordre")) || 0 });
      const f = d.get("photo"); if (f && f.size) await setDoc(doc(db, "photos", code), { data: await reduirePhoto(f), maj: new Date().toISOString() });
      await chargerCatalogue(); dire("Produit " + code + " enregistré."); afficher();
    } catch (err) { dire("Échec : " + err.message, 1); b.disabled = false; }
  }));
  V.querySelectorAll(".fFmt").forEach(fm => fm.addEventListener("submit", async e => {
    e.preventDefault(); const d = new FormData(fm), code = String(d.get("code")).trim().toUpperCase();
    if (!/^[A-Z0-9-]{2,12}$/.test(code)) return dire("Code format : lettres, chiffres et tirets (ex. LFP-280).", 1);
    const o = { nom: String(d.get("nom")).trim(), chimie: String(d.get("chimie")).trim() }; for (const k of ["ir_max", "pct_a", "pct_b", "ecart_cap", "ecart_ir", "ordre"]) o[k] = num(d.get(k)) ?? 0;
    try { await setDoc(doc(db, "formats", code), o); await chargerCatalogue(); dire("Format " + code + " enregistré."); afficher(); } catch (err) { dire("Échec : " + err.message, 1); }
  }));
}
