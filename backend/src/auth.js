import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { banMessage, findUserById, isBanned } from './db.js';

export function signSiteToken(user) {
  return jwt.sign({ uid: user.id, typ: 'site' }, config.jwtSecret, { expiresIn: '30d' });
}

export function signLoaderToken(user, hwid) {
  return jwt.sign({ uid: user.id, hwid, typ: 'loader' }, config.jwtSecret, { expiresIn: '7d' });
}

/** Одноразовая короткая ссылка на скачивание лаунчера (живёт 2 минуты). */
export function signDownloadToken(user) {
  return jwt.sign({ uid: user.id, typ: 'dl' }, config.jwtSecret, { expiresIn: '2m' });
}

export function verifyToken(token, typ) {
  try {
    const p = jwt.verify(token, config.jwtSecret);
    return p.typ === typ ? p : null;
  } catch {
    return null;
  }
}

/** Авторизация сайта: заголовок Authorization: Bearer <token>. */
export function requireUser(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const p = token && verifyToken(token, 'site');
  const user = p && findUserById(p.uid);
  if (!user) return res.status(401).json({ error: 'Нужно войти в аккаунт' });
  if (isBanned(user)) return res.status(403).json({ error: banMessage(user) });
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  requireUser(req, res, () => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Только для админа' });
    next();
  });
}

// Очень простой лимит попыток входа по IP (в памяти).
const hits = new Map();
export function rateLimit(max, windowMs) {
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const rec = hits.get(key) || { n: 0, t: now };
    if (now - rec.t > windowMs) {
      rec.n = 0;
      rec.t = now;
    }
    rec.n += 1;
    hits.set(key, rec);
    if (rec.n > max) return res.status(429).json({ error: 'Слишком много попыток, подожди минуту' });
    next();
  };
}
