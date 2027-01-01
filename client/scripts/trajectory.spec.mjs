// Vérifie le moteur des fiches de trajectoire DataVolley : notations, couleurs,
// feintes en arc de cercle, détection hors limites / filet (=), zone de bloc et
// rebond en 3 points (OUT -> # vert, terrain adverse -> # / + / 0 / /, camp -> + / 0 / /),
// filtres et HeatMap.
// Exécution : node client/scripts/trajectory.spec.mjs
import {
  ARC_BULGE,
  ATTACK_RESULT_IDS,
  ATTACK_START_ZONES,
  ATTACK_TYPES,
  BLOCK_REBOUND_OPPONENT_RESULTS,
  BLOCK_REBOUND_RESULTS,
  DISPLAY_MODES,
  POPUP_RESULTS,
  SELECTION_COLOR,
  SERVE_RESULTS,
  SERVE_RESULT_IDS,
  TRAJECTORY_COURT,
  TRAJECTORY_KINDS,
  TRAJECTORY_MARGIN,
  TRAJECTORY_RESULTS,
  TRAJECTORY_VERTICAL_COURT,
  TRAJECTORY_VERTICAL_VIEWBOX,
  TRAJECTORY_VIEWBOX,
  arcPath,
  attackStartZoneAt,
  attackStartZoneRects,
  attackTypeLabel,
  attackZone,
  blockReboundOutcome,
  blockZoneRect,
  computeHeatmap,
  computeZoomViewBox,
  countByAttackZone,
  countByResult,
  emptyCounts,
  filterShots,
  filterShotsByAttackType,
  filterShotsByServeType,
  filterShotsByZone,
  fromVerticalView,
  isFeintShot,
  isPointInBlockZone,
  isPointInNet,
  isPointInNetCordZone,
  isResultForKind,
  landingOutcome,
  landingResult,
  netCordReboundOutcome,
  normalizeAttackType,
  normalizeRect,
  normalizeResultForKind,
  panViewBox,
  popupResultsFor,
  rectToVerticalView,
  regroupShotsToStart,
  removeSelectedShots,
  resultColor,
  resultIsArc,
  resultLabel,
  resultMarkerKey,
  resultsForKind,
  rosterOf,
  selectedShotIndexes,
  shotFromRow,
  shotHitsRect,
  shotPath,
  shotToRow,
  shotsFor,
  shotsReport,
  straightPath,
  svgPointFromEvent,
  toVerticalView,
  updateSelectedShotsAttackType,
  verticalShotPath,
  zoomViewBoxAt,
} from '../src/utils/trajectory.js';
import { insideCourt } from '../src/utils/courtGeometry.js';

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label} ${detail}`);
  }
}

console.log('\n== Catalogue des notations DataVolley ==');
check('7 notations au catalogue global', TRAJECTORY_RESULTS.length === 7, `${TRAJECTORY_RESULTS.length}`);
check(
  'notations Attaque : #, +, 0, /, =',
  ATTACK_RESULT_IDS.join(',') === '#,+,0,/,=',
  ATTACK_RESULT_IDS.join(',')
);
// Vérification exacte du tableau
check(
  'liste exacte des notations Attaque',
  JSON.stringify(ATTACK_RESULT_IDS) === JSON.stringify(['#', '+', '0', '/', '=']),
  JSON.stringify(ATTACK_RESULT_IDS)
);
check(
  'liste exacte des notations Service',
  JSON.stringify(SERVE_RESULT_IDS) === JSON.stringify(['#', '+', '!', '0', '-', '=']),
  JSON.stringify(SERVE_RESULT_IDS)
);
check(
  'popup directe Attaque : #, +, 0, =',
  JSON.stringify(POPUP_RESULTS) === JSON.stringify(['#', '+', '0', '=']),
  JSON.stringify(POPUP_RESULTS)
);
check(
  'popup directe Service : #, +, !, 0, -, =',
  JSON.stringify(SERVE_RESULTS) === JSON.stringify(['#', '+', '!', '0', '-', '=']),
  JSON.stringify(SERVE_RESULTS)
);
check(
  'popup rebond bloc dans le camp attaquant : +, 0, /',
  JSON.stringify(BLOCK_REBOUND_RESULTS) === JSON.stringify(['+', '0', '/']),
  JSON.stringify(BLOCK_REBOUND_RESULTS)
);
check(
  'popup rebond bloc dans le terrain adverse : #, +, 0, /',
  JSON.stringify(BLOCK_REBOUND_OPPONENT_RESULTS) === JSON.stringify(['#', '+', '0', '/']),
  JSON.stringify(BLOCK_REBOUND_OPPONENT_RESULTS)
);
check('popupResultsFor(attack, true, false) -> +, 0, /', popupResultsFor('attack', true, false).join(',') === '+,0,/');
check('popupResultsFor(attack, true, true) -> #, +, 0, /', popupResultsFor('attack', true, true).join(',') === '#,+,0,/');
check('2 types d’attaque : normal (Frappée) et feinte (Feinte)', ATTACK_TYPES.map((t) => t.id).join(',') === 'normal,feinte');
check('2 modes de consultation : Flèches et HeatMap', DISPLAY_MODES.map((m) => m.id).join(',') === 'arrows,heatmap');

console.log('\n== Code couleur DataVolley (Attaque vs Service) ==');
check('Attaque # = vert', resultColor('#', 'attack') === '#34a853');
check('Attaque + = bleu', resultColor('+', 'attack') === '#4285f4');
check('Attaque 0 = orange', resultColor('0', 'attack') === '#ff8f00');
check('Attaque / = rouge (contre gagnant)', resultColor('/', 'attack') === '#ea4335');
check('Attaque = = rouge (faute)', resultColor('=', 'attack') === '#ea4335');

check('Service # = vert', resultColor('#', 'serve') === '#34a853');
check('Service + = bleu', resultColor('+', 'serve') === '#4285f4');
check('Service ! = bleu', resultColor('!', 'serve') === '#4285f4');
check('Service 0 = bleu', resultColor('0', 'serve') === '#4285f4');
check('Service - = bleu', resultColor('-', 'serve') === '#4285f4');
check('Service = = rouge', resultColor('=', 'serve') === '#ea4335');

check('marqueurs SVG distincts pour 0 attaque et 0 service', resultMarkerKey('0', 'attack') !== resultMarkerKey('0', 'serve'));
check('aucun caractère spécial dans les identifiants de marqueur SVG', TRAJECTORY_RESULTS.every((r) => /^[a-z-]+$/.test(resultMarkerKey(r.id, 'attack')) && /^[a-z-]+$/.test(resultMarkerKey(r.id, 'serve'))));

for (const id of ATTACK_RESULT_IDS) {
  check(`libellé défini pour attaque ${id}`, resultLabel(id, 'attack') !== 'Notation inconnue');
}
for (const id of SERVE_RESULT_IDS) {
  check(`libellé défini pour service ${id}`, resultLabel(id, 'serve') !== 'Notation inconnue');
}

console.log('\n== Compatibilité avec les anciennes issues enregistrées ==');
check('point -> #', normalizeResultForKind('point', 'attack') === '#');
check('block_out -> #', normalizeResultForKind('block_out', 'attack') === '#');
check('continuite -> +', normalizeResultForKind('continuite', 'serve') === '+');
check('contree -> / en attaque', normalizeResultForKind('contree', 'attack') === '/');
check('contree -> + au service', normalizeResultForKind('contree', 'serve') === '+');
check('faute -> =', normalizeResultForKind('faute', 'attack') === '=');
check('out -> =', normalizeResultForKind('out', 'serve') === '=');

console.log('\n== Détection dehors, filet et zone de bloc ==');
const startAtk = { x: 75, y: 20 }; // Attaquant à gauche (zone 4)
const startSrv = { x: 2, y: 75 };  // Serveur à gauche

check('sur la ligne de côté : dans le terrain', insideCourt({ x: TRAJECTORY_COURT.x, y: 50 }) === true);
check('juste derrière la ligne de fond : dehors (=)', landingResult({ x: TRAJECTORY_COURT.x - 0.5, y: 50 }) === '=');
check('attaque hors limites : = automatique (out)', landingOutcome(startAtk, { x: 195, y: 30 }, 'attack')?.result === '=' && landingOutcome(startAtk, { x: 195, y: 30 }, 'attack')?.reason === 'out');
check('attaque dans le filet : = automatique (net)', landingOutcome(startAtk, { x: 95, y: 30 }, 'attack')?.result === '=' && landingOutcome(startAtk, { x: 95, y: 30 }, 'attack')?.reason === 'net');
check('service hors limites : = automatique (out)', landingOutcome(startSrv, { x: 192, y: 50 }, 'serve')?.result === '=');
check('service dans le filet : = automatique (net)', landingOutcome(startSrv, { x: 95, y: 50 }, 'serve')?.result === '=' && isPointInNet({ x: 95, y: 50 }, startSrv, 'serve') === true);
check('service trop court (avant le filet) : = automatique', landingOutcome(startSrv, { x: 70, y: 50 }, 'serve')?.result === '=');

const bRect = blockZoneRect('left');
const inBlockPoint = { x: bRect.x + bRect.w / 2, y: 35 };
check('point dans la zone de bloc adverse détecté', isPointInBlockZone(inBlockPoint, startAtk) === true);
check('point dans la zone de balle câblée au service détecté', isPointInNetCordZone(inBlockPoint, startSrv) === true);
check('attaque dans le bloc -> déclenche le tracé du 3e point', landingOutcome(startAtk, inBlockPoint, 'attack')?.type === 'block');
check('service dans la zone derrière le filet (balle câblée) -> déclenche le tracé du 3e point', landingOutcome(startSrv, inBlockPoint, 'serve')?.type === 'net_cord');
check('service franc au-delà de la zone du filet -> popup service directe', landingOutcome(startSrv, { x: 145, y: 40 }, 'serve')?.type === 'popup');
check('attaque franche dans le terrain adverse -> popup attaque', landingOutcome(startAtk, { x: 145, y: 40 }, 'attack')?.type === 'popup');

// Attaque depuis la droite vers la gauche (symétrie)
const startRight = { x: 115, y: 70 };
const bRectRight = blockZoneRect('right');
check('attaque depuis la droite : zone de bloc à gauche du filet', bRectRight.x + bRectRight.w < TRAJECTORY_COURT.netX);
check('attaque depuis la droite dans le bloc -> 3e point', landingOutcome(startRight, { x: bRectRight.x + 3, y: 50 }, 'attack')?.type === 'block');
check('attaque depuis la droite dans le filet -> = automatique', landingOutcome(startRight, { x: 95, y: 50 }, 'attack')?.result === '=');

console.log('\n== Rebond en 3e point après touche au bloc ==');
const rebOutLeft = blockReboundOutcome({ x: 70, y: -2 }, startAtk);
const rebOutRight = blockReboundOutcome({ x: 192, y: 30 }, startAtk);
const rebInAttackerSide = blockReboundOutcome({ x: 78, y: 35 }, startAtk);
const rebInOpponentSide = blockReboundOutcome({ x: 130, y: 45 }, startAtk);
const rebRightInOwnSide = blockReboundOutcome({ x: 130, y: 45 }, startRight);
const rebRightInOppSide = blockReboundOutcome({ x: 70, y: 45 }, startRight);
check('3e point OUT (côté attaquant) -> # automatique (flèche verte)', rebOutLeft.type === 'auto' && rebOutLeft.result === '#');
check('3e point OUT (côté défense) -> # automatique (flèche verte)', rebOutRight.type === 'auto' && rebOutRight.result === '#');
check('3e point dans le terrain (camp attaquant) -> choix +, 0 ou /', rebInAttackerSide.type === 'popup' && rebInAttackerSide.inOpponentCourt === false && rebInAttackerSide.choices.join(',') === '+,0,/');
check('3e point dans le terrain (camp adverse) -> choix #, +, 0 ou /', rebInOpponentSide.type === 'popup' && rebInOpponentSide.inOpponentCourt === true && rebInOpponentSide.choices.join(',') === '#,+,0,/');
check('attaque depuis la droite : rebond dans son camp -> +, 0 ou /', rebRightInOwnSide.type === 'popup' && rebRightInOwnSide.inOpponentCourt === false && rebRightInOwnSide.choices.join(',') === '+,0,/');
check('attaque depuis la droite : rebond dans le camp adverse -> #, +, 0 ou /', rebRightInOppSide.type === 'popup' && rebRightInOppSide.inOpponentCourt === true && rebRightInOppSide.choices.join(',') === '#,+,0,/');

console.log('\n== Balle câblée au service (3e point après touche du filet) ==');
const cordInOpp = netCordReboundOutcome({ x: 135, y: 45 }, startSrv);
const cordOut = netCordReboundOutcome({ x: 195, y: 45 }, startSrv);
const cordOwnSide = netCordReboundOutcome({ x: 85, y: 45 }, startSrv);
check('3e point balle câblée dans le camp adverse -> popup notations service (#, +, !, 0, -, =)', cordInOpp.type === 'popup' && cordInOpp.choices.join(',') === '#,+,!,0,-,=');
check('3e point balle câblée OUT -> = automatique (faute)', cordOut.type === 'auto' && cordOut.result === '=');
check('3e point balle câblée retombée de son propre côté -> = automatique (non passée)', cordOwnSide.type === 'auto' && cordOwnSide.result === '=');

console.log('\n== Tracés, sélection, regroupement et suppression ==');
const from = { x: 95, y: 80 };
const to = { x: 140, y: 30 };
const line = straightPath(from, to);
check('trait droit : commande L', line.d.includes('L') && !line.d.includes('Q'), line.d);
const boPath = shotPath({ x: 72, y: 20 }, { x: 112, y: 2 }, '#', { x: 99, y: 24 });
check('tracé 3 points au bloc (M ... L ... L ...)', boPath.d === 'M 72 20 L 99 24 L 112 2', boPath.d);

console.log('\n== Feintes en arc de cercle (notées comme les attaques) ==');
check('resultIsArc avec attackType=feinte', resultIsArc('#', 'feinte') === true && resultIsArc('+', 'feinte') === true && resultIsArc('0', 'feinte') === true && resultIsArc('=', 'feinte') === true);
check('resultIsArc sans feinte reste faux', resultIsArc('#', 'normal') === false && resultIsArc('+', 'normal') === false);
check('normalizeAttackType et attackTypeLabel', normalizeAttackType('feinte') === 'feinte' && normalizeAttackType('normal') === 'normal' && attackTypeLabel('feinte') === 'Feinte' && attackTypeLabel('normal') === 'Frappée');
check('compatibilité héritée feinte_point / feinte_continuite', normalizeAttackType(null, 'feinte_point') === 'feinte' && normalizeAttackType(null, 'feinte_continuite') === 'feinte');
const feintArc = shotPath(from, to, '#', null, true);
const normalLine = shotPath(from, to, '#', null, false);
check('feinte # tracée en arc de cercle (Q) et non en ligne droite', feintArc.arc === true && feintArc.d.includes('Q') && !normalLine.arc && normalLine.d.includes('L'));
check('feinte + garde la couleur bleue et le tracé en arc', resultColor('+', 'attack') === '#4285f4' && shotPath(from, to, '+', null, true).arc === true);
check('feinte 0 garde la couleur orange et le tracé en arc', resultColor('0', 'attack') === '#ff8f00' && shotPath(from, to, '0', null, true).arc === true);
check('feinte = garde la couleur rouge et le tracé en arc', resultColor('=', 'attack') === '#ea4335' && shotPath(from, to, '=', null, true).arc === true);
const vFeint = verticalShotPath({ x: 80, y: 20 }, { x: 120, y: 20 }, '#', null, false, true);
const cFeint = arcPath({ x: 80, y: 20 }, { x: 120, y: 20 });
const expectedVCtrl = toVerticalView(cFeint.control, false);
check('verticalShotPath projette le point de contrôle canonique de l’arc', vFeint.arc === true && vFeint.d.includes('Q') && vFeint.control.x === expectedVCtrl.x && vFeint.control.y === expectedVCtrl.y, JSON.stringify(vFeint));
check('ARC_BULGE conservé à 32', ARC_BULGE === 32);

// Sélection par zone sur l'arc d'une feinte (et non sur la corde droite)
const feintShotObj = { kind: 'attack', attack_type: 'feinte', result: '#', start: { x: 80, y: 20 }, end: { x: 120, y: 20 } };
const normalShotObj = { kind: 'attack', attack_type: 'normal', result: '#', start: { x: 80, y: 20 }, end: { x: 120, y: 20 } };
const apex = {
  x: (feintShotObj.start.x + 2 * cFeint.control.x + feintShotObj.end.x) / 4,
  y: (feintShotObj.start.y + 2 * cFeint.control.y + feintShotObj.end.y) / 4,
};
const apexBox = { x: apex.x - 2, y: apex.y - 2, w: 4, h: 4 };
check('shotHitsRect détecte la feinte au sommet de son arc', shotHitsRect(feintShotObj, apexBox) === true);
check('shotHitsRect ne détecte pas l’attaque droite au sommet de l’arc', shotHitsRect(normalShotObj, apexBox) === false);
check('isFeintShot distingue feinte et attaque normale', isFeintShot(feintShotObj) === true && isFeintShot(normalShotObj) === false && isFeintShot({ kind: 'serve', attack_type: 'feinte', result: '#' }) === false);

// Filtre et mise à jour en masse du type d'attaque
const mixedAttacks = [
  { id: 10, kind: 'attack', attack_type: 'normal', result: '#', start: { x: 75, y: 20 }, end: { x: 140, y: 25 } },
  { id: 11, kind: 'attack', attack_type: 'feinte', result: '+', start: { x: 75, y: 20 }, end: { x: 115, y: 30 } },
  { id: 12, kind: 'attack', attack_type: 'normal', via: { x: 99, y: 22 }, result: '#', start: { x: 75, y: 20 }, end: { x: 130, y: 40 } },
];
check('filterShotsByAttackType feinte isole les feintes', filterShotsByAttackType(mixedAttacks, 'feinte').length === 1 && filterShotsByAttackType(mixedAttacks, 'feinte')[0].id === 11);
check('filterShotsByAttackType normal isole les frappées', filterShotsByAttackType(mixedAttacks, 'normal').length === 2);
const toggledToFeint = updateSelectedShotsAttackType(mixedAttacks, [mixedAttacks[0], mixedAttacks[2]], 'feinte');
check('updateSelectedShotsAttackType passe une attaque directe en feinte sans toucher au rebond bloc (via)', toggledToFeint[0].attack_type === 'feinte' && toggledToFeint[2].attack_type === 'normal');

// Persistance round-trip shotToRow / shotFromRow pour feinte + legacy
const feintRow = shotToRow({
  team_side: 'home',
  player_number: 4,
  kind: 'attack',
  start: { x: 75, y: 20 },
  end: { x: 118, y: 35 },
  result: '0',
  attack_type: 'feinte',
});
check('shotToRow conserve result=0 et attack_type=feinte', feintRow.result === '0' && feintRow.attack_type === 'feinte');
const feintRestored = shotFromRow({
  id: 21,
  team_side: 'home',
  player_number: 4,
  kind: 'attack',
  start_x: 75,
  start_y: 20,
  end_x: 118,
  end_y: 35,
  result: '0',
  attack_type: 'feinte',
});
check('shotFromRow restaure result=0 et attack_type=feinte', feintRestored.result === '0' && feintRestored.attack_type === 'feinte');
const legacyFeintRestored = shotFromRow({
  id: 22,
  team_side: 'home',
  player_number: 4,
  kind: 'attack',
  start_x: 75,
  start_y: 20,
  end_x: 118,
  end_y: 35,
  result: 'feinte_point',
});
check('shotFromRow migre legacy feinte_point vers result=# + attack_type=feinte', legacyFeintRestored.result === '#' && legacyFeintRestored.attack_type === 'feinte');

const fakeEl = {
  getBoundingClientRect: () => ({
    left: 0,
    top: 0,
    width: TRAJECTORY_VIEWBOX.w * 2,
    height: TRAJECTORY_VIEWBOX.h * 2,
  }),
};
const centre = svgPointFromEvent(fakeEl, { clientX: TRAJECTORY_VIEWBOX.w, clientY: TRAJECTORY_VIEWBOX.h });
check('clic au centre de l’écran = centre du filet', centre.x === 95 && centre.y === 50);
check('marge autour du terrain conservée', TRAJECTORY_MARGIN === 22);

console.log('\n== Orientation verticale du terrain (9 m × 18 m, bas → haut) ==');
check('largeur verticale = 9 m (90 u) < hauteur verticale = 18 m (180 u)', TRAJECTORY_VERTICAL_COURT.w === 90 && TRAJECTORY_VERTICAL_COURT.h === 180);
check('filet horizontal au centre (netY = 95)', TRAJECTORY_VERTICAL_COURT.netY === 95);
const vHomeP1 = toVerticalView({ x: 20, y: 80 }); // Arrière-droit équipe suivie
const vHomeP4 = toVerticalView({ x: 80, y: 20 }); // Avant-gauche équipe suivie
const vFoeBack = toVerticalView({ x: 170, y: 50 }); // Fond adverse
check('équipe suivie placée en BAS (vy > filet), P1 à droite et P4 à gauche sous le filet', vHomeP1.y > 95 && vHomeP1.x === 80 && vHomeP4.y > 95 && vHomeP4.y < vHomeP1.y && vHomeP4.x === 20);
check('camp adverse placé en HAUT (vy < filet)', vFoeBack.y < 95);
const roundTripPt = fromVerticalView(vHomeP4);
check('aller-retour toVerticalView ↔ fromVerticalView exact', roundTripPt.x === 80 && roundTripPt.y === 20);
const vBlock = rectToVerticalView(blockZoneRect('left'));
check('zone de bloc projetée horizontalement juste au-dessus du filet', vBlock.w === 90 && vBlock.y + vBlock.h < 95);
const fakeVertEl = {
  getBoundingClientRect: () => ({
    left: 0,
    top: 0,
    width: TRAJECTORY_VERTICAL_VIEWBOX.w * 2,
    height: TRAJECTORY_VERTICAL_VIEWBOX.h * 2,
  }),
};
const vCentre = svgPointFromEvent(fakeVertEl, { clientX: TRAJECTORY_VERTICAL_VIEWBOX.w, clientY: TRAJECTORY_VERTICAL_VIEWBOX.h }, 'vertical');
check('clic au centre du terrain vertical = centre du filet (95 ; 50)', vCentre.x === 95 && vCentre.y === 50);

console.log('\n== Zoom et déplacement (plein écran) ==');
const z1 = computeZoomViewBox(1);
check('zoom 1x = viewBox complet', z1.w === TRAJECTORY_VERTICAL_VIEWBOX.w && z1.h === TRAJECTORY_VERTICAL_VIEWBOX.h);
const z2 = computeZoomViewBox(2);
check('zoom 2x divise largeur et hauteur par 2', Math.abs(z2.w - TRAJECTORY_VERTICAL_VIEWBOX.w / 2) < 0.2 && Math.abs(z2.h - TRAJECTORY_VERTICAL_VIEWBOX.h / 2) < 0.2);
const anchor = { x: 20, y: 115 };
const zAt = zoomViewBoxAt(TRAJECTORY_VERTICAL_VIEWBOX, 2, anchor);
const rxBefore = (anchor.x - TRAJECTORY_VERTICAL_VIEWBOX.x) / TRAJECTORY_VERTICAL_VIEWBOX.w;
const ryBefore = (anchor.y - TRAJECTORY_VERTICAL_VIEWBOX.y) / TRAJECTORY_VERTICAL_VIEWBOX.h;
const rxAfter = (anchor.x - zAt.x) / zAt.w;
const ryAfter = (anchor.y - zAt.y) / zAt.h;
check('zoomViewBoxAt conserve le point sous le curseur', Math.abs(rxBefore - rxAfter) < 0.01 && Math.abs(ryBefore - ryAfter) < 0.01);
const panned = panViewBox(z2, 999, 999);
check('panViewBox reste borné dans le viewBox complet', panned.x + panned.w <= TRAJECTORY_VERTICAL_VIEWBOX.x + TRAJECTORY_VERTICAL_VIEWBOX.w + 0.1 && panned.y + panned.h <= TRAJECTORY_VERTICAL_VIEWBOX.y + TRAJECTORY_VERTICAL_VIEWBOX.h + 0.1);
const zoomedClick = svgPointFromEvent(
  fakeVertEl,
  { clientX: TRAJECTORY_VERTICAL_VIEWBOX.w, clientY: TRAJECTORY_VERTICAL_VIEWBOX.h },
  'vertical',
  false,
  z2
);
check('clic au centre d’un terrain zoomé 2x centré = toujours centre du filet (95 ; 50)', zoomedClick.x === 95 && zoomedClick.y === 50);

console.log('\n== 7 zones transparentes de départ d’attaque & aimantation ==');
const startZones = attackStartZoneRects('left');
check('7 zones de départ exactes (4, Décalée, Fixe avant, Fixe arrière, 2, 6, 1)', ATTACK_START_ZONES.map((z) => z.id).join(',') === '4,decalee,fixe_avant,fixe_arriere,2,6,1' && startZones.length === 7);
for (const z of startZones) {
  const hitCenter = attackStartZoneAt({ x: z.rect.x + z.rect.w / 2, y: z.rect.y + z.rect.h / 2 }, 'left');
  const classifiedSnap = attackZone(z.snap);
  check(`zone ${z.id} : hit et snap cohérents`, hitCenter?.id === z.id && classifiedSnap === z.id, `hit=${hitCenter?.id} class=${classifiedSnap}`);
}
check('clic hors des 7 zones (zone 5 arrière gauche) -> null (placement libre)', attackStartZoneAt({ x: 45, y: 15 }, 'left') === null);
const awayManualShots = [
  { team_side: 'away', kind: 'attack', start: startZones.find((z) => z.id === '4').snap, end: { x: 150, y: 20 }, result: '#' },
  { team_side: 'away', kind: 'attack', start: startZones.find((z) => z.id === 'fixe_avant').snap, end: { x: 150, y: 50 }, result: '+' },
  { team_side: 'away', kind: 'attack', start: startZones.find((z) => z.id === '6').snap, end: { x: 150, y: 50 }, result: '0' },
  { team_side: 'away', kind: 'attack', start: { x: 105, y: 86 }, end: { x: 40, y: 20 }, result: '#' }, // DataVolley away zone 4 (moitié droite)
];
check('tri par poste fonctionne aussi pour équipe 2 (saisie manuelle + DataVolley)', filterShotsByZone(awayManualShots, ['4']).length === 2);
check('tri Fixe avant isole la fixe avant', filterShotsByZone(awayManualShots, ['fixe_avant']).length === 1);
check('tri 6 isole la pipe arrière centre', filterShotsByZone(awayManualShots, ['6']).length === 1);
const zCounts = countByAttackZone(awayManualShots);
check('countByAttackZone compte exactement chaque zone', zCounts['4'] === 2 && zCounts.fixe_avant === 1 && zCounts['6'] === 1 && zCounts['1'] === 0);

const zone = normalizeRect({ x: 40, y: 30 }, { x: 10, y: 60 });
const flecheDroite = { start: { x: 0, y: 40 }, end: { x: 100, y: 40 }, result: '#' };
check('violet « flashy » de la sélection', SELECTION_COLOR === '#c026ff');
check('flèche qui traverse la zone : désignée', shotHitsRect(flecheDroite, zone) === true);
check('index des flèches désignées', selectedShotIndexes([flecheDroite], zone).join(',') === '0');

const s1 = { id: 1, team_side: 'home', player_number: 4, kind: 'attack', start: { x: 70, y: 18 }, end: { x: 140, y: 20 }, result: '#' };
const s2 = { id: 2, team_side: 'home', player_number: 4, kind: 'attack', start: { x: 76, y: 24 }, via: { x: 99, y: 25 }, end: { x: 80, y: 45 }, result: '/' };
const regrouped = regroupShotsToStart([s1, s2], [s1], { x: 74.36, y: 21.04 });
check('regroupement met à jour le départ', regrouped[0].start.x === 74.4 && regrouped[0].result === '#');
check('suppression retire la cible', removeSelectedShots([s1, s2], [s1]).length === 1);

console.log('\n== Filtres par notations DataVolley & HeatMap ==');
const liste = [
  { team_side: 'home', kind: 'attack', player_number: 4, result: '#', start: { x: 75, y: 20 }, end: { x: 150, y: 25 } },
  { team_side: 'home', kind: 'attack', player_number: 4, result: '+', start: { x: 75, y: 20 }, end: { x: 152, y: 26 } },
  { team_side: 'home', kind: 'attack', player_number: 4, result: '0', start: { x: 75, y: 20 }, end: { x: 140, y: 70 } },
  { team_side: 'home', kind: 'attack', player_number: 4, result: '/', start: { x: 75, y: 20 }, via: { x: 99, y: 22 }, end: { x: 82, y: 30 } },
  { team_side: 'home', kind: 'attack', player_number: 4, result: '=', start: { x: 75, y: 20 }, end: { x: 195, y: 25 } },
];
check('sans filtre : 5 flèches', filterShots(liste, []).length === 5);
check('isoler # : 1 flèche', filterShots(liste, ['+', '0', '/', '=']).length === 1 && filterShots(liste, ['+', '0', '/', '='])[0].result === '#');
check('masquer = et / : 3 flèches', filterShots(liste, ['=', '/']).map((s) => s.result).join(',') === '#,+,0');
check('notations proposées en attaque', resultsForKind('attack').map((r) => r.id).join(',') === '#,+,0,/,=');
check('notations proposées au service', resultsForKind('serve').map((r) => r.id).join(',') === '#,+,!,0,-,=');
check('/ proposé en attaque uniquement', isResultForKind('/', 'attack') === true && isResultForKind('/', 'serve') === false);
check('! et - proposés au service uniquement', isResultForKind('!', 'serve') === true && isResultForKind('!', 'attack') === false);

const hm = computeHeatmap(liste);
check('HeatMap calcule les impacts totaux', hm.total === 5);
check('HeatMap génère des cellules thermiques', hm.cells.length > 0 && hm.maxDensity > 0);
check('HeatMap compte les balles dehors', hm.zoneCounts.out === 1);
check('HeatMap vide sans flèche', computeHeatmap([]).cells.length === 0 && computeHeatmap([]).total === 0);

console.log('\n== Base ↔ écran, compteurs et types de service ==');
const counts = countByResult(liste);
check('compteurs par notation exacts', counts['#'] === 1 && counts['+'] === 1 && counts['0'] === 1 && counts['/'] === 1 && counts['='] === 1);
check('compteurs à zéro par défaut', Object.values(emptyCounts()).every((v) => v === 0));
const rep = shotsReport(liste);
check('shotsReport : points = #, erreurs = =', rep.points === 1 && rep.continuity === 2 && rep.contree === 1 && rep.errors === 1);

const row = shotToRow({
  team_side: 'home',
  player_number: 7,
  kind: 'serve',
  start: { x: 2, y: 30 },
  end: { x: 140, y: 60 },
  result: '!',
  serve_type: 'float',
});
check('shotToRow conserve ! et float', row.result === '!' && row.serve_type === 'float');
const restored = shotFromRow({
  id: 12,
  team_side: 'home',
  player_number: 7,
  kind: 'serve',
  start_x: 2,
  start_y: 30,
  end_x: 140,
  end_y: 60,
  result: '!',
  serve_type: 'float',
});
check('shotFromRow restaure ! et float', restored.result === '!' && restored.serve_type === 'float');
check('filterShotsByServeType fonctionne', filterShotsByServeType([restored], 'float').length === 1 && filterShotsByServeType([restored], 'smashed').length === 0);
check('shotsFor et rosterOf fonctionnent', shotsFor(liste, 'home', 'attack', 4).length === 5 && rosterOf({ players: [{ number: 4, name: 'A' }] }).length === 1);
check('TRAJECTORY_KINDS conservé', TRAJECTORY_KINDS.map((k) => k.id).join(',') === 'serve,attack');

console.log(failures === 0 ? '\nTOUT EST OK\n' : `\n${failures} ÉCHEC(S)\n`);
process.exit(failures === 0 ? 0 : 1);
