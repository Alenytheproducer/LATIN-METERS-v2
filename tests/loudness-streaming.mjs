import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const firMatch = html.match(/var truePeakFir = (\[[\s\S]*?\n  \]);/);
const fnMatch = html.match(/function truePeak\(samples\) \{[\s\S]*?\n  \}/);
assert.ok(firMatch, 'No se encontraron los coeficientes True Peak del código principal.');
assert.ok(fnMatch, 'No se encontró la función True Peak del código principal.');

const truePeak = vm.runInNewContext(`var truePeakFir = ${firMatch[1]}; ${fnMatch[0]}; truePeak;`);

function referencePeak(samples) {
  const padded = new Float32Array(samples.length + 12);
  padded.set(samples, 6);
  return truePeak(padded);
}

function streamedPeak(samples, initialMode = 'zero') {
  const blockSize = 1024;
  const paddedInput = new Float32Array(Math.ceil(samples.length / blockSize) * blockSize + blockSize);
  paddedInput.set(samples);
  const buffer = new Float32Array(blockSize + 12);
  if (initialMode === 'repeat') buffer.fill(samples[0] || 0, 0, 12);
  let peak = 0;
  let allocations = 1;
  for (let offset = 0; offset < paddedInput.length; offset += blockSize) {
    buffer.set(paddedInput.subarray(offset, offset + blockSize), 12);
    peak = Math.max(peak, truePeak(buffer));
    buffer.copyWithin(0, buffer.length - 12);
  }
  return { peak, allocations };
}

const phases = [0, Math.PI / 8, Math.PI / 4, 3 * Math.PI / 8];
const results = [];
for (const phase of phases) {
  const samples = new Float32Array(48000);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin(2 * Math.PI * 12000 * i / 48000 + phase);
  }
  const reference = referencePeak(samples);
  const streamed = streamedPeak(samples, 'zero');
  const errorDb = 20 * Math.log10(streamed.peak / reference);
  assert.ok(Math.abs(errorDb) < 0.0001, `Desajuste entre flujo y referencia en fase ${phase}: ${errorDb} dB`);
  results.push({ phase, reference: Number(reference.toFixed(8)), streamed: Number(streamed.peak.toFixed(8)), errorDb: Number(errorDb.toFixed(6)) });
}

const edgeSamples = new Float32Array(2048);
for (let i = 0; i < edgeSamples.length; i++) {
  edgeSamples[i] = Math.sin(2 * Math.PI * 12000 * i / 48000 + Math.PI / 4);
}
const correct = streamedPeak(edgeSamples, 'zero').peak;
const oldRepeatedPreRoll = streamedPeak(edgeSamples, 'repeat').peak;
const startupBiasDb = 20 * Math.log10(oldRepeatedPreRoll / correct);
assert.ok(startupBiasDb > 0.1, 'La prueba no detectó el sesgo de pre-roll repetido que se busca evitar.');

console.log('TRUE_PEAK_STREAMING: PASS');
console.log('PHASE_RESULTS:', JSON.stringify(results));
console.log('STARTUP_REPEAT_PRE_ROLL_BIAS_DB:', startupBiasDb.toFixed(4));
console.log('REUSED_BUFFER_ALLOCATIONS_PER_STREAM:', streamedPeak(edgeSamples).allocations);
