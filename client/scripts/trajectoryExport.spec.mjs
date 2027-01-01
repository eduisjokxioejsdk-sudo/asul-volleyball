// Vérifie l'export d'une fiche de trajectoire en dossier ZIP autonome :
// données sérialisées (data.js), contenu du ZIP et validité du visualiseur.
// Exécution : node client/scripts/trajectoryExport.spec.mjs
import {
  VIEWER_CSS,
  VIEWER_HTML,
  VIEWER_JS,
  buildTrajectoryData,
  renderDataScript,
  slugify,
  trajectoryZipFiles,
  trajectoryZipName,
} from '../src/utils/trajectoryExport.js';

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) console.log(`  ok   ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label} ${detail}`);
  }
}

console.log('\n== Nom de fichier ==');
check('accents et espaces retirés', slugify('ASUL vs Narbonne') === 'asul-vs-narbonne', slugify('ASUL vs Narbonne'));
check('accents translittérés', slugify('Été 2026') === 'ete-2026', slugify('Été 2026'));
check('nom vide accepté', slugify('') === '');
check('nom absent accepté', slugify(undefined) === '');
check(
  'nom du ZIP',
  trajectoryZipName({ name: 'ASUL vs Narbonne' }) === 'trajectoires-asul-vs-narbonne.zip',
  trajectoryZipName({ name: 'ASUL vs Narbonne' })
);
check('ZIP sans nom', trajectoryZipName({}) === 'trajectoires-match.zip', trajectoryZipName({}));

const match = {
  id: 7,
  name: 'ASUL vs Narbonne',
  team1_name: 'ASUL',
  team2_name: 'Narbonne',
  home_team: {
    id: 1,
    name: 'ASUL',
    players: [
      { number: 4, name: 'Jean Dupont', role: 'outside' },
      { number: 9, name: 'Marc Petit', role: 'setter' },
      { number: 0, name: 'Sans numéro' },
    ],
  },
  away_team: { id: 2, name: 'Narbonne', players: [{ number: 12, name: 'Paul Roux', role: 'middle' }] },
};
const shots = [
  { team_side: 'home', player_number: 4, kind: 'serve', start: { x: 1.2, y: 76.5 }, end: { x: 150, y: 12.4 }, result: 'point' },
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 30, y: 20 }, end: { x: 60, y: 40 }, result: 'feinte_continuite' },
  { team_side: 'away', player_number: 12, kind: 'serve', start: { x: 180, y: 20 }, end: { x: 5, y: 50 }, result: 'out' },
];

console.log('\n== Données du visualiseur ==');
const data = buildTrajectoryData(match, shots);
check('nom du match repris', data.name === 'ASUL vs Narbonne', data.name);
check('équipe 1 nommée', data.home.name === 'ASUL');
check('équipe 2 nommée', data.away.name === 'Narbonne');
check('joueurs sans numéro écartés', data.home.players.length === 2, `${data.home.players.length}`);
check('effectif trié par numéro', data.home.players.map((p) => p.number).join(',') === '4,9', data.home.players.map((p) => p.number).join(','));
check('toutes les flèches exportées', data.shots.length === 3, `${data.shots.length}`);
check('côté et type conservés', data.shots[1].team_side === 'home' && data.shots[1].kind === 'attack');
check('coordonnées conservées', data.shots[0].start.x === 1.2 && data.shots[0].end.y === 12.4);
check('date de génération présente', typeof data.generatedAt === 'string' && data.generatedAt.length >= 10);

console.log('\n== Flèches en colonnes (compatibilité) ==');
const fromColumns = buildTrajectoryData(match, [
  { team_side: 'home', player_number: 4, kind: 'serve', start_x: 10, start_y: 20, end_x: 30, end_y: 40, result: 'faute' },
]);
check('start_x / end_y lus', fromColumns.shots[0].start.x === 10 && fromColumns.shots[0].end.y === 40, JSON.stringify(fromColumns.shots[0]));
check('champs manquants ramenés à zéro', buildTrajectoryData(match, [{}]).shots[0].start.x === 0);

console.log('\n== Fiche à une seule équipe ==');
const solo = buildTrajectoryData({ name: 'Solo', team1_name: 'ASUL' }, []);
check('pas de deuxième équipe', solo.away === null);
check('équipe 1 présente', solo.home.name === 'ASUL');

console.log('\n== Fichier data.js ==');
const script = renderDataScript(data);
check('variable window.TRAJ_DATA', script.startsWith('window.TRAJ_DATA = '), script.slice(0, 30));
check('script terminé par ;', script.trim().endsWith(';'));
const parsed = JSON.parse(script.replace(/^window\.TRAJ_DATA = /, '').replace(/;\s*$/, ''));
check('JSON relu : 3 flèches', parsed.shots.length === 3, `${parsed.shots.length}`);
check('JSON relu : équipe adverse', parsed.away.name === 'Narbonne');
check('aucune balise fermante injectable', renderDataScript(buildTrajectoryData({ name: '</script>' }, [])).indexOf('</script>') === -1);

