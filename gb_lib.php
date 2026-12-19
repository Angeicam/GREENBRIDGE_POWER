<?php
// GreenBridge - suivi de production : fonctions communes (ce fichier ne s'ouvre pas dans le navigateur)
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'gb_lib.php') { http_response_code(404); exit; }
date_default_timezone_set('Africa/Abidjan');

const GB_WHATSAPP     = '2250172611537';   // SAV, format international sans +
const GB_WHATSAPP_TXT = '01 72 61 15 37';
const GB_MOIS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];

// ---------- stockage : HORS du dossier du site (jamais dans GitHub, jamais telechargeable) ----------
function gb_data_dir(): string {
  $dehors = dirname(__DIR__) . '/gb_data';
  if ((is_dir($dehors) || @mkdir($dehors, 0750, true)) && is_writable($dehors)) return $dehors;
  $dedans = __DIR__ . '/gb_data';
  if (!is_dir($dedans)) @mkdir($dedans, 0750, true);
  if (!file_exists("$dedans/.htaccess")) @file_put_contents("$dedans/.htaccess", "Require all denied\nDeny from all\n");
  return $dedans;
}
function gb_col(PDO $db, string $t, string $c, string $def): void {
  $cols = array_column($db->query("PRAGMA table_info($t)")->fetchAll(), 'name');
  if (!in_array($c, $cols, true)) $db->exec("ALTER TABLE $t ADD COLUMN $c $def");
}
function gb_db(): PDO {
  static $db = null;
  if ($db) return $db;
  if (!in_array('sqlite', PDO::getAvailableDrivers(), true)) { http_response_code(500); exit('SQLite n\'est pas activé sur cet hébergement.'); }
  $db = new PDO('sqlite:' . gb_data_dir() . '/production.sqlite');
  $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
  $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
  $db->exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  $db->exec("CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT)");
  // formats de cellules et leurs seuils de tri (modifiables dans l'atelier > Catalogue)
  $db->exec("CREATE TABLE IF NOT EXISTS formats (code TEXT PRIMARY KEY, nom TEXT, chimie TEXT,
      ir_max REAL, pct_a REAL, pct_b REAL, ecart_cap REAL, ecart_ir REAL, ordre INTEGER DEFAULT 0)");
  // produits vendus (modifiables dans l'atelier > Catalogue)
  $db->exec("CREATE TABLE IF NOT EXISTS produits (code TEXT PRIMARY KEY, nom TEXT, categorie TEXT, capacite_txt TEXT,
      format TEXT, nb_cellules INTEGER, montage TEXT DEFAULT 'P', garantie_mois INTEGER DEFAULT 12, image TEXT, actif INTEGER DEFAULT 1, ordre INTEGER DEFAULT 0)");
  $db->exec("CREATE TABLE IF NOT EXISTS packs (serie TEXT PRIMARY KEY, modele TEXT NOT NULL, carte TEXT, technicien TEXT, notes TEXT,
      monte_le TEXT, modifie_le TEXT)");
  $db->exec("CREATE TABLE IF NOT EXISTS cellules (id INTEGER PRIMARY KEY AUTOINCREMENT, capacite REAL, resistance REAL, tension REAL,
      lot TEXT, technicien TEXT, teste_le TEXT, pack TEXT REFERENCES packs(serie) ON DELETE SET NULL, position INTEGER)");
  foreach (['format' => "TEXT DEFAULT '18650'", 'marque' => 'TEXT', 'reference' => 'TEXT', 'cap_nominale' => 'REAL',
            'courant_test' => 'REAL', 'appareil' => 'TEXT', 'rebut' => 'INTEGER DEFAULT 0'] as $c => $d) gb_col($db, 'cellules', $c, $d);
  if (!$db->query('SELECT COUNT(*) FROM formats')->fetchColumn()) {
    $f = $db->prepare('INSERT INTO formats VALUES (?,?,?,?,?,?,?,?,?)');
    foreach ([['18650','18650','Li-ion',60,90,80,8,15,1], ['21700','21700','Li-ion',45,90,80,8,12,2],
              ['LFP-32700','LiFePO4 32700','LiFePO4',15,92,85,5,5,3], ['LFP-PRISM','LiFePO4 prismatique','LiFePO4',3,92,85,5,1,4]] as $r) $f->execute($r);
  }
  if (!$db->query('SELECT COUNT(*) FROM produits')->fetchColumn()) {
    $p = $db->prepare('INSERT INTO produits(code,nom,categorie,capacite_txt,format,nb_cellules,montage,garantie_mois,image,ordre) VALUES (?,?,?,?,?,?,?,?,?,?)');
    foreach ([['10K','GreenBridge 10 000','Powerbank','10 000 mAh','18650',3,'P',12,'',1],
              ['12K','GreenBridge 12 000','Powerbank','12 000 mAh','18650',4,'P',12,'',2],
              ['20K','GreenBridge 20 000','Powerbank','20 000 mAh','18650',6,'P',12,'',3]] as $r) $p->execute($r);
  }
  return $db;
}

