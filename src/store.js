// Mémoire du bot : historique court de chaque cliente, pauses, messages déjà traités.
// Gardée en mémoire et recopiée dans data/etat.json (perdue si le disque du serveur est effacé, ce qui n'est pas grave).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';

const MAX_TOURS = 20;          // messages gardés par cliente
const OUBLI_MS = 7 * 86400e3;  // on oublie une conversation après 7 jours sans message

const file = join(config.dataDir, 'etat.json');
let state = { convs: {}, pauses: {}, seen: {}, sentMids: {}, commentsDone: {} };

try {
  if (existsSync(file)) state = { ...state, ...JSON.parse(readFileSync(file, 'utf8')) };
} catch { /* fichier abîmé : on repart de zéro */ }

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try {
      mkdirSync(config.dataDir, { recursive: true });
      writeFileSync(file, JSON.stringify(state));
    } catch (e) { console.error('[store] sauvegarde impossible', e.message); }
  }, 500);
}

function clean() {
  const now = Date.now();
  for (const [k, c] of Object.entries(state.convs)) if (now - c.updated > OUBLI_MS) delete state.convs[k];
  for (const [k, t] of Object.entries(state.pauses)) if (t < now) delete state.pauses[k];
  for (const bag of ['seen', 'sentMids', 'commentsDone']) {
    for (const [k, t] of Object.entries(state[bag])) if (now - t > 3 * 86400e3) delete state[bag][k];
  }
}

export const store = {
  history(userId) {
    return state.convs[userId]?.turns ?? [];
  },
  add(userId, role, content) {
    const c = state.convs[userId] ?? (state.convs[userId] = { turns: [], updated: 0, order: null });
    const last = c.turns[c.turns.length - 1];
    // L'API Claude veut des rôles qui alternent : on colle deux messages consécutifs du même rôle.
    if (last && last.role === role) last.content += `\n${content}`;
    else c.turns.push({ role, content });
    if (c.turns.length > MAX_TOURS) c.turns.splice(0, c.turns.length - MAX_TOURS);
    while (c.turns.length && c.turns[0].role !== 'user') c.turns.shift();
    c.updated = Date.now();
    clean();
    save();
  },
  orderTaken(userId) { return state.convs[userId]?.order ?? null; },
  setOrder(userId, id) {
    const c = state.convs[userId] ?? (state.convs[userId] = { turns: [], updated: Date.now(), order: null });
    c.order = id; save();
  },
  pause(userId, hours) { state.pauses[userId] = Date.now() + hours * 3600e3; save(); },
  isPaused(userId) { return (state.pauses[userId] ?? 0) > Date.now(); },
  unpause(userId) { delete state.pauses[userId]; save(); },
  // Évite de traiter deux fois le même message (Meta renvoie parfois la même notification).
  firstTime(id) {
    if (!id) return true;
    if (state.seen[id]) return false;
    state.seen[id] = Date.now(); save(); return true;
  },
  rememberSent(mid) { if (mid) { state.sentMids[mid] = Date.now(); save(); } },
  isOurs(mid) { return Boolean(state.sentMids[mid]); },
  commentDone(id) { return Boolean(state.commentsDone[id]); },
  markComment(id) { state.commentsDone[id] = Date.now(); save(); },
  _reset() { state = { convs: {}, pauses: {}, seen: {}, sentMids: {}, commentsDone: {} }; },
};
