#!/usr/bin/env node
/**
 * Local offline WASM Whisper transcriber (word-level timestamps) for Hljóðleit story recovery.
 * Uses pure WebAssembly (onnxruntime-web) via @huggingface/transformers so it needs zero native DLLs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const asrNodeModules = path.join(rootDir, 'audio_cache', 'recovery_v126', 'asr_node', 'node_modules');

// Force onnxruntime-web WASM backend so no unsigned native .node/.dll binaries are loaded
const transformersPath = path.join(asrNodeModules, '@huggingface', 'transformers', 'dist', 'transformers.node.mjs');
const { pipeline, env } = await import('file:///' + transformersPath.replace(/\\/g, '/'));

env.allowLocalModels = false;
env.useBrowserCache = false;
env.cacheDir = path.join(rootDir, 'audio_cache', 'recovery_v126', 'hf_cache');
if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

function readPcm16WavAsFloat32(wavPath) {
  const buf = fs.readFileSync(wavPath);
  // Locate "data" chunk cleanly
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      const nSamples = Math.floor(size / 2);
      const out = new Float32Array(nSamples);
      for (let i = 0; i < nSamples; i++) {
        out[i] = buf.readInt16LE(offset + 8 + i * 2) / 32768.0;
      }
      return out;
    }
    offset += 8 + size;
  }
  throw new Error(`No PCM data chunk found in ${wavPath}`);
}

const args = process.argv.slice(2);
const LANG_MAP = { is: 'icelandic', en: 'english', da: 'danish' };

async function runOne(transcriber, wavPath, lang, outJson, modelId) {
  const audio = readPcm16WavAsFloat32(wavPath);
  const result = await transcriber(audio, {
    language: LANG_MAP[lang] || lang,
    task: 'transcribe',
    return_timestamps: 'word',
    chunk_length_s: 30,
    stride_length_s: 5,
  });

  const words = (result.chunks || [])
    .filter((c) => c && typeof c.text === 'string' && Array.isArray(c.timestamp))
    .map((c) => ({
      word: c.text.trim(),
      start: Number((c.timestamp[0] ?? 0).toFixed(3)),
      end: Number((c.timestamp[1] ?? c.timestamp[0] ?? 0).toFixed(3)),
      prob: 1.0,
    }))
    .filter((w) => w.word.length > 0);

  fs.writeFileSync(outJson, JSON.stringify({ model: modelId, lang, text: result.text || '', words }, null, 2), 'utf8');
  console.log(`Transcribed ${path.basename(wavPath)} (${lang}): ${words.length} words`);
}

if (args[0] === '--batch') {
  const batchFile = args[1];
  const modelId = args[2] || 'onnx-community/whisper-small_timestamped';
  const jobs = JSON.parse(fs.readFileSync(batchFile, 'utf8'));
  const transcriber = await pipeline('automatic-speech-recognition', modelId, { dtype: 'q8', device: 'cpu' });
  for (const job of jobs) {
    await runOne(transcriber, job.wav, job.lang, job.out, modelId);
  }
} else {
  const wavPath = args[0];
  const lang = args[1] || 'en';
  const outJson = args[2];
  const modelId = args[3] || 'onnx-community/whisper-small_timestamped';
  if (!wavPath || !outJson) {
    console.error('Usage: node scripts/whisper_local_asr.mjs <16khz_mono_wav> <lang> <out_json> [model_id]');
    process.exit(2);
  }
  const transcriber = await pipeline('automatic-speech-recognition', modelId, { dtype: 'q8', device: 'cpu' });
  await runOne(transcriber, wavPath, lang, outJson, modelId);
}
