// Appels à l'API Instagram (Business Login for Instagram, hôte graph.instagram.com).
import { config } from './config.js';
import { store } from './store.js';

const base = () => `https://graph.instagram.com/${config.graphVersion}`;

async function call(path, body) {
  if (!config.botActif) {
    console.log('[instagram] (mode essai, rien envoyé)', path, JSON.stringify(body));
    return { dryRun: true };
  }
  const res = await fetch(`${base()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.igToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Instagram ${res.status} ${JSON.stringify(data.error ?? data)}`);
  if (data.message_id) store.rememberSent(data.message_id);
  return data;
}

// Instagram coupe les messages trop longs : on découpe proprement par phrases.
export function splitText(text, max = 900) {
  const out = [];
  let cur = '';
  for (const part of String(text).split(/(?<=[.!?؟\n])\s+/)) {
    if ((cur + ' ' + part).trim().length > max && cur) { out.push(cur.trim()); cur = part; }
    else cur = `${cur} ${part}`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.flatMap((p) => (p.length > max ? p.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) : [p]));
}

export async function sendText(userId, text) {
  for (const chunk of splitText(text)) {
    await call(`/${config.igAccountId}/messages`, { recipient: { id: userId }, message: { text: chunk } });
  }
}

// Formats audio acceptés par Instagram : aac, m4a, wav, mp4 (25 Mo max).
export async function sendAudio(userId, url) {
  return call(`/${config.igAccountId}/messages`, {
    recipient: { id: userId },
    message: { attachment: { type: 'audio', payload: { url } } },
  });
}

export async function replyToComment(commentId, text) {
  return call(`/${commentId}/replies`, { message: text });
}

// Message privé à quelqu'un qui a commenté (un seul possible par commentaire, dans les 7 jours).
export async function privateReply(commentId, text) {
  return call(`/${config.igAccountId}/messages`, { recipient: { comment_id: commentId }, message: { text } });
}

export async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Téléchargement du vocal impossible (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}
