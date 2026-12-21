// ============================================================================
// Sélecteur du type de service : Tous, Smashé ou Flottant.
// Utilisé en consultation (fiche et rapport cumulé) pour filtrer les services.
// ============================================================================

import { SERVE_TYPES } from '../utils/trajectory.js';
import { Target } from './icons';

/**
 * @param {Object} props
 * @param {'all'|'smashed'|'float'} props.value
 * @param {(id:string)=>void} props.onChange
 */
export default function TrajectoryServeTypeFilter({ value, onChange }) {
  return (
    <label className="tj-zone-filter" title="Filtrer les services selon le type (smashé ou flottant)">
      <Target size={14} />
      <span className="tj-zone-filter-label">Type de service</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">Tous</option>
        {SERVE_TYPES.map((st) => (
          <option key={st.id} value={st.id}>{st.label}</option>
        ))}
      </select>
    </label>
  );
}
