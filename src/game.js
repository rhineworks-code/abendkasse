// Spiel-Logik: Wochen, Tagesrunden, Auszahlung
const crypto = require('crypto');
const { db, tx } = require('./db');
const cfg = require('./config');
const T = require('./time');
const Q = require('./questions');
const P = require('./push');

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const fmtDe = (d) => { const t = new Date(d + 'T12:00:00Z'); return `${WD[t.getUTCDay()]}, ${t.getUTCDate()}.${t.getUTCMonth() + 1}.`; };
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const gameUrl = (game, sub = '') => `/#/g/${game.code}${sub}`;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(len = 6) {
  let s = '';
  for (const b of crypto.randomBytes(len)) s += CODE_CHARS[b % CODE_CHARS.length];
  return s;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Schwierigkeitsstufen: welche Fragen-Level vorkommen und wie stark sie gewichtet werden
const DIFFICULTIES = {
  leicht: { 1: 1 },
  mittel: { 1: 1, 2: 1 },
  schwer: { 2: 1, 3: 3 },
  gemischt: { 1: 1, 2: 1, 3: 1 },
};
const normDifficulty = (d) => (DIFFICULTIES[d] ? d : 'mittel');

// Spieloptionen pro Spiel. Jede Runde merkt sich die Optionen, mit denen sie erstellt wurde –
// Änderungen gelten so erst ab der nächsten Runde und eine laufende Runde bleibt fair.
const DEFAULT_OPTS = () => ({ jokers: Math.min(2, Math.max(0, cfg.JOKERS_PER_DAY)), stakes: true, tempo: true, duel: true, extra: true, reveal: true });
function normOpts(o = {}) {
  const d = DEFAULT_OPTS();
  return {
    jokers: [0, 1, 2].includes(Number(o.jokers)) ? Number(o.jokers) : d.jokers,
    stakes: o.stakes === undefined ? d.stakes : !!o.stakes,
    tempo: o.tempo === undefined ? d.tempo : !!o.tempo,
    duel: o.duel === undefined ? d.duel : !!o.duel,
    extra: o.extra === undefined ? d.extra : !!o.extra,
    reveal: o.reveal === undefined ? d.reveal : !!o.reveal,
  };
}
const gameOpts = (g) => normOpts(typeof g.opts === 'string' ? JSON.parse(g.opts) : g.opts || {});
const dayOpts = (d) => normOpts(d.opts || {});
// Bildfragen mit Aufdecken: statt Tempo-Bonus gibt es Punkte je nach Sekunde (Antwort muss richtig sein)
const isReveal = (o, q) => !!(o.reveal && q && q.type === 'image');
const revealBonus = (o, q, a) => {
  if (!isReveal(o, q) || !a || a.ms == null) return 0;
  const left = Math.ceil((cfg.REVEAL_SECONDS * 1000 - a.ms) / 1000);
  return Math.max(0, Math.min(cfg.REVEAL_SECONDS, left)) * Math.round(cfg.REVEAL_MAX_BONUS / cfg.REVEAL_SECONDS);
};
const isFast = (o, a, q) => !isReveal(o, q) && o.tempo && a && a.ms != null && a.ms <= cfg.TEMPO_SECONDS * 1000;

// Zufällige Reihenfolge mit Gewichten (Efraimidis-Spirakis)
function weightedOrder(list, weightOf) {
  return list.map((x) => ({ x, k: Math.random() ** (1 / weightOf(x)) })).sort((a, b) => b.k - a.k).map((e) => e.x);
}

const isAfterPayout = (n) => n.hour >= cfg.PAYOUT_HOUR;
// Spielmodus: abend = Auszahlung um 20 Uhr, sofort = aufdecken, sobald alle fertig sind
const isSofort = (g) => g && g.play_mode === 'sofort';
const MODES = { sofort: 'Sofort', abend: 'Abendkasse' };
// Erster Spieltag: heute, oder morgen wenn die Auszahlung für heute schon durch ist
const freshStart = (n) => (isAfterPayout(n) ? T.addDays(n.date, 1) : n.date);

// ---------- Spieler ----------

function createPlayer(name) {
  const token = crypto.randomBytes(24).toString('hex');
  const r = db.prepare('INSERT INTO players (name, token) VALUES (?, ?)').run(name, token);
  return { id: Number(r.lastInsertRowid), name, token };
}

const playerByToken = (token) => db.prepare('SELECT * FROM players WHERE token = ?').get(token);

function renamePlayer(player, name) {
  db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, player.id);
}

// Profilbild: Daten-URL (JPEG/PNG/WebP) -> Datei unter /data/avatars/<zufall>.<ext>
const fs = require('fs');
const path = require('path');
const AVATAR_DIR = path.join(cfg.DATA_DIR, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });

function setAvatar(player, dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpError(400, 'Bitte ein JPG-, PNG- oder WebP-Bild hochladen.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 400 * 1024) throw httpError(413, 'Das Bild ist zu groß (max. 400 KB).');
  const magic = { jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] }[m[1]];
  if (!magic.every((b, i) => buf[i] === b)) throw httpError(400, 'Die Datei ist kein gültiges Bild.');

  const file = `${crypto.randomBytes(12).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(AVATAR_DIR, file), buf);
  removeAvatarFile(player.avatar);
  db.prepare('UPDATE players SET avatar = ? WHERE id = ?').run(file, player.id);
  return file;
}

function clearAvatar(player) {
  removeAvatarFile(player.avatar);
  db.prepare('UPDATE players SET avatar = NULL WHERE id = ?').run(player.id);
}

function removeAvatarFile(file) {
  if (file && /^[a-f0-9]+\.(jpg|png|webp)$/.test(file)) fs.rm(path.join(AVATAR_DIR, file), { force: true }, () => {});
}

// ---------- Spiele ----------

function createGame(owner, { name, genres, mode, perDay, difficulty, options, playMode }) {
  playMode = playMode === 'abend' ? 'abend' : 'sofort';
  const known = new Set(Q.genres().map((g) => g.name));
  genres = (genres || []).filter((g) => known.has(g));
  if (!genres.length) genres = [...known];
  mode = mode === 'daily' ? 'daily' : 'mix';
  perDay = Math.min(Math.max(parseInt(perDay, 10) || cfg.QUESTIONS_PER_DAY, 1), 20);
  difficulty = normDifficulty(difficulty);

  let code;
  do code = randomCode(); while (db.prepare('SELECT 1 FROM games WHERE code = ?').get(code));

  return tx(() => {
    const r = db.prepare(`INSERT INTO games (code, name, owner_id, genres, mode, per_day, week_start, difficulty, opts, play_mode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(code, name, owner.id, JSON.stringify(genres), mode, perDay,
      playMode === 'sofort' ? T.now().date : freshStart(T.now()), difficulty, JSON.stringify(normOpts(options)), playMode);
    db.prepare('INSERT INTO game_players (game_id, player_id) VALUES (?, ?)').run(r.lastInsertRowid, owner.id);
    P.once(Number(r.lastInsertRowid), `morning:${T.now().date}`); // wer gerade erstellt, braucht keinen Morgen-Push
    if (T.now().hour >= cfg.REMINDER_HOUR) P.once(Number(r.lastInsertRowid), `reminder:${T.now().date}`);
    return getGame(code);
  });
}

function getGame(code) {
  const g = db.prepare('SELECT * FROM games WHERE code = ?').get(String(code || '').toUpperCase());
  if (g) g.genres = JSON.parse(g.genres);
  return g;
}

const gamePlayers = (gameId) => db.prepare(`
  SELECT p.id, p.name, p.avatar, COALESCE((SELECT SUM(amount) FROM ledger l WHERE l.game_id = gp.game_id AND l.player_id = p.id), 0) AS balance
  FROM game_players gp JOIN players p ON p.id = gp.player_id
  WHERE gp.game_id = ? ORDER BY gp.joined_at, p.id`).all(gameId);

const isMember = (gameId, playerId) =>
  !!db.prepare('SELECT 1 FROM game_players WHERE game_id = ? AND player_id = ?').get(gameId, playerId);

function joinGame(code, player) {
  const g = getGame(code);
  if (!g) throw httpError(404, 'Kein Spiel mit diesem Code gefunden.');
  if (isMember(g.id, player.id)) return g;
  const count = db.prepare('SELECT COUNT(*) AS c FROM game_players WHERE game_id = ?').get(g.id).c;
  if (count >= cfg.MAX_PLAYERS) throw httpError(409, 'Dieses Spiel ist schon voll.');
  db.prepare('INSERT INTO game_players (game_id, player_id) VALUES (?, ?)').run(g.id, player.id);
  return g;
}

// Einstellungen eines laufenden Spiels ändern (gilt ab der nächsten neuen Runde)
const OPT_LABEL = { jokers: 'Joker', stakes: 'Einsätze', tempo: 'Tempo-Bonus', duel: 'Duell-Frage', extra: 'Extrarunde', reveal: 'Bilder aufdecken' };
function updateSettings(game, player, { difficulty, themeMode, theme, name, genres, mode, perDay, options }) {
  const changes = [];
  if (difficulty !== undefined && difficulty !== game.difficulty) {
    if (!DIFFICULTIES[difficulty]) throw httpError(400, 'Unbekannte Schwierigkeit.');
    db.prepare('UPDATE games SET difficulty = ? WHERE id = ?').run(difficulty, game.id);
    changes.push(`Schwierigkeit ${difficulty}`);
  }
  if (name !== undefined) {
    const n = String(name).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (n.length < 2) throw httpError(400, 'Der Spielname braucht mindestens 2 Zeichen.');
    if (n !== game.name) { db.prepare('UPDATE games SET name = ? WHERE id = ?').run(n, game.id); changes.push(`Name „${n}“`); }
  }
  if (genres !== undefined) {
    const known = new Set(Q.genres().map((g) => g.name));
    const list = [...new Set((Array.isArray(genres) ? genres : []).filter((g) => known.has(g)))];
    if (!list.length) throw httpError(400, 'Mindestens ein Genre auswählen.');
    if (JSON.stringify([...list].sort()) !== JSON.stringify([...game.genres].sort())) {
      db.prepare('UPDATE games SET genres = ? WHERE id = ?').run(JSON.stringify(list), game.id);
      // Themenwoche mit einem Genre, das es nicht mehr gibt -> neu wählen lassen
      if (game.week_theme && !list.includes(game.week_theme) && !weekHasRounds(game)) db.prepare('UPDATE games SET week_theme = NULL WHERE id = ?').run(game.id);
      changes.push(`Genres (${list.length})`);
    }
  }
  if (mode !== undefined) {
    const m = mode === 'daily' ? 'daily' : 'mix';
    if (m !== game.mode) { db.prepare('UPDATE games SET mode = ? WHERE id = ?').run(m, game.id); changes.push(m === 'daily' ? 'ein Genre pro Tag' : 'bunt gemischt'); }
  }
  if (perDay !== undefined) {
    const n = parseInt(perDay, 10);
    if (![5, 10, 15, 20].includes(n)) throw httpError(400, 'Fragen pro Tag: 5, 10, 15 oder 20.');
    if (n !== game.per_day) { db.prepare('UPDATE games SET per_day = ? WHERE id = ?').run(n, game.id); changes.push(`${n} Fragen pro Tag`); }
  }
  if (options !== undefined) {
    const old = gameOpts(game);
    const next = normOpts({ ...old, ...options });
    db.prepare('UPDATE games SET opts = ? WHERE id = ?').run(JSON.stringify(next), game.id);
    for (const k of Object.keys(OPT_LABEL)) if (old[k] !== next[k]) changes.push(k === 'jokers' ? `${next.jokers} Joker` : `${OPT_LABEL[k]} ${next[k] ? 'an' : 'aus'}`);
  }
  if (changes.length) {
    P.send(gamePlayers(game.id).filter((p) => p.id !== player.id).map((p) => p.id), {
      title: 'Spieloptionen geändert ⚙️', body: `${player.name}: ${changes.join(', ')} – gilt ab der nächsten Runde.`,
      url: gameUrl(game, '/optionen'), tag: `opts-${game.code}`,
    });
    console.log(`[Optionen] ${game.code} ${player.name}: ${changes.join(', ')}`);
    game = getGame(game.code);
  }
  if (themeMode !== undefined) {
    db.prepare('UPDATE games SET theme_mode = ?, week_theme = CASE WHEN ? THEN week_theme ELSE NULL END, theme_chooser = NULL WHERE id = ?')
      .run(themeMode ? 1 : 0, themeMode ? 1 : 0, game.id);
    game = getGame(game.code);
  }
  if (theme !== undefined) chooseTheme(game, player, theme);
  const g = getGame(game.code);
  return { ok: true, changes, difficulty: g.difficulty, themeMode: !!g.theme_mode, theme: g.week_theme, options: gameOpts(g) };
}

