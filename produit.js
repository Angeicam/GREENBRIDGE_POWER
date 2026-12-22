// GreenBridge - page client (ouverte par le QR : /P/NUMERO -> /produit.html?id=NUMERO)
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { db, auth, serie, moisTxt } from "./gb-commun.js?v=3";
import { WHATSAPP, WHATSAPP_TXT } from "./firebase-config.js?v=3";

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const u = serie(params.get("id"));
$("waTxt").textContent = WHATSAPP_TXT;

// Technicien connecte sur ce telephone : le scan ouvre directement la fiche de montage
if (u && !params.has("client")) {
  onAuthStateChanged(auth, user => {
    let chemin = null; try { chemin = localStorage.getItem("gb_atelier"); } catch (e) {}
    if (user && chemin) location.replace(chemin + "?pack=" + encodeURIComponent(u.serie));
  });
}

async function charger() {
  if (!u) return inconnu();
  let prod, pub = null, modele = u.modele;
  try { const q = await getDoc(doc(db, "packs_public", u.serie)); if (q.exists()) { pub = q.data(); modele = pub.modele || modele; } } catch (e) {}
  try { const s = await getDoc(doc(db, "produits", modele)); prod = s.exists() ? s.data() : null; }
  catch (e) { $("tSous").textContent = "Connexion impossible pour l'instant. Réessayez dans un moment."; return; }
  if (!prod) { inconnu(); if (u.modele === "GB" && !pub) $("inconnuTxt").textContent = "Ce produit GreenBridge n'est pas encore enregistré par notre atelier. Si vous venez de l'acheter, écrivez-nous sur WhatsApp au " + WHATSAPP_TXT + "."; return; }
  document.title = prod.nom + " · " + u.serie;
  $("tNom").textContent = prod.nom;
  $("tSous").textContent = [prod.categorie, prod.capacite_txt, "conçu et assemblé à Abidjan"].filter(Boolean).join(" · ");
  $("tSerie").hidden = false; $("tSerie").textContent = "N° " + u.serie;
  $("fNom").textContent = prod.nom; $("fCap").textContent = prod.capacite_txt || "—";
  $("wa").href = "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent("Bonjour, j'ai besoin d'aide pour mon " + prod.nom + " n° " + u.serie + ".");
  let a = u.annee, m = u.mois, fab = moisTxt(a, m), enregistre = false;
  try {
    if (pub && pub.monte_le) { const d = new Date(pub.monte_le + "T12:00:00"); a = d.getFullYear(); m = d.getMonth() + 1; fab = d.getDate() + " " + moisTxt(a, m); enregistre = true; }
  } catch (e) {}
  const fin = new Date(a, m - 1 + (+prod.garantie_mois || 12), 1);
  $("fFab").textContent = fab; $("fGar").textContent = moisTxt(fin.getFullYear(), fin.getMonth() + 1);
  $("authTxt").textContent = "Enregistré à notre atelier d'Abidjan le " + fab + ". Chaque cellule a été testée et appairée une à une avant l'assemblage.";
  $(enregistre ? "authOk" : "authAttente").hidden = false;
  $("infos").hidden = false; $("conseils").hidden = false;
  try {
    const ph = await getDoc(doc(db, "photos", modele));
    if (ph.exists() && String(ph.data().data || "").startsWith("data:image/")) { $("photo").src = ph.data().data; $("photo").hidden = false; $("dessin").setAttribute("hidden", ""); }
  } catch (e) {}
}
function inconnu() { $("tNom").textContent = "GreenBridge"; $("tSous").textContent = ""; $("inconnu").hidden = false; $("inconnuTxt").textContent = "Ce QR code ne correspond à aucun produit GreenBridge. En cas de doute, écrivez-nous sur WhatsApp : " + WHATSAPP_TXT + "."; }
charger();

// Boules d'energie : elles partent de la barre lumineuse, grossissent et tournent autour du produit
// (devant et derriere). Mouvement doux, sans clignotement ; image fixe si "reduire les animations".
const back = $("cBack"), front = $("cFront"), cb = back.getContext("2d"), cf = front.getContext("2d");
const calme = matchMedia("(prefers-reduced-motion: reduce)");
let W = 0, H = 0, boules = [], der = 0, raf = 0;
function taille() { const r = back.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; for (const c of [back, front]) { c.width = W * d; c.height = H * d; c.getContext("2d").setTransform(d, 0, 0, d, 0, 0); } }
const barre = () => ({ y: H - 26, x0: W * .22, x1: W * .78 });
function naitre(t) { const b = barre(), or = Math.random() < .3; boules.push({ x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y, ne: t, monte: 1400 + Math.random() * 700, a: Math.random() * 6.283, v: (.55 + Math.random() * .5) * (Math.random() < .5 ? 1 : -1), vie: 6500 + Math.random() * 3500, r: 2.5 + Math.random() * 3.5, c: or ? "226,196,106" : "63,224,143" }); }
function point(ctx, x, y, r, c, al) { const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2); g.addColorStop(0, `rgba(255,255,255,${al})`); g.addColorStop(.25, `rgba(${c},${al})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 7); ctx.fill(); }
function image(t) {
  cb.clearRect(0, 0, W, H); cf.clearRect(0, 0, W, H);
  const b = barre(), cx = W / 2, cy = H * .46 + 40, rx = Math.min(W * .42, 190), ry = 46;
  const lg = cf.createLinearGradient(b.x0, 0, b.x1, 0); lg.addColorStop(0, "rgba(63,224,143,0)"); lg.addColorStop(.5, "rgba(63,224,143,.95)"); lg.addColorStop(1, "rgba(63,224,143,0)");
  cf.fillStyle = lg; cf.fillRect(b.x0, b.y - 2, b.x1 - b.x0, 4); cf.fillStyle = "rgba(63,224,143,.18)"; cf.fillRect(b.x0, b.y - 9, b.x1 - b.x0, 18);
  for (const [ctx, s, e] of [[cb, Math.PI, 2 * Math.PI], [cf, 0, Math.PI]]) { ctx.strokeStyle = "rgba(226,196,106,.22)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, s, e); ctx.stroke(); }
  boules = boules.filter(o => t - o.ne < o.monte + o.vie);
  for (const o of boules) {
    const age = t - o.ne, f = Math.min(1, (o.monte + o.vie - age) / 900);
    if (age < o.monte) { const k = age / o.monte, e = k * k * (3 - 2 * k), tx = cx + rx * Math.cos(o.a), ty = cy + ry * Math.sin(o.a);
      point(cf, o.x + (tx - o.x) * e + Math.sin(k * Math.PI) * 18 * Math.sign(o.v), o.y + (ty - o.y) * e, o.r * (.35 + .65 * e), o.c, .9); }
    else { const a = o.a + o.v * (age - o.monte) / 1000, s = Math.sin(a);
      point(s >= 0 ? cf : cb, cx + rx * Math.cos(a), cy + ry * s - (age - o.monte) / o.vie * 70, o.r * (.85 + .25 * s), o.c, .9 * f); }
  }
  if (!calme.matches) { if (t - der > 260 && boules.length < 26) { naitre(t); der = t; } raf = requestAnimationFrame(image); }
}
function fixe() { cancelAnimationFrame(raf); boules = []; const t = performance.now(); for (let i = 0; i < 12; i++) { naitre(t - 2200 - i * 300); boules[i].a = i / 12 * 6.283; } image(t); }
function demarrer() { taille(); if (calme.matches) fixe(); else { cancelAnimationFrame(raf); raf = requestAnimationFrame(image); } }
new ResizeObserver(demarrer).observe(back); calme.addEventListener("change", demarrer);
