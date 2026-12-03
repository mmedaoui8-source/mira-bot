// Lit les réglages dans les variables d'environnement (fichier .env en local, onglet Environment sur Render).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Charge .env s'il existe (sans dépendance externe).
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d = '') => (process.env[k] ?? d).trim();

export const config = {
  port: Number(env('PORT', '3000')),
  publicUrl: env('PUBLIC_URL').replace(/\/$/, ''),
  igAccountId: env('IG_ACCOUNT_ID'),
  igToken: env('IG_ACCESS_TOKEN'),
  appSecret: env('META_APP_SECRET'),
  verifyToken: env('WEBHOOK_VERIFY_TOKEN'),
  adminKey: env('ADMIN_KEY'),
  graphVersion: env('GRAPH_VERSION', 'v25.0'),
  anthropicKey: env('ANTHROPIC_API_KEY'),
  claudeModel: env('CLAUDE_MODEL', 'claude-sonnet-5-5'),
  elevenKey: env('ELEVENLABS_API_KEY'),
  voiceId: env('ELEVENLABS_VOICE_ID'),
  ttsModel: env('ELEVENLABS_TTS_MODEL', 'eleven_multilingual_v2'),
  sttModel: env('ELEVENLABS_STT_MODEL', 'scribe_v1'),
  sheetEndpoint: env('SHEET_ENDPOINT'),
  botActif: env('BOT_ACTIF', '1') === '1',
  // 'apprentissage' : le bot lit et écoute sans répondre. 'actif' : il répond.
  mode: env('MODE', 'actif').toLowerCase().startsWith('appr') ? 'apprentissage' : 'actif',
  repondreCommentaires: env('REPONDRE_COMMENTAIRES', '1') === '1',
  pauseHeures: Number(env('PAUSE_HEURES', '12')),
  telegramToken: env('TELEGRAM_BOT_TOKEN'),
  telegramChat: env('TELEGRAM_CHAT_ID'),
  dataDir: env('DATA_DIR', join(ROOT, 'data')),
  tmpDir: env('TMP_DIR', join(ROOT, 'tmp')),
};

export function missingConfig() {
  const need = { IG_ACCOUNT_ID: config.igAccountId, IG_ACCESS_TOKEN: config.igToken, META_APP_SECRET: config.appSecret,
    WEBHOOK_VERIFY_TOKEN: config.verifyToken, PUBLIC_URL: config.publicUrl, ANTHROPIC_API_KEY: config.anthropicKey };
  return Object.entries(need).filter(([, v]) => !v).map(([k]) => k);
}