// ---------- Themenwoche ----------
// Eine Woche lang nur ein Genre. Der Wochensieger wählt das Thema der nächsten Woche.
// Wählt niemand rechtzeitig (bis zur ersten Runde der Woche), entscheidet der Zufall.

const weekHasRounds = (game) =>
  !!db.prepare("SELECT 1 FROM days WHERE game_id = ? AND week_no = ? AND kind = 'day'").get(game.id, game.week_no);

function chooseTheme(game, player, theme) {
  if (!game.theme_mode) throw httpError(409, 'Die Themenwoche ist nicht eingeschaltet.');
  if (!game.genres.includes(theme)) throw httpError(400, 'Dieses Genre gehört nicht zum Spiel.');
  if (game.week_theme && weekHasRounds(game)) throw httpError(409, 'Das Thema dieser Woche steht schon fest.');
  if (game.theme_chooser && game.theme_chooser !== player.id) {
    const who = gamePlayers(game.id).find((p) => p.id === game.theme_chooser);
    throw httpError(403, `Das Thema wählt diese Woche ${who ? who.name : 'der Wochensieger'}.`);
  }
  db.prepare('UPDATE games SET week_theme = ?, theme_chooser = NULL WHERE id = ?').run(theme, game.id);
  P.send(gamePlayers(game.id).filter((p) => p.id !== player.id).map((p) => p.id), {
    title: `Themenwoche: ${theme} 🎯`, body: `${player.name} hat das Thema gewählt – diese Woche dreht sich alles um ${theme}.`,
    url: gameUrl(game), tag: `theme-${game.code}`,
  });
}

// Vor der ersten Runde einer Themenwoche: Thema per Zufall festlegen, falls niemand gewählt hat
function ensureTheme(game) {
  if (!game.theme_mode || game.week_theme) return;
  const theme = shuffle(game.genres)[0];
  db.prepare('UPDATE games SET week_theme = ?, theme_chooser = NULL WHERE id = ?').run(theme, game.id);
  console.log(`[Themenwoche] ${game.code}: Zufallsthema ${theme}`);
}

function themeView(game, me, players) {
  if (!game.theme_mode) return { mode: false };
  const chooser = players.find((p) => p.id === game.theme_chooser);
  const locked = !!game.week_theme && weekHasRounds(game);
  return { mode: true, theme: game.week_theme, chooser: chooser ? chooser.name : null, locked,
    canChoose: !locked && (!game.theme_chooser || game.theme_chooser === me.id) };
}

const gamesOfPlayer = (playerId) => db.prepare(`
  SELECT g.code, g.name, g.week_no, g.week_start, g.difficulty, g.play_mode,
    (SELECT COUNT(*) FROM game_players x WHERE x.game_id = g.id) AS players,
    COALESCE((SELECT SUM(amount) FROM ledger l WHERE l.game_id = g.id AND l.player_id = ?), 0) AS balance
  FROM games g JOIN game_players gp ON gp.game_id = g.id
  WHERE gp.player_id = ? ORDER BY g.created_at DESC`).all(playerId, playerId)
  .map((g) => {
    let status = null;
    try { status = statusOf(getGame(g.code), { id: playerId }); } catch (e) { console.error('[Status]', e.message); }
    return { ...g, status };
  });

// ---------- Tagesrunde ----------

function dayGenre(game, date) {
  if (game.mode !== 'daily') return null;
  if (isSofort(game)) {
    // Ein Genre pro Runde: reihum
    const n = db.prepare("SELECT COUNT(*) AS c FROM days WHERE game_id = ?").get(game.id).c;
    return game.genres[n % game.genres.length];
  }
  const idx = ((T.diffDays(game.created_at.slice(0, 10), date) % game.genres.length) + game.genres.length) % game.genres.length;
  return game.genres[idx];
}

// Fragenkatalog mit Korrekturen (Stufe geändert / Frage deaktiviert)
let overrides = null;
function loadOverrides() {
  overrides = {};
  db.prepare('SELECT qid, level, disabled FROM question_overrides').all().forEach((o) => (overrides[o.qid] = o));
}
function bank() {
  if (!overrides) loadOverrides();
  return Q.all().filter((q) => !overrides[q.id]?.disabled)
    .map((q) => (overrides[q.id]?.level ? { ...q, level: overrides[q.id].level } : q));
}

// Themenwoche: festes Genre für die ganze Woche
const themeOf = (game) => (game.theme_mode && game.week_theme ? game.week_theme : null);

function pickQuestions(game, genre, count = game.per_day) {
  const allowed = themeOf(game) ? [themeOf(game)] : genre ? [genre] : game.genres;
  const weights = DIFFICULTIES[normDifficulty(game.difficulty)];
  const weightOf = (q) => weights[q.level] || 0.2;
  const all = bank().filter((q) => allowed.includes(q.genre));
  const fitting = all.filter((q) => weights[q.level]);
  const used = new Set(db.prepare('SELECT qid FROM used_questions WHERE game_id = ?').all(game.id).map((r) => r.qid));
  // Fragen, die jemand aus dem Spiel schon im Training hatte, kommen nur, wenn nichts anderes mehr da ist
  const trained = new Set(db.prepare(`SELECT DISTINCT t.qid FROM train_answers t JOIN game_players gp ON gp.player_id = t.player_id
    WHERE gp.game_id = ?`).all(game.id).map((r) => r.qid));
  const fresh = (list) => { const f = list.filter((q) => !trained.has(q.id)); return f.length >= count ? f : list; };

  // 1. unbenutzte Fragen der gewählten Stufe, 2. unbenutzte anderer Stufen, 3. von vorne
  let pool = fresh(fitting.filter((q) => !used.has(q.id)));
  if (pool.length < count) pool = fresh(all.filter((q) => !used.has(q.id)));
  if (pool.length < count) {
    const del = db.prepare('DELETE FROM used_questions WHERE game_id = ? AND qid = ?');
    all.forEach((q) => del.run(game.id, q.id));
    pool = fitting.length >= count ? fitting : all;
  }
  // Im Mix-Modus möglichst gleichmäßig über die Genres verteilen
  let picked;
  if (allowed.length > 1) {
    const byGenre = {};
    weightedOrder(pool, weightOf).forEach((q) => (byGenre[q.genre] = byGenre[q.genre] || []).push(q));
    const order = shuffle(Object.keys(byGenre));
    picked = [];
    while (picked.length < count && order.some((g) => byGenre[g].length)) {
      for (const g of order) if (byGenre[g].length && picked.length < count) picked.push(byGenre[g].shift());
    }
  } else {
    picked = weightedOrder(pool, weightOf).slice(0, count);
  }
  // Innerhalb des Tages von leicht nach schwer
  return picked.map((q, i) => ({ q, i })).sort((a, b) => a.q.level - b.q.level || a.i - b.i).map((e) => e.q);
}

// Frage für eine Runde „einfrieren“: Antworten mischen, Lösung merken
function snapshot(q) {
  const base = { id: q.id, type: q.type, genre: q.genre, level: q.level, q: q.q, explain: q.explain || '' };
  if (q.type === 'tf') return { ...base, options: ['Wahr', 'Falsch'], answer: q.answer ? 0 : 1 };
  if (q.type === 'order') {
    let order;
    do order = shuffle(q.items.map((_, i) => i)); while (order.every((v, i) => v === i));
    return { ...base, items: order.map((i) => q.items[i]), answer: q.items.map((_, k) => order.indexOf(k)) };
  }
  let wrong = q.wrong;
  if (!wrong && q.wrongPool) {
    // erst gleicher Kontinent (Umrisse), sonst gleiche Stufe, sonst alle
    const sameGroup = q.group ? q.wrongPool.filter((w) => w.group === q.group) : [];
    const same = q.wrongPool.filter((w) => w.level === q.level);
    wrong = shuffle(sameGroup.length >= 3 ? sameGroup : same.length >= 3 ? same : q.wrongPool).slice(0, 3).map((w) => w.name);
  }
  const options = shuffle([q.correct, ...wrong]);
  return { ...base, options, answer: options.indexOf(q.correct), image: q.image || null };
}

function newQuestions(game, date, count = game.per_day, mix = false) {
  let genre = mix ? null : dayGenre(game, date);
  if (genre && bank().filter((q) => q.genre === genre).length < count) genre = null;
  const questions = pickQuestions(game, genre, count).map(snapshot);
  const ins = db.prepare('INSERT OR IGNORE INTO used_questions (game_id, qid) VALUES (?, ?)');
  questions.forEach((q) => ins.run(game.id, q.id));
  return { genre: themeOf(game) || genre, questions };
}

