// Простая база в JSON-файле: data/db.json. Запись атомарная (через временный файл).
import fs from 'fs';
import path from 'path';
import { config } from './config.js';

const FILE = path.join(config.dataDir, 'db.json');

const empty = () => ({ users: [], keys: [], client: null, launcher: null, mods: [], bannedHwids: [], nextUserId: 1, nextModId: 1 });

let data = empty();

export function load() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.filesDir, { recursive: true });
  try {
    data = { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
    migrateMods();
  } catch {
    data = empty();
    save();
  }
  return data;
}

// Старая схема: один client.jar -> теперь список модов. Переносим как «основной» мод.
function migrateMods() {
  if (!Array.isArray(data.mods)) data.mods = [];
  if (data.client && !data.mods.length) {
    const c = data.client;
    data.mods.push({
      id: data.nextModId++, name: 'LUXURUS CLIENT', version: c.version || '', mode: 'host',
      file: 'client.jar', url: '', size: c.size, sha256: c.sha256, enabled: true, main: true,
      uploadedAt: c.uploadedAt || Date.now(),
    });
    data.client = null;
    save();
  }
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

export const db = () => data;

// ---------------- users ----------------

export function findUserByName(username) {
  const u = String(username || '').trim().toLowerCase();
  return data.users.find((x) => x.username.toLowerCase() === u) || null;
}

export function findUserById(id) {
  return data.users.find((x) => x.id === Number(id)) || null;
}

export function createUser({ username, email, passHash, role }) {
  const user = {
    id: data.nextUserId++,
    username,
    email: email || '',
    passHash,
    role,
    createdAt: Date.now(),
    lastLogin: null,
    subUntil: 0, // 0 = нет подписки
    lifetime: false,
    hwid: null,
    hwidBoundAt: null,
    hwidHistory: [],
    lastIp: '',
    banned: false,
    banReason: '',
    bannedAt: null,
    bannedUntil: 0,
    launches: 0,
  };
  data.users.push(user);
  save();
  return user;
}

/** Бан активен? Временный бан сам снимается по истечении срока. */
export function isBanned(user) {
  if (!user || !user.banned) return false;
  if (user.bannedUntil && user.bannedUntil < Date.now()) {
    user.banned = false; user.banReason = ''; user.bannedUntil = 0;
    save();
    return false;
  }
  return true;
}

export function banMessage(user) {
  const left = user.bannedUntil ? ` до ${new Date(user.bannedUntil).toLocaleString('ru-RU')}` : ' навсегда';
  return `Аккаунт заблокирован${left}` + (user.banReason ? `. Причина: ${user.banReason}` : '');
}

export function hasSubscription(user) {
  return Boolean(user && (user.lifetime || (user.subUntil && user.subUntil > Date.now())));
}

export function subscriptionInfo(user) {
  if (!user) return { active: false, label: 'Нет подписки', expires: null };
  if (user.lifetime) return { active: true, label: 'Навсегда', expires: null };
  if (user.subUntil > Date.now()) {
    const days = Math.ceil((user.subUntil - Date.now()) / 86400000);
    return { active: true, label: `${days} дн.`, expires: user.subUntil };
  }
  return { active: false, label: 'Нет подписки', expires: null };
}

export function addDays(user, days) {
  if (!days || days <= 0) {
    user.lifetime = true;
  } else {
    const base = Math.max(Date.now(), user.subUntil || 0);
    user.subUntil = base + days * 86400000;
  }
}

export function publicUser(user) {
  if (!user) return null;
  const sub = subscriptionInfo(user);
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    lastLogin: user.lastLogin,
    banned: isBanned(user),
    banReason: user.banReason || '',
    bannedUntil: user.bannedUntil || 0,
    hwidBound: Boolean(user.hwid),
    hwid: user.hwid,
    hwidBanned: Boolean(user.hwid && data.bannedHwids.includes(user.hwid)),
    lastIp: user.lastIp || '',
    launches: user.launches || 0,
    subscription: sub,
  };
}
