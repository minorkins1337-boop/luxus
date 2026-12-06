import express from 'express';
import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { db, findUserById, hasSubscription, isBanned, load } from './db.js';
import { verifyToken } from './auth.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/user.js';
import adminRoutes from './routes/admin.js';
import loaderRoutes from './routes/loader.js';

load();
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use('/api', express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true, time: Date.now() }));
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/loader', loaderRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Не найдено' }));

// Скачать лаунчер (файл кладёт админ через панель или вручную в backend/files/launcher.exe)
app.get('/download/launcher', (req, res) => {
  const p = verifyToken(String(req.query.t || ''), 'dl');
  const user = p && findUserById(p.uid);
  if (!user || isBanned(user) || (!hasSubscription(user) && user.role !== 'admin')) {
    return res.status(403).send('Лаунчер доступен только с активной подпиской. Войди в кабинет и активируй ключ.');
  }
  const L = db().launcher;
  if (L && L.mode === 'direct' && L.url) return res.redirect(L.url);
  const file = path.join(config.filesDir, 'launcher.exe');
  if (!fs.existsSync(file)) return res.status(404).send('Лаунчер ещё не загружен. Загляни позже.');
  res.download(file, 'LUXURUS CLIENT Launcher.exe');
});

// Сайт
app.use(express.static(config.siteDir, { extensions: ['html'] }));
app.use((_req, res) => res.status(404).sendFile(path.join(config.siteDir, 'index.html')));

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.type === 'entity.too.large' ? 'Файл слишком большой' : 'Ошибка сервера' });
});

app.listen(config.port, () => {
  console.log(`[luxurus] Сервер запущен: http://localhost:${config.port}`);
});