// Duell-Frage des Tages: eine Schätzfrage
function newDuel(game) {
  if (!overrides) loadOverrides();
  const all = Q.estimates().filter((q) => !overrides[q.id]?.disabled);
  if (!all.length) return null;
  const used = new Set(db.prepare("SELECT qid FROM used_questions WHERE game_id = ? AND qid LIKE 'schaetzfragen:%'").all(game.id).map((r) => r.qid));
  let pool = all.filter((q) => !used.has(q.id));
  if (!pool.length) {
    db.prepare("DELETE FROM used_questions WHERE game_id = ? AND qid LIKE 'schaetzfragen:%'").run(game.id);
    pool = all;
  }
  const q = shuffle(pool)[0];
  db.prepare('INSERT OR IGNORE INTO used_questions (game_id, qid) VALUES (?, ?)').run(game.id, q.id);
  return { id: q.id, genre: q.genre, q: q.q, answer: q.answer, unit: q.unit, explain: q.explain || '' };
}

function createDay(game, date, dueDate = null, replay = 0) {
  ensureTheme(game);
  game = getGame(game.code);
  return tx(() => {
    const opts = gameOpts(game);
    const { genre, questions } = newQuestions(game, date);
    const duel = opts.duel ? newDuel(game) : null;
    db.prepare('INSERT OR IGNORE INTO days (game_id, date, week_no, genre, questions, due_date, replay, duel, opts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(game.id, date, game.week_no, genre, JSON.stringify(questions), dueDate, replay, duel ? JSON.stringify(duel) : null, JSON.stringify(opts));
    return getDay(game.id, date, 'day');
  });
}

function parseDay(d) {
  if (!d) return d;
  d.questions = JSON.parse(d.questions).map((q) => ({ type: 'mc', ...q }));
  d.history = d.history ? JSON.parse(d.history) : [];
  d.duel = d.duel ? JSON.parse(d.duel) : null;
  d.opts = d.opts ? JSON.parse(d.opts) : null;
  return d;
}

const getDay = (gameId, date, kind = 'day') =>
  parseDay(db.prepare('SELECT * FROM days WHERE game_id = ? AND date = ? AND kind = ?').get(gameId, date, kind));
const dueOf = (d) => d.due_date || d.date;
const dayById = (gameId, id) => parseDay(db.prepare('SELECT * FROM days WHERE game_id = ? AND id = ?').get(gameId, Number(id)));
// Noch nicht aufgelöste Runden (älteste zuerst)
const openRounds = (game) => db.prepare('SELECT * FROM days WHERE game_id = ? AND paid = 0 AND voided = 0 ORDER BY id').all(game.id).map(parseDay);

// ---------- Sofort-Modus ----------

// Neue Runde starten – nur wenn keine Runde mehr offen ist
function startRound(game, player) {
  if (!isSofort(game)) throw httpError(409, 'Neue Runden gibt es nur im Sofort-Modus.');
  if (openRounds(game).length) throw httpError(409, 'Es läuft schon eine Runde – erst fertig spielen.');
  closeWeekIfDue(game);
  game = getGame(game.code);
  ensureTheme(game);
  game = getGame(game.code);
  const n = T.now();
  const day = tx(() => {
    const opts = gameOpts(game);
    const seq = db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM days WHERE game_id = ? AND date = ? AND kind = 'round'").get(game.id, n.date).s;
    const { genre, questions } = newQuestions(game, n.date);
    const duel = opts.duel ? newDuel(game) : null;
    const r = db.prepare(`INSERT INTO days (game_id, date, kind, seq, week_no, genre, questions, duel, opts) VALUES (?, ?, 'round', ?, ?, ?, ?, ?, ?)`)
      .run(game.id, n.date, seq, game.week_no, genre, JSON.stringify(questions), duel ? JSON.stringify(duel) : null, JSON.stringify(opts));
    return dayById(game.id, r.lastInsertRowid);
  });
  P.send(gamePlayers(game.id).filter((p) => p.id !== player.id).map((p) => p.id), {
    title: 'Neue Runde 🎯', body: `${player.name} hat in „${game.name}“ eine neue Runde gestartet – ${day.questions.length} Fragen warten.`,
    url: gameUrl(game), tag: `round-${game.code}`,
  });
  return { ok: true, round: day.id };
}

// Alle Runden auflösen, die alle Spieler fertig gespielt haben (Sofort-Modus automatisch, Abendkasse per Abstimmung)
function revealFinished(game, filter = () => true) {
  const players = gamePlayers(game.id);
  const paid = [];
  for (const d of openRounds(game).filter(filter)) {
    if (players.length && players.every((p) => roundComplete(d, p.id))) paid.push(payoutDay(d));
  }
  if (paid.length) {
    try { pushPayouts(paid); } catch (e) { console.error('[Push]', e); }
    try { require('./stats').awardAll([game.id]); } catch (e) { console.error('[Abzeichen]', e); }
  }
  return paid;
}

// Im Abendkasse-Modus: Runden, die jetzt schon aufgedeckt werden dürften (alle fertig)
function revealable(game) {
  const players = gamePlayers(game.id);
  const n = T.now();
  return openRounds(game).filter((d) => (d.kind !== 'day' || d.replay || d.date === n.date)
    && players.length > 1 && players.every((p) => roundComplete(d, p.id)));
}

// ---------- Abstimmungen ----------

const VOTE_TEXT = {
  mode: (v) => `in den Modus „${MODES[v.data.to]}“ wechseln`,
  reveal: () => 'die fertigen Runden jetzt aufdecken',
};
const getVote = (game, type) => {
  const r = db.prepare('SELECT * FROM votes WHERE game_id = ? AND type = ?').get(game.id, type);
  return r ? { type, by: r.by, data: r.data ? JSON.parse(r.data) : {}, ok: JSON.parse(r.ok) } : null;
};
const dropVote = (game, type) => db.prepare('DELETE FROM votes WHERE game_id = ? AND type = ?').run(game.id, type);

function checkVote(game, type, data) {
  if (type === 'mode') {
    if (!MODES[data.to]) throw httpError(400, 'Unbekannter Spielmodus.');
    if ((game.play_mode || 'abend') === data.to) throw httpError(409, `Ihr spielt schon im Modus „${MODES[data.to]}“.`);
    if (data.to === 'abend') {
      const players = gamePlayers(game.id);
      if (openRounds(game).some((d) => d.kind === 'round' && !players.every((p) => roundComplete(d, p.id)))) {
        throw httpError(409, 'Erst die laufende Runde fertig spielen, dann wechseln.');
      }
    }
  } else if (type === 'reveal') {
    if (isSofort(game)) throw httpError(409, 'Im Sofort-Modus wird automatisch aufgedeckt.');
    if (!revealable(game).length) throw httpError(409, 'Es gibt gerade keine Runde, die alle fertig gespielt haben.');
  } else throw httpError(400, 'Unbekannte Abstimmung.');
}

function requestVote(game, player, type, data = {}) {
  checkVote(game, type, data);
  const players = gamePlayers(game.id);
  const v = { by: player.id, data, ok: [player.id] };
  db.prepare('INSERT OR REPLACE INTO votes (game_id, type, data, by, ok) VALUES (?, ?, ?, ?, ?)').run(game.id, type, JSON.stringify(data), player.id, JSON.stringify(v.ok));
  if (players.every((p) => v.ok.includes(p.id))) return applyVote(game, type, v);
  P.send(players.filter((p) => p.id !== player.id).map((p) => p.id), {
    title: 'Abstimmung 🗳️', body: `${player.name} möchte ${VOTE_TEXT[type]({ data })}. Stimmst du zu?`, url: gameUrl(game), tag: `vote-${game.code}-${type}`,
  });
  return { status: 'pending' };
}

function answerVote(game, player, type, accept) {
  const v = getVote(game, type);
  if (!v) throw httpError(404, 'Diese Abstimmung gibt es nicht mehr.');
  if (!accept) {
    dropVote(game, type);
    if (v.by !== player.id) P.send([v.by], { title: 'Abgelehnt', body: `${player.name} möchte nicht ${VOTE_TEXT[type](v)}.`, url: gameUrl(game), tag: `vote-${game.code}-${type}` });
    return { status: 'rejected' };
  }
  if (!v.ok.includes(player.id)) v.ok.push(player.id);
  db.prepare('UPDATE votes SET ok = ? WHERE game_id = ? AND type = ?').run(JSON.stringify(v.ok), game.id, type);
  if (gamePlayers(game.id).every((p) => v.ok.includes(p.id))) return applyVote(game, type, v);
  return { status: 'pending' };
}

function applyVote(game, type, v) {
  try { checkVote(game, type, v.data); } catch (e) { dropVote(game, type); throw e; }
  dropVote(game, type);
  const players = gamePlayers(game.id);
  if (type === 'reveal') {
    const paid = revealFinished(game, (d) => revealable(game).some((x) => x.id === d.id));
    return { status: 'revealed', count: paid.length };
  }
  // Spielmodus wechseln
  const to = v.data.to;
  const n = T.now();
  db.prepare('UPDATE games SET play_mode = ? WHERE id = ?').run(to, game.id);
  game = getGame(game.code);
  if (to === 'sofort') {
    db.prepare('DELETE FROM extra_offers WHERE game_id = ?').run(game.id);
    if (game.week_start > n.date) db.prepare('UPDATE games SET week_start = ? WHERE id = ?').run(n.date, game.id);
    revealFinished(game); // was fertig ist, gleich auflösen – der Rest bleibt ohne Zeitlimit offen
  }
  P.send(players.map((p) => p.id), {
    title: `Spielmodus: ${MODES[to]} ${to === 'sofort' ? '⚡' : '🌙'}`,
    body: to === 'sofort' ? 'Ab jetzt wird aufgedeckt, sobald ihr beide fertig seid – und ihr könnt jederzeit neue Runden starten.'
      : `Ab jetzt gibt es wieder eine Tagesrunde mit Auszahlung um ${hh(cfg.PAYOUT_HOUR)} Uhr.`,
    url: gameUrl(game), tag: `mode-${game.code}`,
  });
  console.log(`[Modus] ${game.code} -> ${to}`);
  return { status: 'applied', mode: to };
}

function votesView(game, me) {
  const players = gamePlayers(game.id);
  const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
  const out = [];
  for (const type of Object.keys(VOTE_TEXT)) {
    const v = getVote(game, type);
    if (!v) continue;
    try { checkVote(game, type, v.data); } catch (e) { dropVote(game, type); continue; } // überholt
    out.push({ type, data: v.data, text: VOTE_TEXT[type](v), by: v.by, byName: names[v.by] || '?', mine: v.by === me.id,
      needMe: !v.ok.includes(me.id), waitingFor: players.filter((p) => !v.ok.includes(p.id)).map((p) => p.name) });
  }
  return out;
}

// Partner anstupsen (höchstens alle 30 Minuten)
const nudges = new Map();
function nudge(game, player) {
  const key = `${game.id}:${player.id}`;
  if (Date.now() - (nudges.get(key) || 0) < 30 * 60_000) throw httpError(429, 'Du hast gerade erst angestupst – gib ihm etwas Zeit 😉');
  nudges.set(key, Date.now());
  const ids = gamePlayers(game.id).filter((p) => p.id !== player.id).map((p) => p.id);
  P.send(ids, { title: `👋 ${player.name} wartet auf dich`, body: `In „${game.name}“ bist du dran.`, url: gameUrl(game), tag: `nudge-${game.code}` });
  return { ok: true };
}

// Was steht als Nächstes an? (für Spieleliste und Spielansicht)
function statusOf(game, me) {
  const players = gamePlayers(game.id);
  const n = T.now();
  const others = (d) => players.filter((p) => p.id !== me.id && !roundComplete(d, p.id)).map((p) => p.name);
  if (players.length < 2) {
    const solo = openRounds(game).find((d) => !roundComplete(d, me.id));
    if (solo) return { key: 'play', text: 'Du bist dran', round: solo.id, kind: solo.kind, date: solo.date };
    return { key: 'invite', text: 'Mitspieler einladen' };
  }
  if (isSofort(game)) {
    const cur = openRounds(game)[0];
    if (!cur) return { key: 'start', text: 'Neue Runde starten' };
    if (!roundComplete(cur, me.id)) return { key: 'play', text: 'Du bist dran', round: cur.id, kind: cur.kind, date: cur.date };
    return { key: 'wait', text: `Warte auf ${others(cur).join(', ')}`, round: cur.id };
  }
  // Abendkasse: offene Runden, die ich noch spielen kann
  const playable = openRounds(game).filter((d) => (d.kind === 'day' && !d.replay && d.date === n.date && !isAfterPayout(n))
    || replayOpen(d, n) || extraOpen(d, n));
  const todo = playable.find((d) => !roundComplete(d, me.id));
  if (n.date < game.week_start) return { key: 'upcoming', text: 'Startet morgen' };
  const today = getDay(game.id, n.date, 'day');
  if (todo) return { key: 'play', text: todo.kind === 'extra' ? 'Extrarunde wartet' : todo.replay ? 'Nachholrunde wartet' : 'Du bist dran', kind: todo.kind, date: todo.date, replay: todo.replay };
  if (!today && !isAfterPayout(n) && n.hour >= cfg.OPEN_HOUR) return { key: 'play', text: 'Du bist dran', kind: 'day', date: n.date };
  const waiting = playable.find((d) => others(d).length);
  if (waiting) return { key: 'wait', text: `Warte auf ${others(waiting).join(', ')}` };
  if (revealable(game).length) return { key: 'ready', text: `Auflösung um ${hh(cfg.PAYOUT_HOUR)} Uhr` };
  if (today && today.paid) return { key: 'paid', text: 'Auflösung ist da' };
  return { key: 'closed', text: 'Morgen geht’s weiter' };
}

// Ist eine Nachholrunde (Tag in der Vergangenheit) gerade spielbar?
function replayOpen(d, n = T.now()) {
  if (!d || d.paid || !d.replay) return false;
  const due = dueOf(d);
  return due > n.date || (due === n.date && !isAfterPayout(n));
}

// Extrarunde: nur am selben Tag bis zur Auszahlung spielbar
function extraOpen(d, n = T.now()) {
  return !!d && d.kind === 'extra' && !d.paid && d.date === n.date && !isAfterPayout(n);
}

// Runde, auf die geantwortet werden darf: heute, eine offene Nachholrunde oder die Extrarunde
function playableDay(game, date, kind = 'day', round = null) {
  const n = T.now();
  if (isSofort(game) || round) {
    // Sofort-Modus: jede noch offene Runde ist ohne Zeitlimit spielbar
    const d = round ? dayById(game.id, round) : getDay(game.id, date || n.date, kind);
    if (!d || d.voided) throw httpError(404, 'Diese Runde gibt es nicht.');
    if (d.paid) throw httpError(409, 'Diese Runde ist schon aufgelöst.');
    if (!isSofort(game) && d.kind === 'round') throw httpError(409, 'Diese Runde ist nicht offen.');
    if (isSofort(game)) return d;
  }
  if (kind === 'extra') {
    const d = getDay(game.id, date || n.date, 'extra');
    if (!extraOpen(d, n)) throw httpError(409, 'Die Extrarunde ist nicht offen.');
    return d;
  }
  if (!date || date === n.date) {
    const st = todayState(game);
    if (st.state !== 'open') throw httpError(409, 'Die heutige Runde ist geschlossen.');
    return st.day;
  }
  const d = getDay(game.id, date);
  if (!replayOpen(d, n)) throw httpError(409, 'Diese Runde ist nicht offen.');
  return d;
}

// Status der heutigen Runde
function todayState(game) {
  const n = T.now();
  if (n.date < game.week_start) return { state: 'upcoming', date: n.date };
  if (n.hour < cfg.OPEN_HOUR) return { state: 'waiting', date: n.date };
  const day = getDay(game.id, n.date);
  if (day && day.paid) return { state: 'paid', date: n.date, day }; // auch nach vorzeitiger Admin-Auszahlung
  if (isAfterPayout(n)) return { state: day && day.paid ? 'paid' : 'closed', date: n.date, day };
  return { state: 'open', date: n.date, day: day || createDay(game, n.date) };
}

// Antworten eines Spielers: idx -> {choice, value, stake, ms}
function answerRows(dayId, playerId) {
  const out = {};
  db.prepare('SELECT idx, choice, value, stake, ms, answered_at FROM answers WHERE day_id = ? AND player_id = ?').all(dayId, playerId)
    .forEach((a) => (out[a.idx] = { choice: a.choice, value: a.value ? JSON.parse(a.value) : null, stake: a.stake, ms: a.ms, answered_at: a.answered_at }));
  return out;
}
const opensOf = (dayId, playerId) => {
  const out = {};
  db.prepare('SELECT idx, opened_at, stake FROM opens WHERE day_id = ? AND player_id = ?').all(dayId, playerId).forEach((o) => (out[o.idx] = o));
  return out;
};
const isCorrect = (q, a) => !!a && (q.type === 'order'
  ? Array.isArray(a.value) && a.value.length === q.answer.length && a.value.every((v, i) => v === q.answer[i])
  : a.choice === q.answer);
const shownAnswer = (q, a) => (a ? (q.type === 'order' ? a.value : a.choice) : null);

// Kontostand minus Einsätze, die noch nicht ausgezahlt sind
function stakeAvailable(game, playerId) {
  const bal = db.prepare('SELECT COALESCE(SUM(amount), 0) AS b FROM ledger WHERE game_id = ? AND player_id = ?').get(game.id, playerId).b;
  const pending = db.prepare(`SELECT COALESCE(SUM(o.stake), 0) AS s FROM opens o JOIN days d ON d.id = o.day_id
    WHERE d.game_id = ? AND o.player_id = ? AND d.paid = 0`).get(game.id, playerId).s;
  return Math.max(0, bal - pending);
}
const stakeSteps = () => { const out = []; for (let v = 0; v <= cfg.MAX_STAKE; v += Math.max(1, cfg.STAKE_STEP)) out.push(v); return out; };

// Frage aufdecken (mit Einsatz). Ab jetzt läuft die Zeit für den Tempo-Bonus.
function openQuestion(game, player, idx, stake, date, kind, round) {
  const day = playableDay(game, date, kind, round);
  if (!Number.isInteger(idx) || idx < 0 || idx >= day.questions.length) throw httpError(400, 'Ungültige Frage.');
  const rows = answerRows(day.id, player.id);
  if (rows[idx]) throw httpError(409, 'Diese Frage hast du schon beantwortet.');
  const next = day.questions.findIndex((_, i) => !rows[i]);
  if (idx !== next) throw httpError(409, 'Bitte die Fragen der Reihe nach beantworten.');
  if (opensOf(day.id, player.id)[idx]) return { ok: true };
  stake = Number(stake) || 0;
  if (stake && !dayOpts(day).stakes) throw httpError(409, 'Einsätze sind in dieser Runde ausgeschaltet.');
  if (!stakeSteps().includes(stake)) throw httpError(400, 'Ungültiger Einsatz.');
  if (stake > stakeAvailable(game, player.id)) throw httpError(409, 'Dafür reicht dein Kontostand nicht.');
  db.prepare('INSERT OR IGNORE INTO opens (day_id, player_id, idx, opened_at, stake) VALUES (?, ?, ?, ?, ?)')
    .run(day.id, player.id, idx, Date.now(), stake);
  return { ok: true };
}

function answer(game, player, idx, choice, date, kind, order, round) {
  const day = playableDay(game, date, kind, round);
  if (!Number.isInteger(idx) || idx < 0 || idx >= day.questions.length) throw httpError(400, 'Ungültige Frage.');
  const q = day.questions[idx];
  const open = opensOf(day.id, player.id)[idx];
  if (!open) throw httpError(409, 'Bitte die Frage zuerst aufdecken.');
  let value = null;
  if (q.type === 'order') {
    const n = q.items.length;
    if (!Array.isArray(order) || order.length !== n || new Set(order).size !== n || !order.every((v) => Number.isInteger(v) && v >= 0 && v < n)) {
      throw httpError(400, 'Bitte alle Einträge in eine Reihenfolge bringen.');
    }
    value = JSON.stringify(order);
    choice = 0;
  } else {
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) throw httpError(400, 'Ungültige Antwort.');
    const j = jokersOf(day.id, player.id).find((x) => x.idx === idx);
    if (j && j.removed.includes(choice)) throw httpError(400, 'Diese Antwort wurde vom Joker entfernt.');
  }
  const ms = Date.now() - open.opened_at;
  const r = db.prepare('INSERT OR IGNORE INTO answers (day_id, player_id, idx, choice, value, stake, ms) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(day.id, player.id, idx, choice, value, open.stake, ms);
  if (!r.changes) throw httpError(409, 'Diese Frage hast du schon beantwortet.');
  if (roundComplete(day, player.id)) {
    try { onRoundFinished(game, player, day); } catch (e) { console.error('[Push] Fehler bei Rundenende', e); }
  }
  return { ok: true, fast: isFast(dayOpts(day), { ms }) };
}

// Duell-Frage beantworten (nur Tagesrunden)
function answerDuel(game, player, value, date, round) {
  const day = playableDay(game, date, 'day', round);
  if (!day.duel) throw httpError(409, 'Heute gibt es keine Duell-Frage.');
  const v = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(v) || Math.abs(v) > 1e12) throw httpError(400, 'Bitte eine Zahl eingeben.');
  const r = db.prepare('INSERT OR IGNORE INTO duel_answers (day_id, player_id, value) VALUES (?, ?, ?)').run(day.id, player.id, v);
  if (!r.changes) throw httpError(409, 'Du hast schon geschätzt.');
  if (roundComplete(day, player.id)) {
    try { onRoundFinished(game, player, day); } catch (e) { console.error('[Push] Fehler bei Rundenende', e); }
  }
  return { ok: true };
}
const duelOf = (dayId) => {
  const out = {};
  db.prepare('SELECT player_id, value FROM duel_answers WHERE day_id = ?').all(dayId).forEach((r) => (out[r.player_id] = r.value));
  return out;
};

