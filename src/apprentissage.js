// Mode apprentissage : le bot n'envoie rien, il lit et écoute.
// Chaque message de cliente (texte ou vocal transcrit) et chaque réponse de Mohamed est noté
// dans data/journal.jsonl. Ensuite, analyser() en tire data/apprentissage.md : questions fréquentes,
// façon de parler des clientes, style et réponses types de Mohamed. Le bot s'en sert comme modèle.
import { appendFileSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { config } from './config.js';
import { callClaude } from './brain.js';

export const journalPath = () => join(config.dataDir, 'journal.jsonl');
export const learnedPath = () => join(config.dataDir, 'apprentissage.md');

// On ne garde ni numéros de téléphone ni identifiants Instagram en clair.
export function anonymize(text) {
  return String(text ?? '')
    .replace(/(?:\+|00)?213\s?[5-7](?:[\s.-]?\d){8}/g, '[numéro]')
    .replace(/0[5-7](?:[\s.-]?\d){8}/g, '[numéro]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');
}
const convId = (userId) => createHash('sha256').update(String(userId)).digest('hex').slice(0, 10);

export function log({ userId, from, type = 'texte', text, source = 'message' }) {
  if (!text) return;
  mkdirSync(config.dataDir, { recursive: true });
  appendFileSync(journalPath(), `${JSON.stringify({
    t: new Date().toISOString(), conv: convId(userId), from, type, source, text: anonymize(text),
  })}\n`);
}

export function readJournal() {
  if (!existsSync(journalPath())) return [];
  return readFileSync(journalPath(), 'utf8').split('\n').filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

export function stats() {
  const lines = readJournal();
  const convs = new Set(lines.map((l) => l.conv));
  return {
    debut: lines[0]?.t ?? null,
    messages_clientes: lines.filter((l) => l.from === 'cliente').length,
    vocaux_clientes: lines.filter((l) => l.from === 'cliente' && l.type === 'vocal').length,
    reponses_mohamed: lines.filter((l) => l.from === 'mohamed').length,
    conversations: convs.size,
    deja_analyse: existsSync(learnedPath()),
  };
}

// Regroupe le journal en conversations lisibles, puis en paquets assez petits pour l'IA.
export function transcripts(lines, maxChars = 60000) {
  const byConv = new Map();
  for (const l of lines) {
    if (!byConv.has(l.conv)) byConv.set(l.conv, []);
    const who = l.from === 'mohamed' ? 'MIRA' : 'CLIENTE';
    const tag = l.type === 'vocal' ? ' (vocal)' : l.source === 'commentaire' ? ' (commentaire)' : '';
    byConv.get(l.conv).push(`${who}${tag} : ${l.text}`);
  }
  const chunks = [];
  let cur = '';
  for (const msgs of byConv.values()) {
    const block = `--- conversation ---\n${msgs.join('\n')}\n`;
    if (cur && cur.length + block.length > maxChars) { chunks.push(cur); cur = ''; }
    cur += block.length > maxChars ? block.slice(0, maxChars) : block;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

const NOTES = `Tu analyses de vraies conversations Instagram de Mira's Secret (cosmétiques, Algérie).
« CLIENTE » = la cliente, « MIRA » = la vendeuse (Mohamed). Les numéros ont été masqués.
Relève, en citant de VRAIES phrases quand c'est utile :
1. Les questions et demandes qui reviennent, avec leur fréquence approximative.
2. La façon dont les clientes écrivent et parlent (darija, mots, abréviations, arabizi, français), y compris dans les vocaux.
3. Le style de MIRA : ton, longueur, formules, émojis, manière de saluer, de donner le prix, de conclure la vente.
4. Les meilleures réponses de MIRA, sous forme de paires question → réponse.
5. Les objections et hésitations (prix, peur des effets, confiance, livraison) et comment MIRA y répond.
6. Les informations factuelles données par MIRA (prix, frais et délais de livraison, offres, mode d'emploi).
Sois concret et concis.`;

const FINAL = `Voici des notes tirées de plusieurs lots de conversations Instagram de Mira's Secret.
Rédige le fichier « apprentissage » que l'assistante automatique lira avant chaque réponse. En français, avec les exemples en darija tels quels. Sections, dans cet ordre :

## Questions fréquentes
Liste classée de la plus fréquente à la moins fréquente.

## Comment parlent les clientes
Mots, tournures, abréviations à comprendre (y compris dans les vocaux).

## Style de réponse de Mira
Ton, longueur, formules, émojis : des règles courtes et précises.

## Réponses modèles
10 à 25 paires « Cliente : … / Mira : … » reprises des meilleures vraies réponses (sans prix si le prix est faux ou ancien).

## Objections et comment y répondre

## Informations à vérifier par Mohamed
Toutes les infos factuelles vues dans les conversations (prix, frais de livraison, délais, offres). L'assistante NE les utilise PAS : Mohamed doit les recopier lui-même dans le catalogue s'il les confirme.

N'invente rien qui ne soit pas dans les notes. Pas de promesse de résultat chiffré dans les réponses modèles.`;

export async function analyser() {
  const lines = readJournal();
  if (lines.length < 5) throw new Error('Pas assez de messages dans le journal pour apprendre (il en faut au moins quelques dizaines).');
  const notes = [];
  for (const chunk of transcripts(lines)) {
    const r = await callClaude({ max_tokens: 3000, system: NOTES, messages: [{ role: 'user', content: chunk }] });
    notes.push(r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'));
  }
  const r = await callClaude({
    max_tokens: 6000, system: FINAL,
    messages: [{ role: 'user', content: notes.map((n, i) => `### Lot ${i + 1}\n${n}`).join('\n\n') }],
  });
  const md = `# Apprentissage du bot Mira's Secret\n\n<!-- Généré le ${new Date().toISOString().slice(0, 10)} à partir de ${lines.length} messages. Tu peux corriger ce fichier à la main. -->\n\n${
    r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim()}\n`;
  mkdirSync(config.dataDir, { recursive: true });
  writeFileSync(learnedPath(), md);
  return { messages: lines.length, lots: notes.length };
}

// Ce que le bot lit avant de répondre (sans la section des infos à vérifier).
export function learnedForPrompt() {
  if (!existsSync(learnedPath())) return '';
  return readFileSync(learnedPath(), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/## Informations à vérifier[\s\S]*?(?=\n## |$)/i, '')
    .trim();
}

// Démarrage rapide : relit les anciennes conversations du compte (si Meta l'autorise),
// pour ne pas attendre une semaine. À tester : selon le compte, Meta peut limiter l'accès à l'historique.
export async function importerHistorique({ maxConversations = 200, transcribe = null } = {}) {
  const base = `https://graph.instagram.com/${config.graphVersion}`;
  const fields = 'participants,messages.limit(50){id,from,message,created_time,attachments}';
  let url = `${base}/me/conversations?platform=instagram&fields=${encodeURIComponent(fields)}&limit=25`;
  let convs = 0; let msgs = 0; let vocaux = 0;
  const lines = [];
  while (url && convs < maxConversations) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${config.igToken}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Instagram refuse la lecture de l'historique (${res.status}) : ${JSON.stringify(data.error ?? data)}`);
    for (const c of data.data ?? []) {
      convs++;
      const other = (c.participants?.data ?? []).find((p) => p.id !== config.igAccountId)?.id ?? c.id;
      const list = [...(c.messages?.data ?? [])].reverse(); // du plus ancien au plus récent
      for (const m of list) {
        const fromUs = m.from?.id === config.igAccountId;
        let text = m.message ?? '';
        let type = 'texte';
        const audio = (m.attachments?.data ?? []).find((a) => a.audio_data?.url || a.mime_type?.startsWith('audio'));
        if (audio && transcribe) {
          const u = audio.audio_data?.url ?? audio.file_url;
          if (u) { try { text = await transcribe(u); type = 'vocal'; vocaux++; } catch { /* vocal ignoré */ } }
        }
        if (!text) continue;
        lines.push({ t: m.created_time, conv: convId(other), from: fromUs ? 'mohamed' : 'cliente', type, source: 'historique', text: anonymize(text) });
        msgs++;
      }
    }
    url = data.paging?.next ?? null;
  }
  mkdirSync(config.dataDir, { recursive: true });
  if (lines.length) appendFileSync(journalPath(), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return { conversations: convs, messages: msgs, vocaux };
}
