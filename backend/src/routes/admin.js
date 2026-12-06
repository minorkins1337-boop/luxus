import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { config } from '../config.js';
import { addDays, db, findUserById, hasSubscription, publicUser, save } from '../db.js';
import { requireAdmin } from '../auth.js';

const r = express.Router();
// Загрузка файлов: тело запроса — сам файл (до 200 МБ).
const raw = express.raw({ type: () => true, limit: '200mb' });
r.use(requireAdmin);

function newKey() {
  const part = () => crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  return `${config.keyPrefix}-${part()}-${part()}-${part()}`;
}

r.get('/stats', (_req, res) => {
  const d = db();
  res.json({
    users: d.users.length,
    active: d.users.filter(hasSubscription).length,
    banned: d.users.filter((u) => u.banned).length,
    keysFree: d.keys.filter((k) => !k.usedBy).length,
    keysUsed: d.keys.filter((k) => k.usedBy).length,
    mods: d.mods.length,
    bannedHwids: d.bannedHwids.length,
    launcher: fs.existsSync(path.join(config.filesDir, 'launcher.exe')) || Boolean(d.launcher && d.launcher.url),
    launcherInfo: d.launcher ? { mode: d.launcher.mode, url: d.launcher.mode === 'direct' ? d.launcher.url : '', size: d.launcher.size, updatedAt: d.launcher.updatedAt } : null,
  });
});

r.get('/users', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const list = db().users.filter((u) => !q || u.username.toLowerCase().includes(q) || (u.hwid || '').toLowerCase().includes(q));
  res.json({ users: list.map(publicUser).reverse() });
});

const HWID_RE = /^SC-[0-9A-F]{24}$/;

// Карточка игрока: HWID, история привязок, другие аккаунты с тем же HWID.
r.get('/users/:id', (req, res) => {
  const user = findUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  const same = user.hwid ? db().users.filter((u) => u.id !== user.id && u.hwid === user.hwid).map((u) => ({ id: u.id, username: u.username, banned: u.banned })) : [];
  res.json({
    user: publicUser(user),
    hwidBoundAt: user.hwidBoundAt || null,
    history: (user.hwidHistory || []).slice(-15).reverse(),
    sameHwid: same,
    bannedAt: user.bannedAt || null,
  });
});

// Забаненные устройства
r.get('/hwid-bans', (_req, res) => {
  const owners = db().users.filter((u) => u.hwid);
  res.json({ hwids: db().bannedHwids.map((h) => ({ hwid: h, users: owners.filter((u) => u.hwid === h).map((u) => u.username) })) });
});
r.post('/hwid-bans', (req, res) => {
  const hwid = String((req.body && req.body.hwid) || '').trim().toUpperCase();
  if (!HWID_RE.test(hwid)) return res.status(400).json({ error: 'HWID вида SC-XXXXXXXXXXXXXXXXXXXXXXXX' });
  if (!db().bannedHwids.includes(hwid)) db().bannedHwids.push(hwid);
  save();
  res.json({ ok: true });
});
r.delete('/hwid-bans/:hwid', (req, res) => {
  db().bannedHwids = db().bannedHwids.filter((h) => h !== req.params.hwid);
  save();
  res.json({ ok: true });
});

r.post('/users/:id', (req, res) => {
  const user = findUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  const { action, days } = req.body || {};
  switch (action) {
    case 'ban': {
      if (user.id === req.user.id) return res.status(400).json({ error: 'Нельзя забанить себя' });
      if (user.role === 'admin') return res.status(400).json({ error: 'Сначала сними админку' });
      const hrs = Number(req.body.hours) || 0; // 0 = навсегда
      user.banned = true;
      user.banReason = String(req.body.reason || '').slice(0, 200);
      user.bannedAt = Date.now();
      user.bannedUntil = hrs > 0 ? Date.now() + hrs * 3600000 : 0;
      if (req.body.banHwid && user.hwid && !db().bannedHwids.includes(user.hwid)) db().bannedHwids.push(user.hwid);
      break;
    }
    case 'unban':
      user.banned = false; user.banReason = ''; user.bannedUntil = 0;
      if (user.hwid) db().bannedHwids = db().bannedHwids.filter((h) => h !== user.hwid);
      break;
    case 'resetHwid':
      if (user.hwid) (user.hwidHistory ||= []).push({ hwid: user.hwid, at: Date.now(), action: 'reset', by: req.user.username });
      user.hwid = null; user.hwidBoundAt = null;
      break;
    case 'banHwid':
      if (!user.hwid) return res.status(400).json({ error: 'У игрока нет привязанного HWID' });
      if (!db().bannedHwids.includes(user.hwid)) db().bannedHwids.push(user.hwid);
      break;
    case 'unbanHwid':
      db().bannedHwids = db().bannedHwids.filter((h) => h !== user.hwid);
      break;
    case 'giveDays': addDays(user, Number(days) || 0); break;
    case 'removeSub': user.lifetime = false; user.subUntil = 0; break;
    case 'makeAdmin': user.role = 'admin'; break;
    case 'makeUser':
      if (user.id === req.user.id) return res.status(400).json({ error: 'Нельзя снять админку с себя' });
      user.role = 'user';
      break;
    default: return res.status(400).json({ error: 'Неизвестное действие' });
  }
  save();
  res.json({ ok: true, user: publicUser(user) });
});