const roundName = (d) => (d.kind === 'extra' ? 'Extrarunde' : d.kind === 'round' ? 'Runde' : d.replay ? `Nachholrunde für ${fmtDe(d.date)}` : 'Tagesrunde');
// Runde komplett: alle Fragen beantwortet und (falls vorhanden) die Duell-Frage geschätzt
const roundComplete = (d, playerId) =>
  db.prepare('SELECT COUNT(*) AS c FROM answers WHERE day_id = ? AND player_id = ?').get(d.id, playerId).c >= d.questions.length
  && (!d.duel || !!db.prepare('SELECT 1 FROM duel_answers WHERE day_id = ? AND player_id = ?').get(d.id, playerId));
const finishedRound = roundComplete;

// Spieler hat alle Fragen einer Runde beantwortet -> Partner benachrichtigen, ggf. Extrarunde anbieten
function onRoundFinished(game, player, day) {
  const players = gamePlayers(game.id);
  if (isSofort(game)) {
    // Sofort-Modus: sind alle fertig, wird direkt aufgelöst (die Auszahlungs-Push geht an alle)
    if (players.every((p) => roundComplete(day, p.id))) { revealFinished(game, (d) => d.id === day.id); return; }
    P.send(players.filter((p) => p.id !== player.id && !roundComplete(day, p.id)).map((p) => p.id), {
      title: `${player.name} hat gespielt 🎯`, body: `Jetzt bist du dran – danach seht ihr sofort die Auflösung.`, url: gameUrl(game), tag: `done-${game.code}-${day.id}` });
    return;
  }
  const url = day.kind === 'extra' ? gameUrl(game, `/extra/${day.date}`) : day.replay ? gameUrl(game, `/tag/${day.date}`) : gameUrl(game);
  for (const p of players.filter((x) => x.id !== player.id)) {
    const done = finishedRound(day, p.id);
    P.send([p.id], done
      ? { title: `${player.name} ist auch fertig ✅`, body: `Ihr habt beide die ${roundName(day)} gespielt. Auflösung um ${hh(cfg.PAYOUT_HOUR)} Uhr – oder stimmt ab, sie jetzt aufzudecken.`, url, tag: `done-${game.code}-${day.id}` }
      : { title: `${player.name} hat gespielt 🎯`, body: `${player.name} hat die ${roundName(day)} abgeschlossen – jetzt bist du dran!`, url, tag: `done-${game.code}-${day.id}` });
  }

  maybeOfferExtra(game, day, players);
}

