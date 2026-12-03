// Prévient Mohamed (Telegram si configuré, sinon seulement dans les journaux du serveur).
import { config } from './config.js';

export async function notify(text) {
  console.log(`[alerte] ${text}`);
  if (!config.telegramToken || !config.telegramChat) return;
  try {
    await fetch(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.telegramChat, text }),
    });
  } catch (e) { console.error('[alerte] Telegram injoignable', e.message); }
}
