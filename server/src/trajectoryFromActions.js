const crypto = require('crypto');

const U = 10;
const M = 9;
const FREE = 5;
const LEFT_X = FREE;
const RIGHT_X = FREE + M * 2 * U;

const ZONE_CELLS = {
  4: [7.5, 1.5],
  3: [7.5, 4.5],
  2: [7.5, 7.5],
  7: [4.5, 1.5],
  8: [4.5, 4.5],
  9: [4.5, 7.5],
  5: [1.5, 1.5],
  6: [1.5, 4.5],
  1: [1.5, 7.5],
};

const SUBZONE_OFFSET = {
  A: [-0.75, 0.75],
  B: [0.75, 0.75],
  C: [0.75, -0.75],
  D: [-0.75, -0.75],
};

function xyFrom(depth, width, side) {
  if (side === 'left') {
    return { x: LEFT_X + depth * U, y: FREE + width * U };
  }
  return { x: RIGHT_X - depth * U, y: FREE + (M - width) * U };
}

function fromDv100Coords(x100, y100) {
  if (x100 == null || y100 == null || !Number.isFinite(Number(x100)) || !Number.isFinite(Number(y100))) {
    return null;
  }
  return {
    x: LEFT_X + (Number(x100) / 100) * (RIGHT_X - LEFT_X),
    y: FREE + (Number(y100) / 100) * (M * U),
  };
}

function zoneCenter(zone, side = 'home') {
  const cell = ZONE_CELLS[String(zone || '')];
  if (!cell) return null;
  return xyFrom(cell[0], cell[1], side === 'away' ? 'right' : 'left');
}

function endPointFromZone(zone, subzone, defendingSide) {
  const cell = ZONE_CELLS[String(zone || '')];
  if (!cell) return null;
  const off = SUBZONE_OFFSET[String(subzone || '').toUpperCase()];
  const depth = cell[0] + (off ? off[0] : 0);
  const width = cell[1] + (off ? off[1] : 0);
  return xyFrom(depth, width, defendingSide === 'away' ? 'right' : 'left');
}

function actionTrajectory(action) {
  if (!action) return null;
  const team = action.team === 'away' ? 'away' : 'home';
  const foe = team === 'away' ? 'home' : 'away';
  const fromXY = fromDv100Coords(action.start_x, action.start_y);
  const toXY = fromDv100Coords(action.end_x, action.end_y);
  const from = fromXY || zoneCenter(action.start_zone || action.attack_zone, team);
  const to = toXY || endPointFromZone(action.end_zone, action.end_subzone, foe);
  if (!from || !to) return null;
  return { from, to };
}

function resultFromAction(action) {
  const ev = String(action?.evaluation || '');
  const isServe = action?.action === 'S';
  if (ev === '#') return '#';
  if (ev === '=') return '=';
  if (ev === '/') return isServe ? '+' : '/';
  if (ev === '+') return '+';
  if (ev === '!') return isServe ? '!' : '0';
  if (ev === '-') return isServe ? '-' : '0';
  if (ev === '0') return '0';
  return isServe ? '+' : '0';
}

function actionsToTrajectoryShots(actions) {
  const shots = [];
  for (const a of actions || []) {
    if (!a || (a.action !== 'S' && a.action !== 'A')) continue;
    const t = actionTrajectory(a);
    const number = Number(a.player_number);
    if (!t || !(number > 0)) continue;
    const kind = a.action === 'S' ? 'serve' : 'attack';
    const result = resultFromAction(a);
    const serveType = kind === 'serve' ? (a.type === 'Q' || a.type === 'H' ? 'smashed' : 'float') : null;
    const attackType = kind === 'attack'
      ? (String(a.type || '').toUpperCase() === 'P' || String(a.kill_type || '').toUpperCase() === 'P' ? 'feinte' : 'normal')
      : null;
    const tc = a.timecode != null && Number.isFinite(Number(a.timecode)) ? Number(a.timecode) : null;
    shots.push({
      team_side: a.team === 'away' ? 'away' : 'home',
      player_number: number,
      kind,
      start: { x: Math.round(t.from.x * 10) / 10, y: Math.round(t.from.y * 10) / 10 },
      end: { x: Math.round(t.to.x * 10) / 10, y: Math.round(t.to.y * 10) / 10 },
      result,
      serve_type: serveType,
      attack_type: attackType,
      set_number: a.set_number != null ? Number(a.set_number) || null : null,
      timecode: tc,
    });
  }
  return shots;
}