// Wann hat ein Spieler seine Runde abgeschlossen? (letzte Antwort bzw. Duell-Schätzung, UTC)
function finishedAt(day, playerId) {
  const a = db.prepare('SELECT MAX(answered_at) AS t FROM answers WHERE day_id = ? AND player_id = ?').get(day.id, playerId).t;
  const d = day.duel ? db.prepare('SELECT answered_at AS t FROM duel_answers WHERE day_id = ? AND player_id = ?').get(day.id, playerId)?.t : null;
  return [a, d].filter(Boolean).sort().pop() || null;
}

// Extrarunde anbieten, wenn alle die heutige Tagesrunde vor EXTRA_BEFORE_HOUR abgeschlossen haben.
// Wird beim Abschluss geprüft und zusätzlich beim Öffnen des Spiels (falls der Moment verpasst wurde,
// z. B. weil der Server gerade aktualisiert wurde).
function maybeOfferExtra(game, day, players = gamePlayers(game.id)) {
  const n = T.now();
  if (isSofort(game) || !day || day.kind !== 'day' || day.replay || day.paid || day.date !== n.date || isAfterPayout(n)) return false;
  if (players.length < 2 || getExtraOffer(game, n.date) || !gameOpts(game).extra) return false;
  if (!players.every((p) => roundComplete(day, p.id))) return false;
  const last = players.map((p) => finishedAt(day, p.id)).sort().pop();
  const t = last ? T.fromDb(last) : n;
  if (t.date !== n.date || t.hour >= cfg.EXTRA_BEFORE_HOUR) return false;
  saveExtraOffer(game, n.date, { ok: [], declinedBy: null, at: new Date().toISOString() });
  P.send(players.map((p) => p.id), {
    title: 'Lust auf eine Extrarunde? 🎲',
    body: `Ihr habt beide vor ${hh(cfg.EXTRA_BEFORE_HOUR)} Uhr gespielt. ${cfg.EXTRA_QUESTIONS} Extra-Fragen – wenn beide zustimmen.`,
    url: gameUrl(game), tag: `extra-${game.code}-${n.date}`,
  });
  return true;
}

// ---------- Extrarunde ----------

function getExtraOffer(game, date) {
  const r = db.prepare('SELECT data FROM extra_offers WHERE game_id = ? AND date = ?').get(game.id, date);
  return r ? JSON.parse(r.data) : null;
}
const saveExtraOffer = (game, date, o) =>
  db.prepare('INSERT OR REPLACE INTO extra_offers (game_id, date, data) VALUES (?, ?, ?)').run(game.id, date, JSON.stringify(o));

function answerExtra(game, player, accept) {
  const n = T.now();
  const offer = getExtraOffer(game, n.date);
  if (!offer || isAfterPayout(n)) throw httpError(409, 'Heute gibt es kein Angebot für eine Extrarunde.');
  if (offer.declinedBy) throw httpError(409, 'Die Extrarunde wurde abgelehnt.');
  if (getDay(game.id, n.date, 'extra')) throw httpError(409, 'Die Extrarunde läuft schon.');
  if (getDay(game.id, n.date, 'day')?.paid) throw httpError(409, 'Heute wurde schon ausgezahlt.');
  const players = gamePlayers(game.id);
  const others = players.filter((p) => p.id !== player.id).map((p) => p.id);

  if (!accept) {
    offer.declinedBy = player.id;
    saveExtraOffer(game, n.date, offer);
    P.send(others, { title: 'Keine Extrarunde heute', body: `${player.name} hat die Extrarunde abgelehnt. Bis zur Auflösung um ${hh(cfg.PAYOUT_HOUR)} Uhr!`, url: gameUrl(game), tag: `extra-${game.code}-${n.date}` });
    return { status: 'declined' };
  }
  if (!offer.ok.includes(player.id)) offer.ok.push(player.id);
  saveExtraOffer(game, n.date, offer);

  if (!players.every((p) => offer.ok.includes(p.id))) {
    P.send(others, { title: `${player.name} will eine Extrarunde 🎲`, body: `${cfg.EXTRA_QUESTIONS} zusätzliche Fragen – stimmst du auch zu?`, url: gameUrl(game), tag: `extra-${game.code}-${n.date}` });
    return { status: 'pending' };
  }

  tx(() => {
    const { questions } = newQuestions(game, n.date, cfg.EXTRA_QUESTIONS, true);
    db.prepare("INSERT OR IGNORE INTO days (game_id, date, kind, week_no, questions, due_date, opts) VALUES (?, ?, 'extra', ?, ?, ?, ?)")
      .run(game.id, n.date, game.week_no, JSON.stringify(questions), n.date, JSON.stringify(gameOpts(game)));
  });
  P.send(players.map((p) => p.id), {
    title: 'Extrarunde startet! 🎲', body: `Beide sind dabei: ${cfg.EXTRA_QUESTIONS} Extra-Fragen bis ${hh(cfg.PAYOUT_HOUR)} Uhr.`,
    url: gameUrl(game, `/extra/${n.date}`), tag: `extra-${game.code}-${n.date}`,
  });
  return { status: 'started' };
}

// Status der Extrarunde für die Ansicht
function extraView(game, me) {
  const n = T.now();
  const offer = getExtraOffer(game, n.date);
  const round = getDay(game.id, n.date, 'extra');
  if (!offer && !round) return null;
  const todayPaid = !!getDay(game.id, n.date, 'day')?.paid;
  const players = gamePlayers(game.id);
  return {
    date: n.date, questions: cfg.EXTRA_QUESTIONS, deadline: cfg.PAYOUT_HOUR,
    status: round ? (round.paid ? 'paid' : extraOpen(round, n) ? 'open' : 'closed') : offer.declinedBy ? 'declined' : isAfterPayout(n) || todayPaid ? 'expired' : 'offer',
    declinedBy: offer && offer.declinedBy ? players.find((p) => p.id === offer.declinedBy)?.name || '?' : null,
    accepted: offer ? offer.ok.includes(me.id) : false,
    waitingFor: offer ? players.filter((p) => !offer.ok.includes(p.id)).map((p) => p.name) : [],
    finished: round ? finishedRound(round, me.id) : false,
  };
}

// ---------- 50:50-Joker ----------

const jokersOf = (dayId, playerId) =>
  db.prepare('SELECT idx, removed FROM jokers WHERE day_id = ? AND player_id = ?').all(dayId, playerId)
    .map((j) => ({ idx: j.idx, removed: JSON.parse(j.removed) }));

function useJoker(game, player, idx, date, kind, round) {
  const day = playableDay(game, date, kind, round);
  if (!Number.isInteger(idx) || idx < 0 || idx >= day.questions.length) throw httpError(400, 'Ungültige Frage.');
  if (answerRows(day.id, player.id)[idx]) throw httpError(409, 'Diese Frage ist schon beantwortet.');
  if (!opensOf(day.id, player.id)[idx]) throw httpError(409, 'Bitte die Frage zuerst aufdecken.');
  const qq = day.questions[idx];
  if (qq.type === 'order' || qq.options.length < 4) throw httpError(409, 'Bei dieser Frage gibt es keinen 50:50-Joker.');
  const used = jokersOf(day.id, player.id);
  if (used.some((j) => j.idx === idx)) return used.find((j) => j.idx === idx);
  const allowed = dayOpts(day).jokers;
  if (!allowed) throw httpError(409, 'Joker sind in dieser Runde ausgeschaltet.');
  if (used.length >= allowed) throw httpError(409, allowed > 1 ? 'Deine Joker für diese Runde sind verbraucht.' : 'Dein Joker für diese Runde ist schon verbraucht.');

  const q = day.questions[idx];
  const wrong = q.options.map((_, i) => i).filter((i) => i !== q.answer);
  const removed = shuffle(wrong).slice(0, Math.max(0, q.options.length - 2)).sort();
  db.prepare('INSERT INTO jokers (day_id, player_id, idx, removed) VALUES (?, ?, ?, ?)')
    .run(day.id, player.id, idx, JSON.stringify(removed));
  return { idx, removed };
}

