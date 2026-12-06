import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT) || 8000,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  adminUsernames: String(process.env.ADMIN_USERNAMES || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  mcVersion: process.env.MC_VERSION || '1.21.4',
  fabricLoader: process.env.FABRIC_LOADER || '0.18.4',
  keyPrefix: process.env.KEY_PREFIX || 'LUX',
  dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'),
  filesDir: process.env.FILES_DIR || path.join(ROOT, 'files'),
  siteDir: process.env.SITE_DIR || path.resolve(ROOT, '..', 'site'),
};

// Публичные моды, которые лаунчер ставит вместе с клиентом.
export const REQUIRED_MODS = [
  {
    name: 'Fabric API',
    fileName: 'fabric-api-0.119.4+1.21.4.jar',
    url: 'https://cdn.modrinth.com/data/P7dR8mSH/versions/p96k10UR/fabric-api-0.119.4%2B1.21.4.jar',
    sha1: '1c7871b6af04edc8b8f0dbad12606d67f6118a11',
    size: 2149128,
  },
];

if (config.jwtSecret === 'dev-secret-change-me') {
  console.warn('[luxurus] JWT_SECRET не задан — используется dev-секрет. Задай его в .env перед выкладкой!');
}
