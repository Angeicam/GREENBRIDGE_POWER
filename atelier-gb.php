<?php
// GreenBridge - ATELIER (page cachee, protegee par code). Renommez le fichier pour une adresse secrete a vous.
require __DIR__ . '/gb_lib.php';
gb_session();
$db = gb_db();
$self = strtok($_SERVER['REQUEST_URI'] ?? '/atelier-gb.php', '?');
$msg = ''; $err = '';
$J = fn() => '<input type="hidden" name="jeton" value="' . gb_jeton() . '">';
function connecter(string $self): void { session_regenerate_id(true); $_SESSION['ok'] = 1; $_SESSION['exp'] = time() + 12 * 3600; gb_set_reglage('chemin_atelier', $self); }

// ---------- premier acces : creer le code ----------
if (gb_reglage('code') === null) {
  if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    gb_verif_jeton(); $c1 = (string)($_POST['c1'] ?? '');
    if (strlen($c1) < 8) $err = 'Le code doit faire au moins 8 caractères.';
    elseif ($c1 !== ($_POST['c2'] ?? '')) $err = 'Les deux codes ne sont pas identiques.';
    else { gb_set_reglage('code', password_hash($c1, PASSWORD_DEFAULT)); connecter($self); header("Location: $self"); exit; }
  }
  gb_haut('Atelier – création du code'); ?>
  <main><div class="w"><section class="card"><h2>Créer le code de l'atelier</h2>
  <p class="muted">Première ouverture : choisissez le code que vous donnerez à vos techniciens (8 caractères minimum).</p>
  <?php if ($err) echo '<p class="bad">' . h($err) . '</p>'; ?>
  <form method="post" class="g"><?= $J() ?>
  <div><label for="c1">Code</label><input id="c1" name="c1" type="password" autocomplete="new-password" required></div>
  <div><label for="c2">Confirmer</label><input id="c2" name="c2" type="password" autocomplete="new-password" required></div>
  <div><button>Créer le code</button></div></form></section></div></main></body></html>
  <?php exit;
}
// ---------- connexion ----------
if (isset($_GET['sortir'])) { $_SESSION = []; session_destroy(); header("Location: $self"); exit; }
if (!gb_connecte()) {
  $bloque = (int)gb_reglage('echecs') >= 10 && time() - (int)gb_reglage('echec_t') < 900;
  if ($_SERVER['REQUEST_METHOD'] === 'POST' && !$bloque) {
    gb_verif_jeton();
    if (password_verify((string)($_POST['code'] ?? ''), gb_reglage('code'))) {
      connecter($self); gb_set_reglage('echecs', '0');
      $s = gb_serie($_POST['suite'] ?? ''); header('Location: ' . $self . ($s ? '?vue=pack&pack=' . rawurlencode($s['serie']) : '')); exit;
    }
    sleep(1); gb_set_reglage('echecs', (string)((int)gb_reglage('echecs') + 1)); gb_set_reglage('echec_t', (string)time()); $err = 'Code incorrect.';
  }
  if ($bloque) $err = 'Trop d\'essais. Réessayez dans 15 minutes.';
  gb_haut('Atelier'); ?>
  <main><div class="w"><section class="card"><h2>Atelier GreenBridge</h2>
  <?php if ($err) echo '<p class="bad">' . h($err) . '</p>'; ?>
  <form method="post" class="g"><?= $J() ?><input type="hidden" name="suite" value="<?= h($_GET['pack'] ?? '') ?>">
  <div><label for="code">Code de l'atelier</label><input id="code" name="code" type="password" autocomplete="current-password" required autofocus></div>
  <div><button>Entrer</button></div></form></section></div></main></body></html>
  <?php exit;
}

