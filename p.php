<?php
// Page client : ouverte en scannant le QR du produit (www.greenbridge-technologies.com/P/10K-2612-001)
require __DIR__ . '/gb_lib.php';
// photo d'un produit (envoyee depuis l'atelier > Catalogue)
if (isset($_GET['photo'])) {
  $f = gb_photo(strtoupper((string)$_GET['photo']));
  if (!$f) { http_response_code(404); exit; }
  $t = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'][pathinfo($f, PATHINFO_EXTENSION)];
  header("Content-Type: $t"); header('Cache-Control: public, max-age=600'); header('Content-Length: ' . filesize($f)); readfile($f); exit;
}
$u = gb_serie($_GET['id'] ?? '');
$prod = $u ? (gb_produits()[$u['modele']] ?? null) : null;
if ($u && $prod && empty($_GET['client']) && gb_connecte()) { header('Location: ' . (gb_reglage('chemin_atelier') ?: '/') . '?vue=pack&pack=' . rawurlencode($u['serie'])); exit; }

gb_haut($prod ? $prod['nom'] . ' · ' . $u['serie'] : 'GreenBridge');
if (!$prod) {
  http_response_code(404);
  echo '<main><div class="w"><section class="card"><h2>Numéro inconnu</h2><p>Ce QR code ne correspond à aucun produit GreenBridge. En cas de doute, écrivez-nous sur WhatsApp : ' . GB_WHATSAPP_TXT . '.</p></section></div></main></body></html>';
  exit;
}
$q = gb_db()->prepare('SELECT * FROM packs WHERE serie=?'); $q->execute([$u['serie']]); $pack = $q->fetch() ?: null;
if ($pack && $pack['monte_le']) { $t = strtotime($pack['monte_le']); $fa = (int)date('Y', $t); $fm = (int)date('n', $t); $fab = (int)date('j', $t) . ' ' . gb_mois_txt($fa, $fm); }
else { $fa = $u['annee']; $fm = $u['mois']; $fab = gb_mois_txt($fa, $fm); }
$fin = mktime(0, 0, 0, $fm + (int)$prod['garantie_mois'], 1, $fa);
$ph = gb_photo($prod['code']);
$img = $ph ? '/p.php?photo=' . rawurlencode($prod['code']) . '&v=' . filemtime($ph) : '';
$wa = 'https://wa.me/' . GB_WHATSAPP . '?text=' . rawurlencode("Bonjour, j'ai besoin d'aide pour mon " . $prod['nom'] . ' n° ' . $u['serie'] . '.');
?>
<style>
.hero{background:radial-gradient(120% 90% at 50% 38%,#1A5440 0%,var(--vert) 55%,#0A2A1E 100%);color:var(--ivoire);padding:22px 0 30px;text-align:center;overflow:hidden}
.hero h1{font-size:clamp(28px,7vw,44px);font-weight:900;letter-spacing:-.02em}.hero p{color:#D9D3C1;margin:6px 0 0}
.stage{position:relative;width:min(100%,460px);height:400px;margin:6px auto 0}
.stage canvas{position:absolute;inset:0;width:100%;height:100%}
.stage .prod{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);height:250px;width:auto;filter:drop-shadow(0 18px 22px rgba(0,0,0,.45))}
.stage svg.prod{height:250px}
.chip{display:inline-block;margin-top:4px;padding:6px 14px;border-radius:99px;background:rgba(255,255,255,.1);border:1px solid rgba(226,196,106,.5);font-weight:600;font-size:14px;letter-spacing:.04em}
.auth{display:flex;gap:12px;align-items:flex-start}.auth svg{flex:none}
</style>
<section class="hero"><div class="w">
  <h1><?= h($prod['nom']) ?></h1>
  <p><?= h($prod['categorie']) ?> · <?= h($prod['capacite_txt']) ?> · conçu et assemblé à Abidjan</p>
  <div class="stage" aria-hidden="true">
    <canvas id="cBack"></canvas>
    <?php if ($img): ?><img class="prod" src="<?= h($img) ?>" alt="">
    <?php else: ?><svg class="prod" viewBox="0 0 200 250"><defs><linearGradient id="bx" x1="0" x2="1"><stop offset="0" stop-color="#1D3478"/><stop offset=".55" stop-color="#2B4AA0"/><stop offset="1" stop-color="#172A60"/></linearGradient></defs><rect x="20" y="10" width="160" height="230" rx="18" fill="url(#bx)"/><rect x="62" y="40" width="76" height="76" rx="6" fill="#3FAE6B"/><text x="100" y="160" text-anchor="middle" font-family="Archivo,sans-serif" font-weight="800" font-size="17" fill="#3FAE6B" letter-spacing="2">GREENBRIDGE</text></svg>
    <?php endif; ?>
    <canvas id="cFront"></canvas>
  </div>
  <span class="chip">N° <?= h($u['serie']) ?></span>
</div></section>
<main><div class="w">
  <section class="card auth">
    <?php if ($pack && $pack['monte_le']): ?>
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1E7A46" stroke-width="2" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>
      <div><h2 style="margin-bottom:4px">Produit authentique GreenBridge</h2><p class="muted" style="margin:0">Enregistré à notre atelier d'Abidjan le <?= h($fab) ?>. Chaque cellule a été testée et appairée une à une avant l'assemblage.</p></div>
    <?php else: ?>
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>
      <div><h2 style="margin-bottom:4px">Fiche en cours d'enregistrement</h2><p class="muted" style="margin:0">Ce numéro existe mais n'est pas encore enregistré par notre atelier. Si vous venez de l'acheter et avez un doute, écrivez-nous.</p></div>
    <?php endif; ?>
  </section>
  <section class="card"><h2>Votre appareil</h2><div class="facts">
    <div class="fact"><b><?= h($prod['nom']) ?></b><span>Modèle</span></div>
    <div class="fact"><b><?= h($prod['capacite_txt']) ?></b><span>Capacité</span></div>
    <div class="fact"><b><?= h($fab) ?></b><span>Fabriqué à Abidjan</span></div>
    <div class="fact"><b><?= h(gb_mois_txt((int)date('Y', $fin), (int)date('n', $fin))) ?></b><span>Garantie jusqu'à</span></div>
  </div></section>
  <section class="card"><h2>Bien utiliser votre appareil</h2><ul>
    <li>Rechargez-le avec un chargeur USB-C de bonne qualité.</li>
    <li>L'écran affiche la charge restante : rechargez-le avant qu'il soit vide.</li>
    <li>Évitez la chaleur : ne le laissez pas au soleil ni dans une voiture fermée.</li>
    <li>Gardez-le à l'abri de l'eau et des chocs, et ne l'ouvrez pas.</li>
    <li>S'il ne sert pas pendant longtemps, rangez-le chargé à moitié et rechargez-le tous les 2 à 3 mois.</li>
  </ul></section>
  <section class="card"><h2>Besoin d'aide ?</h2>
    <p style="margin-top:0">Notre service après-vente vous répond sur WhatsApp. Votre numéro de série est déjà dans le message.</p>
    <a class="btn wa" href="<?= h($wa) ?>">Écrire au SAV sur WhatsApp</a>
    <p class="muted">WhatsApp : <?= GB_WHATSAPP_TXT ?> · <a href="/">greenbridge-technologies.com</a></p>
  </section>
</div></main>
<script>
{
// Boules d'energie : elles partent de la barre de charge, montent et tournent autour du produit
// (devant et derriere lui). Mouvement doux, sans clignotement ; fige si "reduire les animations".
const back = document.getElementById('cBack'), front = document.getElementById('cFront');
const cb = back.getContext('2d'), cf = front.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let W = 0, H = 0, orbs = [], last = 0, raf = 0;
function size() {
  const r = back.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  W = r.width; H = r.height;
  for (const c of [back, front]) { c.width = W * d; c.height = H * d; c.getContext('2d').setTransform(d, 0, 0, d, 0, 0); }
}
const BAR = () => ({ y: H - 26, x0: W * 0.22, x1: W * 0.78 });
function spawn(t) {
  const b = BAR(), gold = Math.random() < 0.3;
  orbs.push({ x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y, born: t, rise: 1400 + Math.random() * 700,
    a: Math.random() * Math.PI * 2, sp: (0.55 + Math.random() * 0.5) * (Math.random() < 0.5 ? 1 : -1),
    life: 6500 + Math.random() * 3500, r: 2.5 + Math.random() * 3.5, c: gold ? [226, 196, 106] : [63, 224, 143] });
}
function dot(ctx, x, y, r, c, al) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
  g.addColorStop(0, `rgba(255,255,255,${al})`); g.addColorStop(0.25, `rgba(${c},${al})`); g.addColorStop(1, `rgba(${c},0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 7); ctx.fill();
}
function frame(t) {
  cb.clearRect(0, 0, W, H); cf.clearRect(0, 0, W, H);
  const b = BAR(), cx = W / 2, cy = H * 0.46, rx = Math.min(W * 0.42, 190), ry = 46;
  // barre de charge
  const lg = cf.createLinearGradient(b.x0, 0, b.x1, 0);
  lg.addColorStop(0, 'rgba(63,224,143,0)'); lg.addColorStop(0.5, 'rgba(63,224,143,.95)'); lg.addColorStop(1, 'rgba(63,224,143,0)');
  cf.fillStyle = lg; cf.fillRect(b.x0, b.y - 2, b.x1 - b.x0, 4);
  cf.fillStyle = 'rgba(63,224,143,.18)'; cf.fillRect(b.x0, b.y - 9, b.x1 - b.x0, 18);
  // anneau d'orbite discret
  for (const [ctx, s, e] of [[cb, Math.PI, 2 * Math.PI], [cf, 0, Math.PI]]) {
    ctx.strokeStyle = 'rgba(226,196,106,.22)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(cx, cy + 40, rx, ry, 0, s, e); ctx.stroke();
  }
  orbs = orbs.filter(o => t - o.born < o.rise + o.life);
  for (const o of orbs) {
    const age = t - o.born, fade = Math.min(1, (o.rise + o.life - age) / 900);
    if (age < o.rise) {                 // montee depuis la barre vers l'orbite, la boule grandit
      const k = age / o.rise, e = k * k * (3 - 2 * k);
      const tx = cx + rx * Math.cos(o.a), ty = cy + 40 + ry * Math.sin(o.a);
      const x = o.x + (tx - o.x) * e + Math.sin(k * Math.PI) * 18 * Math.sign(o.sp), y = o.y + (ty - o.y) * e;
      dot(cf, x, y, o.r * (0.35 + 0.65 * e), o.c, 0.9);
    } else {                            // orbite autour du produit : devant quand sin>0, derriere sinon
      const a = o.a + o.sp * (age - o.rise) / 1000, s = Math.sin(a);
      const x = cx + rx * Math.cos(a), y = cy + 40 + ry * s - (age - o.rise) / o.life * 70;
      dot(s >= 0 ? cf : cb, x, y, o.r * (0.85 + 0.25 * s), o.c, 0.9 * fade);
    }
  }
  if (!calm.matches) { if (t - last > 260 && orbs.length < 26) { spawn(t); last = t; } raf = requestAnimationFrame(frame); }
}
function still() {                      // image fixe : quelques boules deja en orbite
  cancelAnimationFrame(raf); orbs = []; const t = performance.now();
  for (let i = 0; i < 12; i++) { spawn(t - 2200 - i * 300); orbs[i].a = i / 12 * Math.PI * 2; }
  frame(t);
}
function start() { size(); if (calm.matches) still(); else { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); } }
new ResizeObserver(start).observe(back);
calm.addEventListener('change', start);
}
</script>
</body></html>