console.log('\n== Fichiers du ZIP ==');
const files = trajectoryZipFiles(match, shots);
const names = Object.keys(files).sort();
check('5 fichiers', names.length === 5, names.join(','));
check('trajectoires.html présent', names.includes('trajectoires.html'));
check('trajectoires.css présent', names.includes('trajectoires.css'));
check('trajectoires.js présent', names.includes('trajectoires.js'));
check('data.js présent', names.includes('data.js'));
check('lisez-moi présent', names.includes('lisez-moi.txt'));

console.log('\n== Cohérence du visualiseur ==');
check('la page charge data.js', VIEWER_HTML.includes('<script src="data.js"></script>'));
check('la page charge trajectoires.css', VIEWER_HTML.includes('href="trajectoires.css"'));
check('la page charge trajectoires.js', VIEWER_HTML.includes('<script src="trajectoires.js"></script>'));
check('la page contient la fenêtre d’agrandissement', VIEWER_HTML.includes('id="zoom"'));
check('le CSS garde les teintes du terrain', VIEWER_CSS.includes('.tj-court-field') && VIEWER_CSS.includes('.tj-court-free'));
check('le visualiseur lit window.TRAJ_DATA', VIEWER_JS.includes('window.TRAJ_DATA'));
check('le visualiseur reste en lecture seule', !VIEWER_JS.includes('data-pick') && !VIEWER_JS.includes('onComplete'));
let syntaxOk = true;
try {
  // Compilation seule (aucune exécution) : détecte une erreur de syntaxe.
  new Function(VIEWER_JS);
} catch (err) {
  syntaxOk = false;
  console.log(`       ${err.message}`);
}
check('visualiseur JS syntaxiquement valide', syntaxOk);
check(
  'CSS : accolades équilibrées',
  (VIEWER_CSS.match(/{/g) || []).length === (VIEWER_CSS.match(/}/g) || []).length
);

console.log('\n== Lecteur : désignation d’une zone ==');
check('styles de la zone désignée', VIEWER_CSS.includes('.tj-sel-rect') && VIEWER_CSS.includes('.tj-sel-count'));
check('violet « flashy » repris', VIEWER_JS.includes("var SELECT = '#c026ff'"));
check('terrains repérés par une clé', VIEWER_JS.includes('data-court='));
check('flèches repérées par un index', VIEWER_JS.includes('data-shot='));
check('compteur par joueur', VIEWER_JS.includes('data-sel-count='));
check('cadre de sélection présent dans le terrain', VIEWER_JS.includes('class="tj-sel-rect"'));
check(
  'glissement géré au pointeur',
  VIEWER_JS.includes("addEventListener('pointerdown'") &&
    VIEWER_JS.includes("addEventListener('pointermove'") &&
    VIEWER_JS.includes("addEventListener('pointerup'")
);
check(
  'géométrie : segments et arcs',
  VIEWER_JS.includes('function segmentHitsRect') && VIEWER_JS.includes('function shotPoints')
);
check('zone effacée par Échap', VIEWER_JS.includes('clearSelections'));
check('compteur annoncé en toutes lettres', VIEWER_JS.includes('sélectionnée'));

console.log('\n== Lecteur : sélection exécutée (DOM simulé) ==');
// Exécute le lecteur hors ligne dans un DOM minimal : on vérifie que le
// glissement désigne bien les flèches traversées et met à jour le compteur.
function runViewer(data) {
  const rect = { setAttribute() {} };
  const court = {
    attrs: { 'data-court': 'home|serve|4' },
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; },
    setAttribute(name, value) { this.attrs[name] = value; },
    closest() { return this; },
    querySelector(sel) { return sel === '.tj-sel-rect' ? rect : null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 122, height: 224 }; },
  };
  const badge = {
    textContent: '',
    hidden: true,
    removeAttribute() { this.hidden = false; },
    setAttribute() { this.hidden = true; },
  };
  const listeners = {};
  const appListeners = {};
  const app = { innerHTML: '', addEventListener(type, fn) { appListeners[type] = fn; } };
  const zoom = { innerHTML: '', hidden: true, addEventListener() {} };
  const fakeDocument = {
    title: '',
    getElementById: (id) => (id === 'app' ? app : id === 'zoom' ? zoom : null),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    querySelectorAll: (sel) => {
      if (sel.indexOf('data-court=') > -1) return [court];
      if (sel.indexOf('data-sel-count=') > -1) return [badge];
      return [];
    },
  };
  new Function('window', 'document', VIEWER_JS)({ TRAJ_DATA: data }, fakeDocument);
  return { listeners, badge, court, app, appListeners };
}

