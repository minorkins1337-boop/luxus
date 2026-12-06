import express from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { banMessage, createUser, db, findUserByName, isBanned, publicUser, save } from '../db.js';
import { rateLimit, signSiteToken } from '../auth.js';

const r = express.Router();
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

r.post('/register', rateLimit(10, 60000), async (req, res) => {
  const { username, password, email } = req.body || {};
  if (!NAME_RE.test(String(username || ''))) {
    return res.status(400).json({ error: 'Ник: 3–16 символов, латиница, цифры и _' });
  }
  if (String(password || '').length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });
  if (findUserByName(username)) return res.status(409).json({ error: 'Такой ник уже занят' });

  const isAdmin = db().users.length === 0 && config.adminUsernames.length === 0
    || config.adminUsernames.includes(String(username).toLowerCase());
  const user = createUser({
    username: String(username),
    email: String(email || '').slice(0, 120),
    passHash: await bcrypt.hash(String(password), 10),
    role: isAdmin ? 'admin' : 'user',
  });
  res.json({ token: signSiteToken(user), user: publicUser(user) });
});

r.post('/login', rateLimit(15, 60000), async (req, res) => {
  const { username, password } = req.body || {};
  const user = findUserByName(username);
  if (!user || !(await bcrypt.compare(String(password || ''), user.passHash))) {
    return res.status(401).json({ error: 'Неверный ник или пароль' });
  }
  if (isBanned(user)) return res.status(403).json({ error: banMessage(user) });
  if (config.adminUsernames.includes(user.username.toLowerCase())) user.role = 'admin';
  user.lastLogin = Date.now();
  save();
  res.json({ token: signSiteToken(user), user: publicUser(user) });
});

export default r;
