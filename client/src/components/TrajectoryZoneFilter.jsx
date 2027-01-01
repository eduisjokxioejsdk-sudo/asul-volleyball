// ============================================================================
// Sélecteur du poste de départ des attaques : 4, Décalée, Fixe avant,
// Fixe arrière, 2, 6, 1. Sert à trier les flèches d'attaque selon la zone de
// départ, indépendamment du côté d'équipe.
// ============================================================================

import { ATTACK_START_ZONES } from '../utils/trajectory.js';
import { Target } from './icons';

/**
 * @param {Object} props
 * @param {string} props.value 'all' ou l'identifiant d'une des 7 zones de départ
 * @param {(id:string)=>void} props.onChange
 * @param {Record<string, number>|null} [props.counts]
 */
export default function TrajectoryZoneFilter({ value, onChange, counts = null }) {
  return (
    <label className="tj-zone-filter" title="Trier les attaques selon la zone de départ">
      <Target size={14} />
      <span className="tj-zone-filter-label">Poste de départ</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">Tous</option>
        {ATTACK_START_ZONES.map((z) => {
          const n = counts && typeof counts[z.id] === 'number' ? counts[z.id] : null;
          return (
            <option key={z.id} value={z.id}>
              {n && n > 0 ? `${z.label} (${n})` : z.label}
            </option>
          );
        })}
      </select>
    </label>
  );
}