// idx -> gegebene Antwort (Index bzw. Reihenfolge)
function answersOf(dayId, playerId, questions) {
  const rows = answerRows(dayId, playerId);
  const out = {};
  for (const [i, a] of Object.entries(rows)) out[i] = questions ? shownAnswer(questions[i] || {}, a) : (a.value || a.choice);
  return out;
}

// ---------- Auszahlung ----------

// Punkte eines Spielers für eine Runde berechnen
function scoreRound(day, playerId, duelPts = 0) {
  const rows = answerRows(day.id, playerId);
  const opens = opensOf(day.id, playerId);
  const total = day.questions.length;
  const opt = dayOpts(day);
  let correct = 0, base = 0, tempo = 0, tempoCount = 0, stakeNet = 0, stakeWon = 0, stakeLost = 0, reveal = 0, revealCount = 0;
  day.questions.forEach((q, i) => {
    const a = rows[i];
    const ok = isCorrect(q, a);
    const stake = (a ? a.stake : opens[i]?.stake) || 0;
    if (ok) {
      correct++; base += cfg.POINTS_PER_CORRECT;
      if (isFast(opt, a, q)) { tempo += cfg.TEMPO_BONUS; tempoCount++; }
      const rb = revealBonus(opt, q, a);
      if (rb) { reveal += rb; revealCount++; }
    }
    if (stake) { if (ok) { stakeNet += stake; stakeWon += stake; } else { stakeNet -= stake; stakeLost += stake; } }
  });
  const perfect = correct === total && total > 0 ? cfg.PERFECT_DAY_BONUS : 0;
  const points = base + perfect + tempo + reveal + stakeNet + duelPts;
  return { correct, total, base, perfect, tempo, tempoCount, reveal, revealCount, stakeNet, stakeWon, stakeLost, duel: duelPts, points };
}

// Duell: wer am nächsten dran ist, bekommt DUEL_POINTS (bei Gleichstand geteilt)
function duelResult(day, players) {
  if (!day.duel) return { points: {}, winners: [], values: {} };
  const values = duelOf(day.id);
  const ids = players.map((p) => p.id).filter((id) => values[id] !== undefined);
  if (!ids.length) return { points: {}, winners: [], values };
  const dist = (id) => Math.abs(values[id] - day.duel.answer);
  const best = Math.min(...ids.map(dist));
  const winners = ids.filter((id) => Math.abs(dist(id) - best) < 1e-9);
  const each = Math.round(cfg.DUEL_POINTS / winners.length);
  const points = {};
  winners.forEach((id) => (points[id] = each));
  return { points, winners, values };
}

function payoutDay(day) {
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(day.game_id);
  const players = gamePlayers(day.game_id);
  const summary = [];
  const kindName = day.kind === 'extra' ? 'Extrarunde' : day.kind === 'round' ? 'Runde' : day.replay ? 'Nachholrunde' : 'Tagesrunde';
  const book = (pid, amount, reason) => amount && db.prepare('INSERT INTO ledger (game_id, player_id, amount, reason, ref) VALUES (?, ?, ?, ?, ?)')
    .run(day.game_id, pid, amount, reason, day.date);

  tx(() => {
    const fresh = db.prepare('SELECT paid FROM days WHERE id = ?').get(day.id);
    if (fresh.paid) return;
    const duel = duelResult(day, players);
    for (const p of players) {
      const r = scoreRound(day, p.id, duel.points[p.id] || 0);
      db.prepare('INSERT OR REPLACE INTO results (day_id, player_id, correct, total, points, detail) VALUES (?, ?, ?, ?, ?, ?)')
        .run(day.id, p.id, r.correct, r.total, r.points, JSON.stringify(r));
      book(p.id, r.base + r.perfect, `${kindName}: ${r.correct}/${r.total} richtig${r.perfect ? ' (inkl. Perfekt-Bonus)' : ''}`);
      book(p.id, r.tempo, `Tempo-Bonus: ${r.tempoCount}× unter ${cfg.TEMPO_SECONDS} s`);
      book(p.id, r.reveal, `Bilderrätsel-Bonus: ${r.revealCount}× schnell erkannt`);
      book(p.id, r.stakeNet, `Einsätze: +${r.stakeWon} gewonnen, −${r.stakeLost} verloren`);
      book(p.id, r.duel, duel.winners.length > 1 ? 'Duell-Frage: Gleichstand' : 'Duell-Frage gewonnen');
      summary.push({ id: p.id, name: p.name, ...r, balance: p.balance + r.points });
    }
    db.prepare('UPDATE days SET paid = 1 WHERE id = ?').run(day.id);
  });

  console.log(`[Auszahlung] ${game.code} ${day.date} ${day.kind}:`, summary.map((s) => `${s.name} ${s.correct}/${s.total} ${s.points >= 0 ? '+' : ''}${s.points}`).join(', '));
  if (summary.length) notify({ type: 'payout', game: game.name, code: game.code, date: day.date, kind: day.kind,
    results: summary.map((x) => ({ name: x.name, correct: x.correct, total: x.total, points: x.points, balance: x.balance })) });
  return { game, day, summary };
}

// Eine Push-Nachricht pro Spiel und Spieler mit allen gerade ausgezahlten Runden
function pushPayouts(paid) {
  const byGame = {};
  for (const r of paid) if (r && r.summary.length) (byGame[r.game.id] = byGame[r.game.id] || []).push(r);
  for (const list of Object.values(byGame)) {
    const game = list[0].game;
    for (const me of list[0].summary) {
      const lines = list.map(({ day, summary }) => {
        const mine = summary.find((x) => x.id === me.id);
        const others = summary.filter((x) => x.id !== me.id).map((x) => `${x.name} ${x.correct}/${x.total}`).join(', ');
        const pts = mine ? `${mine.points >= 0 ? '+' : ''}${mine.points} P` : '';
        return `${roundName(day)}: Du ${mine ? `${mine.correct}/${mine.total} (${pts})` : '–'}${others ? ` · ${others}` : ''}`;
      });
      P.send([me.id], { title: 'Kassensturz! 💰 Die Auflösung ist da', body: lines.join('\n'), url: gameUrl(game), tag: `payout-${game.code}` });
    }
  }
}

// Morgens: „Neue Tagesrunde“ an alle, die heute noch nicht gespielt haben
function morningPush(n) {
  const start = Math.max(cfg.MORNING_HOUR, cfg.OPEN_HOUR);
  if (n.hour < start || isAfterPayout(n)) return;
  for (const g of db.prepare("SELECT * FROM games WHERE week_start <= ? AND play_mode <> 'sofort'").all(n.date)) {
    if (!P.once(g.id, `morning:${n.date}`)) continue;
    const players = gamePlayers(g.id);
    const day = getDay(g.id, n.date, 'day');
    const todo = players.filter((p) => !day || !finishedRound(day, p.id)).map((p) => p.id);
    P.send(todo, {
      title: 'Neue Tagesrunde ☀️', body: `${g.per_day} neue Fragen in „${g.name}“ warten auf dich. Auszahlung um ${hh(cfg.PAYOUT_HOUR)} Uhr.`,
      url: `/#/g/${g.code}`, tag: `morning-${g.code}`,
    });
  }
}

// Abends: Erinnerung an alle, die die Tagesrunde noch nicht gespielt haben
function reminderPush(n) {
  if (n.hour < cfg.REMINDER_HOUR || isAfterPayout(n)) return;
  for (const g of db.prepare("SELECT * FROM games WHERE week_start <= ? AND play_mode <> 'sofort'").all(n.date)) {
    if (!P.once(g.id, `reminder:${n.date}`)) continue;
    const players = gamePlayers(g.id);
    const day = getDay(g.id, n.date, 'day');
    const done = players.filter((p) => day && roundComplete(day, p.id));
    for (const p of players.filter((x) => !done.includes(x))) {
      const partner = done.find((x) => x.id !== p.id);
      const left = cfg.PAYOUT_HOUR - n.hour;
      P.send([p.id], {
        title: '⏰ Deine Tagesrunde wartet',
        body: `${partner ? `${partner.name} hat schon gespielt. ` : ''}Noch ${left} ${left === 1 ? 'Stunde' : 'Stunden'} bis zur Auszahlung um ${hh(cfg.PAYOUT_HOUR)} Uhr.`,
        url: `/#/g/${g.code}`, tag: `reminder-${g.code}`,
      });
    }
  }
}

// ---------- Tag wiederholen / streichen (mit Zustimmung aller Mitspieler) ----------
//
// replay: Punkte des Tages werden storniert, es gibt neue Fragen als Nachholrunde bis zur nächsten Auszahlung.
//         Funktioniert auch für Tage, an denen gar nicht gespielt wurde (z. B. Server war aus).
// void:   Punkte des Tages werden storniert, der Tag zählt nicht.

const ACTIONS = { replay: 'wiederholen', void: 'streichen' };

function checkActionable(game, date, type) {
  const n = T.now();
  if (!ACTIONS[type]) throw httpError(400, 'Unbekannte Aktion.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Ungültiges Datum.');
  const end = T.addDays(game.week_start, cfg.WEEK_DAYS - 1);
  if (date < game.week_start || date > end) throw httpError(409, 'Nur Tage der laufenden Woche können geändert werden.');
  const d = getDay(game.id, date);
  if (date > n.date || (date === n.date && !(d && d.paid))) throw httpError(409, 'Die Runde läuft noch – das geht erst nach der Auszahlung.');
  if (d && !d.paid) throw httpError(409, 'Für diesen Tag läuft schon eine Nachholrunde.');
  if (d && d.voided && type === 'void') throw httpError(409, 'Der Tag ist schon gestrichen.');
  if (!d && type === 'void') throw httpError(409, 'An diesem Tag gibt es keine Punkte zu streichen.');
  if (type === 'replay' && date === end && n.date === end && isAfterPayout(n)) throw httpError(409, 'Die Woche ist schon abgerechnet.');
  return d;
}

function requestDayAction(game, player, date, type) {
  checkActionable(game, date, type);
  if (getRequest(game, date)) throw httpError(409, 'Für diesen Tag gibt es schon eine offene Anfrage.');
  const req = { type, by: player.id, at: new Date().toISOString(), ok: [player.id] };
  saveRequest(game, date, req);
  P.send(gamePlayers(game.id).filter((p) => p.id !== player.id).map((p) => p.id), {
    title: `${player.name} möchte einen Tag ${ACTIONS[type]}`, body: `${fmtDe(date)} ${ACTIONS[type]} – stimmst du zu?`,
    url: gameUrl(game), tag: `req-${game.code}-${date}`,
  });
  notify({ type: 'request', game: game.name, code: game.code, date, action: type, by: player.name });
  return applyIfAgreed(game, date, req);
}

