// GreenBridge - journal d'activite : qui s'est connecte, combien de temps, quelles pages, et ce qui a ete modifie.
// Les fonctions d'ecriture Firestore sont enveloppees : chaque ecriture reussie est notee, puis regroupee
// en une ligne de journal par action (1,5 s). Seul l'administrateur peut lire le journal (regles Firestore).
import { doc, setDoc as _set, updateDoc as _upd, deleteDoc as _del, runTransaction as _tx, writeBatch as _wb } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./gb-commun.js?v=2";

let QUI = null, APP = "pro", PAGE = () => "", FILE = [], MIN = null, SESS = null, ABONNES = [];
export const surEcriture = f => ABONNES.push(f);
const IGNORE = /^(journal|sessions|compteurs|exports)\//;
const resume = d => {
  if (!d || typeof d !== "object") return null; const o = {};
  for (const [k, v] of Object.entries(d).slice(0, 16)) {
    if (v === null || ["number", "boolean"].includes(typeof v)) o[k] = v;
    else if (typeof v === "string") o[k] = v.slice(0, 80);
    else if (Array.isArray(v)) o[k] = `[${v.length} élément${v.length > 1 ? "s" : ""}]`;
    else o[k] = "{…}";
  }
  return o;
};
function noter(op, ref, data) {
  if (ref?.path) ABONNES.forEach(f => { try { f(ref.path); } catch (e) {} });
  if (!QUI || !ref?.path || IGNORE.test(ref.path)) return;
  FILE.push({ op, path: ref.path, champs: resume(data) });
  clearTimeout(MIN); MIN = setTimeout(vider, 1500);
}
async function vider() {
  if (!FILE.length || !QUI) return;
  const actions = FILE.splice(0, 60), le = new Date().toISOString();
  try { await _set(doc(db, "journal", QUI.uid + "-" + Date.now()), { uid: QUI.uid, nom: QUI.nom, app: APP, page: PAGE(), le, actions }); } catch (e) { /* regles pas encore publiees : on n'empeche jamais le travail */ }
}

export const setDoc = (r, d, o) => (o ? _set(r, d, o) : _set(r, d)).then(x => { noter(o?.merge ? "modif" : "ecrit", r, d); return x; });
export const updateDoc = (r, d, ...x) => _upd(r, d, ...x).then(y => { noter("modif", r, d); return y; });
export const deleteDoc = r => _del(r).then(y => { noter("suppr", r, null); return y; });
export function writeBatch(dbi) {
  const b = _wb(dbi), loc = [];
  const w = {
    set: (r, d, o) => { loc.push([o?.merge ? "modif" : "ecrit", r, d]); o ? b.set(r, d, o) : b.set(r, d); return w; },
    update: (r, d) => { loc.push(["modif", r, d]); b.update(r, d); return w; },
    delete: r => { loc.push(["suppr", r, null]); b.delete(r); return w; },
    commit: () => b.commit().then(x => { loc.forEach(a => noter(...a)); return x; })
  };
  return w;
}
export function runTransaction(dbi, fn, opts) {
  let loc = [];
  return _tx(dbi, async tx => {
    loc = [];
    const w = {
      get: r => tx.get(r),
      set: (r, d, o) => { loc.push([o?.merge ? "modif" : "ecrit", r, d]); o ? tx.set(r, d, o) : tx.set(r, d); return w; },
      update: (r, d) => { loc.push(["modif", r, d]); tx.update(r, d); return w; },
      delete: r => { loc.push(["suppr", r, null]); tx.delete(r); return w; }
    };
    return fn(w);
  }, opts).then(x => { loc.forEach(a => noter(...a)); return x; });
}

// ---------- connexions : debut, temps actif (onglet visible), pages vues
let actif = 0, dernier = Date.now(), pages = [];
const appareil = () => /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? "Téléphone" : "Ordinateur";
async function majSession() {
  if (!SESS) return; const now = Date.now();
  if (document.visibilityState === "visible") actif += Math.min(now - dernier, 180000); dernier = now;
  try { await _upd(doc(db, "sessions", SESS), { fin: new Date(now).toISOString(), duree_s: Math.round(actif / 1000), pages: pages.slice(-80) }); } catch (e) {}
}
export async function demarrerJournal(qui, app, pageFn) {
  QUI = qui; APP = app; PAGE = pageFn || PAGE;
  SESS = qui.uid + "-" + Date.now(); const debut = new Date().toISOString();
  try { await _set(doc(db, "sessions", SESS), { uid: qui.uid, nom: qui.nom, email: qui.email || "", app, debut, fin: debut, duree_s: 0, pages: [], appareil: appareil() }); } catch (e) { SESS = null; return; }
  setInterval(majSession, 120000);   // toutes les 2 min : peu d'écritures
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") dernier = Date.now(); else majSession(); });
  addEventListener("pagehide", () => { majSession(); vider(); });
}
export function pageVue(p) {
  if (!SESS) return; const h = new Date().toTimeString().slice(0, 5);
  if (pages.length && pages[pages.length - 1].p === p) return; pages.push({ p, h });
}
