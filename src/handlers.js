// Ce que fait le bot quand Instagram lui signale un message ou un commentaire.
import { config } from './config.js';
import { store } from './store.js';
import * as ig from './instagram.js';
import * as brain from './brain.js';
import * as voice from './voice.js';
import { sendOrder } from './sheet.js';
import { notify } from './notify.js';
import * as learn from './apprentissage.js';

// Les clientes envoient souvent 2 ou 3 messages d'affilée : on attend un peu pour répondre une seule fois.
export const timing = { debounceMs: 4000 };
const HANDOFF_HOURS = 48;
const pending = new Map();   // userId -> { timer, isVoice }
const chains = new Map();    // userId -> promesse en cours (une réponse à la fois par cliente)

function describeAttachment(a) {
  switch (a.type) {
    case 'image': return '[La cliente a envoyé une photo]';
    case 'video': return '[La cliente a envoyé une vidéo]';
    case 'share': case 'ig_reel': case 'reel': return '[La cliente a partagé une publication ou un reel]';
    case 'story_mention': return '[La cliente a mentionné Mira\'s Secret dans sa story]';
    case 'file': return '[La cliente a envoyé un fichier]';
    default: return `[La cliente a envoyé : ${a.type}]`;
  }
}

export async function handleWebhook(body) {
  if (body?.object !== 'instagram') return;
  const jobs = [];
  for (const entry of body.entry ?? []) {
    for (const ev of entry.messaging ?? []) jobs.push(onMessaging(ev));
    for (const ch of entry.changes ?? []) {
      if (ch.field === 'comments' || ch.field === 'live_comments') jobs.push(onComment(ch.value));
    }
  }
  await Promise.allSettled(jobs);
}

async function onMessaging(ev) {
  const msg = ev.message;
  if (!msg || msg.is_deleted || msg.is_unsupported) return;

  // Message envoyé DEPUIS le compte : si ce n'est pas le bot, c'est Mohamed qui répond à la main → le bot se tait.
  if (msg.is_echo) {
    if (config.mode === 'apprentissage') {
      if (!store.firstTime(msg.mid)) return;
      const client = ev.recipient?.id;
      if (msg.text) learn.log({ userId: client, from: 'mohamed', text: msg.text });
      for (const a of msg.attachments ?? []) {
        if (a.type === 'audio') learn.log({ userId: client, from: 'mohamed', type: 'vocal', text: await transcribeSafely(a.payload?.url, true) });
      }
      return;
    }
    if (!store.isOurs(msg.mid)) {
      const client = ev.recipient?.id;
      if (client) {
        store.pause(client, config.pauseHeures);
        if (msg.text) store.add(client, 'assistant', msg.text);
      }
    }
    return;
  }

  const userId = ev.sender?.id;
  if (!userId || userId === config.igAccountId) return;
  if (!store.firstTime(msg.mid)) return;

  let isVoice = false;
  const parts = [];
  if (msg.reply_to?.story) parts.push('[Réponse à une story de Mira\'s Secret]');
  if (msg.text) parts.push(msg.text);
  for (const a of msg.attachments ?? []) {
    if (a.type === 'audio') {
      isVoice = true;
      parts.push(await transcribeSafely(a.payload?.url));
    } else {
      parts.push(describeAttachment(a));
    }
  }
  const content = parts.filter(Boolean).join('\n').trim();
  if (!content) return;

  // Mode apprentissage : on note et on ne répond pas.
  if (config.mode === 'apprentissage') {
    learn.log({ userId, from: 'cliente', type: isVoice ? 'vocal' : 'texte', text: content.replace(/^\(vocal\) /gm, '') });
    return;
  }

  store.add(userId, 'user', content);
  if (store.isPaused(userId)) return; // Mohamed s'en occupe : on garde juste le fil

  const p = pending.get(userId);
  if (p) clearTimeout(p.timer);
  const voiceNow = isVoice || false;
  pending.set(userId, {
    isVoice: voiceNow,
    timer: setTimeout(() => {
      pending.delete(userId);
      const prev = chains.get(userId) ?? Promise.resolve();
      const next = prev.then(() => respond(userId, voiceNow)).catch((e) => console.error('[bot]', e));
      chains.set(userId, next);
    }, timing.debounceMs),
  });
}

