// ============================================================================
// Consultation d'une fiche de trajectoire (lecture seule) — mode d'ouverture
// par défaut d'une fiche.
//   • un onglet par équipe (un seul si une seule équipe a été choisie) ;
//   • Services / Attaque, comme au marquage ;
//   • 2 modes de visualisation : Flèches ou HeatMap ;
//   • consultation et filtrage rapide par notations DataVolley (#, +, !, 0, -, /, =) ;
//   • en mode Flèches : sélection au glissement (violet), regroupement, vidéos.
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PancakeLogo from '../components/PancakeLogo';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import TrajectoryCourt from '../components/TrajectoryCourt';
import TrajectoryFilter from '../components/TrajectoryFilter';
import TrajectoryZoneFilter from '../components/TrajectoryZoneFilter';
import TrajectoryServeTypeFilter from '../components/TrajectoryServeTypeFilter';
import TrajectoryAttackTypeFilter from '../components/TrajectoryAttackTypeFilter';
import ShortcutSettings from '../components/ShortcutSettings';
import SmartVideoPlayer from '../components/SmartVideoPlayer';
import useKindShortcut from '../hooks/useKindShortcut';
import { trajectoryAPI } from '../services/api';
import {
  DISPLAY_MODES,
  TRAJECTORY_KINDS,
  attackTypeLabel,
  countByAttackZone,
  countByResult,
  filterShots,
  filterShotsByAttackType,
  filterShotsByServeType,
  filterShotsByZone,
  isFeintShot,
  normalizeResultForKind,
  regroupShotsToStart,
  removeSelectedShots,
  resultColor,
  resultLabel,
  resultsForKind,
  rosterOf,
  serveTypeLabel,
  shotFromRow,
  shotToRow,
  updateSelectedShotsAttackType,
  updateSelectedShotsServeType,
} from '../utils/trajectory';
import { formatKeyLabel } from '../utils/shortcuts';
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flame,
  House,
  Keyboard,
  Pencil,
  Plane,
  Play,
  RotateCcw,
  Route,
  Save,
  Users,
  X,
} from '../components/icons';

const TEAM_TABS = [
  { side: 'home', label: 'Équipe 1', icon: House },
  { side: 'away', label: 'Équipe 2', icon: Plane },
];

/** Libellé d'un type de frappe : « Services » / « Attaque ». */
const kindLabelOf = (k) => TRAJECTORY_KINDS.find((x) => x.id === k)?.label || k;