function getRequest(game, date) {
  const r = db.prepare('SELECT data FROM day_requests WHERE game_id = ? AND date = ?').get(game.id, date);
  return r ? JSON.parse(r.data) : null;
}

function saveRequest(game, date, req) {
  if (req) db.prepare('INSERT OR REPLACE INTO day_requests (game_id, date, data) VALUES (?, ?, ?)').run(game.id, date, JSON.stringify(req));
  else db.prepare('DELETE FROM day_requests WHERE game_id = ? AND date = ?').run(game.id, date);
}

function answerDayRequest(game, player, date, accept) {
  const req = getRequest(game, date);
  if (!req) throw httpError(404, 'Keine offene Anfrage für diesen Tag.');
  if (!accept) { saveRequest(game, date, null); return { status: 'rejected' }; }
  if (!req.ok.includes(player.id)) req.ok.push(player.id);
  saveRequest(game, date, req);
  return applyIfAgreed(game, date, req);
}

function applyIfAgreed(game, date, req) {
  const ids = gamePlayers(game.id).map((p) => p.id);
  if (!ids.every((id) => req.ok.includes(id))) return { status: 'pending' };
  try { checkActionable(game, date, req.type); } catch (e) { saveRequest(game, date, null); throw e; }
  const n = T.now();
  const players = gamePlayers(game.id);
  let d = getDay(game.id, date);

  tx(() => {
    if (d) {
      // Punkte stornieren und alten Stand archivieren
      const results = db.prepare('SELECT player_id, correct, total, points FROM results WHERE day_id = ?').all(d.id);
      for (const r of results) {
        if (r.points !== 0) {
          db.prepare('INSERT INTO ledger (game_id, player_id, amount, reason, ref) VALUES (?, ?, ?, ?, ?)')
            .run(game.id, r.player_id, -r.points, req.type === 'void' ? 'Storno: Tag gestrichen' : 'Storno: Tag wird wiederholt', date);
        }
      }
      d.history.push({
        at: new Date().toISOString(), action: req.type, by: req.by,
        questions: d.questions, results,
        answers: db.prepare('SELECT player_id, idx, choice FROM answers WHERE day_id = ?').all(d.id),
        jokers: db.prepare('SELECT player_id, idx, removed FROM jokers WHERE day_id = ?').all(d.id),
        duel: d.duel, duelAnswers: db.prepare('SELECT player_id, value FROM duel_answers WHERE day_id = ?').all(d.id),
      });
      ['results', 'answers', 'jokers', 'opens', 'duel_answers'].forEach((t) => db.prepare(`DELETE FROM ${t} WHERE day_id = ?`).run(d.id));
    }

    if (req.type === 'void') {
      db.prepare('UPDATE days SET voided = 1, history = ? WHERE id = ?').run(JSON.stringify(d.history), d.id);
    } else {
      const due = freshStart(n); // spielbar bis zur nächsten Auszahlung
      if (d) {
        const { genre, questions } = newQuestions(game, date);
        const duel = newDuel(game);
        db.prepare(`UPDATE days SET questions = ?, genre = ?, paid = 0, voided = 0, replay = replay + 1,
          due_date = ?, history = ?, duel = ? WHERE id = ?`)
          .run(JSON.stringify(questions), genre, due, JSON.stringify(d.history), duel ? JSON.stringify(duel) : null, d.id);
      } else {
        const { genre, questions } = newQuestions(game, date);
        const duel = newDuel(game);
        db.prepare('INSERT INTO days (game_id, date, week_no, genre, questions, due_date, replay, duel) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
          .run(game.id, date, game.week_no, genre, JSON.stringify(questions), due, duel ? JSON.stringify(duel) : null);
      }
    }
  });
  saveRequest(game, date, null);
  console.log(`[Tag] ${game.code} ${date}: ${ACTIONS[req.type]} (von allen bestätigt)`);
  P.send(players.map((p) => p.id), req.type === 'void'
    ? { title: 'Tag gestrichen', body: `${fmtDe(date)} zählt nicht, die Punkte wurden zurückgebucht.`, url: gameUrl(game, '/woche'), tag: `req-${game.code}-${date}` }
    : { title: 'Nachholrunde ist offen 🔁', body: `Neue Fragen für ${fmtDe(date)} – spielbar bis zur nächsten Auszahlung.`, url: gameUrl(game, `/tag/${date}`), tag: `req-${game.code}-${date}` });
  notify({ type: req.type === 'void' ? 'day_voided' : 'day_replay', game: game.name, code: game.code, date,
    players: players.map((p) => p.name) });
  return { status: req.type === 'void' ? 'voided' : 'replay' };
}

// Woche abschließen, wenn der letzte Tag ausgezahlt ist
function closeWeekIfDue(game) {
  const n = T.now();
  const end = T.addDays(game.week_start, cfg.WEEK_DAYS - 1);
  if (!(n.date > end || (n.date === end && isAfterPayout(n) && !isSofort(game)))) return false;

  const played = db.prepare('SELECT COUNT(*) AS c FROM days WHERE game_id = ? AND week_no = ?').get(game.id, game.week_no).c;
  if (!played) {
    // Niemand hat gespielt: Woche einfach neu starten, ohne Archiv-Eintrag
    db.prepare('UPDATE games SET week_start = ? WHERE id = ?').run(isSofort(game) ? n.date : freshStart(n), game.id);
    return true;
  }

  const players = gamePlayers(game.id);
  const scores = {};
  players.forEach((p) => (scores[p.id] = 0));
  db.prepare(`SELECT r.player_id, SUM(r.points) AS pts FROM results r JOIN days d ON d.id = r.day_id
    WHERE d.game_id = ? AND d.week_no = ? GROUP BY r.player_id`).all(game.id, game.week_no)
    .forEach((r) => (scores[r.player_id] = r.pts));
  const max = Math.max(0, ...Object.values(scores));
  const winners = max > 0 ? Object.keys(scores).filter((id) => scores[id] === max).map(Number) : [];

  let next = T.addDays(end, 1);
  if (next < n.date) next = isSofort(game) ? n.date : freshStart(n); // lange Pause -> ab heute/morgen neu

  tx(() => {
    db.prepare('INSERT OR IGNORE INTO weeks (game_id, week_no, start_date, end_date, scores, winners) VALUES (?, ?, ?, ?, ?, ?)')
      .run(game.id, game.week_no, game.week_start, end, JSON.stringify(scores), JSON.stringify(winners));
    for (const id of winners) {
      db.prepare('INSERT INTO ledger (game_id, player_id, amount, reason, ref) VALUES (?, ?, ?, ?, ?)')
        .run(game.id, id, cfg.WEEK_WIN_BONUS, winners.length > 1 ? `Wochensieg (geteilt), Woche ${game.week_no}` : `Wochensieg, Woche ${game.week_no}`, `W${game.week_no}`);
    }
    db.prepare('UPDATE games SET week_no = week_no + 1, week_start = ? WHERE id = ?').run(next, game.id);
    // Sofort-Modus: eine noch laufende Runde zählt für die neue Woche
    if (isSofort(game)) db.prepare('UPDATE days SET week_no = ? WHERE game_id = ? AND week_no = ? AND paid = 0').run(game.week_no + 1, game.id, game.week_no);
    if (game.theme_mode) {
      db.prepare('UPDATE games SET week_theme = NULL, theme_chooser = ? WHERE id = ?').run(winners.length === 1 ? winners[0] : null, game.id);
    }
  });
  if (game.theme_mode) {
    const ids = winners.length === 1 ? winners : players.map((p) => p.id);
    P.send(ids, { title: winners.length === 1 ? '🏆 Wochensieg! Wähle das neue Thema' : 'Neue Themenwoche – wählt ein Thema',
      body: 'Unter „Woche“ legst du das Genre der nächsten Woche fest. Ohne Wahl entscheidet der Zufall.',
      url: gameUrl(game, '/woche'), tag: `theme-${game.code}` });
  }

  const names = players.filter((p) => winners.includes(p.id)).map((p) => p.name);
  console.log(`[Woche] ${game.code} Woche ${game.week_no} beendet. Sieger: ${names.join(', ') || '–'}`);
  notify({ type: 'week', game: game.name, code: game.code, week: game.week_no, winners: names,
    scores: players.map((p) => ({ name: p.name, points: scores[p.id] })) });
  return true;
}

// Läuft jede Minute (und bei Bedarf). force = heutige Runden sofort auszahlen (Admin/Test).
function tick(force = false) {
  const n = T.now();
  const due = db.prepare("SELECT d.* FROM days d JOIN games g ON g.id = d.game_id WHERE d.paid = 0 AND g.play_mode <> 'sofort'").all().filter((d) =>
    dueOf(d) < n.date || (dueOf(d) === n.date && (isAfterPayout(n) || force)));
  const paid = [];
  for (const d of due) {
    parseDay(d);
    try { paid.push(payoutDay(d)); } catch (e) { console.error('[Auszahlung] Fehler', e); }
  }
  try { pushPayouts(paid); } catch (e) { console.error('[Push]', e); }
  try { morningPush(n); } catch (e) { console.error('[Push]', e); }
  try { reminderPush(n); } catch (e) { console.error('[Push]', e); }
  if (paid.length) { try { require('./stats').awardAll(paid.map((r) => r && r.game.id)); } catch (e) { console.error('[Abzeichen]', e); } }
  if (n.hour >= cfg.BACKUP_HOUR && P.once(0, `backup:${n.date}`)) {
    require('./backup').run().catch((e) => console.error('[Backup]', e.message));
  }
  for (const g of db.prepare('SELECT * FROM games').all()) {
    g.genres = JSON.parse(g.genres);
    let guard = 0;
    try { while (guard++ < 60 && closeWeekIfDue(getGame(g.code))); } catch (e) { console.error('[Woche] Fehler', e); }
  }
}

// ---------- Ansichten für die API ----------

function overview(game, me) {
  const players = gamePlayers(game.id);
  const weekEnd = T.addDays(game.week_start, cfg.WEEK_DAYS - 1);
  const n = T.now();

  const weekScores = {};
  players.forEach((p) => (weekScores[p.id] = 0));
  db.prepare(`SELECT r.player_id, SUM(r.points) AS pts FROM results r JOIN days d ON d.id = r.day_id
    WHERE d.game_id = ? AND d.week_no = ? GROUP BY r.player_id`).all(game.id, game.week_no)
    .forEach((r) => (weekScores[r.player_id] = r.pts));

  const days = db.prepare('SELECT * FROM days WHERE game_id = ? ORDER BY date DESC, id DESC LIMIT 80').all(game.id)
    .map(parseDay).map((d) => ({
      id: d.id, seq: d.seq, date: d.date, kind: d.kind, week: d.week_no, genre: d.genre, paid: !!d.paid, voided: !!d.voided, replay: d.replay,
      due: dueOf(d), replayOpen: replayOpen(d, n),
      results: d.paid ? db.prepare('SELECT player_id AS id, correct, total, points FROM results WHERE day_id = ?').all(d.id) : [],
    }));

  // Offene Anfragen (Wiederholen/Streichen) für die laufende Woche
  const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
  const weekEndDate = T.addDays(game.week_start, cfg.WEEK_DAYS - 1);
  // Anfragen aus vergangenen Wochen verfallen
  db.prepare('DELETE FROM day_requests WHERE game_id = ? AND (date < ? OR date > ?)').run(game.id, game.week_start, weekEndDate);
  const requests = db.prepare('SELECT date, data FROM day_requests WHERE game_id = ?').all(game.id)
    .map((r) => ({ date: r.date, ...JSON.parse(r.data) }));
  const reqView = requests.map((r) => ({
    date: r.date, type: r.type, by: r.by, byName: names[r.by] || '?', mine: r.by === me.id,
    needMe: !r.ok.includes(me.id), waitingFor: players.filter((p) => !r.ok.includes(p.id)).map((p) => p.name),
  })).sort((a, b) => a.date.localeCompare(b.date));

  const weeks = db.prepare('SELECT * FROM weeks WHERE game_id = ? ORDER BY week_no DESC').all(game.id)
    .map((w) => ({ week: w.week_no, start: w.start_date, end: w.end_date, scores: JSON.parse(w.scores), winners: JSON.parse(w.winners) }));

  return {
    code: game.code, name: game.name, genres: game.genres, mode: game.mode, perDay: game.per_day, options: gameOpts(game),
    playMode: isSofort(game) ? 'sofort' : 'abend', status: statusOf(game, me), votes: votesView(game, me),
    canReveal: !isSofort(game) && revealable(game).length > 0,
    difficulty: normDifficulty(game.difficulty),
    isOwner: game.owner_id === me.id, maxPlayers: cfg.MAX_PLAYERS, publicUrl: cfg.PUBLIC_URL,
    week: { no: game.week_no, start: game.week_start, end: weekEnd, length: cfg.WEEK_DAYS,
      day: n.date < game.week_start ? 0 : T.diffDays(game.week_start, n.date) + 1 },
    players: players.map((p) => ({ ...p, week: weekScores[p.id] || 0, me: p.id === me.id })),
    days, weeks, requests: reqView, today: n.date, afterPayout: isAfterPayout(n),
    extra: (maybeOfferExtra(game, getDay(game.id, n.date, 'day'), players), extraView(game, me)), push: P.countFor(me.id) > 0,
    rules: { perCorrect: cfg.POINTS_PER_CORRECT, perfectBonus: cfg.PERFECT_DAY_BONUS, weekBonus: cfg.WEEK_WIN_BONUS, payoutHour: cfg.PAYOUT_HOUR,
      extraBefore: cfg.EXTRA_BEFORE_HOUR, extraQuestions: cfg.EXTRA_QUESTIONS, maxStake: cfg.MAX_STAKE,
      tempoSeconds: cfg.TEMPO_SECONDS, tempoBonus: cfg.TEMPO_BONUS, revealSeconds: cfg.REVEAL_SECONDS, revealMax: cfg.REVEAL_MAX_BONUS, duelPoints: cfg.DUEL_POINTS, reminderHour: cfg.REMINDER_HOUR },
    theme: themeView(game, me, players),
    msUntilPayout: T.msUntilHour(cfg.PAYOUT_HOUR),
  };
}

function dayView(game, me, date, st, kind = 'day') {
  const day = st ? st.day : getDay(game.id, date, kind);
  if (!st && (replayOpen(day) || extraOpen(day))) st = { state: 'open', date, day };
  const base = { state: st ? st.state : day ? (day.paid ? 'paid' : 'pending') : 'none', date,
    round: day ? day.id : null, seq: day ? day.seq : 0, playMode: isSofort(game) ? 'sofort' : 'abend',
    kind: day ? day.kind : kind, replay: day ? day.replay : 0, voided: day ? !!day.voided : false, due: day ? dueOf(day) : date,
    msUntilPayout: T.msUntilHour(cfg.PAYOUT_HOUR), payoutHour: cfg.PAYOUT_HOUR };
  if (!day) return base;

  const players = gamePlayers(game.id);
  const reveal = !!day.paid;
  const rows = answerRows(day.id, me.id);
  const opens = opensOf(day.id, me.id);
  const myJokers = jokersOf(day.id, me.id);
  const now = Date.now();
  const opt = dayOpts(day);

  const view = {
    ...base, genre: day.genre, week: day.week_no,
    questions: day.questions.map((q, i) => {
      const a = rows[i];
      const o = opens[i];
      const visible = reveal || !!o || !!a;
      const item = { type: q.type, genre: q.genre, level: q.level || 2, opened: !!o, answered: !!a,
        stake: a ? a.stake : o ? o.stake : 0, mine: shownAnswer(q, a) };
      if (!visible) return item; // Frage bleibt bis zum Aufdecken verborgen
      Object.assign(item, { q: q.q, image: q.image || null,
        removed: myJokers.find((j) => j.idx === i)?.removed || [] });
      if (q.type === 'order') item.items = q.items; else item.options = q.options;
      if (o && !a) item.elapsed = now - o.opened_at;
      if (a) item.fast = isFast(opt, a, q);
      if (reveal) Object.assign(item, { id: q.id, answer: q.answer, explain: q.explain || '', correct: isCorrect(q, a) });
      return item;
    }),
    jokers: { total: opt.jokers, left: Math.max(0, opt.jokers - myJokers.length) },
    stake: { enabled: opt.stakes, steps: opt.stakes ? stakeSteps() : [0], available: stakeAvailable(game, me.id) },
    tempo: opt.tempo ? { seconds: cfg.TEMPO_SECONDS, bonus: cfg.TEMPO_BONUS } : null,
    reveal: opt.reveal ? { seconds: cfg.REVEAL_SECONDS, max: cfg.REVEAL_MAX_BONUS } : null,
    options: opt,
    progress: players.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, me: p.id === me.id,
      answered: db.prepare('SELECT COUNT(*) AS c FROM answers WHERE day_id = ? AND player_id = ?').get(day.id, p.id).c,
      total: day.questions.length, done: roundComplete(day, p.id),
    })),
  };

  if (day.duel) {
    const values = duelOf(day.id);
    view.duel = { q: day.duel.q, unit: day.duel.unit, points: cfg.DUEL_POINTS, mine: values[me.id] ?? null };
    if (reveal) {
      const res = duelResult(day, players);
      Object.assign(view.duel, { id: day.duel.id, answer: day.duel.answer, explain: day.duel.explain,
        guesses: players.map((p) => ({ id: p.id, name: p.name, me: p.id === me.id, value: values[p.id] ?? null,
          won: res.winners.includes(p.id) })) });
    }
  }

  if (reveal) {
    view.results = players.map((p) => {
      const r = db.prepare('SELECT correct, total, points, detail FROM results WHERE day_id = ? AND player_id = ?').get(day.id, p.id)
        || { correct: 0, total: day.questions.length, points: 0, detail: null };
      const pr = answerRows(day.id, p.id);
      return { id: p.id, name: p.name, avatar: p.avatar, me: p.id === me.id,
        correct: r.correct, total: r.total, points: r.points, detail: r.detail ? JSON.parse(r.detail) : null,
        answers: Object.fromEntries(Object.entries(pr).map(([i, a]) => [i, shownAnswer(day.questions[i], a)])),
        stakes: Object.fromEntries(Object.entries(pr).map(([i, a]) => [i, a.stake])),
        fast: Object.entries(pr).filter(([i, a]) => isCorrect(day.questions[i], a) && isFast(opt, a, day.questions[i])).map(([i]) => +i),
        revealPts: Object.fromEntries(Object.entries(pr).filter(([i, a]) => isCorrect(day.questions[i], a)).map(([i, a]) => [i, revealBonus(opt, day.questions[i], a)]).filter(([, v]) => v)),
        jokers: jokersOf(day.id, p.id).map((j) => j.idx) };
    });
  }
  return view;
}