// ---------- outils ----------
$now = date('Y-m-d H:i:s');
$num = function ($k) { $v = str_replace([',', ' '], ['.', ''], trim((string)($_POST[$k] ?? ''))); return $v === '' || !is_numeric($v) ? null : (float)$v; };
$txt = fn($k) => trim((string)($_POST[$k] ?? ''));
function cid($i) { return 'C-' . str_pad((string)$i, 5, '0', STR_PAD_LEFT); }
function badge($g) { return '<span class="' . ($g === 'A' ? 'gA' : ($g === 'B' ? 'gB' : 'gR')) . '">' . h($g) . '</span>'; }
function analyse(array $cs, array $prod): array {   // capacite totale, ecarts et alertes d'un pack
  $f = gb_formats()[$prod['format']] ?? ['ecart_cap' => 8, 'ecart_ir' => 15];
  $cap = array_map('floatval', array_column($cs, 'capacite')); $ir = array_map('floatval', array_column($cs, 'resistance'));
  if (!$cap) return ['txt' => '', 'alertes' => []];
  $tot = $prod['montage'] === 'S' ? min($cap) : array_sum($cap);
  $sp = (max($cap) - min($cap)) / max(max($cap), 1) * 100; $si = max($ir) - min($ir); $al = [];
  if ($sp > $f['ecart_cap']) $al[] = 'écart de capacité ' . nf($sp, 1) . ' % (seuil ' . nf($f['ecart_cap'], 0) . ' %)';
  if ($si > $f['ecart_ir']) $al[] = 'écart de résistance ' . nf($si, 1) . ' mΩ (seuil ' . nf($f['ecart_ir'], 0) . ' mΩ)';
  if (count(array_unique(array_map(fn($c) => strtoupper($c['marque'] . '|' . $c['reference']), $cs))) > 1) $al[] = 'marques ou références mélangées';
  foreach ($cs as $c) if (gb_grade($c) !== 'A') { $al[] = 'cellule ' . cid($c['id']) . ' classée ' . gb_grade($c); }
  if (count(array_unique(array_map(fn($c) => (string)$c['courant_test'], $cs))) > 1) $al[] = 'cellules testées à des courants différents';
  return ['txt' => 'Capacité ' . ($prod['montage'] === 'S' ? 'du pack (série)' : 'totale') . ' <b>' . nf($tot) . ' mAh</b> · écart capacité <b class="' . ($sp > $f['ecart_cap'] ? 'bad' : 'ok') . '">' . nf($sp, 1) . ' %</b> · écart résistance <b class="' . ($si > $f['ecart_ir'] ? 'bad' : 'ok') . '">' . nf($si, 1) . ' mΩ</b>', 'alertes' => $al];
}
// meilleur groupe de n cellules libres : meme format, meme marque + reference, meme courant de test ; grade A d'abord
function suggestion(array $libres, int $n, array $f): array {
  $groupes = [];
  foreach ($libres as $c) if (gb_grade($c) !== 'Rebut') $groupes[strtoupper($c['marque'] . '|' . $c['reference'] . '|' . $c['courant_test'])][] = $c;
  $best = []; $score = INF;
  foreach ($groupes as $g) {
    usort($g, fn($a, $b) => $a['capacite'] <=> $b['capacite']);
    for ($i = 0; $i + $n <= count($g); $i++) {
      $s = array_slice($g, $i, $n); $c = array_column($s, 'capacite'); $r = array_column($s, 'resistance');
      $sc = (max($c) - min($c)) / max(max($c), 1) * 100 / max($f['ecart_cap'], 0.1) + (max($r) - min($r)) / max($f['ecart_ir'], 0.1);
      foreach ($s as $x) if (gb_grade($x) === 'B') $sc += 1;
      if ($sc < $score) { $score = $sc; $best = array_column($s, 'id'); }
    }
  }
  return $best;
}