async function transcribeSafely(url, raw = false) {
  if (!url) return raw ? '' : '[Vocal illisible]';
  if (raw) {
    if (!voice.sttEnabled()) return '';
    try { return await voice.transcribe(await ig.download(url)); } catch (e) { console.error('[vocal]', e.message); return ''; }
  }
  if (!voice.sttEnabled()) return '[La cliente a envoyé un vocal, mais l\'écoute des vocaux n\'est pas activée : demande-lui gentiment d\'écrire]';
  try {
    const text = await voice.transcribe(await ig.download(url));
    return text ? `(vocal) ${text}` : '[Vocal sans paroles compréhensibles]';
  } catch (e) {
    console.error('[vocal]', e.message);
    return '[Vocal impossible à écouter : demande-lui gentiment de réécrire]';
  }
}

export async function respond(userId, isVoice) {
  if (store.isPaused(userId)) return;
  const result = await brain.reply({
    history: store.history(userId),
    isVoice,
    orderTaken: store.orderTaken(userId),
    actions: {
      placeOrder: async (input) => {
        const r = await sendOrder(input, userId);
        if (r.ok) {
          store.setOrder(userId, r.id);
          await notify(`🛒 Nouvelle commande Instagram ${r.id} : ${input.produit} (${input.offre}) ${input.montant} DA, ${input.nom}, ${input.wilaya}`);
        }
        return r;
      },
    },
  });

  // 1) Vocaux préparés
  for (const cle of result.prepared) {
    const v = brain.loadPrepared().find((x) => x.cle === cle);
    if (v) await ig.sendAudio(userId, `${config.publicUrl}/vocaux/${encodeURIComponent(v.fichier)}`);
  }

  // 2) Réponse : en vocal si la cliente a parlé en vocal (et si la voix est configurée), sinon par écrit
  const text = result.text?.trim();
  if (text) {
    let sentAsVoice = false;
    if (isVoice && voice.voiceEnabled()) {
      try {
        await ig.sendAudio(userId, await voice.synthesize(text));
        sentAsVoice = true;
      } catch (e) { console.error('[voix]', e.message); }
    }
    if (!sentAsVoice) await ig.sendText(userId, text);
  }
  store.add(userId, 'assistant', text || `[vocal préparé : ${result.prepared.join(', ')}]`);

  // 3) Passage de main
  if (result.handoff) {
    store.pause(userId, HANDOFF_HOURS);
    await notify(`🙋 Le bot te passe la main (cliente ${userId}) : ${result.handoff}. Réponds-lui dans Instagram.`);
  }
}

async function onComment(c) {
  if (!c?.id || !c.text) return;
  if (!config.repondreCommentaires && config.mode !== 'apprentissage') return;
  if (c.from?.id === config.igAccountId) return;     // nos propres commentaires
  if (c.parent_id) return;                            // on ne répond pas dans les fils de réponses
  if (store.commentDone(c.id)) return;
  store.markComment(c.id);
  if (config.mode === 'apprentissage') {
    learn.log({ userId: c.from?.id ?? c.id, from: 'cliente', source: 'commentaire', text: c.text });
    return;
  }

  const d = await brain.decideComment(c.text);
  if (d.action === 'passer_la_main') {
    await notify(`💬 Commentaire à traiter par toi (@${c.from?.username ?? '?'}) : « ${c.text} » — ${d.raison ?? ''}`);
    return;
  }
  if (d.action !== 'repondre') return;
  if (d.reponse_publique) await ig.replyToComment(c.id, d.reponse_publique).catch((e) => console.error('[commentaire]', e.message));
  if (d.message_prive) {
    await ig.privateReply(c.id, d.message_prive).catch((e) => console.error('[réponse privée]', e.message));
    if (c.from?.id) {
      store.add(c.from.id, 'user', `[Commentaire sous une publication] ${c.text}`);
      store.add(c.from.id, 'assistant', d.message_prive);
    }
  }
}

// Pour les tests : attendre que toutes les réponses programmées soient parties.
export async function _flush() {
  while (pending.size) await new Promise((r) => setTimeout(r, 10));
  await Promise.allSettled([...chains.values()]);
}
