// Vérifie le rapport global des trajectoires DataVolley : flèches réunies
// (services + attaque), agrégation par joueur, totaux et taux de réussite (#).
// Exécution : node client/scripts/trajectoryReport.spec.mjs
import {
  ATTACK_START_ZONES,
  TRAJECTORY_RESULTS,
  attackZone,
  countByResult,
  filterShotsByZone,
  playerReport,
  resultsForKind,
  selectedShots,
  shotsOfKind,
  shotsOfMatches,
  shotsReport,
  sumCounts,
  teamReport,
} from '../src/utils/trajectory.js';

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label} ${detail}`);
  }
}

const shot = (player_number, kind, result) => ({ team_side: 'home', player_number, kind, result });

const shots = [
  shot(4, 'serve', '#'),
  shot(4, 'serve', '='),
  shot(4, 'attack', '#'),
  shot(4, 'attack', '+'),
  shot(4, 'attack', '/'),
  shot(7, 'serve', '!'),
  shot(7, 'attack', '='),
];

console.log('\n== Flèches réunies (onglet « Tout ») ==');
check('« Tout » réunit services et attaques', shotsOfKind(shots, 'all').length === 7);
check('services seuls', shotsOfKind(shots, 'serve').length === 3);
check('attaques seules', shotsOfKind(shots, 'attack').length === 4);
check('liste absente acceptée', shotsOfKind(null, 'all').length === 0);

console.log('\n== Sélection des matchs du rapport cumulé ==');
const matchRows = [
  { id: 1, match_id: 10, kind: 'serve', result: '#' },
  { id: 2, match_id: 11, kind: 'attack', result: '#' },
  { id: 3, match_id: 10, kind: 'attack', result: '=' },
];
check('un seul match sélectionné', shotsOfMatches(matchRows, [10]).length === 2);
check('deux matchs sélectionnés', shotsOfMatches(matchRows, [10, 11]).length === 3);
check('aucun match sélectionné', shotsOfMatches(matchRows, []).length === 0);
check('identifiants en chaîne acceptés', shotsOfMatches(matchRows, ['11']).length === 1);

console.log('\n== Somme des compteurs ==');
check('somme d’un dictionnaire', sumCounts({ a: 2, b: 3 }) === 5);
check('somme d’un dictionnaire vide', sumCounts({}) === 0);

console.log('\n== Rapport d’un joueur ==');
const p4 = playerReport(shots, 4);
check('total services + attaque', p4.total === 5, `${p4.total}`);
check('services', p4.serveTotal === 2);
check('attaques', p4.attackTotal === 3);
check('points (#)', p4.points === 2, `${p4.points}`);
check('continuités (+)', p4.continuity === 1, `${p4.continuity}`);
check('contres gagnants (/)', p4.contree === 1, `${p4.contree}`);
check('fautes directes (=)', p4.errors === 1, `${p4.errors}`);
check('taux de réussite (# / total)', Math.abs(p4.successRate - 2 / 5) < 1e-9);
check('joueur sans flèche', playerReport(shots, 9).total === 0);

console.log('\n== Rapport d’équipe ==');
const roster = [
  { number: 4, name: 'Ada', role: 'outside' },
  { number: 7, name: 'Bea', role: 'middle' },
  { number: 12, name: 'Cleo', role: 'setter' },
];
const report = teamReport(shots, roster);
check('un rapport par joueur de l’effectif', report.players.length === 3);
check('effectif conservé sans flèche', report.players.find((p) => p.player_number === 12)?.total === 0);
check('total d’équipe = somme des flèches', report.total === 7);
check('services d’équipe', report.serveTotal === 3);
check('attaques d’équipe', report.attackTotal === 4);
check('taux de réussite d’équipe', Math.abs(report.successRate - 2 / 7) < 1e-9);

const extra = teamReport([shot(99, 'serve', '#')], roster);
check('numéro hors effectif ajouté à la fin', extra.players.length === 4 && extra.players[3].player_number === 99);

console.log('\n== Notations de l’onglet « Tout » ==');
check('7 notations au catalogue global', TRAJECTORY_RESULTS.length === 7 && resultsForKind('all').length === 7);
check('inclut / (attaque) et ! (service)', resultsForKind('all').some((r) => r.id === '/') && resultsForKind('all').some((r) => r.id === '!'));

console.log('\n== Tri des attaques par poste de départ ==');
check('7 postes proposés', ATTACK_START_ZONES.map((z) => z.id).join(',') === '4,decalee,fixe_avant,fixe_arriere,2,6,1');
check('avant gauche → zone 4', attackZone({ x: 85, y: 14 }) === '4');
check('décalée → decalee', attackZone({ x: 85, y: 32 }) === 'decalee');
check('fixe avant → fixe_avant', attackZone({ x: 85, y: 50 }) === 'fixe_avant');
check('fixe arrière → fixe_arriere', attackZone({ x: 85, y: 68 }) === 'fixe_arriere');
check('avant droit → zone 2', attackZone({ x: 85, y: 86 }) === '2');
check('arrière centre → zone 6', attackZone({ x: 57, y: 50 }) === '6');
check('arrière droit → zone 1', attackZone({ x: 57, y: 80 }) === '1');
check('côté droit (DataVolley away) : avant gauche → zone 4', attackZone({ x: 105, y: 86 }) === '4');

const zoneShots = [
  { kind: 'serve', start: { x: 2, y: 80 } },
  { kind: 'attack', start: { x: 85, y: 14 } },
  { kind: 'attack', start: { x: 85, y: 86 } },
  { kind: 'attack', start: { x: 57, y: 50 } },
];
check('zone 4 : le service reste affiché', filterShotsByZone(zoneShots, ['4']).length === 2);
check('zone 6 : filtre la pipe (service conservé)', filterShotsByZone(zoneShots, ['6']).length === 2);

console.log('\n== Compteurs de la sélection (consultation) ==');
const selectionShots = [
  shot(4, 'attack', '#'),
  shot(4, 'attack', '#'),
  shot(4, 'attack', '='),
];
check('sélection de 2 flèches # : 2 points', countByResult(selectedShots(selectionShots, [0, 1]))['#'] === 2);
check('la faute hors sélection n’est plus comptée', countByResult(selectedShots(selectionShots, [0, 1]))['='] === 0);

console.log('\n== Cohérence du rapport brut ==');
check('total = somme des notations', sumCounts(shotsReport(shots).counts) === shotsReport(shots).total);

console.log(failures === 0 ? '\nTOUT EST OK\n' : `\n${failures} ÉCHEC(S)\n`);
process.exit(failures === 0 ? 0 : 1);
