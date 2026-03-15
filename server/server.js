const pikudHaoref = require('pikud-haoref-api');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const Database = require('better-sqlite3');
const webpush = require('web-push');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '../ticme-pwa')));

// ── SQLite ──
const db = new Database(path.join(__dirname, 'chai.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS members (
    groupId TEXT NOT NULL,
    name TEXT NOT NULL,
    photo TEXT,
    updatedAt TEXT,
    online INTEGER DEFAULT 0,
    lastPushSent TEXT,
    message TEXT,
    PRIMARY KEY (groupId, name)
  );
  CREATE TABLE IF NOT EXISTS push_subs (
    groupId TEXT NOT NULL,
    name TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    auth TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (groupId, name)
  );
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    groupId TEXT NOT NULL,
    name TEXT NOT NULL,
    message TEXT,
    confirmedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS groups (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    pingInterval INTEGER DEFAULT 480,
    maxMissed INTEGER DEFAULT 3,
    approvalRequired INTEGER DEFAULT 0,
    createdBy TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_members (
    groupId TEXT NOT NULL,
    name TEXT NOT NULL,
    photo TEXT,
    requestedAt TEXT NOT NULL,
    PRIMARY KEY (groupId, name)
  );
`);

// Safe migration: add message column if missing (older DB)
try { db.exec(`ALTER TABLE members ADD COLUMN message TEXT`); } catch {}

// Cleanup orphaned pending_members on startup (older than 24h)
const orphanedDeleted = db.prepare(
  `DELETE FROM pending_members WHERE requestedAt < datetime('now', '-24 hours')`
).run();
if (orphanedDeleted.changes > 0)
  console.log(`✓ Cleaned ${orphanedDeleted.changes} orphaned pending member(s)`);

const stmtUpsertMember = db.prepare(`
  INSERT INTO members (groupId, name, photo, updatedAt, online, message)
  VALUES (@groupId, @name, @photo, @updatedAt, @online, @message)
  ON CONFLICT(groupId, name) DO UPDATE SET
    photo = COALESCE(@photo, photo),
    updatedAt = COALESCE(@updatedAt, updatedAt),
    online = @online,
    message = COALESCE(@message, message)
`);

const stmtSetOnline    = db.prepare(`UPDATE members SET online = @online WHERE groupId = @groupId AND name = @name`);
const stmtSetUpdatedAt = db.prepare(`UPDATE members SET updatedAt = @updatedAt, message = @message, online = 1 WHERE groupId = @groupId AND name = @name`);
const stmtSetPhoto     = db.prepare(`UPDATE members SET photo = @photo WHERE groupId = @groupId AND name = @name`);
const stmtSetLastPush  = db.prepare(`UPDATE members SET lastPushSent = @lastPushSent WHERE groupId = @groupId AND name = @name`);
const stmtGetMembers   = db.prepare(`SELECT * FROM members WHERE groupId = ?`);
const stmtUpsertSub    = db.prepare(`
  INSERT INTO push_subs (groupId, name, endpoint, auth, p256dh, updatedAt)
  VALUES (@groupId, @name, @endpoint, @auth, @p256dh, @updatedAt)
  ON CONFLICT(groupId, name) DO UPDATE SET
    endpoint = @endpoint, auth = @auth, p256dh = @p256dh, updatedAt = @updatedAt
`);
const stmtDeleteSub    = db.prepare(`DELETE FROM push_subs WHERE endpoint = ?`);
const stmtInsertHistory = db.prepare(`INSERT INTO history (groupId, name, message, confirmedAt) VALUES (@groupId, @name, @message, @confirmedAt)`);
const stmtTrimHistory  = db.prepare(`DELETE FROM history WHERE id NOT IN (SELECT id FROM history WHERE groupId = @groupId AND name = @name ORDER BY id DESC LIMIT 50)`);
const stmtGetHistory   = db.prepare(`SELECT message, confirmedAt FROM history WHERE groupId = @groupId AND name = @name ORDER BY id DESC LIMIT 10`);

const stmtInsertGroup  = db.prepare(`
  INSERT INTO groups (code, name, category, pingInterval, maxMissed, approvalRequired, createdBy, createdAt)
  VALUES (@code, @name, @category, @pingInterval, @maxMissed, @approvalRequired, @createdBy, @createdAt)
`);
const stmtGetGroup     = db.prepare(`SELECT * FROM groups WHERE code = ?`);
const stmtInsertPending = db.prepare(`
  INSERT OR REPLACE INTO pending_members (groupId, name, photo, requestedAt)
  VALUES (@groupId, @name, @photo, @requestedAt)
`);
const stmtDeletePending = db.prepare(`DELETE FROM pending_members WHERE groupId = @groupId AND name = @name`);
const stmtGetPending    = db.prepare(`SELECT * FROM pending_members WHERE groupId = @groupId AND name = @name`);

// ── In-memory cache ──
const groups = {};
// pending socket map: "groupId:name" → socket.id
const pendingSockets = {};

function dbRowToMember(row) {
  return { name: row.name, updatedAt: row.updatedAt, photo: row.photo || null, online: !!row.online, message: row.message || null };
}

for (const row of db.prepare('SELECT * FROM members').all()) {
  if (!groups[row.groupId]) groups[row.groupId] = {};
  groups[row.groupId][row.name] = dbRowToMember(row);
}
console.log('✓ Loaded', db.prepare('SELECT COUNT(*) as c FROM members').get().c, 'members from DB');

// ── VAPID ──
const vapidFile = path.join(__dirname, 'vapid.json');
let vapidKeys;
if (fs.existsSync(vapidFile)) {
  vapidKeys = JSON.parse(fs.readFileSync(vapidFile, 'utf8'));
} else {
  vapidKeys = webpush.generateVAPIDKeys();
  fs.writeFileSync(vapidFile, JSON.stringify(vapidKeys, null, 2));
  console.log('✓ VAPID keys generated →', vapidFile);
}
webpush.setVapidDetails('mailto:chai@localhost', vapidKeys.publicKey, vapidKeys.privateKey);

// ── Helpers ──
function genGroupCode() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getGroupMembers(gid) {
  return stmtGetMembers.all(gid).map(dbRowToMember);
}

function syncMemberToDb(groupId, name, { photo, updatedAt, online, message }) {
  stmtUpsertMember.run({ groupId, name, photo: photo || null, updatedAt: updatedAt || null, online: online ? 1 : 0, message: message || null });
}

// ── Push scheduler (every 30 min) ──
const PUSH_THRESHOLD_MS = 8 * 60 * 60 * 1000;

async function runPushChecks() {
  const now = Date.now();
  const allMembers = db.prepare('SELECT m.*, ps.endpoint, ps.auth, ps.p256dh FROM members m JOIN push_subs ps ON m.groupId = ps.groupId AND m.name = ps.name').all();

  for (const row of allMembers) {
    const lastConfirm = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
    const lastPush    = row.lastPushSent ? new Date(row.lastPushSent).getTime() : 0;
    if (now - lastConfirm < PUSH_THRESHOLD_MS) continue;
    if (lastPush > lastConfirm) continue;

    const hoursAgo = Math.round((now - lastConfirm) / 3600000);
    const body = lastConfirm
      ? `לא אישרת נוכחות מזה ${hoursAgo} שעות. לחץ לאישור.`
      : 'לא אישרת נוכחות מאז שהצטרפת. לחץ לאישור.';

    const subscription = { endpoint: row.endpoint, keys: { auth: row.auth, p256dh: row.p256dh } };
    const payload = JSON.stringify({ title: 'חי — תזכורת נוכחות', body, groupId: row.groupId });

    try {
      await webpush.sendNotification(subscription, payload);
      stmtSetLastPush.run({ lastPushSent: new Date().toISOString(), groupId: row.groupId, name: row.name });
      console.log(`✉ Push sent → ${row.name} (${row.groupId})`);
    } catch (err) {
      if (err.statusCode === 410) {
        stmtDeleteSub.run(row.endpoint);
        console.log(`✗ Removed expired subscription for ${row.name}`);
      }
    }
  }
}

setInterval(runPushChecks, 30 * 60 * 1000);

// ── Pikud HaOref — missile/alert polling ──
let _lastAlertSig = null; // stringified cities to detect changes
let _alertActive   = false;

function pollOref() {
  pikudHaoref.getActiveAlerts((err, alerts) => {
    if (err) return;
    // Only missiles (not drills, not aircraft/earthquake/etc)
    const active = alerts.filter(a => a.type === 'missiles');
    if (active.length > 0) {
      const sig = active.map(a => a.cities.join(',')).join('|');
      if (sig !== _lastAlertSig) {
        _lastAlertSig = sig;
        _alertActive  = true;
        const payload = { cities: active.flatMap(a => a.cities), instructions: active[0].instructions || '' };
        io.emit('red_alert', payload);
        console.log(`🚨 Missile alert → ${active[0].cities.slice(0,3).join(', ')}...`);
        // After 90 seconds — auto-request status from all connected members
        setTimeout(() => {
          if (_alertActive) io.emit('status_request', { reason: 'missile_alert' });
        }, 90000);
      }
    } else if (_alertActive) {
      _alertActive  = false;
      _lastAlertSig = null;
      io.emit('alert_end', {});
      console.log('✓ Missile alert ended');
    }
  });
}

setInterval(pollOref, 3000);

// ── Ping reminder scheduler (1-min master tick) ──
const groupReminderSent = {};
function runGroupReminders() {
  const allGroups = db.prepare('SELECT * FROM groups').all();
  const now = Date.now();
  for (const g of allGroups) {
    const intervalMs = ((g.pingInterval) || 480) * 60 * 1000;
    const lastSent = groupReminderSent[g.code] || 0;
    if (now - lastSent >= intervalMs) {
      groupReminderSent[g.code] = now;
      io.to(g.code).emit('ping_reminder', { groupId: g.code, intervalMinutes: g.pingInterval || 480 });
    }
  }
}
setInterval(runGroupReminders, 60 * 1000);

// ── History trim (hourly batch — off hot path) ──
function runHistoryTrim() {
  const members = db.prepare('SELECT DISTINCT groupId, name FROM history').all();
  for (const { groupId, name } of members) {
    stmtTrimHistory.run({ groupId, name });
  }
}
setInterval(runHistoryTrim, 60 * 60 * 1000);

// ── REST API ──
app.get('/api/new-group', (req, res) => {
  res.json({ code: genGroupCode() });
});

app.post('/api/create-group', (req, res) => {
  const { name, category, pingInterval, maxMissed, approvalRequired, creatorName } = req.body;
  if (!name) return res.status(400).json({ ok: false, error: 'name required' });
  const code = genGroupCode();
  stmtInsertGroup.run({
    code,
    name,
    category: category || null,
    pingInterval: Number(pingInterval) || 480,
    maxMissed: Number(maxMissed) || 3,
    approvalRequired: approvalRequired ? 1 : 0,
    createdBy: creatorName || null,
    createdAt: new Date().toISOString(),
  });
  console.log(`✓ Group created → ${code} "${name}" by ${creatorName || '?'}`);
  res.json({ ok: true, code });
});

app.get('/api/group-settings', (req, res) => {
  const { code } = req.query;
  if (!code) return res.status(400).json({ ok: false });
  const row = stmtGetGroup.get(code);
  if (!row) return res.json({ code, name: null, category: null, pingInterval: 480, maxMissed: 3, approvalRequired: 0, createdBy: null });
  res.json(row);
});

app.post('/api/status', (req, res) => {
  const { groupId, name, photo, updatedAt, message } = req.body;
  if (!groupId || !name) return res.status(400).json({ ok: false });
  if (!groups[groupId]) groups[groupId] = {};
  const existing = groups[groupId][name] || {};
  const member = {
    name,
    updatedAt: updatedAt || new Date().toISOString(),
    photo: photo || existing.photo || null,
    online: true,
    message: message || existing.message || null,
  };
  groups[groupId][name] = member;
  syncMemberToDb(groupId, name, member);
  io.to(groupId).emit('group_update', getGroupMembers(groupId));
  res.json({ ok: true });
});

app.get('/api/group', (req, res) => {
  const { id } = req.query;
  res.json(getGroupMembers(id || ''));
});

app.get('/api/history', (req, res) => {
  const { groupId, name } = req.query;
  if (!groupId || !name) return res.status(400).json([]);
  res.json(stmtGetHistory.all({ groupId, name }));
});

// QR code as PNG
app.get('/api/qr', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).end();
  try {
    const buf = await QRCode.toBuffer(url, { width: 280, margin: 2, color: { dark: '#e6edf3', light: '#0d1117' } });
    res.set('Content-Type', 'image/png');
    res.send(buf);
  } catch { res.status(500).end(); }
});

// Push: VAPID public key
app.get('/api/push/vapid-key', (req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

// Push: store subscription
app.post('/api/push/subscribe', (req, res) => {
  const { groupId, name, subscription } = req.body;
  if (!groupId || !name || !subscription?.endpoint) return res.status(400).json({ ok: false });
  stmtUpsertSub.run({
    groupId, name,
    endpoint: subscription.endpoint,
    auth: subscription.keys.auth,
    p256dh: subscription.keys.p256dh,
    updatedAt: new Date().toISOString(),
  });
  res.json({ ok: true });
});

// ── Socket.io ──
io.on('connection', (socket) => {
  let curGroup = null, curName = null;

  socket.on('join', ({ groupId, name, photo }) => {
    if (!groupId || !name) return;

    const groupSettings = stmtGetGroup.get(groupId);
    const needsApproval = groupSettings?.approvalRequired === 1;
    const alreadyMember = !!(groups[groupId]?.[name]);

    // If approval required and not already a member → pending flow
    if (needsApproval && !alreadyMember) {
      curGroup = groupId; curName = name;
      socket.join(groupId);
      // Register pending socket (handles reconnect)
      pendingSockets[`${groupId}:${name}`] = socket.id;
      stmtInsertPending.run({ groupId, name, photo: photo || null, requestedAt: new Date().toISOString() });
      socket.emit('join_pending', { groupId, name });
      socket.to(groupId).emit('pending_request', { groupId, name, photo: photo || null });
      console.log(`⏳ Pending join → ${name} in ${groupId}`);
      return;
    }

    // If returning pending member re-connecting, re-register socket
    const pendingRow = stmtGetPending.get({ groupId, name });
    if (pendingRow && !alreadyMember) {
      curGroup = groupId; curName = name;
      socket.join(groupId);
      pendingSockets[`${groupId}:${name}`] = socket.id;
      socket.emit('join_pending', { groupId, name });
      return;
    }

    curGroup = groupId; curName = name;
    socket.join(groupId);
    if (!groups[groupId]) groups[groupId] = {};
    const ex = groups[groupId][name] || {};
    const member = { name, updatedAt: ex.updatedAt || null, photo: photo || ex.photo || null, online: true, message: ex.message || null };
    groups[groupId][name] = member;
    syncMemberToDb(groupId, name, member);
    socket.emit('group_update', getGroupMembers(groupId));
    io.to(groupId).emit('group_update', getGroupMembers(groupId));
  });

  socket.on('approve_member', ({ groupId, name }) => {
    if (!groupId || !name) return;
    const pendingRow = stmtGetPending.get({ groupId, name });
    if (!pendingRow) return;
    stmtDeletePending.run({ groupId, name });
    if (!groups[groupId]) groups[groupId] = {};
    const member = { name, updatedAt: null, photo: pendingRow.photo || null, online: true, message: null };
    groups[groupId][name] = member;
    syncMemberToDb(groupId, name, member);
    io.to(groupId).emit('group_update', getGroupMembers(groupId));
    // Notify the pending member's socket
    const pendingSocketId = pendingSockets[`${groupId}:${name}`];
    if (pendingSocketId) {
      io.to(pendingSocketId).emit('join_approved', { groupId, name });
      delete pendingSockets[`${groupId}:${name}`];
    }
    console.log(`✓ Approved → ${name} in ${groupId}`);
  });

  socket.on('deny_member', ({ groupId, name }) => {
    if (!groupId || !name) return;
    stmtDeletePending.run({ groupId, name });
    const pendingSocketId = pendingSockets[`${groupId}:${name}`];
    if (pendingSocketId) {
      io.to(pendingSocketId).emit('join_denied', { groupId, name });
      delete pendingSockets[`${groupId}:${name}`];
    }
    console.log(`✗ Denied → ${name} in ${groupId}`);
  });

  socket.on('ping_status', ({ groupId, name, photo, message }) => {
    if (!groupId || !name) return;
    if (!groups[groupId]) groups[groupId] = {};
    const ex = groups[groupId][name] || {};
    const ts = new Date().toISOString();
    const msg = message || null;
    const member = { name, updatedAt: ts, photo: photo || ex.photo || null, online: true, message: msg };
    groups[groupId][name] = member;
    stmtSetUpdatedAt.run({ updatedAt: ts, message: msg, groupId, name });
    stmtInsertHistory.run({ groupId, name, message: msg, confirmedAt: ts });
    io.to(groupId).emit('group_update', getGroupMembers(groupId));
    socket.emit('ping_ack', { ok: true, ts });
  });

  // Hold-to-confirm broadcast
  socket.on('hold_start',    ({ groupId, name })           => socket.to(groupId).emit('member_hold_start',    { name }));
  socket.on('hold_progress', ({ groupId, name, progress }) => socket.to(groupId).emit('member_hold_progress', { name, progress }));
  socket.on('hold_cancel',   ({ groupId, name })           => socket.to(groupId).emit('member_hold_cancel',   { name }));

  // SOS — relay to entire group including sender (so they see acknowledgment)
  socket.on('sos', ({ groupId, name }) => {
    if (!groupId || !name) return;
    io.to(groupId).emit('sos', { name, ts: new Date().toISOString() });
  });

  socket.on('update_photo', ({ groupId, name, photo }) => {
    if (groups[groupId]?.[name]) {
      groups[groupId][name].photo = photo;
      stmtSetPhoto.run({ photo, groupId, name });
      io.to(groupId).emit('group_update', getGroupMembers(groupId));
    }
  });

  socket.on('disconnect', () => {
    if (curGroup && curName && groups[curGroup]?.[curName]) {
      groups[curGroup][curName].online = false;
      stmtSetOnline.run({ online: 0, groupId: curGroup, name: curName });
      io.to(curGroup).emit('group_update', getGroupMembers(curGroup));
    }
  });
});

const PORT = 3007;
server.listen(PORT, () => console.log(`✓ Chai server → http://localhost:${PORT}`));