// photos des produits envoyees depuis l'atelier : gb_data/photos/CODE.jpg|png|webp
function gb_photo(string $code): ?string {
  if (!preg_match('/^[A-Z0-9]{2,6}$/', $code)) return null;
  foreach (['jpg', 'png', 'webp'] as $e) { $f = gb_data_dir() . "/photos/$code.$e"; if (is_file($f)) return $f; }
  return null;
}
function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function nf($v, int $d = 0): string { return $v === null || $v === '' ? '—' : number_format((float)$v, $d, ',', ' '); }
function gb_mois_txt(int $a, int $m): string { return GB_MOIS[$m - 1] . ' ' . $a; }
function gb_produits(bool $tous = false): array { static $c = null; if ($c === null) { $c = []; foreach (gb_db()->query('SELECT * FROM produits ORDER BY ordre, code') as $r) $c[$r['code']] = $r; } return $c; }
function gb_formats(): array { static $c = null; if ($c === null) { $c = []; foreach (gb_db()->query('SELECT * FROM formats ORDER BY ordre, code') as $r) $c[$r['code']] = $r; } return $c; }

// Numero de serie : CODE-AAMM-NNN (ex. 10K-2612-001, GW-2701-014, LFP12-2703-002)
function gb_serie(?string $s): ?array {
  $s = strtoupper(trim((string)$s));
  if (!preg_match('/^([A-Z0-9]{2,6})-(\d{2})(\d{2})-(\d{3,4})$/', $s, $m)) return null;
  $mo = (int)$m[3]; if ($mo < 1 || $mo > 12) return null;
  return ['serie' => $s, 'modele' => $m[1], 'annee' => 2000 + (int)$m[2], 'mois' => $mo];
}

// Tri d'une cellule : A / B / Rebut selon le % de la capacite annoncee et la resistance
function gb_grade(array $c): string {
  if (!empty($c['rebut'])) return 'Rebut';
  $f = gb_formats()[$c['format'] ?? '18650'] ?? null; if (!$f) return '?';
  $pct = ($c['cap_nominale'] ?? 0) > 0 ? $c['capacite'] / $c['cap_nominale'] * 100 : null;
  $ir = (float)$c['resistance'];
  if ($pct === null) return $ir <= $f['ir_max'] ? 'A' : ($ir <= $f['ir_max'] * 1.25 ? 'B' : 'Rebut');
  if ($pct >= $f['pct_a'] && $ir <= $f['ir_max']) return 'A';
  if ($pct >= $f['pct_b'] && $ir <= $f['ir_max'] * 1.25) return 'B';
  return 'Rebut';
}
function gb_pct(array $c): ?float { return ($c['cap_nominale'] ?? 0) > 0 ? $c['capacite'] / $c['cap_nominale'] * 100 : null; }