// Le terrain vertical simulé fait 122 × 224 px pour un viewBox vertical de 122 × 224 unités
// (x ∈ [-11..111], y ∈ [-17..207]) : conversion du point canonique vers l'écran vertical.
function toScreen(point) {
  const vx = point.y;
  const vy = 190 - point.x;
  return { clientX: ((vx + 11) / 122) * 122, clientY: ((vy + 17) / 224) * 224 };
}
function drag(listeners, court, from, to) {
  listeners.pointerdown({ button: 0, target: court, ...toScreen(from), preventDefault() {} });
  listeners.pointermove({ ...toScreen(to) });
  listeners.pointerup({ ...toScreen(to) });
}

let viewerOk = true;
let harness = null;
try {
  harness = runViewer(buildTrajectoryData(match, shots));
} catch (err) {
  viewerOk = false;
  console.log(`       ${err.message}`);
}
check('lecteur exécutable dans un DOM minimal', viewerOk);
if (harness) {
  drag(harness.listeners, harness.court, { x: 70, y: 40 }, { x: 80, y: 50 });
  check('zone traversant la flèche : 1 sélectionnée', harness.badge.textContent === '1 flèche sélectionnée', harness.badge.textContent);
  check('compteur affiché', harness.badge.hidden === false);

  const clic = runViewer(buildTrajectoryData(match, shots));
  drag(clic.listeners, clic.court, { x: 70, y: 40 }, { x: 70, y: 40 });
  check('simple clic : aucune sélection', clic.badge.hidden === true && clic.badge.textContent === '', clic.badge.textContent);

  const ailleurs = runViewer(buildTrajectoryData(match, shots));
  drag(ailleurs.listeners, ailleurs.court, { x: 190, y: 100 }, { x: 200, y: 110 });
  check('zone à l’écart de la flèche : aucune sélection', ailleurs.badge.hidden === true);

  const echap = runViewer(buildTrajectoryData(match, shots));
  drag(echap.listeners, echap.court, { x: 70, y: 40 }, { x: 80, y: 50 });
  echap.listeners.keydown({ key: 'Escape' });
  check('Échap efface la sélection', echap.badge.hidden === true);
}

console.log('\n== Lecteur : bloc-out en 3 points ==');
const boExportData = buildTrajectoryData(match, [
  {
    team_side: 'home',
    player_number: 4,
    kind: 'attack',
    start: { x: 72, y: 20 },
    via: { x: 95, y: 24 },
    end: { x: 112, y: 2 },
    result: '#',
  },
]);
check('export conserve via sur bloc-out (#)', boExportData.shots[0].via?.x === 95 && boExportData.shots[0].via?.y === 24 && boExportData.shots[0].result === '#');
const boViewer = runViewer(boExportData);
boViewer.appListeners.click({
  target: { closest: (sel) => (sel === '[data-kind]' ? { getAttribute: () => 'attack' } : null) },
});
check('lecteur affiche le tracé vertical en 3 points', boViewer.app.innerHTML.includes('M 20 118 L 24 95 L 2 78'));
check('lecteur propose la bascule Flèches / HeatMap', boViewer.app.innerHTML.includes('data-mode="heatmap"'));
boViewer.appListeners.click({
  target: { closest: (sel) => (sel === '[data-mode]' ? { getAttribute: () => 'heatmap' } : null) },
});
check('lecteur rend le mode HeatMap sans erreur', boViewer.app.innerHTML.includes('HEATMAP') && boViewer.app.innerHTML.includes('feGaussianBlur'));

console.log('\n== Lecteur : service flottant en pointillés & filtre ==');
const serveExportData = buildTrajectoryData(match, [
  { team_side: 'home', player_number: 4, kind: 'serve', start: { x: 2, y: 20 }, end: { x: 150, y: 40 }, result: 'point', serve_type: 'smashed' },
  { team_side: 'home', player_number: 4, kind: 'serve', start: { x: 2, y: 30 }, end: { x: 140, y: 50 }, result: 'continuite', serve_type: 'float' },
]);
check('export conserve serve_type float', serveExportData.shots[1].serve_type === 'float');
const serveViewer = runViewer(serveExportData);
check('lecteur affiche le sélecteur de type de service', serveViewer.app.innerHTML.includes('data-serve-type='));
check('service flottant tracé en pointillés', serveViewer.app.innerHTML.includes('stroke-dasharray="3.2 2.4"'));
serveViewer.appListeners.change({
  target: { value: 'smashed', closest: (sel) => (sel === '[data-serve-type]' ? { value: 'smashed' } : null) },
});
check('filtre Smashé masque le flottant en pointillés', !serveViewer.app.innerHTML.includes('stroke-dasharray="3.2 2.4"') && serveViewer.app.innerHTML.includes('· 1 flèche'));

