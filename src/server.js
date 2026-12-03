// Serveur du bot : reçoit les notifications Instagram (webhook) et sert les fichiers audio.
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { config, missingConfig, ROOT } from './config.js';
import { handleWebhook } from './handlers.js';
import * as learn from './apprentissage.js';
import { readFileSync } from 'node:fs';
import { transcribe } from './voice.js';
import { download } from './instagram.js';

const json = (res, status, obj) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj, null, 2));
};

// Pages d'apprentissage, à ouvrir depuis le téléphone : /apprentissage?cle=TA_CLE_ADMIN
async function apprentissage(url, res) {
  if (!config.adminKey || url.searchParams.get('cle') !== config.adminKey) return json(res, 403, { erreur: 'clé incorrecte' });
  const action = url.pathname.split('/')[2] ?? '';
  try {
    if (action === '') {
      const s = learn.stats();
      let texte = `MODE : ${config.mode}\n\n${JSON.stringify(s, null, 2)}\n\n`;
      if (s.deja_analyse) texte += readFileSync(learn.learnedPath(), 'utf8');
      else texte += 'Pas encore analysé. Quand il y a assez de messages, ouvre /apprentissage/analyser?cle=…';
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(texte);
    }
    if (action === 'analyser') return json(res, 200, { ok: true, ...(await learn.analyser()) });
    if (action === 'importer') {
      const r = await learn.importerHistorique({ transcribe: config.elevenKey ? async (u) => transcribe(await download(u)) : null });
      return json(res, 200, { ok: true, ...r });
    }
    if (action === 'journal') {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Content-Disposition': 'attachment; filename="journal.jsonl"' });
      return res.end(learn.readJournal().map((l) => JSON.stringify(l)).join('\n'));
    }
    return json(res, 404, { erreur: 'action inconnue' });
  } catch (e) {
    return json(res, 500, { ok: false, erreur: e.message });
  }
}

const AUDIO_TYPES = { '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac' };

export function validSignature(raw, header) {
  if (!config.appSecret || !header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', config.appSecret).update(raw).digest('hex')}`);
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

function sendFile(res, dir, name) {
  const safe = basename(decodeURIComponent(name));         // empêche de sortir du dossier
  const type = AUDIO_TYPES[extname(safe).toLowerCase()];
  const path = join(dir, safe);
  if (!type || !existsSync(path)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600' });
  createReadStream(path).pipe(res);
}

export function makeServer() {
  return createServer((req, res) => {
    const url = new URL(req.url, 'http://x');

    // 1) Meta vérifie l'adresse du webhook (une seule fois, au branchement)
    if (req.method === 'GET' && url.pathname === '/webhook') {
      const ok = Boolean(config.verifyToken) && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === config.verifyToken;
      res.writeHead(ok ? 200 : 403).end(ok ? url.searchParams.get('hub.challenge') : 'refusé');
      return;
    }

    // 2) Notifications (messages, commentaires)
    if (req.method === 'POST' && url.pathname === '/webhook') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        if (!validSignature(raw, req.headers['x-hub-signature-256'])) {
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200).end('EVENT_RECEIVED'); // répondre vite à Meta, puis traiter
        let body;
        try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
        handleWebhook(body).catch((e) => console.error('[webhook]', e));
      });
      return;
    }

    // 3) Fichiers audio lus par Instagram
    if (req.method === 'GET' && url.pathname.startsWith('/audio/')) return sendFile(res, config.tmpDir, url.pathname.slice(7));
    if (req.method === 'GET' && url.pathname.startsWith('/vocaux/')) return sendFile(res, join(ROOT, 'public', 'vocaux'), url.pathname.slice(8));

    // 4) Apprentissage
    if (req.method === 'GET' && url.pathname.startsWith('/apprentissage')) { apprentissage(url, res); return; }

    // 5) Page d'état
    if (req.method === 'GET' && url.pathname === '/') {
      const missing = missingConfig();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ bot: 'Mira Secret', mode: config.mode, actif: config.botActif, reglages_manquants: missing }, null, 2));
      return;
    }
    res.writeHead(404).end();
  });
}

if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  const missing = missingConfig();
  if (missing.length) console.warn(`⚠️  Réglages manquants : ${missing.join(', ')}`);
  makeServer().listen(config.port, () => console.log(`Bot Mira prêt sur le port ${config.port} (mode ${config.mode}${config.botActif ? '' : ', envois coupés'})`));
}
