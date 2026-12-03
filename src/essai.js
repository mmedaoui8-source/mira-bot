// Discuter avec le bot dans le terminal, sans Instagram : `npm run essai`
// Il faut seulement ANTHROPIC_API_KEY dans le fichier .env. Les commandes ne sont pas envoyées au Sheet.
import { createInterface } from 'node:readline/promises';
import { reply } from './brain.js';
import { config } from './config.js';

if (!config.anthropicKey) { console.error('Mets ANTHROPIC_API_KEY dans le fichier .env'); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const history = [];
console.log('Écris comme une cliente (tape « fin » pour quitter).\n');
for (;;) {
  const q = (await rl.question('Cliente > ')).trim();
  if (!q || q === 'fin') break;
  history.push({ role: 'user', content: q });
  const r = await reply({
    history,
    actions: { placeOrder: async (o) => { console.log('   [commande simulée]', o); return { ok: true, id: 'ESSAI-1' }; } },
  });
  if (r.prepared.length) console.log(`   [vocal préparé : ${r.prepared.join(', ')}]`);
  if (r.handoff) console.log(`   [passe la main à Mohamed : ${r.handoff}]`);
  console.log(`Bot     > ${r.text}\n`);
  history.push({ role: 'assistant', content: r.text || '[vocal]' });
}
rl.close();