r.get('/keys', (_req, res) => {
  const users = new Map(db().users.map((u) => [u.id, u.username]));
  res.json({ keys: db().keys.slice().reverse().map((k) => ({ ...k, usedByName: k.usedBy ? users.get(k.usedBy) || '?' : null })) });
});

r.post('/keys', (req, res) => {
  const count = Math.min(100, Math.max(1, Number(req.body && req.body.count) || 1));
  const days = Math.max(0, Number(req.body && req.body.days) || 0); // 0 = навсегда
  const note = String((req.body && req.body.note) || '').slice(0, 60);
  const created = [];
  for (let i = 0; i < count; i++) {
    const key = { code: newKey(), days, note, createdAt: Date.now(), usedBy: null, usedAt: null };
    db().keys.push(key);
    created.push(key);
  }
  save();
  res.json({ keys: created });
});

r.delete('/keys/:code', (req, res) => {
  const before = db().keys.length;
  db().keys = db().keys.filter((k) => k.code !== req.params.code);
  save();
  res.json({ ok: db().keys.length !== before });
});


const MODS_DIR = () => path.join(config.filesDir, 'mods');
const isZip = (b) => b && b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const cleanName = (s) => String(s || '').trim().slice(0, 60);

const publicMod = (m) => ({ id: m.id, name: m.name, version: m.version, mode: m.mode, url: m.url, size: m.size, sha256: m.sha256, enabled: m.enabled, main: Boolean(m.main), uploadedAt: m.uploadedAt });

function removeModFile(m) {
  if (m.mode === 'host' && m.file) { try { fs.rmSync(path.join(MODS_DIR(), m.file), { force: true }); } catch {} }
}