export default function TrajectoryView({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [match, setMatch] = useState(null);
  const [shots, setShots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [side, setSide] = useState('home');
  const [kind, setKind] = useState('serve');
  const [displayMode, setDisplayMode] = useState('arrows'); // 'arrows' | 'heatmap'
  const [hidden, setHidden] = useState([]); // notations masquées par le filtre
  const [zone, setZone] = useState('all'); // poste de départ des attaques affichées
  const [serveType, setServeType] = useState('all'); // type de service affiché ('all', 'smashed', 'float')
  const [attackType, setAttackType] = useState('all'); // type d'attaque affiché ('all', 'normal', 'feinte')
  const [flash, setFlash] = useState(null);
  const [saving, setSaving] = useState(false);
  const [hasSavedEdit, setHasSavedEdit] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [videoClipModal, setVideoClipModal] = useState(null);
  const clipPlayerRef = useRef(null);
  const [blink, setBlink] = useState(true);
  const [gridDensity, setGridDensity] = useState('standard'); // 'compact' | 'standard' | 'large'
  const [flipped, setFlipped] = useState(false); // rotation 180° des terrains au changement de côté
  const [onlyActivePlayers, setOnlyActivePlayers] = useState(false);

  const loadedRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimer = useRef(null);
  const flashTimer = useRef(null);
  const blinkTimer = useRef(null);

  useEffect(() => {
    loadedRef.current = false;
    dirtyRef.current = false;
    setHasSavedEdit(false);
  }, [id]);

  // Réinitialise le filtre de notations au changement Services ↔ Attaque
  useEffect(() => {
    setHidden([]);
  }, [kind]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await trajectoryAPI.getOne(id);
      setMatch(res.data.match);
      setShots(
        (res.data.shots || [])
          .map(shotFromRow)
          .map((shot) => ({ ...shot, result: normalizeResultForKind(shot.result, shot.kind) }))
      );
      setError(null);
    } catch (err) {
      setError(err.response?.data?.error || 'Fiche de trajectoire introuvable.');
    } finally {
      setLoading(false);
      loadedRef.current = true;
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const notify = useCallback((ok, text) => {
    setFlash({ ok, text });
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 2500);
  }, []);

  // Sauvegarde automatique lorsqu'un regroupement ou une suppression est effectué.
  useEffect(() => {
    if (!loadedRef.current || !dirtyRef.current) return undefined;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(async () => {
      try {
        await trajectoryAPI.saveShots(id, shots.map(shotToRow));
        dirtyRef.current = false;
        setSaving(false);
        setHasSavedEdit(true);
      } catch (err) {
        setSaving(false);
        notify(false, err.response?.data?.error || 'Échec de l’enregistrement.');
      }
    }, 500);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [shots, id, notify]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    if (blinkTimer.current) clearTimeout(blinkTimer.current);
  }, []);

  useEffect(() => {
    blinkTimer.current = setTimeout(() => setBlink(false), 5000);
    return () => { if (blinkTimer.current) clearTimeout(blinkTimer.current); };
  }, []);

  const toggleKind = useCallback(() => {
    setKind((prev) => {
      const next = prev === 'serve' ? 'attack' : 'serve';
      notify(true, `Onglet ${kindLabelOf(next)}.`);
      return next;
    });
  }, [notify]);

  const { shortcuts, setShortcuts } = useKindShortcut({
    onToggle: toggleKind,
    blocked: showShortcuts,
  });

  const toggleResult = (resultId) => {
    setHidden((prev) => (prev.includes(resultId) ? prev.filter((x) => x !== resultId) : [...prev, resultId]));
  };

  // --- Données dérivées -----------------------------------------------------
  const homeTeam = match?.home_team || null;
  const awayTeam = match?.away_team || null;
  const hasAway = !!(awayTeam || match?.away_team_id);
  const teamOf = (s) => (s === 'home' ? homeTeam : awayTeam);
  const teamNameOf = (s) =>
    teamOf(s)?.name ||
    (s === 'home' ? match?.team1_name : match?.team2_name) ||
    (s === 'home' ? 'Équipe 1' : 'Équipe 2');
  const currentName = teamNameOf(side);
  const opponentName = hasAway ? teamNameOf(side === 'home' ? 'away' : 'home') : '';
  const roster = useMemo(() => rosterOf(teamOf(side)), [homeTeam, awayTeam, side]);
  const sideShots = useMemo(
    () => shots.filter((s) => s.team_side === side && s.kind === kind),
    [shots, side, kind]
  );
  const attackZoneCounts = useMemo(
    () => countByAttackZone(filterShotsByAttackType(sideShots, attackType)),
    [sideShots, attackType]
  );
  const zoneShots = useMemo(
    () =>
      filterShotsByAttackType(
        filterShotsByServeType(
          filterShotsByZone(sideShots, zone === 'all' ? [] : [zone]),
          serveType
        ),
        attackType
      ),
    [sideShots, zone, serveType, attackType]
  );
  const shownShots = useMemo(() => filterShots(zoneShots, hidden), [zoneShots, hidden]);
  const visibleRoster = useMemo(() => {
    if (!onlyActivePlayers) return roster;
    const withShots = new Set(shownShots.map((s) => Number(s.player_number)));
    return roster.filter((p) => withShots.has(Number(p.number)));
  }, [roster, shownShots, onlyActivePlayers]);
  const totalByNotation = useMemo(() => countByResult(zoneShots), [zoneShots]);
  const filterResults = useMemo(() => resultsForKind(kind), [kind]);
  const kindLabel = kindLabelOf(kind);

  const allNotationIds = useMemo(() => filterResults.map((r) => r.id), [filterResults]);
  const activeHidden = useMemo(
    () => hidden.filter((hid) => allNotationIds.includes(hid)),
    [hidden, allNotationIds]
  );
  const isAllNotations = activeHidden.length === 0;

  // Clic rapide sur une pastille de notation DataVolley :
  //   • si « Toutes » est actif → isole cette notation en un clic ;
  //   • sinon → active/désactive cette notation (et revient à « Toutes » si vide).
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

  const handleRegroup = useCallback(
    (player, targetShots, newStart) => {
      if (!targetShots?.length || !newStart) return;
      dirtyRef.current = true;
      setShots((prev) => regroupShotsToStart(prev, targetShots, newStart));
      const n = targetShots.length;
      notify(
        true,
        `${n} flèche${n > 1 ? 's' : ''} regroupée${n > 1 ? 's' : ''} sur un même départ — n°${player.number} (${kindLabel}).`
      );
    },
    [kindLabel, notify]
  );

  const handleDeleteSelected = useCallback(
    (player, targetShots) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => removeSelectedShots(prev, targetShots));
      const n = targetShots.length;
      notify(
        true,
        `${n} flèche${n > 1 ? 's' : ''} supprimée${n > 1 ? 's' : ''} — n°${player.number} (${kindLabel}).`
      );
    },
    [kindLabel, notify]
  );

  const handleChangeServeType = useCallback(
    (player, targetShots, nextServeType) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => updateSelectedShotsServeType(prev, targetShots, nextServeType));
      const n = targetShots.length;
      notify(
        true,
        `${n} service${n > 1 ? 's' : ''} passé${n > 1 ? 's' : ''} en ${serveTypeLabel(nextServeType).toLowerCase()} — n°${player.number}.`
      );
    },
    [notify]
  );

  const handleChangeAttackType = useCallback(
    (player, targetShots, nextAttackType) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => updateSelectedShotsAttackType(prev, targetShots, nextAttackType));
      const n = targetShots.length;
      notify(
        true,
        `${n} attaque${n > 1 ? 's' : ''} passée${n > 1 ? 's' : ''} en ${attackTypeLabel(nextAttackType).toLowerCase()} — n°${player.number}.`
      );
    },
    [notify]
  );

  const handleWatchVideos = useCallback(
    (targetShots, player) => {
      const list = (targetShots || []).filter((s) => s.timecode != null);
      if (!list.length) return;
      setVideoClipModal({ player, shots: list, activeIndex: 0 });
    },
    []
  );

  const activeClipShot = videoClipModal?.shots?.[videoClipModal.activeIndex] || null;
  const seekClipTo = useCallback((tc) => {
    const player = clipPlayerRef.current;
    if (!player || tc == null) return;
    const target = Math.max(0, Number(tc) - 3);
    player.currentTime = target;
    if (typeof player.play === 'function') {
      player.play()?.catch?.(() => {});
    }
  }, []);

  useEffect(() => {
    if (!activeClipShot) return;
    const timer = setTimeout(() => {
      seekClipTo(activeClipShot.timecode);
    }, 150);
    return () => clearTimeout(timer);
  }, [activeClipShot, seekClipTo]);

  // --- Rendu ----------------------------------------------------------------
  if (loading) {
    return (
      <div className="video-dashboard tj-page">
        <div className="app-loading">
          <div className="spinner"></div>
          <p className="loading-text">Chargement de la fiche…</p>
        </div>
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="video-dashboard tj-page">
        <div className="vd-workspace">
          <nav className="video-tabs dv-nav">
            <motion.button className="back-btn" onClick={() => navigate('/dashboard')} whileHover={{ x: -2 }} whileTap={{ scale: 0.98 }}>←</motion.button>
            <div className="dv-title"><strong>Fiche de trajectoire</strong></div>
          </nav>
          <div className="vd-main">
            <div className="dv-panel">
              <p className="tj-error">{error || 'Fiche introuvable.'}</p>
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
            <strong>{match.name}</strong>
            {match.source === 'datavolley' && (
              <span
                className="pk-mono"
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  padding: '2px 7px',
                  background: 'rgba(20, 184, 166, 0.18)',
                  color: '#2dd4bf',
                  border: '1px solid #0d9488',
                }}
              >
                MATCH STATS
              </span>
            )}
            <span className="live-status active">Consultation</span>
            <span className="dv-teams">
              <House size={12} /> {teamNameOf('home')}
              {hasAway && <>&nbsp;·&nbsp; <Plane size={12} /> {teamNameOf('away')}</>}
            </span>
          </div>
          <div className="video-tabs-group">
            {TEAM_TABS.filter((t) => t.side === 'home' || hasAway).map((t) => {
              const TeamIcon = t.icon;
              return (
                <button
                  key={t.side}
                  className={`video-tab ${side === t.side ? 'active' : ''}`}
                  onClick={() => setSide(t.side)}
                  title={teamNameOf(t.side)}
                >
                  <TeamIcon size={13} /> {t.label} · {teamNameOf(t.side)}
                </button>
              );
            })}
          </div>
          <span
            className={`btn btn-primary btn-sm tj-mode-active${blink ? ' tj-mode-blink' : ''}`}
            title="Mode consultation (lecture seule) : c'est le mode d'ouverture par défaut d'une fiche"
          >
            <Eye size={14} /> Consulter
          </span>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => navigate(`/trajectories/${id}`)}
            title="Revenir au marquage pour ajouter des flèches"
          >
            <Pencil size={14} /> Annoter
          </button>
          {(saving || hasSavedEdit) && (
            <div className="dv-save-state">
              {saving ? (<><Save size={12} /> Enregistrement…</>) : (<><Check size={12} /> Enregistré</>)}
            </div>
          )}
        </nav>

        <div className="vd-main">
          <motion.div className="dv-panel tj-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <div className={`tj-toolbar tj-kind-${kind}`}>
              <div className="dv-stat-tabs">
                {TRAJECTORY_KINDS.map((k) => (
                  <button
                    key={k.id}
                    className={`video-tab ${kind === k.id ? 'active' : ''}`}
                    onClick={() => setKind(k.id)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              <span
                className="tj-toolbar-key"
                title="Touche qui bascule Services ↔ Attaque (modifiable via « Raccourcis »)"
              >
                <Keyboard size={12} /> {formatKeyLabel(shortcuts.toggleKind)}
              </span>

              {/* Sélecteur des 2 modes de consultation : Flèches ou HeatMap */}
              <div className="dv-stat-tabs tj-view-modes" role="group" aria-label="Mode d'affichage">
                {DISPLAY_MODES.map((m) => {
                  const ModeIcon = m.id === 'heatmap' ? Flame : Route;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`video-tab ${displayMode === m.id ? 'active' : ''}`}
                      onClick={() => setDisplayMode(m.id)}
                      title={m.id === 'heatmap' ? 'Afficher la carte de chaleur des impacts' : 'Afficher les flèches de trajectoire'}
                    >
                      <ModeIcon size={13} /> {m.label}
                    </button>
                  );
                })}
              </div>

              <span className="tj-toolbar-team">
                {currentName}
                {opponentName ? ` vs ${opponentName}` : ''}
              </span>
              <div className="tj-toolbar-spacer" />
              {kind === 'serve' && <TrajectoryServeTypeFilter value={serveType} onChange={setServeType} />}
              {kind === 'attack' && (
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
                  { id: 'compact', label: 'S', title: 'Grille compacte (6–7 terrains par ligne)' },
                  { id: 'standard', label: 'M', title: 'Grille équilibrée (4–5 terrains par ligne)' },
                  { id: 'large', label: 'L', title: 'Grands terrains confortables (3–4 par ligne)' },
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
              {sideShots.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${onlyActivePlayers ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setOnlyActivePlayers((v) => !v)}
                  title="Masquer les joueurs sans flèche affichée"
                >
                  Actifs ({new Set(shownShots.map((s) => Number(s.player_number))).size}/{roster.length})
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${flipped ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setFlipped((v) => !v)}
                title="Retourner tous les terrains à 180° (changement de côté)"
              >
                <ArrowDownUp size={13} /> Retourner
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setShowShortcuts(true)}
                title="Changer la touche qui bascule Services ↔ Attaque"
              >
                <Keyboard size={14} /> Raccourcis
              </button>
            </div>

            {flash && <div className={`live-msg ${flash.ok ? 'ok' : 'err'}`}>{flash.text}</div>}

            {/* Barre de consultation rapide par notations DataVolley */}
            <div className="tj-recap tj-recap-bar">
              <span className="tj-recap-label">
                {kindLabel} — {currentName} · <strong>{shownShots.length}</strong> / {zoneShots.length} {displayMode === 'heatmap' ? 'impact' : 'flèche'}{shownShots.length > 1 ? 's' : ''}
              </span>

              <span className="tj-orient-pill" title="Orientation verticale : cliquez sur « Retourner » au changement de côté">
                {flipped
                  ? `HAUT ▼ ${currentName} → BAS ${opponentName || 'Adversaire'}`
                  : `BAS ▲ ${currentName} → HAUT ${opponentName || 'Adversaire'}`}
              </span>

              <button
                type="button"
                className={`tj-notation-pill ${isAllNotations ? 'active' : ''}`}
                onClick={() => setHidden([])}
                title="Afficher toutes les notations DataVolley"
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
                    title={`${r.label} — cliquez pour filtrer par cette notation`}
                  >
                    <span className="tj-filter-dot" style={{ background: r.color }} />
                    <strong className="pk-mono">{r.short}</strong>
                    <span>{count}</span>
                  </button>
                );
              })}

              {displayMode === 'heatmap' && (
                <span className="tj-heatmap-scale" title="Échelle de densité thermique des impacts">
                  <span>Faible</span>
                  <span className="tj-heatmap-gradient" />
                  <span>Fort</span>
                </span>
              )}

              {shownShots.length === 0 && (
                <span className="dv-hint">
                  {sideShots.length === 0
                    ? 'Aucune flèche marquée pour l’instant.'
                    : 'Aucune flèche ne correspond aux notations sélectionnées.'}
                </span>
              )}
            </div>

            {roster.length === 0 ? (
              <div className="tj-empty">
                <p>Aucun joueur dans l’effectif de <strong>{currentName}</strong>.</p>
                <p className="dv-hint">
                  Ajoutez les joueurs (n°, nom, rôle) dans l’onglet Équipes : ils apparaîtront ici, un terrain vertical par joueur.
                </p>
                <button className="btn btn-secondary" onClick={() => navigate('/teams')}>
                  <Users size={14} /> Ouvrir les équipes
                </button>
              </div>
            ) : visibleRoster.length === 0 ? (
              <div className="tj-empty">
                <p>Aucun joueur n’a de trajectoire correspondant aux filtres actuels.</p>
                <button className="btn btn-secondary btn-sm" onClick={() => setOnlyActivePlayers(false)}>
                  Afficher tout l’effectif ({roster.length})
                </button>
              </div>
            ) : (
              <div className={`tj-grid tj-density-${gridDensity}`}>
                {visibleRoster.map((player) => (
                  <TrajectoryCourt
                    key={`${side}-${kind}-${player.number}`}
                    player={player}
                    kind={kind}
                    displayMode={displayMode}
                    teams={{ left: currentName, right: opponentName }}
                    shots={shownShots.filter((s) => Number(s.player_number) === player.number)}
                    flipped={flipped}
                    onRegroup={(targetShots, newStart) => handleRegroup(player, targetShots, newStart)}
                    onDeleteShots={(targetShots) => handleDeleteSelected(player, targetShots)}
                    onChangeServeType={(targetShots, nextServeType) =>
                      handleChangeServeType(player, targetShots, nextServeType)
                    }
                    onChangeAttackType={(targetShots, nextAttackType) =>
                      handleChangeAttackType(player, targetShots, nextAttackType)
                    }
                    onWatchVideos={
                      match?.video_id && (match?.video_filename || match?.video_youtube_url)
                        ? handleWatchVideos
                        : undefined
                    }
                    readOnly
                  />
                ))}
              </div>
            )}
          </motion.div>
        </div>
      </div>

      {/* Lecteur vidéo des flèches sélectionnées */}
      <AnimatePresence>
        {videoClipModal && activeClipShot && (
          <motion.div
            className="modal-overlay"
            onClick={() => setVideoClipModal(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="modal"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
              style={{ maxWidth: 940, width: '95vw', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <Play size={16} style={{ color: '#2dd4bf' }} />
                  <h2 style={{ margin: 0, fontSize: 16 }}>
                    Vidéo — N°{videoClipModal.player?.number} {videoClipModal.player?.name || ''}
                  </h2>
                  <span className="pk-mono" style={{ fontSize: 12, color: '#a1a1aa' }}>
                    Séquence {videoClipModal.activeIndex + 1} / {videoClipModal.shots.length}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setVideoClipModal(null)}
                  title="Fermer"
                >
                  <X size={14} /> Fermer
                </button>
              </div>

              <div style={{ background: '#000', borderRadius: 8, overflow: 'hidden', aspectRatio: '16 / 9', width: '100%' }}>
                <SmartVideoPlayer
                  ref={clipPlayerRef}
                  src={match.video_filename ? `/uploads/${match.video_filename}` : undefined}
                  youtubeUrl={match.video_youtube_url || undefined}
                  controls
                  autoPlay
                  onCanPlay={() => seekClipTo(activeClipShot.timecode)}
                  style={{ width: '100%', height: '100%' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={videoClipModal.activeIndex === 0}
                    onClick={() =>
                      setVideoClipModal((prev) => ({ ...prev, activeIndex: Math.max(0, prev.activeIndex - 1) }))
                    }
                  >
                    <ChevronLeft size={14} /> Précédent
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => seekClipTo(activeClipShot.timecode)}
                  >
                    <RotateCcw size={13} /> Rejouer (-3s)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={videoClipModal.activeIndex >= videoClipModal.shots.length - 1}
                    onClick={() =>
                      setVideoClipModal((prev) => ({
                        ...prev,
                        activeIndex: Math.min(prev.shots.length - 1, prev.activeIndex + 1),
                      }))
                    }
                  >
                    Suivant <ChevronRight size={14} />
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className="tj-chip"
                    style={{
                      borderColor: resultColor(activeClipShot.result, activeClipShot.kind),
                      color: resultColor(activeClipShot.result, activeClipShot.kind),
                    }}
                  >
                    {activeClipShot.kind === 'serve' ? 'Service' : isFeintShot(activeClipShot) ? 'Attaque (Feinte)' : 'Attaque'} · {resultLabel(activeClipShot.result, activeClipShot.kind)}
                  </span>
                  {activeClipShot.set_number != null && (
                    <span className="pk-mono" style={{ fontSize: 12, color: '#a1a1aa' }}>
                      Set {activeClipShot.set_number}
                    </span>
                  )}
                  <span className="pk-mono" style={{ fontSize: 12, color: '#2dd4bf' }}>
                    {`${Math.floor((activeClipShot.timecode || 0) / 60)}:${String(Math.floor((activeClipShot.timecode || 0) % 60)).padStart(2, '0')}`}
                  </span>
                </div>
              </div>

              {videoClipModal.shots.length > 1 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 110, overflowY: 'auto', paddingTop: 4 }}>
                  {videoClipModal.shots.map((s, idx) => {
                    const active = idx === videoClipModal.activeIndex;
                    const mm = Math.floor((s.timecode || 0) / 60);
                    const ss = String(Math.floor((s.timecode || 0) % 60)).padStart(2, '0');
                    return (
                      <button
                        key={s.id ?? idx}
                        type="button"
                        onClick={() => setVideoClipModal((prev) => ({ ...prev, activeIndex: idx }))}
                        style={{
                          padding: '4px 10px',
                          fontSize: 11.5,
                          fontWeight: 700,
                          borderRadius: 6,
                          cursor: 'pointer',
                          background: active ? 'rgba(20, 184, 166, 0.22)' : '#141418',
                          border: active ? '1px solid #2dd4bf' : '1px solid #2e2e38',
                          color: active ? '#ccfbf1' : '#d4d4d8',
                        }}
                      >
                        #{idx + 1} · {resultLabel(s.result, s.kind)} · {mm}:{ss}
                      </button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Réglage de la touche qui bascule Services ↔ Attaque */}
      <AnimatePresence>
        {showShortcuts && (
          <motion.div
            className="modal-overlay"
            onClick={() => setShowShortcuts(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="modal tj-shortcuts-modal"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            >
              <h2>Raccourcis — Trajectoires</h2>
              <ShortcutSettings shortcuts={shortcuts} onChange={setShortcuts} page="trajectory" />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn btn-secondary" onClick={() => setShowShortcuts(false)}>Fermer</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
