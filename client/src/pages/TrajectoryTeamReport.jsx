// ============================================================================
// Rapport global des trajectoires d'une équipe (lecture seule).
//   • réunit TOUS les matchs où l'équipe a été marquée (équipe 1 ou équipe 2) ;
//   • un onglet « Tout » rassemble les services et les attaques de chaque joueur ;
//   • 2 modes de consultation : Flèches ou HeatMap ;
//   • filtrage rapide par notations DataVolley (#, +, !, 0, -, /, =).
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PancakeLogo from '../components/PancakeLogo';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import TrajectoryCourt from '../components/TrajectoryCourt';
import TrajectoryFilter from '../components/TrajectoryFilter';
import TrajectoryZoneFilter from '../components/TrajectoryZoneFilter';
import TrajectoryServeTypeFilter from '../components/TrajectoryServeTypeFilter';
import TrajectoryAttackTypeFilter from '../components/TrajectoryAttackTypeFilter';
import { teamsAPI, trajectoryAPI } from '../services/api';
import {
  ATTACK_START_ZONES,
  DISPLAY_MODES,
  TRAJECTORY_KINDS,
  countByAttackZone,
  countByResult,
  filterShots,
  filterShotsByAttackType,
  filterShotsByServeType,
  filterShotsByZone,
  formatEffPct,
  resultsForKind,
  rosterOf,
  shotFromRow,
  shotsOfKind,
  shotsOfMatches,
  teamReport,
} from '../utils/trajectory';
import { downloadTrajectoryZip } from '../utils/trajectoryExport';
import { ChartColumn, Check, Eye, FileDown, Flame, House, Plane, Route, Users } from '../components/icons';

/** Onglets du rapport : « Tout » réunit services et attaques. */
const KIND_TABS = [{ id: 'all', label: 'Tout' }, ...TRAJECTORY_KINDS];

const kindLabelOf = (id) => KIND_TABS.find((k) => k.id === id)?.label || id;

