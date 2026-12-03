// Vocaux : transcription des vocaux des clientes et génération des réponses en voix (ElevenLabs).
import { mkdirSync, writeFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';

export const voiceEnabled = () => Boolean(config.elevenKey && config.voiceId);
export const sttEnabled = () => Boolean(config.elevenKey);

export async function transcribe(audioBuffer) {
  const form = new FormData();
  form.append('model_id', config.sttModel);
  form.append('file', new Blob([audioBuffer]), 'vocal.m4a');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': config.elevenKey }, body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Transcription ${res.status} ${JSON.stringify(data)}`);
  return String(data.text ?? '').trim();
}

// ElevenLabs renvoie du son brut (PCM 16 bits, 24 kHz, mono) : on y ajoute l'en-tête WAV
// pour obtenir un fichier qu'Instagram accepte, sans outil de conversion.
export function pcmToWav(pcm, sampleRate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Le nom de marque doit sonner à l'anglaise.
export function prepareForSpeech(text) {
  return String(text)
    .replace(/Mira['’]?s?\s*Secret/gi, "Mira's Secret")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '') // pas d'émojis lus à voix haute
    .trim();
}

export async function synthesize(text) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${config.voiceId}?output_format=pcm_24000`, {
    method: 'POST',
    headers: { 'xi-api-key': config.elevenKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: prepareForSpeech(text), model_id: config.ttsModel }),
  });
  if (!res.ok) throw new Error(`Voix ${res.status} ${await res.text()}`);
  const wav = pcmToWav(Buffer.from(await res.arrayBuffer()));
  mkdirSync(config.tmpDir, { recursive: true });
  const name = `${randomUUID()}.wav`;
  writeFileSync(join(config.tmpDir, name), wav);
  cleanupOld();
  return `${config.publicUrl}/audio/${name}`;
}

// Supprime les vocaux générés de plus de 2 heures (Instagram les a déjà récupérés).
function cleanupOld() {
  try {
    for (const f of readdirSync(config.tmpDir)) {
      const p = join(config.tmpDir, f);
      if (Date.now() - statSync(p).mtimeMs > 2 * 3600e3) unlinkSync(p);
    }
  } catch { /* rien */ }
}
