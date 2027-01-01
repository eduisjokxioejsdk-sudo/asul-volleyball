// ============================================================================
// Sélecteur du type d'attaque : Toutes, Frappée ou Feinte.
// Utilisé en consultation (fiche et rapport cumulé) pour filtrer les attaques.
// ============================================================================

import { ATTACK_TYPES } from '../utils/trajectory.js';
import { Target } from './icons';

/**
 * @param {Object} props
 * @param {'all'|'normal'|'feinte'} props.value
 * @param {(id:string)=>void} props.onChange
 */
export default function TrajectoryAttackTypeFilter({ value, onChange }) {
  return (
    <label className="tj-zone-filter" title="Filtrer les attaques selon le type (frappée ou feinte)">
      <Target size={14} />
      <span className="tj-zone-filter-label">Type d’attaque</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">Toutes</option>
        {ATTACK_TYPES.map((at) => (
          <option key={at.id} value={at.id}>{at.label}</option>
        ))}
      </select>
    </label>
  );
}