// Sofort-Modus: aktuelle Runde oder (wenn keine offen ist) die letzte Auflösung
function playView(game, me) {
  closeWeekIfDue(game);
  game = getGame(game.code);
  const cur = openRounds(game)[0];
  if (cur) return dayView(game, me, cur.date, { state: 'open', date: cur.date, day: cur });
  const last = parseDay(db.prepare('SELECT * FROM days WHERE game_id = ? AND paid = 1 AND voided = 0 ORDER BY id DESC LIMIT 1').get(game.id));
  const v = last ? dayView(game, me, last.date, { state: 'paid', date: last.date, day: last }) : { state: 'none', playMode: 'sofort' };
  return { ...v, idle: true, roundsThisWeek: db.prepare('SELECT COUNT(*) AS c FROM days WHERE game_id = ? AND week_no = ? AND paid = 1').get(game.id, game.week_no).c };
}

// Einzelne Runde über ihre ID (Sofort-Runden in der Wochenübersicht)
function roundView(game, me, id) {
  const d = dayById(game.id, id);
  if (!d) throw httpError(404, 'Diese Runde gibt es nicht.');
  const open = !d.paid && (isSofort(game) || replayOpen(d) || extraOpen(d));
  if (!d.paid && !open) throw httpError(403, `Die Auflösung gibt es erst um ${cfg.PAYOUT_HOUR}:00 Uhr.`);
  return dayView(game, me, d.date, { state: d.paid ? 'paid' : 'open', date: d.date, day: d });
}

const ledgerOf = (gameId, playerId) => db.prepare(
  'SELECT amount, reason, ref, created_at FROM ledger WHERE game_id = ? AND player_id = ? ORDER BY id DESC LIMIT 200').all(gameId, playerId);

// ---------- Sonstiges ----------

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function notify(payload) {
  if (!cfg.WEBHOOK_URL) return;
  fetch(cfg.WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    .catch((e) => console.error('[Webhook] fehlgeschlagen:', e.message));
}

module.exports = {
  snapshot, DIFFICULTIES, normDifficulty, weightedOrder, shuffle,
  createPlayer, playerByToken, createGame, getGame, joinGame, isMember, gamesOfPlayer,
  openQuestion, answerDuel, stakeAvailable, bank, loadOverrides, gamePlayers, getDay, isCorrect, answerRows,
  updateSettings, renamePlayer, setAvatar, clearAvatar, AVATAR_DIR, useJoker, requestDayAction, answerDayRequest, answerExtra,
  todayState, answer, tick, overview, dayView, ledgerOf, httpError,
  dayById, isSofort, startRound, requestVote, answerVote, nudge, playView, roundView, statusOf,
};
