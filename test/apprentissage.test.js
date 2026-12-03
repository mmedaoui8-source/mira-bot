// Tests du mode apprentissage (sans réseau).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mirabot-app-'));
Object.assign(process.env, {
  IG_ACCOUNT_ID: '1784', IG_ACCESS_TOKEN: 'tok', META_APP_SECRET: 'secret', WEBHOOK_VERIFY_TOKEN: 'verif', ADMIN_KEY: 'adm',
  PUBLIC_URL: 'https://bot.test', ANTHROPIC_API_KEY: 'k', ELEVENLABS_API_KEY: 'e', ELEVENLABS_VOICE_ID: 'v',
  BOT_ACTIF: '1', MODE: 'apprentissage', DATA_DIR: dir, TMP_DIR: join(dir, 'tmp'),
});
const { config } = await import('../src/config.js');
const { handleWebhook, timing, _flush } = await import('../src/handlers.js');
const { store } = await import('../src/store.js');
const learn = await import('../src/apprentissage.js');
const { makeServer } = await import('../src/server.js');
timing.debounceMs = 10;

let calls = [];
let claudeQueue = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body;
  calls.push({ url, body });
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  if (url.includes('api.anthropic.com')) return json(claudeQueue.shift() ?? { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' });
  if (url.includes('lookaside.test')) return new Response(Buffer.from('a'));
  if (url.includes('speech-to-text')) return json({ text: 'ختي شحال تاع الصدر' });
  if (url.includes('/me/conversations')) return json({ data: [{ id: 'cv1', participants: { data: [{ id: '1784' }, { id: 'cl9' }] },
    messages: { data: [{ id: 'm2', from: { id: '1784' }, message: 'مرحبا بيك، 3500 دج 🌸' }, { id: 'm1', from: { id: 'cl9' }, message: 'prix? 0661234567' }] } }] });
  if (url.includes('graph.instagram.com')) return json({ message_id: 'x' });
  return json({}, 404);
};
const dm = (sender, recipient, message) => ({ object: 'instagram', entry: [{ messaging: [{ sender: { id: sender }, recipient: { id: recipient }, message }] }] });

beforeEach(() => {
  calls = []; claudeQueue = []; store._reset(); config.mode = 'apprentissage';
  for (const f of [learn.journalPath(), learn.learnedPath()]) if (existsSync(f)) rmSync(f);
});

test('apprentissage : le bot note les messages et les vocaux, sans jamais répondre', async () => {
  await handleWebhook(dm('cl1', '1784', { mid: 'a1', text: 'slm ch7al prix? mon num 0661 23 45 67' }));
  await handleWebhook(dm('cl1', '1784', { mid: 'a2', attachments: [{ type: 'audio', payload: { url: 'https://lookaside.test/v.mp4' } }] }));
  await handleWebhook(dm('1784', 'cl1', { mid: 'a3', text: 'مرحبا بيك أختي 🌸', is_echo: true }));
  await handleWebhook(dm('1784', 'cl1', { mid: 'a4', is_echo: true, attachments: [{ type: 'audio', payload: { url: 'https://lookaside.test/m.mp4' } }] }));
  await handleWebhook({ object: 'instagram', entry: [{ changes: [{ field: 'comments', value: { id: 'k1', text: 'combien ?', from: { id: 'cl2' } } }] }] });
  await _flush();

  assert.equal(calls.filter((c) => c.url.includes('graph.instagram.com') && c.body).length, 0, 'rien envoyé sur Instagram');
  assert.equal(calls.filter((c) => c.url.includes('anthropic')).length, 0, 'aucune réponse générée');
  const j = learn.readJournal();
  assert.equal(j.length, 5);
  assert.deepEqual(j.map((l) => `${l.from}/${l.type}/${l.source}`), [
    'cliente/texte/message', 'cliente/vocal/message', 'mohamed/texte/message', 'mohamed/vocal/message', 'cliente/texte/commentaire']);
  assert.match(j[0].text, /\[numéro\]/);
  assert.doesNotMatch(JSON.stringify(j), /0661|cl1/, 'ni numéro ni identifiant en clair');
  assert.equal(j[0].conv, j[2].conv, 'la cliente et la réponse de Mohamed sont dans la même conversation');
  assert.equal(j[1].text, 'ختي شحال تاع الصدر');
  assert.equal(store.isPaused('cl1'), false, 'le mode apprentissage ne met personne en pause');
});

test('analyse : produit apprentissage.md et le bot s\'en sert ensuite (sans les infos à vérifier)', async () => {
  for (let i = 0; i < 6; i++) learn.log({ userId: `c${i}`, from: i % 2 ? 'mohamed' : 'cliente', text: `msg ${i}` });
  claudeQueue.push({ content: [{ type: 'text', text: 'notes du lot' }], stop_reason: 'end_turn' });
  claudeQueue.push({ content: [{ type: 'text', text: '## Questions fréquentes\n1. Le prix\n\n## Style de réponse de Mira\nCourt, « مرحبا بيك أختي ».\n\n## Informations à vérifier par Mohamed\n- Livraison 777 DA' }], stop_reason: 'end_turn' });
  const r = await learn.analyser();
  assert.equal(r.lots, 1);
  assert.ok(existsSync(learn.learnedPath()));
  assert.match(readFileSync(learn.learnedPath(), 'utf8'), /Livraison 777 DA/);

  config.mode = 'actif';
  claudeQueue.push({ content: [{ type: 'text', text: 'مرحبا بيك أختي' }], stop_reason: 'end_turn' });
  await handleWebhook(dm('c99', '1784', { mid: 'z1', text: 'salam' }));
  await _flush();
  const sys = calls.filter((c) => c.url.includes('anthropic')).at(-1).body.system;
  assert.match(sys, /CE QUE TU AS APPRIS/);
  assert.match(sys, /مرحبا بيك أختي/);
  assert.doesNotMatch(sys, /777 DA/, 'les infos non vérifiées ne sont pas utilisées');
});

test('importer l\'historique : messages anonymisés et rangés par conversation', async () => {
  const r = await learn.importerHistorique();
  assert.deepEqual(r, { conversations: 1, messages: 2, vocaux: 0 });
  const j = learn.readJournal();
  assert.equal(j[0].from, 'cliente');
  assert.match(j[0].text, /\[numéro\]/);
  assert.equal(j[1].from, 'mohamed');
});

test('pages d\'apprentissage protégées par la clé admin', async () => {
  learn.log({ userId: 'q', from: 'cliente', text: 'salam' });
  const srv = makeServer().listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  assert.equal((await realFetch(`${base}/apprentissage?cle=faux`)).status, 403);
  const ok = await realFetch(`${base}/apprentissage?cle=adm`);
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /MODE : apprentissage[\s\S]*"messages_clientes": 1/);
  const journal = await realFetch(`${base}/apprentissage/journal?cle=adm`);
  assert.match(await journal.text(), /salam/);
  const root = await (await realFetch(`${base}/`)).json();
  assert.equal(root.mode, 'apprentissage');
  srv.close();
});
