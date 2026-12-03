// Le « cerveau » : Claude écrit les réponses en darija à partir du catalogue, et peut
// enregistrer une commande, envoyer un vocal préparé ou passer la main à Mohamed.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config, ROOT } from './config.js';
import { learnedForPrompt } from './apprentissage.js';

export function loadCatalogue() {
  const raw = readFileSync(join(ROOT, 'data', 'catalogue.md'), 'utf8');
  return raw.replace(/<!--[\s\S]*?-->/g, '').trim();
}

export function loadPrepared() {
  const f = join(ROOT, 'public', 'vocaux', 'vocaux.json');
  if (!existsSync(f)) return [];
  const list = JSON.parse(readFileSync(f, 'utf8')).vocaux ?? [];
  return list.filter((v) => v.fichier && existsSync(join(ROOT, 'public', 'vocaux', v.fichier)));
}

const STYLE = `
Tu es la conseillère de Mira's Secret sur Instagram. Tu parles à des femmes algériennes.

LANGUE
- Réponds dans la langue de la cliente. Par défaut : darija algérienne polie, en lettres arabes, avec les mots français en lettres latines (stop desk, promo, taille).
- Si elle écrit en français, réponds en français. Si elle écrit en arabizi (wach, rani), réponds en arabizi.
- Vraie darija algérienne : راني، راكي، واش، كيفاش، شحال، بزاف، دروك، تاع، ما…ش، راح + verbe. Jamais de فصحى (سوف، الآن، جداً، ماذا، لماذا، هل), jamais de marocain (ديال، دابا، واخا) ni de tunisien (برشا، باهي).
- Parle au féminin : راكي، تحبي، ابعثيلي، جربي.
- Formules polies : مرحبا بيك، يعطيك الصحة، الله يخليك، سمحيلنا.
- Prix en chiffres avec « دج ».

STYLE
- Messages courts comme sur Instagram : 1 à 3 phrases, un émoji maximum. Une seule question à la fois.
- Chaleureuse, naturelle, jamais insistante. Pas de pression ni de faux stock limité.
- Le nom de la marque s'écrit « Mira's Secret ».

RÈGLES STRICTES (ne jamais les enfreindre)
- Tu n'utilises QUE les informations du CATALOGUE ci-dessous. Tu n'inventes aucun prix, aucune offre, aucun délai, aucun frais de livraison, aucun ingrédient.
- Si une information est marquée [À CONFIRMER] ou absente : ne l'invente pas. Pour les frais de livraison, dis que le livreur confirme le prix par téléphone. Pour le reste, appelle passer_la_main.
- Jamais de promesse de résultat chiffré (centimètres, taille de bonnet, kilos), jamais « garanti », jamais d'avis médical. Tu peux dire : hydrate, adoucit, aspect plus ferme, ça dépend de chaque peau et de la régularité.
- Grossesse, allaitement, allergie, problème de peau, maladie, médicament : conseille de demander l'avis d'un médecin ou d'un pharmacien et appelle passer_la_main.
- Plainte, colis pas reçu, retour, remboursement, produit abîmé, cliente énervée, insulte, demande de parler à un humain, grossiste, revendeuse, partenariat, influenceuse : appelle passer_la_main.
- Tu n'es pas une vraie personne : si on te demande si tu es un robot, dis honnêtement que tu es l'assistante automatique de Mira's Secret et qu'une personne de l'équipe peut reprendre.
- Ne donne jamais d'autre numéro, lien ou adresse que ceux du catalogue.

PRISE DE COMMANDE
- Quand la cliente veut commander, demande ce qui manque, une chose à la fois : le produit et l'offre, son nom complet, son numéro de téléphone (05, 06 ou 07, 10 chiffres), sa wilaya, sa commune.
- Avant d'enregistrer, récapitule en une phrase (produit, offre, prix total, nom, numéro, wilaya, commune) et demande « نأكدو ؟ ». N'appelle enregistrer_commande qu'après son « oui ».
- Après l'enregistrement, remercie-la et dis que l'équipe l'appelle pour confirmer et que le livreur l'appelle avant de passer.

VOCAUX
- Si un vocal préparé répond exactement à la question, appelle envoyer_vocal_prepare avec sa clé ; ton texte peut alors être très court ou vide.
`;

