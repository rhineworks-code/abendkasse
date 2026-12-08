// Zentrale Einstellungen – alles per Umgebungsvariable überschreibbar
const int = (v, d) => (v !== undefined && v !== '' && !isNaN(+v) ? +v : d);

module.exports = {
  PORT: int(process.env.PORT, 8084),
  DATA_DIR: process.env.DATA_DIR || '/data',
  TZ: process.env.GAME_TZ || process.env.TZ || 'Europe/Berlin',

  PAYOUT_HOUR: int(process.env.PAYOUT_HOUR, 20),        // Auszahlung um 20:00
  OPEN_HOUR: int(process.env.OPEN_HOUR, 0),             // ab wann die Tagesfragen offen sind
  QUESTIONS_PER_DAY: int(process.env.QUESTIONS_PER_DAY, 10),
  JOKERS_PER_DAY: int(process.env.JOKERS_PER_DAY, 1),   // 50:50-Joker pro Spieler und Tag
  WEEK_DAYS: int(process.env.WEEK_DAYS, 7),

  POINTS_PER_CORRECT: int(process.env.POINTS_PER_CORRECT, 10),
  PERFECT_DAY_BONUS: int(process.env.PERFECT_DAY_BONUS, 20),
  WEEK_WIN_BONUS: int(process.env.WEEK_WIN_BONUS, 100),
  MAX_PLAYERS: int(process.env.MAX_PLAYERS, 2),

  PUBLIC_URL: process.env.PUBLIC_URL || '',             // z. B. https://quiz.deinedomain.de – für Einladungslinks
  MORNING_HOUR: int(process.env.MORNING_HOUR, 6),       // Push „Neue Tagesrunde“ ab dieser Stunde
  EXTRA_BEFORE_HOUR: int(process.env.EXTRA_BEFORE_HOUR, 15), // Extrarunde, wenn alle vor dieser Stunde fertig sind
  EXTRA_QUESTIONS: int(process.env.EXTRA_QUESTIONS, 5),
  VAPID_SUBJECT: process.env.VAPID_SUBJECT || 'mailto:abendkasse@example.com',

  MAX_STAKE: int(process.env.MAX_STAKE, 30),             // Einsatz pro Frage: 0 bis MAX_STAKE
  STAKE_STEP: int(process.env.STAKE_STEP, 10),
  TEMPO_SECONDS: int(process.env.TEMPO_SECONDS, 10),     // richtig innerhalb dieser Zeit -> Tempo-Bonus
  TEMPO_BONUS: int(process.env.TEMPO_BONUS, 2),
  // Bildfragen: Bild wird in REVEAL_SECONDS scharf, pro übriger Sekunde gibt es Punkte (bis REVEAL_MAX_BONUS)
  REVEAL_SECONDS: int(process.env.REVEAL_SECONDS, 10),
  REVEAL_MAX_BONUS: int(process.env.REVEAL_MAX_BONUS, 10),
  DUEL_POINTS: int(process.env.DUEL_POINTS, 20),         // Duell-Frage: wer näher dran ist
  REMINDER_HOUR: int(process.env.REMINDER_HOUR, 18),     // Erinnerung, falls noch nicht gespielt
  BACKUP_DIR: process.env.BACKUP_DIR || '/backups',
  BACKUP_HOUR: int(process.env.BACKUP_HOUR, 3),
  BACKUP_KEEP: int(process.env.BACKUP_KEEP, 14),

  // Update aus der App (Watchtower-Updater im selben Docker-Netz)
  UPDATE_REPO: process.env.UPDATE_REPO ?? 'rhineworks-code/abendkasse',
  UPDATE_URL: process.env.UPDATE_URL || 'http://updater:8080',
  UPDATE_TOKEN: process.env.UPDATE_TOKEN || '',
  UPDATE_CHECK_HOURS: int(process.env.UPDATE_CHECK_HOURS, 6),

  ADMIN_TOKEN: process.env.ADMIN_TOKEN || '',
  WEBHOOK_URL: process.env.WEBHOOK_URL || '',           // optional: z. B. Home-Assistant-Webhook
};
