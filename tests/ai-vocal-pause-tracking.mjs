import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('preview/index.html', 'utf8');
const marker = 'function updateAiVocalPauseTracking(';
const start = html.indexOf(marker);
assert.notEqual(start, -1, 'pause tracker must exist in the application');
const braceStart = html.indexOf('{', start);
let depth = 0, end = -1;
for (let i = braceStart; i < html.length; i++) {
  if (html[i] === '{') depth++;
  if (html[i] === '}' && --depth === 0) { end = i + 1; break; }
}
assert.ok(end > braceStart, 'pause tracker function must be complete');
const tracker = vm.runInNewContext('(' + html.slice(start, end) + ')');

function state() {
  return { lowActive:false, lowStartTime:0, lowCounted:false,
    lowDuration:0, lowSegments:0, analyzedDuration:0, lastTime:0 };
}
function feed(s, levels, interval=50) {
  levels.forEach((low, index) => tracker(s, low ? -50 : -20, -40, index * interval));
  return s;
}

const brief = feed(state(), [true,true,false,false,false,false,false,false,false,false]);
assert.equal(brief.lowSegments, 0, 'brief low-level transient must not count');
assert.equal(brief.lowDuration, 0, 'brief transient must add no pause duration');

const sustained = feed(state(), Array(20).fill(true));
assert.equal(sustained.lowSegments, 1, 'one sustained pause must count once');
assert.ok(sustained.lowDuration >= 0.9, 'sustained pause duration must accumulate');
assert.ok(sustained.lowPercent === undefined, 'percentage belongs to the snapshot, not tracker state');

const separated = feed(state(), [...Array(8).fill(true), false, false, ...Array(8).fill(true)]);
assert.equal(separated.lowSegments, 2, 'separated pauses must count independently');

const interrupted = feed(state(), [...Array(5).fill(true), false, ...Array(3).fill(true)]);
assert.equal(interrupted.lowSegments, 1, 'a short second segment must not inherit first segment duration');

const capped = state();
tracker(capped, -50, -40, 0);
tracker(capped, -50, -40, 1000);
assert.ok(capped.analyzedDuration <= 0.1, 'elapsed time per update must be capped at 100 ms');

const resumed = state();
feed(resumed, [true,true,true,true,true,false,true,true,true,true,true]);
assert.equal(resumed.lowSegments, 2, 'high-level interruption must allow a new independent sustained segment');


const flatMarker = 'function measureAiVocalSpectralFlatness(';
const flatStart = html.indexOf(flatMarker);
assert.notEqual(flatStart, -1, 'spectral texture helper must exist in the application');
const flatBrace = html.indexOf('{', flatStart);
let flatDepth = 0, flatEnd = -1;
for (let i = flatBrace; i < html.length; i++) {
  if (html[i] === '{') flatDepth++;
  if (html[i] === '}' && --flatDepth === 0) { flatEnd = i + 1; break; }
}
assert.ok(flatEnd > flatBrace, 'spectral texture helper must be complete');
const flatness = vm.runInNewContext('(' + html.slice(flatStart, flatEnd) + ')');
const analyser = {fftSize:2048};
const tonalBins = new Float32Array(1024).fill(-120);
tonalBins[20] = -20;
const noiseBins = new Float32Array(1024);
for (let i = 1; i < noiseBins.length; i++) noiseBins[i] = -45 - (i % 7);
const tonalFlatness = flatness(tonalBins, analyser, 48000);
const noiseFlatness = flatness(noiseBins, analyser, 48000);
assert.ok(tonalFlatness < 0.15, 'tonal spectrum should have low flatness');
assert.ok(noiseFlatness > 0.35, 'broadband spectrum should have higher flatness');
assert.equal(flatness(null, analyser, 48000), null, 'missing spectrum must be unavailable');

console.log('AI_VOCAL_PAUSE_TRACKING: PASS (6 pause scenarios + 3 spectral texture checks)');