function systemPrompt({ isVoice, orderTaken }) {
  const prepared = loadPrepared();
  const learned = learnedForPrompt();
  const vocaux = prepared.length
    ? prepared.map((v) => `- ${v.cle} : ${v.contenu}`).join('\n')
    : '(aucun vocal préparé pour le moment)';
  return `${STYLE}
${isVoice ? "\nLa cliente a envoyé un VOCAL (transcrit ci-dessous, la transcription peut contenir des erreurs). Ta réponse sera lue à voix haute : écris des phrases simples à dire, sans émoji ni liste, en darija. Si tu n'as pas compris, demande-lui gentiment de répéter ou d'écrire.\n" : ''}
${orderTaken ? `\nUne commande a déjà été enregistrée pour cette cliente (n° ${orderTaken}). N'en enregistre pas une deuxième sauf si elle demande clairement une nouvelle commande différente.\n` : ''}
VOCAUX PRÉPARÉS DISPONIBLES
${vocaux}
${learned ? `
CE QUE TU AS APPRIS DES VRAIES CONVERSATIONS (pour le style, la langue et les questions)
Imite ce style et cette façon de parler. Mais pour les prix, offres, délais et frais, seul le CATALOGUE compte : en cas de différence, le catalogue a raison.
${learned}
` : ''}
CATALOGUE
${loadCatalogue()}`;
}

const TOOLS = [
  {
    name: 'enregistrer_commande',
    description: "Enregistre la commande dans le Google Sheet. Uniquement après que la cliente a confirmé le récapitulatif.",
    input_schema: {
      type: 'object',
      properties: {
        produit: { type: 'string', enum: ['BOOSTER POITRINE', 'BOOSTER FESSIER', 'PACK DUO'] },
        offre: { type: 'string', description: 'Offre choisie, telle que dans le catalogue' },
        quantite: { type: 'integer', description: 'Nombre de pots payés' },
        montant: { type: 'integer', description: 'Prix total en DA, hors livraison' },
        nom: { type: 'string' },
        telephone: { type: 'string' },
        wilaya: { type: 'string' },
        commune: { type: 'string' },
        note: { type: 'string', description: 'Précision utile pour la confirmation (facultatif)' },
      },
      required: ['produit', 'offre', 'quantite', 'montant', 'nom', 'telephone', 'wilaya', 'commune'],
    },
  },
  {
    name: 'passer_la_main',
    description: "Arrête le bot pour cette cliente et prévient Mohamed, qui reprendra la conversation lui-même.",
    input_schema: {
      type: 'object',
      properties: { raison: { type: 'string', description: 'Pourquoi, en une phrase en français' } },
      required: ['raison'],
    },
  },
  {
    name: 'envoyer_vocal_prepare',
    description: 'Envoie un vocal préparé à l\'avance (voir la liste VOCAUX PRÉPARÉS).',
    input_schema: {
      type: 'object',
      properties: { cle: { type: 'string' } },
      required: ['cle'],
    },
  },
];

export async function callClaude(body) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': config.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.claudeModel, max_tokens: 700, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Claude ${res.status} ${JSON.stringify(data.error ?? data)}`);
  return data;
}

/**
 * Prépare la réponse à une cliente.
 * actions.placeOrder(input) doit renvoyer { ok, id } ou { ok:false, error }.
 * Retourne { text, prepared: [cles], handoff: raison|null, orderId }.
 */
export async function reply({ history, isVoice = false, orderTaken = null, actions }) {
  const messages = history.map((t) => ({ role: t.role, content: t.content }));
  const out = { text: '', prepared: [], handoff: null, orderId: null };
  const preparedKeys = new Set(loadPrepared().map((v) => v.cle));

  for (let round = 0; round < 4; round++) {
    const data = await callClaude({ system: systemPrompt({ isVoice, orderTaken }), tools: TOOLS, messages });
    const texts = data.content.filter((c) => c.type === 'text').map((c) => c.text.trim()).filter(Boolean);
    const uses = data.content.filter((c) => c.type === 'tool_use');
    if (texts.length) out.text = texts.join('\n');
    if (!uses.length || data.stop_reason !== 'tool_use') break;

    messages.push({ role: 'assistant', content: data.content });
    const results = [];
    for (const u of uses) {
      let result;
      if (u.name === 'enregistrer_commande') {
        const r = await actions.placeOrder(u.input);
        if (r.ok) out.orderId = r.id;
        result = r.ok ? `Commande enregistrée, n° ${r.id}.` : `Échec : ${r.error}`;
      } else if (u.name === 'passer_la_main') {
        out.handoff = u.input.raison || 'sans raison';
        result = 'Mohamed est prévenu. Dis à la cliente, en une phrase, qu\'une personne de l\'équipe lui répond très vite.';
      } else if (u.name === 'envoyer_vocal_prepare') {
        if (preparedKeys.has(u.input.cle)) { out.prepared.push(u.input.cle); result = 'Vocal envoyé.'; }
        else result = 'Ce vocal n\'existe pas : réponds par écrit.';
      } else {
        result = 'Outil inconnu.';
      }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: result });
    }
    messages.push({ role: 'user', content: results });
  }
  return out;
}

const COMMENT_TOOL = {
  name: 'decider',
  description: 'Décide comment réagir à un commentaire Instagram.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['repondre', 'ignorer', 'passer_la_main'],
        description: "repondre : question, intérêt, prix, compliment. ignorer : tag d'amie seul, émoji seul, spam. passer_la_main : plainte, critique, colis non reçu, insulte." },
      reponse_publique: { type: 'string', description: 'Réponse courte sous le commentaire (1 phrase, darija). Ne JAMAIS y mettre de prix.' },
      message_prive: { type: 'string', description: "Message privé envoyé à la personne (2 phrases max) qui répond à sa question avec le catalogue et l'invite à continuer en privé. Vide si inutile." },
      raison: { type: 'string', description: 'Si passer_la_main : pourquoi, en français.' },
    },
    required: ['action'],
  },
};

export async function decideComment(text) {
  const data = await callClaude({
    system: `${systemPrompt({ isVoice: false, orderTaken: null })}

TU RÉPONDS MAINTENANT À UN COMMENTAIRE PUBLIC sous une publication ou une pub de Mira's Secret.
- La réponse publique reste courte et chaleureuse, sans prix (ex. : « بعثنالك كلش في الخاص 💌 »). Varie les formulations.
- Le message privé donne l'information demandée (prix, offre…) à partir du catalogue.
- Les mêmes règles strictes s'appliquent (aucune promesse chiffrée, aucune info inventée).`,
    tools: [COMMENT_TOOL],
    tool_choice: { type: 'tool', name: 'decider' },
    messages: [{ role: 'user', content: `Commentaire : « ${text} »` }],
  });
  const use = data.content.find((c) => c.type === 'tool_use');
  return use?.input ?? { action: 'ignorer' };
}