function dbGet(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

function dbAll(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

function dbRun(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

/**
 * Crée ou met à jour la fiche de trajectoire associée à un match codé en mode Stats.
 * La fiche est marquée `source = 'datavolley'` pour s'afficher différemment
 * des fiches créées à la main.
 */
async function syncTrajectorySheetForVideo(db, videoId, clubId, user, hooks = {}) {
  const vid = Number(videoId);
  if (!Number.isInteger(vid) || vid <= 0) return null;

  const video = await dbGet(
    'SELECT * FROM videos WHERE id = ? AND club_id = ? AND COALESCE(deleted, 0) = 0',
    [vid, clubId]
  );
  if (!video) return null;

  const actions = await dbAll(
    'SELECT * FROM volley_actions WHERE video_id = ? AND COALESCE(deleted, 0) = 0 ORDER BY action_index ASC, id ASC',
    [vid]
  );
  const shots = actionsToTrajectoryShots(actions);

  const existing = await dbGet(
    "SELECT * FROM trajectory_matches WHERE video_id = ? AND club_id = ? AND source = 'datavolley' AND COALESCE(deleted, 0) = 0 ORDER BY id ASC LIMIT 1",
    [vid, clubId]
  );

  if (!existing && shots.length === 0) {
    return null;
  }

  const now = new Date().toISOString();
  const sheetName =
    (video.display_name || '').trim() ||
    [video.team1_name, video.team2_name].filter(Boolean).join(' vs ') ||
    (video.original_name || '').trim() ||
    `Match #${vid}`;

  let matchId = existing?.id || null;

  if (!existing) {
    const syncUuid = crypto.randomUUID();
    const res = await dbRun(
      `INSERT INTO trajectory_matches
        (sync_uuid, user_id, club_id, name, home_team_id, away_team_id, home_team_uuid, away_team_uuid,
         video_id, video_uuid, team1_name, team2_name, source, created_by, dirty, local_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'datavolley', ?, 1, ?)`,
      [
        syncUuid,
        user?.id || video.user_id || 1,
        clubId,
        sheetName,
        video.home_team_id || null,
        video.away_team_id || null,
        video.home_team_uuid || null,
        video.away_team_uuid || null,
        vid,
        video.sync_uuid || null,
        video.team1_name || null,
        video.team2_name || null,
        user?.email || null,
        now,
      ]
    );
    matchId = res.lastID;
  } else {
    await dbRun(
      `UPDATE trajectory_matches
          SET home_team_id = ?, away_team_id = ?, home_team_uuid = ?, away_team_uuid = ?,
              video_uuid = COALESCE(video_uuid, ?), team1_name = ?, team2_name = ?,
              dirty = 1, local_updated_at = ?
        WHERE id = ?`,
      [
        video.home_team_id || null,
        video.away_team_id || null,
        video.home_team_uuid || null,
        video.away_team_uuid || null,
        video.sync_uuid || null,
        video.team1_name || null,
        video.team2_name || null,
        now,
        matchId,
      ]
    );
  }

  await dbRun('BEGIN TRANSACTION');
  try {
    await dbRun('DELETE FROM trajectory_shots WHERE match_id = ?', [matchId]);
    if (shots.length > 0) {
      const stmt = db.prepare(
        `INSERT INTO trajectory_shots
          (match_id, team_side, player_number, kind, start_x, start_y, via_x, via_y, end_x, end_y, result, serve_type, attack_type, set_number, timecode)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const shot of shots) {
        stmt.run(
          matchId,
          shot.team_side,
          shot.player_number,
          shot.kind,
          shot.start.x,
          shot.start.y,
          shot.end.x,
          shot.end.y,
          shot.result,
          shot.serve_type,
          shot.attack_type,
          shot.set_number,
          shot.timecode
        );
      }
      await new Promise((resolve, reject) => {
        stmt.finalize((err) => (err ? reject(err) : resolve()));
      });
    }
    await dbRun('COMMIT');
  } catch (err) {
    await dbRun('ROLLBACK').catch(() => {});
    throw err;
  }

  if (typeof hooks.emitChanged === 'function') hooks.emitChanged();
  if (typeof hooks.triggerSync === 'function') hooks.triggerSync(clubId);
  return matchId;
}

module.exports = {
  actionsToTrajectoryShots,
  syncTrajectorySheetForVideo,
};