console.log('\n== Lecteur : feintes en arc de cercle & filtre type d’attaque ==');
const feintExportData = buildTrajectoryData(match, [
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 75, y: 20 }, end: { x: 135, y: 25 }, result: '#', attack_type: 'normal' },
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 75, y: 20 }, end: { x: 120, y: 35 }, result: '+', attack_type: 'feinte' },
]);
check('export conserve attack_type feinte et la notation +', feintExportData.shots[1].attack_type === 'feinte' && feintExportData.shots[1].result === '+');
const feintViewer = runViewer(feintExportData);
feintViewer.appListeners.click({
  target: { closest: (sel) => (sel === '[data-kind]' ? { getAttribute: () => 'attack' } : null) },
});
check('lecteur affiche le sélecteur de type d’attaque', feintViewer.app.innerHTML.includes('data-attack-type='));
check('feinte tracée en arc de cercle (commande Q) avec mention Feinte', feintViewer.app.innerHTML.includes(' Q ') && feintViewer.app.innerHTML.includes('(Feinte)'));
feintViewer.appListeners.change({
  target: { value: 'feinte', closest: (sel) => (sel === '[data-attack-type]' ? { value: 'feinte' } : null) },
});
check('filtre Feinte isole la feinte en arc', feintViewer.app.innerHTML.includes('· 1 flèche') && feintViewer.app.innerHTML.includes(' Q '));
feintViewer.appListeners.change({
  target: { value: 'normal', closest: (sel) => (sel === '[data-attack-type]' ? { value: 'normal' } : null) },
});
check('filtre Frappée masque la feinte en arc', feintViewer.app.innerHTML.includes('· 1 flèche') && !feintViewer.app.innerHTML.includes(' Q '));

console.log('\n== Lecteur : tri par poste de départ ==');
check('sélecteur de poste dans le lecteur', VIEWER_JS.includes('data-zone='));
check('7 postes proposés', VIEWER_JS.includes('4 — avant gauche') && VIEWER_JS.includes('Décalée') && VIEWER_JS.includes('Fixe avant') && VIEWER_JS.includes('Fixe arrière') && VIEWER_JS.includes('6 — arrière centre') && VIEWER_JS.includes('1 — arrière droit'));
check('calcul du poste de départ', VIEWER_JS.includes('function attackZone'));
check(
  'tri limité aux attaques',
  VIEWER_JS.includes('function filterByZone') && VIEWER_JS.includes("s.kind !== 'attack'")
);
check('styles du sélecteur de poste', VIEWER_CSS.includes('.tj-zone-filter'));

// Deux attaques parties de la zone 4 et une de la zone 6 (arrière centre), pour le même joueur.
const zoneList = [
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 85, y: 14 }, end: { x: 140, y: 40 }, result: 'point' },
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 85, y: 14 }, end: { x: 140, y: 50 }, result: 'point' },
  { team_side: 'home', player_number: 4, kind: 'attack', start: { x: 57, y: 50 }, end: { x: 130, y: 40 }, result: 'continuite' },
];
let zoneHarness = null;
try {
  zoneHarness = runViewer(buildTrajectoryData(match, zoneList));
  // Onglet Attaque : le tri par poste n'y est proposé qu'à l'attaque.
  zoneHarness.appListeners.click({
    target: { closest: (sel) => (sel === '[data-kind]' ? { getAttribute: () => 'attack' } : null) },
  });
} catch (err) {
  console.log(`       ${err.message}`);
}
check('lecteur exécutable avec le tri par poste', !!zoneHarness);
if (zoneHarness) {
  check('onglet Attaque : le sélecteur apparaît', zoneHarness.app.innerHTML.includes('data-zone='));
  check('sans tri : les 3 attaques', zoneHarness.app.innerHTML.includes('· 3 flèches'));
  const chooseZone = (value) =>
    zoneHarness.appListeners.change({
      target: { value, closest: (sel) => (sel === '[data-zone]' ? { value } : null) },
    });
  chooseZone('4');
  check('poste 4 : 2 attaques', zoneHarness.app.innerHTML.includes('· 2 flèches'));
  chooseZone('6');
  check('zone 6 : 1 attaque', zoneHarness.app.innerHTML.includes('· 1 flèche'));
  chooseZone('all');
  check('retour à « Tous » : 3 attaques', zoneHarness.app.innerHTML.includes('· 3 flèches'));
}

console.log(failures === 0 ? '\nTOUT EST OK\n' : `\n${failures} ÉCHEC(S)\n`);
process.exit(failures === 0 ? 0 : 1);

