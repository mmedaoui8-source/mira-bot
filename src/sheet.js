// Envoie une commande au Google Sheet Mira (même Apps Script que le site, onglet « Commandes »).
import { randomBytes } from 'node:crypto';
import { config } from './config.js';

// 0661 23 45 67, +213 661234567, 00213… → 0661234567
export function normalizePhone(raw) {
  let p = String(raw ?? '').replace(/[^\d+]/g, '');
  p = p.replace(/^(\+|00)?213(?=[5-7]\d{8}$)/, '0').replace(/^\+/, '');
  if (/^[5-7]\d{8}$/.test(p)) p = `0${p}`;
  return p;
}

export const validPhone = (p) => /^0[5-7]\d{8}$/.test(p);

export async function sendOrder(o, igUser) {
  const phone = normalizePhone(o.telephone);
  if (!o.nom || !validPhone(phone)) return { ok: false, error: 'Nom ou numéro invalide : redemander à la cliente.' };
  const id = `IG-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
  const payload = {
    type: 'order', id,
    product: o.produit, offer: o.offre, qty: Number(o.quantite) || 1, total: Number(o.montant) || 0, currency: 'DZD',
    name: o.nom, phone, wilaya: o.wilaya, commune: o.commune ?? '',
    answers: o.note ? `Note : ${o.note}` : '',
    utm_source: 'instagram', utm_medium: 'dm_bot', utm_campaign: '', utm_content: igUser ? `ig:${igUser}` : '',
    referrer: 'Bot Instagram', page: 'instagram_dm',
  };
  if (!config.sheetEndpoint) {
    console.log('[sheet] SHEET_ENDPOINT vide, commande non envoyée :', payload);
    return { ok: true, id, simulated: true };
  }
  // Apps Script : requête « simple » en text/plain, comme le site.
  const res = await fetch(config.sheetEndpoint, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), redirect: 'follow',
  });
  const data = await res.json().catch(() => ({ ok: res.ok }));
  return data.ok ? { ok: true, id } : { ok: false, error: data.error ?? `HTTP ${res.status}` };
}
