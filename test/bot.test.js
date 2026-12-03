// Tests sans réseau : Instagram, Claude, ElevenLabs et le Sheet sont simulés.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'mirabot-'));
Object.assign(process.env, {
  IG_ACCOUNT_ID: '1784', IG_ACCESS_TOKEN: 'tok', META_APP_SECRET: 'secret', WEBHOOK_VERIFY_TOKEN: 'verif',
  PUBLIC_URL: 'https://bot.test', ANTHROPIC_API_KEY: 'k', ELEVENLABS_API_KEY: 'e', ELEVENLABS_VOICE_ID: 'v',
  SHEET_ENDPOINT: 'https://script.google.com/macros/s/AKfycbTEST/exec', BOT_ACTIF: '1', DATA_DIR: dir, TMP_DIR: join(dir, 'tmp'),
  PAUSE_HEURES: '12',
});

const { makeServer } = await import('../src/server.js');
const { handleWebhook, timing, _flush } = await import('../src/handlers.js');
const { store } = await import('../src/store.js');
const { pcmToWav, prepareForSpeech } = await import('../src/voice.js');
const { normalizePhone } = await import('../src/sheet.js');
const { splitText } = await import('../src/instagram.js');
timing.debounceMs = 20;

// ---------- faux réseau ----------
let calls = [];
let claudeQueue = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body;
  calls.push({ url, body, headers: opts.headers });
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('api.anthropic.com')) return json(claudeQueue.shift() ?? { content: [{ type: 'text', text: 'مرحبا بيك 🌸' }], stop_reason: 'end_turn' });
  if (url.includes('graph.instagram.com')) return json({ recipient_id: 'x', message_id: `m-${calls.length}`, id: 'c1' });
  if (url.includes('lookaside.test')) return new Response(Buffer.from('fake-audio'));
  if (url.includes('speech-to-text')) return json({ text: 'شحال السومة تاع الكريمة' });
  if (url.includes('text-to-speech')) return new Response(Buffer.alloc(4800));
  if (url.includes('script.google.com')) return json({ ok: true });
  return json({}, 404);
};

const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const tool = (name, input, t = '') => ({
  content: [...(t ? [{ type: 'text', text: t }] : []), { type: 'tool_use', id: `tu_${name}`, name, input }], stop_reason: 'tool_use',
});
const dm = (sender, message) => ({ object: 'instagram', entry: [{ id: '1784', messaging: [{ sender: { id: sender }, recipient: { id: '1784' }, timestamp: Date.now(), message }] }] });
const igSends = () => calls.filter((c) => c.url.includes('graph.instagram.com'));

beforeEach(() => { calls = []; claudeQueue = []; store._reset(); });

