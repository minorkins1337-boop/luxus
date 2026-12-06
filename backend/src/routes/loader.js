// API для лаунчера: вход с привязкой HWID, информация о клиенте, скачивание клиента.
import express from 'express';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { REQUIRED_MODS, config } from '../config.js';
import { banMessage, db, findUserById, findUserByName, hasSubscription, isBanned, save, subscriptionInfo } from '../db.js';
import { rateLimit, signLoaderToken, verifyToken } from '../auth.js';

const r = express.Router();
const HWID_RE = /^SC-[0-9A-F]{24}$/;

r.post('/verify', rateLimit(15, 60000), async (req, res) => {
  const { username, password, hwid } = req.body || {};
  const user = findUserByName(username);
  if (!user || !(await bcrypt.compare(String(password || ''), user.passHash))) {
    return res.status(401).json({ error: 'Неверный ник или пароль' });
  }
  if (isBanned(user)) return res.status(403).json({ error: banMessage(user) });
  if (!HWID_RE.test(String(hwid || ''))) return res.status(400).json({ error: 'Некорректный HWID' });

  if (db().bannedHwids.includes(String(hwid))) return res.status(403).json({ error: 'Это устройство заблокировано' });

  let bound = false;
  if (!user.hwid) {
    user.hwid = hwid;
    user.hwidBoundAt = Date.now();
    (user.hwidHistory ||= []).push({ hwid, at: Date.now(), action: 'bind' });
    bound = true;
  } else if (user.hwid !== hwid) {
    return res.status(403).json({ error: 'Аккаунт привязан к другому ПК. Попроси сброс HWID у админа.' });
  }
  user.lastLogin = Date.now();
  user.lastIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().slice(0, 64);
  save();

  const sub = subscriptionInfo(user);
  res.json({
    ok: true,
    token: signLoaderToken(user, hwid),
    username: user.username,
    bound,
    subscription: sub.active,
    subscriptionDisplay: sub.label,
    expires: sub.expires,
  });
});

/** Проверка токена лаунчера + HWID + подписки. */
function loaderAuth(req, res, next) {
  const p = verifyToken(String(req.query.token || ''), 'loader');
  const user = p && findUserById(p.uid);
  if (!user) return res.status(401).json({ error: 'Сессия истекла, войди заново' });
  if (isBanned(user)) return res.status(403).json({ error: banMessage(user) });
  if (db().bannedHwids.includes(String(req.query.hwid || ''))) return res.status(403).json({ error: 'Это устройство заблокировано' });
  if (!user.hwid || p.hwid !== user.hwid || String(req.query.hwid || '') !== user.hwid) {
    return res.status(403).json({ error: 'HWID не совпадает' });
  }
  req.user = user;
  next();
}

/** Список модов для лаунчера. host — качается с этого сервера, direct — по внешней ссылке. */
function modsFor(user, req) {
  if (!hasSubscription(user)) return [];
  return db().mods.filter((m) => m.enabled).map((m) => ({
    id: m.id,
    name: m.name,
    version: m.version,
    fileName: `lx-${m.id}.jar`,
    size: m.size || 0,
    sha256: m.sha256 || '',
    main: Boolean(m.main),
    url: m.mode === 'direct' ? m.url : '',
  }));
}

r.get('/mod/info', loaderAuth, (req, res) => {
  const sub = subscriptionInfo(req.user);
  const mods = modsFor(req.user, req);
  const main = mods.find((m) => m.main) || mods[0];
  res.json({
    username: req.user.username,
    subscription: sub.active,
    subscriptionDisplay: sub.label,
    expires: sub.expires,
    mods,
    client: main ? { fileName: main.fileName, version: main.version, size: main.size, sha256: main.sha256 } : null,
    clientMissing: sub.active && !mods.length,
    game: { version: config.mcVersion, fabricLoader: config.fabricLoader },
    requiredMods: REQUIRED_MODS,
  });
});

r.get('/mod/download', loaderAuth, (req, res) => {
  if (!hasSubscription(req.user)) return res.status(403).json({ error: 'Нет активной подписки' });
  const mod = db().mods.find((m) => m.id === Number(req.query.id) && m.enabled && m.mode === 'host');
  if (!mod) return res.status(404).json({ error: 'Мод не найден' });
  const file = path.join(config.filesDir, 'mods', mod.file);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Файл мода не найден на сервере' });
  if (mod.main) { req.user.launches = (req.user.launches || 0) + 1; save(); }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', fs.statSync(file).size);
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(file).pipe(res);
});

export default r;
