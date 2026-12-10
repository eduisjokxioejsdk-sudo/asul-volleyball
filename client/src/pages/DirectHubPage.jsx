// ============================================================================
// PANCAKE STATS â€” ONGLET DIRECT UNIFIÃ‰
// Une seule entrÃ©e : les sessions Fast Direct et le workspace unique
// Match live / Distribution / Banc / Tableaux / Comparatif.
// ============================================================================

import FastDirectHomePage from './FastDirectHomePage';

export default function DirectHubPage({ user, onLogout }) {
  return <FastDirectHomePage user={user} onLogout={onLogout} />;
}
