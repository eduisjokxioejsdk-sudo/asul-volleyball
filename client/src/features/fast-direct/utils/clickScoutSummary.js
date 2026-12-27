// Résumé ultra-rapide des 3 compteurs latéraux du cockpit Click & Scout (par set).

import { teamSummary } from './liveModel.js';

function fmtPct(val) {
  if (val == null || Number.isNaN(Number(val))) return '—';
  const r = Math.round(Number(val));
  return `${r}%`;
}

export function buildTeamStatsQuickSummary(statsState, setNum = 'all') {
  const home = teamSummary(statsState?.players || [], statsState, 'home', setNum);
  const away = teamSummary(statsState?.opp || [], statsState, 'away', setNum);

  return {
    home: {
      attackEff: home.attack.total ? fmtPct(home.attack.efficiency) : '—',
      recPos: home.reception.total ? fmtPct(home.reception.positivePct) : '—',
      faults: home.faults || 0,
    },
    away: {
      attackEff: away.attack.total ? fmtPct(away.attack.efficiency) : '—',
      recPos: away.reception.total ? fmtPct(away.reception.positivePct) : '—',
      faults: away.faults || 0,
    },
  };
}