/** Скачать jar по ссылке (с редиректами), максимум 300 МБ. */
async function fetchJar(url) {
  let u;
  try { u = new URL(url); } catch { throw new Error('Некорректная ссылка'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Ссылка должна начинаться с http:// или https://');
  const resp = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': 'luxurus-backend/1.0' }, signal: AbortSignal.timeout(180000) });
  if (!resp.ok) throw new Error(`Ссылка вернула ${resp.status}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > 300 * 1048576) throw new Error('Файл больше 300 МБ');
  if (!isZip(buf)) throw new Error('По ссылке не .jar файл (возможно, это страница, а не прямая ссылка)');
  return buf;
}

r.get('/mods', (_req, res) => res.json({ mods: db().mods.map(publicMod) }));

// Добавить мод по ссылке. mode=host — сервер скачает и будет раздавать сам (подписка проверяется),
// mode=direct — лаунчер качает напрямую по ссылке (без проверки хэша).
r.post('/mods', async (req, res) => {
  try {
    const { url, version, mode } = req.body || {};
    const name = cleanName(req.body && req.body.name) || cleanName(String(url || '').split('/').pop().replace(/\.jar.*$/i, '')) || 'Мод';
    const id = db().nextModId++;
    const mod = { id, name, version: cleanName(version), mode: mode === 'direct' ? 'direct' : 'host', file: '', url: String(url || '').trim(), size: 0, sha256: '', enabled: true, main: !db().mods.length, uploadedAt: Date.now() };
    const buf = await fetchJar(mod.url);
    mod.size = buf.length;
    mod.sha256 = sha(buf);
    if (mod.mode === 'host') {
      fs.mkdirSync(MODS_DIR(), { recursive: true });
      mod.file = `${id}.jar`;
      fs.writeFileSync(path.join(MODS_DIR(), mod.file), buf);
      mod.url = '';
    }
    db().mods.push(mod);
    save();
    res.json({ ok: true, mod: publicMod(mod) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Загрузить мод файлом. Заменить существующий: ?id=
r.put('/mods', raw, (req, res) => {
  if (!isZip(req.body)) return res.status(400).json({ error: 'Это не .jar файл' });
  fs.mkdirSync(MODS_DIR(), { recursive: true });
  let mod = req.query.id ? db().mods.find((m) => m.id === Number(req.query.id)) : null;
  if (mod) removeModFile(mod);
  else {
    mod = { id: db().nextModId++, enabled: true, main: !db().mods.length };
    db().mods.push(mod);
  }
  Object.assign(mod, {
    name: cleanName(req.query.name) || mod.name || 'Мод',
    version: cleanName(req.query.version) || new Date().toISOString().slice(0, 10),
    mode: 'host', file: `${mod.id}.jar`, url: '', size: req.body.length, sha256: sha(req.body), uploadedAt: Date.now(),
  });
  fs.writeFileSync(path.join(MODS_DIR(), mod.file), req.body);
  save();
  res.json({ ok: true, mod: publicMod(mod) });
});

// Переименовать / включить / выключить / сделать основным.
r.patch('/mods/:id', (req, res) => {
  const mod = db().mods.find((m) => m.id === Number(req.params.id));
  if (!mod) return res.status(404).json({ error: 'Мод не найден' });
  const b = req.body || {};
  if (typeof b.enabled === 'boolean') mod.enabled = b.enabled;
  if (b.name !== undefined) mod.name = cleanName(b.name) || mod.name;
  if (b.version !== undefined) mod.version = cleanName(b.version);
  if (b.main === true) db().mods.forEach((m) => { m.main = m.id === mod.id; });
  save();
  res.json({ ok: true, mod: publicMod(mod) });
});

r.delete('/mods/:id', (req, res) => {
  const mod = db().mods.find((m) => m.id === Number(req.params.id));
  if (!mod) return res.status(404).json({ error: 'Мод не найден' });
  removeModFile(mod);
  db().mods = db().mods.filter((m) => m !== mod);
  if (mod.main && db().mods.length) db().mods[0].main = true;
  save();
  res.json({ ok: true });
});

// Лаунчер по ссылке: host — сервер скачивает и раздаёт сам, direct — игрока перенаправит на ссылку.
r.post('/launcher-url', async (req, res) => {
  try {
    const url = String((req.body && req.body.url) || '').trim();
    const mode = req.body && req.body.mode === 'direct' ? 'direct' : 'host';
    let u;
    try { u = new URL(url); } catch { return res.status(400).json({ error: 'Некорректная ссылка' }); }
    if (!/^https?:$/.test(u.protocol)) return res.status(400).json({ error: 'Ссылка должна начинаться с http:// или https://' });
    const resp = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': 'luxurus-backend/1.0' }, signal: AbortSignal.timeout(600000) });
    if (!resp.ok) return res.status(400).json({ error: `Ссылка вернула ${resp.status}` });
    const len = Number(resp.headers.get('content-length')) || 0;
    if (mode === 'direct') {
      db().launcher = { mode, url, size: len, updatedAt: Date.now() };
      fs.rmSync(path.join(config.filesDir, 'launcher.exe'), { force: true });
      save();
      return res.json({ ok: true });
    }
    if (len > 500 * 1048576) return res.status(400).json({ error: 'Файл больше 500 МБ' });
    const tmp = path.join(config.filesDir, 'launcher.exe.part');
    await pipeline(Readable.fromWeb(resp.body), fs.createWriteStream(tmp));
    const fd = fs.openSync(tmp, 'r'); const head = Buffer.alloc(2); fs.readSync(fd, head, 0, 2, 0); fs.closeSync(fd);
    if (head[0] !== 0x4d || head[1] !== 0x5a) { fs.rmSync(tmp, { force: true }); return res.status(400).json({ error: 'По ссылке не .exe (ссылка должна быть прямой на файл)' }); }
    fs.renameSync(tmp, path.join(config.filesDir, 'launcher.exe'));
    db().launcher = { mode, url: '', size: fs.statSync(path.join(config.filesDir, 'launcher.exe')).size, updatedAt: Date.now() };
    save();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

r.put('/launcher', raw, (req, res) => {
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'Пустой файл' });
  fs.writeFileSync(path.join(config.filesDir, 'launcher.exe'), req.body);
  db().launcher = { mode: 'host', url: '', size: req.body.length, updatedAt: Date.now() };
  save();
  res.json({ ok: true, size: req.body.length });
});

export default r;