// ---------- session atelier ----------
function gb_session(): void {
  if (session_status() === PHP_SESSION_ACTIVE) return;
  session_name('gb_atelier');
  session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => !empty($_SERVER['HTTPS']), 'httponly' => true, 'samesite' => 'Lax']);
  session_start();
}
function gb_connecte(): bool { gb_session(); return !empty($_SESSION['ok']) && ($_SESSION['exp'] ?? 0) > time(); }
function gb_jeton(): string { gb_session(); if (empty($_SESSION['jeton'])) $_SESSION['jeton'] = bin2hex(random_bytes(16)); return $_SESSION['jeton']; }
function gb_verif_jeton(): void { if (!hash_equals(gb_jeton(), (string)($_POST['jeton'] ?? ''))) { http_response_code(400); exit('Formulaire expiré : rechargez la page.'); } }
function gb_reglage(string $k): ?string { $q = gb_db()->prepare('SELECT valeur FROM reglages WHERE cle=?'); $q->execute([$k]); $v = $q->fetchColumn(); return $v === false ? null : $v; }
function gb_set_reglage(string $k, string $v): void { gb_db()->prepare('INSERT INTO reglages(cle,valeur) VALUES(?,?) ON CONFLICT(cle) DO UPDATE SET valeur=excluded.valeur')->execute([$k, $v]); }

// ---------- charte : changez ces couleurs pour coller exactement a votre site ----------
function gb_style(): string { return <<<CSS
:root{--vert:#0F3B2A;--vert2:#1A5440;--or:#E2C46A;--or-txt:#7A5F14;--ivoire:#F6F3EA;--energie:#3FE08F;
color-scheme:light dark;--bg:light-dark(var(--ivoire),#0B1A13);--card:light-dark(#fff,#12261C);--ink:light-dark(var(--vert),#EEF1E8);--soft:light-dark(#4F5D56,#B3C1B8);--line:light-dark(#DDD5BF,#28402F);--warn:light-dark(#9A3412,#FDBA74);--ok:light-dark(#1E7A46,#6EE7A0)}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,-apple-system,Segoe UI,sans-serif}
h1,h2,h3{font-family:Archivo,Inter,sans-serif;line-height:1.08;margin:0}a{color:inherit}
header.top{background:var(--vert);color:var(--ivoire)}header.top .w{display:flex;justify-content:space-between;align-items:center;min-height:62px;gap:12px}
.brand{font-family:Archivo,sans-serif;font-weight:800;letter-spacing:.2em;font-size:15px;text-decoration:none}.brand small{display:block;font-size:9px;letter-spacing:.5em;color:var(--or)}
.w{max-width:1000px;margin:auto;padding:0 16px}main .w{display:grid;gap:14px;padding-top:16px;padding-bottom:48px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}.card h2{font-size:21px;margin-bottom:10px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px}.fact{border-top:1px solid var(--line);padding-top:8px}
.fact b{display:block;font-size:20px;font-family:Archivo,sans-serif}.fact span,.muted{color:var(--soft);font-size:14px}
button,.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border-radius:11px;border:0;background:var(--ink);color:var(--bg);font:inherit;font-weight:700;cursor:pointer;text-decoration:none;gap:6px}
.btn.wa{background:#25A35A;color:#fff}button.ghost,.btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
input,select,textarea{font:inherit;font-size:16px;min-height:44px;border-radius:10px;border:1px solid var(--line);padding:6px 10px;background:var(--bg);color:var(--ink);width:100%}
label{font-size:14px;font-weight:600}.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;align-items:end}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:7px 6px;border-bottom:1px solid var(--line);font-size:15px;white-space:nowrap}.scroll{overflow-x:auto}
.ok{color:var(--ok);font-weight:700}.bad{color:var(--warn);font-weight:700}.tabs{display:flex;gap:8px;flex-wrap:wrap}
.gA,.gB,.gR{display:inline-block;min-width:28px;text-align:center;border-radius:7px;font-weight:800;font-size:13px;padding:2px 6px}
.gA{background:#1E7A46;color:#fff}.gB{background:#E2C46A;color:#3A2A00}.gR{background:#9A3412;color:#fff}
ul{padding-left:20px;margin:0;display:grid;gap:5px}:focus-visible{outline:3px solid var(--or);outline-offset:2px}
CSS; }
function gb_haut(string $titre): void {
  header('Content-Type: text/html; charset=utf-8'); header('X-Robots-Tag: noindex, nofollow');
  echo '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">';
  echo '<meta name="robots" content="noindex,nofollow"><title>' . h($titre) . '</title>';
  echo '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800;900&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">';
  echo '<style>' . gb_style() . '</style></head><body><header class="top"><div class="w"><a class="brand" href="/">GREENBRIDGE<small>TECHNOLOGIES</small></a></div></header>';
}