test('Meta peut vérifier le webhook, et une signature fausse est refusée', async () => {
  const srv = makeServer().listen(0);
  const port = srv.address().port;
  const ok = await realFetch(`http://127.0.0.1:${port}/webhook?hub.mode=subscribe&hub.verify_token=verif&hub.challenge=42`);
  assert.equal(await ok.text(), '42');
  const bad = await realFetch(`http://127.0.0.1:${port}/webhook?hub.mode=subscribe&hub.verify_token=faux&hub.challenge=42`);
  assert.equal(bad.status, 403);

  const raw = JSON.stringify(dm('u1', { mid: 'sig1', text: 'salam' }));
  const forged = await realFetch(`http://127.0.0.1:${port}/webhook`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': 'sha256=00' } });
  assert.equal(forged.status, 401);
  const sig = `sha256=${createHmac('sha256', 'secret').update(raw).digest('hex')}`;
  const good = await realFetch(`http://127.0.0.1:${port}/webhook`, { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sig } });
  assert.equal(good.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  await _flush();
  srv.close();
  assert.equal(igSends().length, 1, 'une réponse envoyée');
});

test('message texte : Claude répond et le texte part sur Instagram', async () => {
  claudeQueue.push(text('مرحبا بيك 🌸 البوستر تاع الصدر بـ 3500 دج'));
  await handleWebhook(dm('u2', { mid: 'a1', text: 'السلام، شحال السومة؟' }));
  await _flush();
  const sent = igSends();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://graph.instagram.com/v25.0/1784/messages');
  assert.deepEqual(sent[0].body.recipient, { id: 'u2' });
  assert.match(sent[0].body.message.text, /3500/);
  const claude = calls.find((c) => c.url.includes('anthropic'));
  assert.match(claude.body.system, /3 500 DA/, 'le catalogue est dans les consignes');
  assert.ok(!/Mohamed : c'est le SEUL/.test(claude.body.system), 'les commentaires du catalogue sont retirés');
});

test('plusieurs messages d\'affilée : une seule réponse', async () => {
  await handleWebhook(dm('u3', { mid: 'b1', text: 'salam' }));
  await handleWebhook(dm('u3', { mid: 'b2', text: 'prix svp' }));
  await _flush();
  assert.equal(calls.filter((c) => c.url.includes('anthropic')).length, 1);
  assert.equal(store.history('u3')[0].content, 'salam\nprix svp');
});

test('le même message reçu deux fois n\'est traité qu\'une fois', async () => {
  await handleWebhook(dm('u4', { mid: 'dup', text: 'salam' }));
  await handleWebhook(dm('u4', { mid: 'dup', text: 'salam' }));
  await _flush();
  assert.equal(igSends().length, 1);
});

test('vocal : transcrit, puis réponse en vocal (fichier WAV servi par le bot)', async () => {
  claudeQueue.push(text("الكريمة تاع الصدر بـ 3500 دج، Mira's Secret"));
  await handleWebhook(dm('u5', { mid: 'v1', attachments: [{ type: 'audio', payload: { url: 'https://lookaside.test/a.mp4' } }] }));
  await _flush();
  assert.match(store.history('u5')[0].content, /\(vocal\) شحال السومة/);
  const claude = calls.find((c) => c.url.includes('anthropic'));
  assert.match(claude.body.system, /VOCAL/);
  const tts = calls.find((c) => c.url.includes('text-to-speech'));
  assert.match(tts.url, /output_format=pcm_24000/);
  const sent = igSends();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.message.attachment.type, 'audio');
  const audioUrl = sent[0].body.message.attachment.payload.url;
  assert.match(audioUrl, /^https:\/\/bot\.test\/audio\/[\w-]+\.wav$/);

  const srv = makeServer().listen(0);
  const r = await realFetch(`http://127.0.0.1:${srv.address().port}${new URL(audioUrl).pathname}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/wav');
  const wav = Buffer.from(await r.arrayBuffer());
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  const trav = await realFetch(`http://127.0.0.1:${srv.address().port}/audio/..%2F..%2Fpackage.json`);
  assert.equal(trav.status, 404, 'impossible de lire un autre fichier');
  srv.close();
});

test('commande : enregistrée dans le Sheet avec le bon format', async () => {
  claudeQueue.push(tool('enregistrer_commande', {
    produit: 'PACK DUO', offre: 'صدر + أرداف + علبة أرداف مجانًا', quantite: 2, montant: 6400,
    nom: 'Amina B', telephone: '+213 661 23 45 67', wilaya: '16 - الجزائر', commune: 'Bab Ezzouar',
  }));
  claudeQueue.push(text('يعطيك الصحة 🌸 الكوموند تاعك تسجلات'));
  await handleWebhook(dm('u6', { mid: 'o1', text: 'ih nakdou' }));
  await _flush();
  const order = calls.find((c) => c.url.includes('script.google.com'));
  assert.equal(order.body.type, 'order');
  assert.equal(order.body.phone, '0661234567');
  assert.equal(order.body.product, 'PACK DUO');
  assert.equal(order.body.total, 6400);
  assert.equal(order.body.utm_source, 'instagram');
  assert.match(order.body.id, /^IG-/);
  assert.ok(store.orderTaken('u6'));
  const second = calls.filter((c) => c.url.includes('anthropic'))[1];
  assert.match(JSON.stringify(second.body.messages), /Commande enregistrée/);
  assert.match(igSends()[0].body.message.text, /تسجلات/);
});

test('numéro invalide : pas d\'envoi au Sheet, Claude redemande', async () => {
  claudeQueue.push(tool('enregistrer_commande', {
    produit: 'BOOSTER FESSIER', offre: '1 pot', quantite: 1, montant: 2900, nom: 'Sara', telephone: '1234', wilaya: 'Oran', commune: 'Bir El Djir',
  }));
  claudeQueue.push(text('النيميرو ماشي صحيح، عاودي ابعثيه الله يخليك'));
  await handleWebhook(dm('u7', { mid: 'o2', text: 'oui' }));
  await _flush();
  assert.equal(calls.filter((c) => c.url.includes('script.google.com')).length, 0);
  assert.match(JSON.stringify(calls.filter((c) => c.url.includes('anthropic'))[1].body.messages), /invalide/);
});

test('passer la main : le bot se tait ensuite avec cette cliente', async () => {
  claudeQueue.push(tool('passer_la_main', { raison: 'colis non reçu' }));
  claudeQueue.push(text('سمحيلنا، واحد من الفريق راح يجاوبك دروك'));
  await handleWebhook(dm('u8', { mid: 'h1', text: 'ma wsalnich la commande!!' }));
  await _flush();
  assert.equal(igSends().length, 1);
  assert.ok(store.isPaused('u8'));
  calls = [];
  await handleWebhook(dm('u8', { mid: 'h2', text: 'allo ?' }));
  await _flush();
  assert.equal(calls.length, 0, 'plus aucune réponse automatique');
});

test('quand Mohamed répond lui-même, le bot se met en pause', async () => {
  const echo = { object: 'instagram', entry: [{ messaging: [{ sender: { id: '1784' }, recipient: { id: 'u9' }, message: { mid: 'human1', text: 'نعم أختي', is_echo: true } }] }] };
  await handleWebhook(echo);
  assert.ok(store.isPaused('u9'));
  await handleWebhook(dm('u9', { mid: 'c9', text: 'merci' }));
  await _flush();
  assert.equal(calls.length, 0);
});

test('les messages envoyés par le bot ne le mettent pas en pause', async () => {
  await handleWebhook(dm('u10', { mid: 'x1', text: 'salam' }));
  await _flush();
  const mid = 'm-2'; // message_id renvoyé par le faux Instagram pour notre envoi
  await handleWebhook({ object: 'instagram', entry: [{ messaging: [{ sender: { id: '1784' }, recipient: { id: 'u10' }, message: { mid, text: 'مرحبا', is_echo: true } }] }] });
  assert.equal(store.isPaused('u10'), false);
});

test('commentaire : réponse publique sans prix + message privé', async () => {
  claudeQueue.push(tool('decider', { action: 'repondre', reponse_publique: 'بعثنالك كلش في الخاص 💌', message_prive: 'مرحبا بيك! الصدر بـ 3500 دج والأرداف بـ 2900 دج' }));
  await handleWebhook({ object: 'instagram', entry: [{ changes: [{ field: 'comments', value: { id: 'cm1', text: 'prix ?', from: { id: 'u11', username: 'amel' }, media: { id: 'md1' } } }] }] });
  const sent = igSends();
  assert.equal(sent[0].url, 'https://graph.instagram.com/v25.0/cm1/replies');
  assert.doesNotMatch(sent[0].body.message, /\d{3,}/);
  assert.deepEqual(sent[1].body.recipient, { comment_id: 'cm1' });
  assert.equal(store.history('u11').length, 2, 'la conversation continue en privé avec le contexte');
  // même commentaire renvoyé par Meta : pas de deuxième réponse
  calls = [];
  await handleWebhook({ object: 'instagram', entry: [{ changes: [{ field: 'comments', value: { id: 'cm1', text: 'prix ?', from: { id: 'u11' } } }] }] });
  assert.equal(calls.length, 0);
});

test('le bot ignore ses propres commentaires', async () => {
  await handleWebhook({ object: 'instagram', entry: [{ changes: [{ field: 'comments', value: { id: 'cm2', text: 'merci', from: { id: '1784' } } }] }] });
  assert.equal(calls.length, 0);
});

test('outils : WAV, téléphone, découpage, prononciation', () => {
  const wav = pcmToWav(Buffer.alloc(48000));
  assert.equal(wav.length, 48044);
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(normalizePhone('0661 23 45 67'), '0661234567');
  assert.equal(normalizePhone('00213661234567'), '0661234567');
  assert.equal(normalizePhone('661234567'), '0661234567');
  const parts = splitText('أ'.repeat(950) + '. ' + 'ب'.repeat(50));
  assert.ok(parts.every((p) => p.length <= 900));
  assert.equal(prepareForSpeech('mira secret 🌸'), "Mira's Secret");
});
