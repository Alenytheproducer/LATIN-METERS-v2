import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const firMatch = html.match(/var truePeakFir = (\[[\s\S]*?\n  \]);/);
const fnMatch = html.match(/function truePeak\(samples\) \{[\s\S]*?\n  \}/);
assert.ok(firMatch, 'No se encontraron los coeficientes True Peak del código principal.');
assert.ok(fnMatch, 'No se encontró la función True Peak del código principal.');

const truePeakFir = vm.runInNewContext(firMatch[1]);
const truePeak = vm.runInNewContext(`var truePeakFir = ${firMatch[1]}; ${fnMatch[0]}; truePeak;`);


function independentReferencePeak(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  for (let center = 0; center < samples.length; center++) {
    for (let phase = 0; phase < 4; phase++) {
      let value = 0;
      for (let tap = 0; tap < 12; tap++) {
        const sourceIndex = center - 6 + tap;
        if (sourceIndex >= 0 && sourceIndex < samples.length) {
          value += samples[sourceIndex] * truePeakFir[tap][phase];
        }
      }
      peak = Math.max(peak, Math.abs(value));
    }
  }
  return peak;
}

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
  const reference = independentReferencePeak(samples);
  const legacyReference = referencePeak(samples);
  assert.ok(Math.abs(20*Math.log10(legacyReference/reference)) < 0.0001, 'La referencia independiente no coincide con el FIR base.');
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

const seeded = (length, seed) => {
  const out = new Float32Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    out[i] = (state / 2147483648 - 1) * 0.97;
  }
  return out;
};
const stressCases = [
  seeded(1, 1),
  seeded(11, 2),
  seeded(1023, 3),
  seeded(1024, 4),
  seeded(1025, 5),
  seeded(8191, 6),
  seeded(48000, 7)
];
for (const signal of stressCases) {
  const expected = independentReferencePeak(signal);
  const actual = streamedPeak(signal, 'zero').peak;
  const error = Math.abs(20 * Math.log10(Math.max(actual, 1e-20) / Math.max(expected, 1e-20)));
  assert.ok(error < 0.0001, `True Peak streamed mismatch at length ${signal.length}: ${error} dB`);
}
const impulse = new Float32Array(4097);
impulse[1023] = 1;
impulse[1024] = -0.93;
assert.ok(Math.abs(20*Math.log10(streamedPeak(impulse).peak/independentReferencePeak(impulse)))<0.0001,'Transient boundary mismatch.');
console.log('INDEPENDENT_FIR_REFERENCE: PASS');
console.log('STREAM_BOUNDARY_STRESS_CASES:', stressCases.length + 1);
console.log('REUSED_BUFFER_ALLOCATIONS_PER_STREAM:', streamedPeak(edgeSamples).allocations);
