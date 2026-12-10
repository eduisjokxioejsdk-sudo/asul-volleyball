import { normalizeRow } from './scoutingEngine';

/**
 * Convertit les lignes de la saisie Distribution vers le format « possessions »
 * du rapport vert. Une ligne = une attaque distribuée, comme dans le classeur
 * Excel d'origine.
 */
export function fastDirectRowsToPossessions(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .map((raw, index) => normalizeRow(raw, index))
    .filter((row) => Number(row.rotation) >= 1 && Number(row.rotation) <= 6)
    .map((row, index) => {
      const attackResult =
        row.resAtt === 'Err' ? '=' : String(row.resAtt || '0').trim() || '0';
      return {
        id: `live_${row.uid || row.id || index}`,
        source: 'fast-direct',
        matchId: row.match || 'LIVE',
        matchLabel: row.match || 'MATCH EN DIRECT',
        matchName: row.match || 'MATCH EN DIRECT',
        setNumber: 1,
        rallyIndex: index + 1,
        rotation: Number(row.rotation),
        setterNumber: row.setter || 'NP',
        serviceType: row.service || 'F',
        receptionZone: row.zoneR || '',
        receptionQuality: row.qualiteR || '',
        passZone: row.zoneP || '',
        baseOff: row.baseOff || '0',
        distribCode: row.distribP || '',
        distribBox: row.distribP || '',
        attackResult,
        attackerNumber: Number(row.joueur) || row.joueur || '',
        attackerName: row.joueur ? `#${row.joueur}` : '',
        rawRow: row,
      };
    });
}