export default function TrajectoryTeamReport() {
  const { teamId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [kind, setKind] = useState('all');
  const [displayMode, setDisplayMode] = useState('arrows'); // 'arrows' | 'heatmap'
  const [hidden, setHidden] = useState([]);
  const [zone, setZone] = useState('all');
  const [serveType, setServeType] = useState('all');
  const [attackType, setAttackType] = useState('all');
  const [excludedMatchIds, setExcludedMatchIds] = useState([]);
  const [flash, setFlash] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [gridDensity, setGridDensity] = useState('standard');
  const [onlyActivePlayers, setOnlyActivePlayers] = useState(false);

  const flashTimer = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await trajectoryAPI.getTeamReport(teamId);
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(err.response?.data?.error || 'Rapport introuvable.');
    } finally {
      setLoading(false);
    }
  }, [teamId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setExcludedMatchIds([]); }, [teamId]);
  useEffect(() => { setHidden([]); }, [kind]);

  useEffect(() => {
    teamsAPI.getAll()
      .then((res) => setTeams(res.data.teams || []))
      .catch(() => {});
  }, []);

  const notify = useCallback((ok, text) => {
    setFlash({ ok, text });
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 2500);
  }, []);

  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current); }, []);

  // --- Données dérivées -----------------------------------------------------
  const team = data?.team || null;
  const teamName = team?.name || `Équipe ${teamId}`;
  const roster = useMemo(() => rosterOf(team), [team]);

  const matches = useMemo(() => data?.matches || [], [data]);
  const excludedSet = useMemo(() => new Set(excludedMatchIds.map(Number)), [excludedMatchIds]);
  const includedMatches = useMemo(
    () => matches.filter((m) => !excludedSet.has(Number(m.id))),
    [matches, excludedSet]
  );
  const includedMatchIds = useMemo(
    () => includedMatches.map((m) => m.id),
    [includedMatches]
  );
  const allShots = useMemo(
    () => shotsOfMatches(data?.shots, includedMatchIds).map(shotFromRow),
    [data, includedMatchIds]
  );
  const allIncluded = includedMatches.length === matches.length;
  const kindShots = useMemo(() => shotsOfKind(allShots, kind), [allShots, kind]);
  const attackZoneCounts = useMemo(
    () => countByAttackZone(filterShotsByAttackType(kindShots, attackType)),
    [kindShots, attackType]
  );
  const zoneShots = useMemo(
    () =>
      filterShotsByAttackType(
        filterShotsByServeType(
          filterShotsByZone(kindShots, zone === 'all' ? [] : [zone]),
          serveType
        ),
        attackType
      ),
    [kindShots, zone, serveType, attackType]
  );
  const shownShots = useMemo(() => filterShots(zoneShots, hidden), [zoneShots, hidden]);
  const totalByNotation = useMemo(() => countByResult(zoneShots), [zoneShots]);
  const filterResults = useMemo(() => resultsForKind(kind), [kind]);
  const summary = useMemo(() => teamReport(zoneShots, roster), [zoneShots, roster]);
  const kindLabel = kindLabelOf(kind);

  const allNotationIds = useMemo(() => filterResults.map((r) => r.id), [filterResults]);
  const activeHidden = useMemo(
    () => hidden.filter((hid) => allNotationIds.includes(hid)),
    [hidden, allNotationIds]
  );
  const isAllNotations = activeHidden.length === 0;

  const handleNotationPillClick = useCallback(
    (rid) => {
      if (isAllNotations) {
        setHidden(allNotationIds.filter((x) => x !== rid));
        return;
      }
      if (activeHidden.includes(rid)) {
        setHidden(activeHidden.filter((x) => x !== rid));
      } else {
        const next = [...activeHidden, rid];
        setHidden(next.length >= allNotationIds.length ? [] : next);
      }
    },
    [isAllNotations, allNotationIds, activeHidden]
  );

  const toggleResult = (resultId) =>
    setHidden((prev) => (prev.includes(resultId) ? prev.filter((x) => x !== resultId) : [...prev, resultId]));

  const toggleMatch = (matchId) =>
    setExcludedMatchIds((prev) =>
      prev.includes(matchId) ? prev.filter((id) => id !== matchId) : [...prev, matchId]
    );

  const selectAllMatches = () => setExcludedMatchIds([]);
  const selectNoMatches = () => setExcludedMatchIds(matches.map((m) => m.id));

  const exportZip = useCallback(async () => {
    if (!team || exporting || includedMatches.length === 0) return;
    setExporting(true);
    try {
      const suffix = allIncluded
        ? 'toutes les fiches'
        : `${includedMatches.length} / ${matches.length} matchs`;
      await downloadTrajectoryZip(
        {
          name: `Rapport cumulé — ${teamName} (${suffix})`,
          home_team: team,
          away_team: null,
          team1_name: teamName,
        },
        allShots
      );
      notify(true, 'Dossier ZIP téléchargé.');
    } catch {
      notify(false, 'Échec de l’export.');
    } finally {
      setExporting(false);
    }
  }, [team, teamName, allShots, exporting, notify, includedMatches.length, matches.length, allIncluded]);

  if (loading) {
    return (
      <div className="video-dashboard tj-page">
        <div className="app-loading">
          <div className="spinner"></div>
          <p className="loading-text">Chargement du rapport…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="video-dashboard tj-page">
        <div className="vd-workspace">
          <nav className="video-tabs dv-nav">
            <motion.button className="back-btn" onClick={() => navigate('/dashboard')} whileHover={{ x: -2 }} whileTap={{ scale: 0.98 }}>←</motion.button>
            <div className="dv-title"><strong>Rapport global</strong></div>
          </nav>
          <div className="vd-main">
            <div className="dv-panel">
              <p className="tj-error">{error || 'Rapport introuvable.'}</p>
              <button className="btn btn-secondary" onClick={() => navigate('/dashboard')}>Retour à l’accueil</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="video-dashboard tj-page">
      <div className="vd-workspace">
        <nav className="video-tabs dv-nav">
          <motion.button className="back-btn" onClick={() => navigate('/trajectories')} whileHover={{ x: -2 }} whileTap={{ scale: 0.98 }} title="Retour aux fiches de trajectoires">←</motion.button>
          <div className="dv-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <PancakeLogo size={18} />
            <strong>Rapport cumulé — {teamName}</strong>
            <span className={`live-status ${includedMatches.length > 0 ? 'active' : ''}`}>
              {allIncluded
                ? 'Toutes les fiches'
                : `${includedMatches.length} / ${matches.length} fiches`}
            </span>
            <span className="dv-teams">
              <Route size={12} /> {includedMatches.length} / {matches.length} match{matches.length > 1 ? 's' : ''}
            </span>
          </div>
          <select
            className="tj-report-select"
            value={teamId}
            onChange={(event) => navigate(`/trajectories/team/${event.target.value}`)}
            title="Changer d’équipe"
          >
            {teams.length === 0 && <option value={teamId}>{teamName}</option>}
            {teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <button
            className="btn btn-secondary btn-sm"
            onClick={exportZip}
            disabled={exporting || includedMatches.length === 0}
            title="Télécharger un dossier ZIP du rapport cumulé (matchs sélectionnés uniquement, lecture seule)"
          >
            <FileDown size={14} /> {exporting ? 'Export…' : 'Télécharger'}
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => navigate('/teams')}
            title="Modifier les équipes et leurs joueurs"
          >
            <Users size={14} /> Équipes
          </button>
        </nav>

        <div className="vd-main">
          <motion.div className="dv-panel tj-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <div className={`tj-toolbar tj-kind-${kind}`}>
              <div className="dv-stat-tabs">
                {KIND_TABS.map((k) => (
                  <button
                    key={k.id}
                    className={`video-tab ${kind === k.id ? 'active' : ''}`}
                    onClick={() => setKind(k.id)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              <div className="dv-stat-tabs tj-view-modes" role="group" aria-label="Mode d'affichage">
                {DISPLAY_MODES.map((m) => {
                  const ModeIcon = m.id === 'heatmap' ? Flame : Route;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`video-tab ${displayMode === m.id ? 'active' : ''}`}
                      onClick={() => setDisplayMode(m.id)}
                    >
                      <ModeIcon size={13} /> {m.label}
                    </button>
                  );
                })}
              </div>

              <span className="tj-toolbar-team">
                {teamName} · {includedMatches.length} / {matches.length} match{matches.length > 1 ? 's' : ''} inclus · {allShots.length} flèche{allShots.length > 1 ? 's' : ''}
              </span>
              <div className="tj-toolbar-spacer" />
              {kind !== 'attack' && <TrajectoryServeTypeFilter value={serveType} onChange={setServeType} />}
              {kind !== 'serve' && (
                <>
                  <TrajectoryAttackTypeFilter value={attackType} onChange={setAttackType} />
                  <TrajectoryZoneFilter value={zone} onChange={setZone} counts={attackZoneCounts} />
                </>
              )}
              <TrajectoryFilter
                results={filterResults}
                hidden={hidden}
                onToggle={toggleResult}
                onSetAll={setHidden}
              />
              <div className="tj-density-switch" role="group" aria-label="Taille des terrains">
                {[
                  { id: 'compact', label: 'S', title: 'Grille compacte' },
                  { id: 'standard', label: 'M', title: 'Grille équilibrée' },
                  { id: 'large', label: 'L', title: 'Grands terrains' },
                ].map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`tj-density-btn ${gridDensity === d.id ? 'active' : ''}`}
                    onClick={() => setGridDensity(d.id)}
                    title={d.title}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              {shownShots.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${onlyActivePlayers ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setOnlyActivePlayers((v) => !v)}
                  title="Afficher uniquement les joueurs avec flèches"
                >
                  Actifs
                </button>
              )}
            </div>

            {flash && <div className={`live-msg ${flash.ok ? 'ok' : 'err'}`}>{flash.text}</div>}

            <p className="dv-hint">
              Rapport cumulé : toutes les fiches cochées de <strong>{teamName}</strong> sont réunies. Basculez entre
              <strong> Flèches</strong> et <strong>HeatMap</strong> et cliquez sur les notations DataVolley pour filtrer
              l’affichage joueur par joueur.
            </p>

            {data.matches.length === 0 ? (
              <div className="tj-empty">
                <p>Aucun match de trajectoire pour <strong>{teamName}</strong>.</p>
                <p className="dv-hint">
                  Créez une fiche avec cette équipe (équipe 1 ou équipe 2) : ses flèches apparaîtront ici, réunies.
                </p>
                <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>
                  <Route size={14} /> Aller aux fiches de trajectoire
                </button>
              </div>
            ) : (
              <>
                <div className="tj-report-matches">
                  <span className="tj-report-bar-label"><ChartColumn size={14} /> Matchs inclus :</span>
                  <div className="tj-report-match-tools">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={selectAllMatches}
                      disabled={allIncluded}
                      title="Réunir toutes les fiches de l’équipe"
                    >
                      Tous
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={selectNoMatches}
                      disabled={includedMatches.length === 0}
                      title="Retirer tous les matchs du rapport"
                    >
                      Aucun
                    </button>
                  </div>
                  {matches.map((m) => {
                    const included = !excludedSet.has(Number(m.id));
                    return (
                      <span
                        key={m.id}
                        className={`tj-report-match ${included ? 'included' : 'excluded'}`}
                      >
                        <button
                          type="button"
                          className="tj-report-match-toggle"
                          onClick={() => toggleMatch(m.id)}
                          aria-pressed={included}
                          title={
                            included
                              ? `Retirer « ${m.name} » du rapport cumulé`
                              : `Inclure « ${m.name} » dans le rapport cumulé`
                          }
                        >
                          <Check size={12} style={{ opacity: included ? 1 : 0.22 }} />
                          {m.team_side === 'home' ? <House size={12} /> : <Plane size={12} />}
                          {m.name}
                          <span className={`live-status ${included ? 'active' : ''}`}>{m.shot_count || 0}</span>
                        </button>
                        <button
                          type="button"
                          className="tj-report-match-open"
                          onClick={() => navigate(`/trajectories/${m.id}/consult`)}
                          title={`Ouvrir la fiche « ${m.name} » en consultation`}
                          aria-label={`Ouvrir la fiche ${m.name}`}
                        >
                          <Eye size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>

                {includedMatches.length === 0 ? (
                  <div className="tj-empty">
                    <p>
                      Aucun match sélectionné : cochez au moins un match ci-dessus pour afficher le rapport cumulé de
                      <strong> {teamName}</strong>.
                    </p>
                    <button className="btn btn-primary" onClick={selectAllMatches}>
                      <Check size={14} /> Tout sélectionner
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="tj-recap">
                      <span className="tj-recap-label">
                        {kindLabel} — {teamName} · {shownShots.length} / {zoneShots.length} {displayMode === 'heatmap' ? 'impact' : 'flèche'}{shownShots.length > 1 ? 's' : ''}
                      </span>

                      <button
                        type="button"
                        className={`tj-notation-pill ${isAllNotations ? 'active' : ''}`}
                        onClick={() => setHidden([])}
                      >
                        Toutes ({zoneShots.length})
                      </button>

                      {filterResults.map((r) => {
                        const count = totalByNotation[r.id] || 0;
                        const active = !activeHidden.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            className={`tj-notation-pill ${active ? 'active' : 'muted'}`}
                            style={
                              active
                                ? { borderColor: r.color, color: r.color, background: 'rgba(255, 255, 255, 0.06)' }
                                : undefined
                            }
                            onClick={() => handleNotationPillClick(r.id)}
                            title={r.label}
                          >
                            <span className="tj-filter-dot" style={{ background: r.color }} />
                            <strong className="pk-mono">{r.short}</strong>
                            <span>{count}</span>
                          </button>
                        );
                      })}

                      {displayMode === 'heatmap' && (
                        <span className="tj-heatmap-scale">
                          <span>Faible</span>
                          <span className="tj-heatmap-gradient" />
                          <span>Fort</span>
                        </span>
                      )}

                      {shownShots.length === 0 && (
                        <span className="dv-hint">
                          {kindShots.length === 0
                            ? 'Aucune flèche marquée pour l’instant.'
                            : 'Aucune flèche ne correspond aux notations sélectionnées.'}
                        </span>
                      )}
                    </div>

                    <div className="report-wrap">
                      <table className="report report-compact tj-report-table">
                        <caption
                          style={{
                            captionSide: 'top',
                            textAlign: 'left',
                            padding: '0 0 8px',
                            fontSize: 12,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Tableau — {kindLabel}
                          {kind !== 'serve' && zone !== 'all'
                            ? ` · départ ${ATTACK_START_ZONES.find((z) => z.id === zone)?.label || zone}`
                            : ''}
                          {' · '}
                          {zoneShots.length} flèche{zoneShots.length > 1 ? 's' : ''} prise{zoneShots.length > 1 ? 's' : ''} en compte
                        </caption>
                        <thead>
                          <tr className="group-row">
                            <th className="name">Joueur</th>
                            {(kind === 'all' || kind === 'serve') && <th>Services</th>}
                            {(kind === 'all' || kind === 'attack') && <th>Attaque</th>}
                            <th>Total</th>
                            {filterResults.map((r) => (
                              <th key={r.id} style={{ color: r.color }}>{r.short}</th>
                            ))}
                            <th>Réussite (#)</th>
                            <th
                              title={
                                kind === 'serve'
                                  ? 'Efficacité service : ((# + +) − =) / Total'
                                  : kind === 'attack'
                                    ? 'Efficacité attaque : (# − =) / Total'
                                    : 'Efficacité nette (Service : (# + + − =) · Attaque : (# − =)) / Total'
                              }
                            >
                              Efficacité
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.players.map((p) => (
                            <tr key={p.player_number}>
                              <td className="name">{p.player_number} · {p.name || `N°${p.player_number}`}</td>
                              {(kind === 'all' || kind === 'serve') && <td>{p.serveTotal}</td>}
                              {(kind === 'all' || kind === 'attack') && <td>{p.attackTotal}</td>}
                              <td><strong>{p.total}</strong></td>
                              {filterResults.map((r) => (
                                <td key={r.id}>{p.counts[r.id] || ''}</td>
                              ))}
                              <td>{p.total ? `${Math.round(p.successRate * 100)} %` : '—'}</td>
                              <td><strong>{p.total ? formatEffPct(p.efficiency) : '—'}</strong></td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="team-row">
                            <td className="name">Total équipe</td>
                            {(kind === 'all' || kind === 'serve') && <td>{summary.serveTotal}</td>}
                            {(kind === 'all' || kind === 'attack') && <td>{summary.attackTotal}</td>}
                            <td><strong>{summary.total}</strong></td>
                            {filterResults.map((r) => (
                              <td key={r.id}>{summary.counts[r.id] || ''}</td>
                            ))}
                            <td>{summary.total ? `${Math.round(summary.successRate * 100)} %` : '—'}</td>
                            <td><strong>{summary.total ? formatEffPct(summary.efficiency) : '—'}</strong></td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {summary.players.length === 0 ? (
                      <div className="tj-empty">
                        <p>Aucun joueur dans l’effectif de <strong>{teamName}</strong>.</p>
                        <button className="btn btn-secondary" onClick={() => navigate('/teams')}>
                          <Users size={14} /> Ouvrir les équipes
                        </button>
                      </div>
                    ) : (
                      <div className={`tj-grid tj-density-${gridDensity}`}>
                        {summary.players
                          .filter((p) => !onlyActivePlayers || shownShots.some((s) => Number(s.player_number) === p.player_number))
                          .map((p) => (
                          <TrajectoryCourt
                            key={`${kind}-${p.player_number}`}
                            player={{ number: p.player_number, name: p.name, role: p.role }}
                            kind={kind}
                            displayMode={displayMode}
                            teams={{ left: teamName, right: 'Adversaire' }}
                            shots={shownShots.filter((s) => Number(s.player_number) === p.player_number)}
                            readOnly
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
