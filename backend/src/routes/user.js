import express from 'express';
import bcrypt from 'bcryptjs';
import { addDays, db, hasSubscription, publicUser, save } from '../db.js';
import { rateLimit, requireUser, signDownloadToken } from '../auth.js';

const r = express.Router();
r.use(requireUser);

r.get('/me', (req, res) => {
  res.json({ user: publicUser(req.user), client: (() => { const m = db().mods.find((x) => x.enabled && x.main) || db().mods.find((x) => x.enabled); return m ? { version: m.version, uploadedAt: m.uploadedAt } : null; })() });
});

// Ссылка на скачивание лаунчера — только с активной подпиской (админам можно всегда).
r.post('/launcher-link', rateLimit(20, 60000), (req, res) => {
  if (!hasSubscription(req.user) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Скачать лаунчер можно только с активной подпиской. Активируй ключ в кабинете.' });
  }
  res.json({ url: '/download/launcher?t=' + encodeURIComponent(signDownloadToken(req.user)) });
});

r.post('/activate', rateLimit(10, 60000), (req, res) => {
  const code = String((req.body && req.body.key) || '').trim().toUpperCase();
  const key = db().keys.find((k) => k.code === code);
  if (!key) return res.status(404).json({ error: 'Ключ не найден' });
  if (key.usedBy) return res.status(409).json({ error: 'Ключ уже активирован' });
  key.usedBy = req.user.id;
  key.usedAt = Date.now();
  addDays(req.user, key.days);
  save();
  res.json({ ok: true, user: publicUser(req.user), days: key.days });
});

r.post('/password', async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (!(await bcrypt.compare(String(oldPassword || ''), req.user.passHash))) {
    return res.status(400).json({ error: 'Старый пароль неверный' });
  }
  if (String(newPassword || '').length < 6) return res.status(400).json({ error: 'Новый пароль минимум 6 символов' });
  req.user.passHash = await bcrypt.hash(String(newPassword), 10);
  save();
  res.json({ ok: true });
});

export default r;