// ---------- actions ----------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  gb_verif_jeton(); $a = $_POST['action'] ?? '';
  if ($a === 'cellule') {
    foreach (['format', 'marque', 'reference', 'lot', 'tech', 'appareil'] as $k) $_SESSION['s_' . $k] = $txt($k);
    foreach (['nom', 'courant'] as $k) $_SESSION['s_' . $k] = $num($k);
    if ($num('cap') === null || $num('res') === null) $err = 'Indiquez au moins la capacité mesurée et la résistance.';
    elseif (!isset(gb_formats()[$txt('format')])) $err = 'Choisissez le format de cellule.';
    elseif ($num('courant') === null) $err = 'Indiquez le courant de décharge du test (mA) : il change le résultat.';
    else {
      $db->prepare('INSERT INTO cellules(format,marque,reference,cap_nominale,capacite,resistance,tension,courant_test,appareil,lot,technicien,teste_le) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
         ->execute([$txt('format'), $txt('marque'), $txt('reference'), $num('nom'), $num('cap'), $num('res'), $num('ten'), $num('courant'), $txt('appareil'), $txt('lot'), $txt('tech'), $now]);
      $id = (int)$db->lastInsertId(); $q = $db->prepare('SELECT * FROM cellules WHERE id=?'); $q->execute([$id]); $c = $q->fetch();
      $_SESSION['derniere'] = ['id' => $id, 'grade' => gb_grade($c), 'pct' => gb_pct($c)];
      header("Location: $self?vue=cellules"); exit;
    }
  }
  if ($a === 'rebut') { $db->prepare('UPDATE cellules SET rebut=1-COALESCE(rebut,0) WHERE id=? AND pack IS NULL')->execute([(int)$_POST['id']]); $msg = 'Statut de la cellule ' . cid((int)$_POST['id']) . ' changé.'; }
  if ($a === 'suppr_cellule') { $db->prepare('DELETE FROM cellules WHERE id=? AND pack IS NULL')->execute([(int)$_POST['id']]); $msg = 'Cellule supprimée.'; }
  if ($a === 'pack' && ($u = gb_serie($_POST['serie'] ?? '')) && isset(gb_produits()[$u['modele']])) {
    $db->beginTransaction();
    $q = $db->prepare('SELECT serie FROM packs WHERE serie=?'); $q->execute([$u['serie']]);
    $monte = $txt('monte') ?: date('Y-m-d');
    if ($q->fetch()) $db->prepare('UPDATE packs SET carte=?,technicien=?,notes=?,monte_le=?,modifie_le=? WHERE serie=?')->execute([$txt('carte'), $txt('tech'), $txt('notes'), $monte, $now, $u['serie']]);
    else $db->prepare('INSERT INTO packs(serie,modele,carte,technicien,notes,monte_le,modifie_le) VALUES(?,?,?,?,?,?,?)')->execute([$u['serie'], $u['modele'], $txt('carte'), $txt('tech'), $txt('notes'), $monte, $now]);
    $q = $db->prepare('SELECT COALESCE(MAX(position),0) FROM cellules WHERE pack=?'); $q->execute([$u['serie']]); $pos = (int)$q->fetchColumn();
    foreach ((array)($_POST['cells'] ?? []) as $c) { $pos++; $db->prepare('UPDATE cellules SET pack=?, position=? WHERE id=? AND pack IS NULL')->execute([$u['serie'], $pos, (int)$c]); }
    $db->commit(); $_SESSION['s_tech'] = $txt('tech'); $msg = 'Pack ' . $u['serie'] . ' enregistré.'; $_GET['pack'] = $u['serie']; $_GET['vue'] = 'pack';
  }
  if ($a === 'retirer') { $db->prepare('UPDATE cellules SET pack=NULL, position=NULL WHERE id=?')->execute([(int)$_POST['id']]); $msg = 'Cellule retirée : elle revient dans le stock.'; $_GET['pack'] = $_POST['serie'] ?? ''; $_GET['vue'] = 'pack'; }
  if ($a === 'produit' && preg_match('/^[A-Z0-9]{2,6}$/', strtoupper($txt('code')))) {
    $db->prepare('INSERT INTO produits(code,nom,categorie,capacite_txt,format,nb_cellules,montage,garantie_mois,image,actif,ordre) VALUES(?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET nom=excluded.nom,categorie=excluded.categorie,capacite_txt=excluded.capacite_txt,format=excluded.format,nb_cellules=excluded.nb_cellules,montage=excluded.montage,garantie_mois=excluded.garantie_mois,image=excluded.image,actif=excluded.actif,ordre=excluded.ordre')
      ->execute([strtoupper($txt('code')), $txt('nom'), $txt('categorie'), $txt('capacite_txt'), $txt('format'), max(1, (int)$num('nb')), $txt('montage') === 'S' ? 'S' : 'P', max(0, (int)$num('garantie')), basename($txt('image')), isset($_POST['actif']) ? 1 : 0, (int)$num('ordre')]);
    $code = strtoupper($txt('code')); $msg = 'Produit ' . $code . ' enregistré.'; $_GET['vue'] = 'catalogue';
    if (!empty($_FILES['photo']['name'])) {
      $fi = $_FILES['photo']; $info = $fi['error'] === UPLOAD_ERR_OK ? @getimagesize($fi['tmp_name']) : false;
      $ext = $info ? ([IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'][$info[2]] ?? null) : null;
      if (!$ext) $err = 'Photo refusée : envoyez une image JPG, PNG ou WEBP.';
      elseif ($fi['size'] > 8 * 1024 * 1024) $err = 'Photo trop lourde (8 Mo maximum).';
      else {
        $dir = gb_data_dir() . '/photos'; if (!is_dir($dir)) @mkdir($dir, 0750, true);
        foreach (['jpg', 'png', 'webp'] as $e) @unlink("$dir/$code.$e");
        if (move_uploaded_file($fi['tmp_name'], "$dir/$code.$ext")) $msg .= ' Photo mise à jour.'; else $err = 'La photo n\'a pas pu être enregistrée.';
      }
    }
    if (isset($_POST['suppr_photo'])) { foreach (['jpg', 'png', 'webp'] as $e) @unlink(gb_data_dir() . "/photos/$code.$e"); $msg .= ' Photo retirée.'; }
  }
  if ($a === 'format' && preg_match('/^[A-Z0-9-]{2,12}$/', strtoupper($txt('code')))) {
    $db->prepare('INSERT INTO formats(code,nom,chimie,ir_max,pct_a,pct_b,ecart_cap,ecart_ir,ordre) VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET nom=excluded.nom,chimie=excluded.chimie,ir_max=excluded.ir_max,pct_a=excluded.pct_a,pct_b=excluded.pct_b,ecart_cap=excluded.ecart_cap,ecart_ir=excluded.ecart_ir,ordre=excluded.ordre')
      ->execute([strtoupper($txt('code')), $txt('nom'), $txt('chimie'), $num('ir_max'), $num('pct_a'), $num('pct_b'), $num('ecart_cap'), $num('ecart_ir'), (int)$num('ordre')]);
    $msg = 'Format ' . strtoupper($txt('code')) . ' enregistré.'; $_GET['vue'] = 'catalogue';
  }
}

// ---------- exports CSV (Excel) ----------
if (in_array($_GET['vue'] ?? '', ['csv', 'csv_cellules'], true)) {
  $packs = $_GET['vue'] === 'csv';
  header('Content-Type: text/csv; charset=utf-8'); header('Content-Disposition: attachment; filename="greenbridge_' . ($packs ? 'packs' : 'cellules') . '_' . date('Ymd') . '.csv"');
  $o = fopen('php://output', 'w'); fwrite($o, "\xEF\xBB\xBF");
  $cols = ['cellule','format','marque','reference','cap_annoncee_mAh','cap_mesuree_mAh','pct_annonce','resistance_mOhm','tension_V','courant_test_mA','appareil','lot','technicien_test','teste_le','tri','pack','position'];
  fputcsv($o, $packs ? array_merge(['serie','modele','monte_le','technicien','carte','notes'], $cols) : $cols, ';');
  $sql = $packs ? 'SELECT p.serie s_serie,p.modele s_modele,p.monte_le s_monte,p.technicien s_tech,p.carte s_carte,p.notes s_notes,c.* FROM packs p LEFT JOIN cellules c ON c.pack=p.serie ORDER BY p.serie,c.position'
                : 'SELECT * FROM cellules ORDER BY id';
  foreach ($db->query($sql) as $r) {
    $cell = $r['id'] ? [cid($r['id']), $r['format'], $r['marque'], $r['reference'], $r['cap_nominale'], $r['capacite'], gb_pct($r) !== null ? round(gb_pct($r), 1) : '', $r['resistance'], $r['tension'], $r['courant_test'], $r['appareil'], $r['lot'], $r['technicien'], $r['teste_le'], gb_grade($r), $r['pack'], $r['position']] : array_fill(0, count($cols), '');
    fputcsv($o, $packs ? array_merge([$r['s_serie'], $r['s_modele'], $r['s_monte'], $r['s_tech'], $r['s_carte'], $r['s_notes']], $cell) : $cell, ';');
  }
  exit;
}

$vue = $_GET['vue'] ?? 'tableau';
$P = gb_produits(); $F = gb_formats();
gb_haut('Atelier GreenBridge');
$onglets = ['tableau' => 'Tableau de bord', 'cellules' => 'Cellules', 'pack' => 'Monter un pack', 'liste' => 'Packs', 'catalogue' => 'Catalogue'];
?>
<main><div class="w">
<nav class="tabs"><?php foreach ($onglets as $k => $t) echo '<a class="btn ' . ($vue === $k ? '' : 'ghost') . '" href="' . h($self) . '?vue=' . $k . '">' . $t . '</a>'; ?><a class="btn ghost" href="<?= h($self) ?>?sortir=1">Se déconnecter</a></nav>
<?php if ($msg) echo '<p class="ok" role="status">' . h($msg) . '</p>'; if ($err) echo '<p class="bad" role="alert">' . h($err) . '</p>';

// =================== TABLEAU DE BORD ===================
if ($vue === 'tableau'):
  $stock = $db->query("SELECT * FROM cellules WHERE pack IS NULL")->fetchAll();
  $parF = []; foreach ($stock as $c) { $g = gb_grade($c); $parF[$c['format']][$g] = ($parF[$c['format']][$g] ?? 0) + 1; }
  $mois = $db->query("SELECT COUNT(*) FROM packs WHERE substr(monte_le,1,7)='" . date('Y-m') . "'")->fetchColumn();
  $tot = $db->query("SELECT COUNT(*) FROM packs")->fetchColumn();
  $tests = $db->query("SELECT COUNT(*) FROM cellules")->fetchColumn(); $rebuts = 0; foreach ($db->query('SELECT * FROM cellules') as $c) if (gb_grade($c) === 'Rebut') $rebuts++; ?>
<section class="card"><h2>Production</h2><div class="facts">
  <div class="fact"><b><?= $mois ?></b><span>packs montés ce mois</span></div>
  <div class="fact"><b><?= $tot ?></b><span>packs au total</span></div>
  <div class="fact"><b><?= $tests ?></b><span>cellules testées</span></div>
  <div class="fact"><b><?= $tests ? nf($rebuts / $tests * 100, 1) : '0' ?> %</b><span>cellules au rebut</span></div>
</div></section>
<section class="card"><h2>Stock de cellules libres</h2>
<?php if (!$parF) echo '<p class="muted">Aucune cellule en stock : enregistrez les cellules testées dans l\'onglet Cellules.</p>'; ?>
<div class="scroll"><table><thead><tr><th>Format</th><th>Tri A</th><th>Tri B</th><th>Rebut</th><th>Packs possibles</th></tr></thead><tbody>
<?php foreach ($parF as $fc => $n): $ok = ($n['A'] ?? 0) + ($n['B'] ?? 0); $poss = [];
  foreach ($P as $p) if ($p['actif'] && $p['format'] === $fc) $poss[] = intdiv($ok, max(1, $p['nb_cellules'])) . ' × ' . $p['code']; ?>
<tr><td><b><?= h($F[$fc]['nom'] ?? $fc) ?></b></td><td><?= $n['A'] ?? 0 ?></td><td><?= $n['B'] ?? 0 ?></td><td><?= $n['Rebut'] ?? 0 ?></td><td><?= h(implode(' ou ', $poss)) ?></td></tr>
<?php endforeach; ?></tbody></table></div></section>
<section class="card"><h2>Derniers packs</h2><div class="scroll"><table><tbody>
<?php foreach ($db->query('SELECT * FROM packs ORDER BY modifie_le DESC LIMIT 8') as $r) echo '<tr><td><a href="' . h($self) . '?vue=pack&pack=' . h($r['serie']) . '"><b>' . h($r['serie']) . '</b></a></td><td>' . h($P[$r['modele']]['nom'] ?? $r['modele']) . '</td><td>' . h($r['monte_le']) . '</td><td>' . h($r['technicien']) . '</td></tr>'; ?>
</tbody></table></div></section>

<?php // =================== CELLULES ===================
elseif ($vue === 'cellules'):
  $d = $_SESSION['derniere'] ?? null; unset($_SESSION['derniere']);
  $ff = $_GET['f'] ?? ''; $libres = $db->query('SELECT * FROM cellules WHERE pack IS NULL ORDER BY id DESC')->fetchAll();
  if ($ff) $libres = array_values(array_filter($libres, fn($c) => $c['format'] === $ff)); ?>
<?php if ($d): ?><section class="card" style="text-align:center"><p class="muted" style="margin:0">Cellule enregistrée : écrivez ce numéro au marqueur sur la cellule</p>
<p style="font-family:Archivo,sans-serif;font-size:44px;font-weight:900;margin:4px 0"><?= cid($d['id']) ?> <?= badge($d['grade']) ?></p>
<?php if ($d['pct'] !== null) echo '<p class="muted" style="margin:0">' . nf($d['pct'], 1) . ' % de la capacité annoncée</p>'; ?></section><?php endif; ?>
<section class="card"><h2>Enregistrer une cellule testée</h2>
<form method="post"><?= $J() ?><input type="hidden" name="action" value="cellule">
<details <?= empty($_SESSION['s_marque']) ? 'open' : '' ?>><summary style="cursor:pointer;font-weight:700;min-height:44px;display:flex;align-items:center">Série en cours : <?= h(($_SESSION['s_marque'] ?? '') . ' ' . ($_SESSION['s_reference'] ?? '')) ?: '—' ?> · <?= h(nf($_SESSION['s_nom'] ?? null)) ?> mAh annoncés · test à <?= h(nf($_SESSION['s_courant'] ?? 1000)) ?> mA (modifier)</summary>
<div class="g" style="margin:8px 0 14px">
  <div><label for="format">Format</label><select id="format" name="format"><?php foreach ($F as $k => $f) echo '<option value="' . h($k) . '"' . (($_SESSION['s_format'] ?? '18650') === $k ? ' selected' : '') . '>' . h($f['nom']) . '</option>'; ?></select></div>
  <div><label for="marque">Marque</label><input id="marque" name="marque" value="<?= h($_SESSION['s_marque'] ?? '') ?>" placeholder="Samsung, LG, EVE…"></div>
  <div><label for="reference">Référence</label><input id="reference" name="reference" value="<?= h($_SESSION['s_reference'] ?? '') ?>" placeholder="INR18650-35E"></div>
  <div><label for="nom">Capacité annoncée (mAh)</label><input id="nom" name="nom" inputmode="decimal" value="<?= h($_SESSION['s_nom'] ?? '') ?>"></div>
  <div><label for="courant">Courant de décharge du test (mA)</label><input id="courant" name="courant" inputmode="decimal" value="<?= h($_SESSION['s_courant'] ?? 1000) ?>"></div>
  <div><label for="appareil">Appareil de test</label><input id="appareil" name="appareil" value="<?= h($_SESSION['s_appareil'] ?? 'Opus BT-C3100') ?>"></div>
  <div><label for="lot">Lot / fournisseur</label><input id="lot" name="lot" value="<?= h($_SESSION['s_lot'] ?? '') ?>"></div>
  <div><label for="tech">Technicien</label><input id="tech" name="tech" value="<?= h($_SESSION['s_tech'] ?? '') ?>"></div>
</div></details>
<div class="g">
  <div><label for="cap">Capacité mesurée (mAh)</label><input id="cap" name="cap" inputmode="decimal" required autofocus></div>
  <div><label for="res">Résistance interne (mΩ)</label><input id="res" name="res" inputmode="decimal" required></div>
  <div><label for="ten">Tension au repos (V)</label><input id="ten" name="ten" inputmode="decimal"></div>
  <div><button>Enregistrer la cellule</button></div>
</div></form>
<p class="muted">Le tri A / B / Rebut compare la capacité mesurée à la capacité annoncée (au courant de test indiqué) et la résistance aux seuils du format, réglables dans l'onglet Catalogue.</p></section>
<section class="card"><h2>Stock de cellules libres (<?= count($libres) ?>)</h2>
<form method="get" class="g"><input type="hidden" name="vue" value="cellules"><div><label for="f">Format</label><select id="f" name="f" onchange="this.form.submit()"><option value="">Tous</option><?php foreach ($F as $k => $f) echo '<option value="' . h($k) . '"' . ($ff === $k ? ' selected' : '') . '>' . h($f['nom']) . '</option>'; ?></select></div></form>
<div class="scroll"><table><thead><tr><th>N°</th><th>Tri</th><th>Marque / réf.</th><th>Annoncée</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Tension</th><th>Test</th><th>Lot</th><th></th></tr></thead><tbody>
<?php foreach ($libres as $c): $g = gb_grade($c); ?><tr><td><b><?= cid($c['id']) ?></b></td><td><?= badge($g) ?></td><td><?= h($c['marque'] . ' ' . $c['reference']) ?></td><td><?= nf($c['cap_nominale']) ?></td><td><?= nf($c['capacite']) ?> mAh</td><td><?= gb_pct($c) !== null ? nf(gb_pct($c), 1) . ' %' : '—' ?></td><td><?= nf($c['resistance'], 1) ?> mΩ</td><td><?= nf($c['tension'], 2) ?></td><td><?= nf($c['courant_test']) ?> mA</td><td><?= h($c['lot']) ?></td>
<td><form method="post" style="display:inline"><?= $J() ?><input type="hidden" name="action" value="rebut"><input type="hidden" name="id" value="<?= (int)$c['id'] ?>"><button class="ghost"><?= $c['rebut'] ? 'Remettre' : 'Rebut' ?></button></form>
<form method="post" style="display:inline"><?= $J() ?><input type="hidden" name="action" value="suppr_cellule"><input type="hidden" name="id" value="<?= (int)$c['id'] ?>"><button class="ghost" aria-label="Supprimer <?= cid($c['id']) ?>">Suppr.</button></form></td></tr><?php endforeach; ?>
</tbody></table></div></section>

<?php // =================== PACK ===================
elseif ($vue === 'pack'):
  $u = gb_serie($_GET['pack'] ?? ''); $prod = $u ? ($P[$u['modele']] ?? null) : null;
  if (!$prod): ?>
<section class="card"><h2>Monter un pack</h2>
<p class="muted">Scannez le QR du boîtier avec ce téléphone (la fiche s'ouvre toute seule), ou tapez le numéro gravé au dos du carré QR.</p>
<?php if ($u) echo '<p class="bad">Le modèle ' . h($u['modele']) . ' n\'existe pas dans le catalogue.</p>'; ?>
<form method="get" class="g"><input type="hidden" name="vue" value="pack"><div><label for="pk">Numéro de série</label><input id="pk" name="pack" placeholder="10K-2612-001" required></div><div><button>Ouvrir</button></div></form></section>
<?php else:
  $q = $db->prepare('SELECT * FROM packs WHERE serie=?'); $q->execute([$u['serie']]); $p = $q->fetch() ?: [];
  $q = $db->prepare('SELECT * FROM cellules WHERE pack=? ORDER BY position'); $q->execute([$u['serie']]); $cs = $q->fetchAll();
  $f = $F[$prod['format']] ?? ['ecart_cap' => 8, 'ecart_ir' => 15, 'nom' => $prod['format']];
  $manque = (int)$prod['nb_cellules'] - count($cs);
  $libres = array_values(array_filter($db->query('SELECT * FROM cellules WHERE pack IS NULL ORDER BY id')->fetchAll(), fn($c) => $c['format'] === $prod['format'] && gb_grade($c) !== 'Rebut'));
  $sug = $manque > 0 ? suggestion($libres, $manque, $f) : []; $an = analyse($cs, $prod); ?>
<section class="card"><h2><?= h($u['serie']) ?> · <?= h($prod['nom']) ?></h2>
<p class="muted"><?= $p ? 'Monté le ' . h($p['monte_le']) . ' par ' . h($p['technicien'] ?: '—') . '.' : 'Nouveau pack, pas encore enregistré.' ?> Il faut <?= (int)$prod['nb_cellules'] ?> cellules <?= h($f['nom']) ?> en <?= $prod['montage'] === 'S' ? 'série' : 'parallèle' ?>.</p>
<?php if ($cs): ?><div class="scroll"><table><thead><tr><th>Pos.</th><th>Cellule</th><th>Tri</th><th>Marque / réf.</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Test</th><th>Lot</th><th></th></tr></thead><tbody>
<?php foreach ($cs as $c): ?><tr><td><?= (int)$c['position'] ?></td><td><b><?= cid($c['id']) ?></b></td><td><?= badge(gb_grade($c)) ?></td><td><?= h($c['marque'] . ' ' . $c['reference']) ?></td><td><?= nf($c['capacite']) ?> mAh</td><td><?= gb_pct($c) !== null ? nf(gb_pct($c), 1) . ' %' : '—' ?></td><td><?= nf($c['resistance'], 1) ?> mΩ</td><td><?= nf($c['courant_test']) ?> mA</td><td><?= h($c['lot']) ?></td>
<td><form method="post"><?= $J() ?><input type="hidden" name="action" value="retirer"><input type="hidden" name="id" value="<?= (int)$c['id'] ?>"><input type="hidden" name="serie" value="<?= h($u['serie']) ?>"><button class="ghost">Retirer</button></form></td></tr><?php endforeach; ?>
</tbody></table></div><p><?= $an['txt'] ?></p>
<?php if ($an['alertes']) echo '<p class="bad">À vérifier : ' . h(implode(' · ', $an['alertes'])) . '</p>'; elseif ($manque <= 0) echo '<p class="ok">Pack complet et bien appairé.</p>'; ?>
<?php endif; ?>
<form method="post"><?= $J() ?><input type="hidden" name="action" value="pack"><input type="hidden" name="serie" value="<?= h($u['serie']) ?>">
<?php if ($manque > 0): ?>
  <h3 style="font-size:18px;margin-top:10px">Ajouter <?= $manque ?> cellule<?= $manque > 1 ? 's' : '' ?></h3>
  <p class="muted"><?= $sug ? 'Le meilleur groupe est déjà coché : même marque, même référence, même courant de test, capacités et résistances les plus proches.' : 'Pas assez de cellules ' . h($f['nom']) . ' identiques en stock : enregistrez d\'abord les cellules testées.' ?></p>
  <div class="scroll"><table><thead><tr><th></th><th>Cellule</th><th>Tri</th><th>Marque / réf.</th><th>Mesurée</th><th>%</th><th>Rés.</th><th>Test</th></tr></thead><tbody>
  <?php foreach ($libres as $c): ?><tr><td><input type="checkbox" name="cells[]" value="<?= (int)$c['id'] ?>" id="k<?= (int)$c['id'] ?>" style="width:24px;min-height:24px" <?= in_array($c['id'], $sug) ? 'checked' : '' ?>></td>
  <td><label for="k<?= (int)$c['id'] ?>"><b><?= cid($c['id']) ?></b></label></td><td><?= badge(gb_grade($c)) ?></td><td><?= h($c['marque'] . ' ' . $c['reference']) ?></td><td><?= nf($c['capacite']) ?> mAh</td><td><?= gb_pct($c) !== null ? nf(gb_pct($c), 1) . ' %' : '—' ?></td><td><?= nf($c['resistance'], 1) ?> mΩ</td><td><?= nf($c['courant_test']) ?> mA</td></tr><?php endforeach; ?>
  </tbody></table></div>
<?php endif; ?>
  <div class="g" style="margin-top:12px">
    <div><label for="carte">Version de la carte</label><input id="carte" name="carte" value="<?= h($p['carte'] ?? '') ?>" placeholder="V2"></div>
    <div><label for="tech2">Technicien</label><input id="tech2" name="tech" value="<?= h($p['technicien'] ?? ($_SESSION['s_tech'] ?? '')) ?>"></div>
    <div><label for="monte">Date de montage</label><input id="monte" name="monte" type="date" value="<?= h($p['monte_le'] ?? date('Y-m-d')) ?>"></div>
  </div>
  <div style="margin-top:10px"><label for="notes">Notes et interventions SAV</label><textarea id="notes" name="notes" rows="3"><?= h($p['notes'] ?? '') ?></textarea></div>
  <p><button>Enregistrer le pack</button> <a class="btn ghost" href="/P/<?= h($u['serie']) ?>?client=1">Voir la page client</a></p>
</form></section>
<?php endif;

// =================== PACKS ===================
elseif ($vue === 'liste'):
  $s = trim((string)($_GET['q'] ?? ''));
  $q = $db->prepare("SELECT p.*, COUNT(c.id) n, MIN(c.capacite) cmin, MAX(c.resistance) rmax, GROUP_CONCAT(DISTINCT c.marque) marques FROM packs p LEFT JOIN cellules c ON c.pack=p.serie
     WHERE ?='' OR p.serie LIKE ? OR p.technicien LIKE ? OR p.carte LIKE ? OR p.notes LIKE ? OR c.lot LIKE ? OR c.marque LIKE ? OR printf('C-%05d',c.id)=upper(?) GROUP BY p.serie ORDER BY p.serie DESC");
  $l = "%$s%"; $q->execute([$s, $l, $l, $l, $l, $l, $l, $s]); $rows = $q->fetchAll(); ?>
<section class="card"><h2>Packs (<?= count($rows) ?>)</h2>
<form method="get" class="g"><input type="hidden" name="vue" value="liste"><div><label for="qq">N° de série, n° de cellule, lot, marque, technicien</label><input id="qq" name="q" value="<?= h($s) ?>"></div><div><button>Chercher</button></div></form>
<p><a class="btn ghost" href="<?= h($self) ?>?vue=csv">Packs en CSV (Excel)</a> <a class="btn ghost" href="<?= h($self) ?>?vue=csv_cellules">Toutes les cellules en CSV</a></p>
<div class="scroll"><table><thead><tr><th>N° de série</th><th>Modèle</th><th>Monté le</th><th>Technicien</th><th>Cellules</th><th>Marque</th><th>Cap. min</th><th>Rés. max</th></tr></thead><tbody>
<?php foreach ($rows as $r): ?><tr><td><a href="<?= h($self) ?>?vue=pack&pack=<?= h($r['serie']) ?>"><b><?= h($r['serie']) ?></b></a></td><td><?= h($P[$r['modele']]['nom'] ?? $r['modele']) ?></td><td><?= h($r['monte_le']) ?></td><td><?= h($r['technicien']) ?></td><td><?= (int)$r['n'] ?>/<?= (int)($P[$r['modele']]['nb_cellules'] ?? 0) ?></td><td><?= h($r['marques']) ?></td><td><?= $r['cmin'] !== null ? nf($r['cmin']) . ' mAh' : '' ?></td><td><?= $r['rmax'] !== null ? nf($r['rmax'], 1) . ' mΩ' : '' ?></td></tr><?php endforeach; ?>
</tbody></table></div></section>

<?php // =================== CATALOGUE ===================
elseif ($vue === 'catalogue'): ?>
<section class="card"><h2>Produits</h2>
<p class="muted">Chaque produit a un code (le début du numéro de série : 10K-2612-001). Ajoutez ici les futurs produits : powerbank Wi-Fi, powerbank ordinateur, packs 21700, batteries LiFePO4… Ajoutez la photo de chaque produit ici : elle s'affiche au centre de la page client.</p>
<?php foreach (array_merge($P, ['' => ['code' => '', 'nom' => '', 'categorie' => '', 'capacite_txt' => '', 'format' => '18650', 'nb_cellules' => 1, 'montage' => 'P', 'garantie_mois' => 12, 'image' => '', 'actif' => 1, 'ordre' => count($P) + 1]]) as $r): ?>
<form method="post" enctype="multipart/form-data" class="g" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><?= $J() ?><input type="hidden" name="action" value="produit">
  <?php $ph = $r['code'] ? gb_photo($r['code']) : null; ?>
  <div style="grid-column:1/-1;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
    <?php if ($ph): ?><img src="/p.php?photo=<?= h($r['code']) ?>&amp;v=<?= filemtime($ph) ?>" alt="Photo actuelle de <?= h($r['nom']) ?>" style="height:110px;width:auto;border-radius:10px;background:var(--bg)"><?php else: ?><span class="muted" style="width:110px">Pas encore de photo</span><?php endif; ?>
    <label style="flex:1 1 220px">Photo du produit (JPG, PNG ou WEBP, fond transparent idéal)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
    <?php if ($ph): ?><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="suppr_photo" style="width:22px;min-height:22px"> Retirer la photo</label><?php endif; ?>
  </div>
  <div><label>Code<input name="code" value="<?= h($r['code']) ?>" <?= $r['code'] ? 'readonly' : 'placeholder="ex. GW"' ?> required></label></div>
  <div><label>Nom<input name="nom" value="<?= h($r['nom']) ?>" required></label></div>
  <div><label>Catégorie<input name="categorie" value="<?= h($r['categorie']) ?>" placeholder="Powerbank, Powerbank Wi-Fi…"></label></div>
  <div><label>Capacité affichée<input name="capacite_txt" value="<?= h($r['capacite_txt']) ?>"></label></div>
  <div><label>Format cellules<select name="format"><?php foreach ($F as $k => $f) echo '<option value="' . h($k) . '"' . ($r['format'] === $k ? ' selected' : '') . '>' . h($f['nom']) . '</option>'; ?></select></label></div>
  <div><label>Nb cellules<input name="nb" inputmode="numeric" value="<?= (int)$r['nb_cellules'] ?>"></label></div>
  <div><label>Montage<select name="montage"><option value="P" <?= $r['montage'] === 'P' ? 'selected' : '' ?>>Parallèle</option><option value="S" <?= $r['montage'] === 'S' ? 'selected' : '' ?>>Série</option></select></label></div>
  <div><label>Garantie (mois)<input name="garantie" inputmode="numeric" value="<?= (int)$r['garantie_mois'] ?>"></label></div>
  <div><label>Ordre<input name="ordre" inputmode="numeric" value="<?= (int)$r['ordre'] ?>"></label></div>
  <div><label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" name="actif" style="width:22px;min-height:22px" <?= $r['actif'] ? 'checked' : '' ?>> Actif</label></div>
  <div><button><?= $r['code'] ? 'Enregistrer' : 'Ajouter le produit' ?></button></div>
</form><?php endforeach; ?></section>
<section class="card"><h2>Formats de cellules et seuils de tri</h2>
<p class="muted">Tri A : au moins « % A » de la capacité annoncée et résistance ≤ « Rés. max ». Tri B : au moins « % B » et résistance ≤ 1,25 × « Rés. max ». Les écarts servent à l'alerte au montage. Valeurs de départ à ajuster selon vos mesures.</p>
<?php foreach (array_merge($F, ['' => ['code' => '', 'nom' => '', 'chimie' => 'Li-ion', 'ir_max' => 60, 'pct_a' => 90, 'pct_b' => 80, 'ecart_cap' => 8, 'ecart_ir' => 15, 'ordre' => count($F) + 1]]) as $r): ?>
<form method="post" class="g" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><?= $J() ?><input type="hidden" name="action" value="format">
  <div><label>Code<input name="code" value="<?= h($r['code']) ?>" <?= $r['code'] ? 'readonly' : 'placeholder="ex. LFP-280"' ?> required></label></div>
  <div><label>Nom<input name="nom" value="<?= h($r['nom']) ?>" required></label></div>
  <div><label>Chimie<input name="chimie" value="<?= h($r['chimie']) ?>"></label></div>
  <div><label>Rés. max (mΩ)<input name="ir_max" inputmode="decimal" value="<?= h($r['ir_max']) ?>"></label></div>
  <div><label>% A<input name="pct_a" inputmode="decimal" value="<?= h($r['pct_a']) ?>"></label></div>
  <div><label>% B<input name="pct_b" inputmode="decimal" value="<?= h($r['pct_b']) ?>"></label></div>
  <div><label>Écart cap. max (%)<input name="ecart_cap" inputmode="decimal" value="<?= h($r['ecart_cap']) ?>"></label></div>
  <div><label>Écart rés. max (mΩ)<input name="ecart_ir" inputmode="decimal" value="<?= h($r['ecart_ir']) ?>"></label></div>
  <div><label>Ordre<input name="ordre" inputmode="numeric" value="<?= (int)$r['ordre'] ?>"></label></div>
  <div><button><?= $r['code'] ? 'Enregistrer' : 'Ajouter le format' ?></button></div>
</form><?php endforeach; ?></section>
<?php endif; ?>
</div></main></body></html>
