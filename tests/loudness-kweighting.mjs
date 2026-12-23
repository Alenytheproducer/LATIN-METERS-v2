import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const match = html.match(/function makeKFilters\(rate\) \{[\s\S]*?\n  \}/);
assert.ok(match, 'No se encontró makeKFilters(rate) en el código principal.');
const makeKFilters = vm.runInNewContext(`${match[0]}; makeKFilters;`);

function magnitude(f, hz, fs) {
  const w = 2 * Math.PI * hz / fs;
  const c = Math.cos(w), s = Math.sin(w);
  const zr = c, zi = -s, z2r = Math.cos(2*w), z2i = -Math.sin(2*w);
  const nr = f.b0 + f.b1*zr + f.b2*z2r;
  const ni = f.b1*zi + f.b2*z2i;
  const dr = 1 + f.a1*zr + f.a2*z2r;
  const di = f.a1*zi + f.a2*z2i;
  return Math.hypot(nr,ni) / Math.hypot(dr,di);
}
function combined(filters, hz, fs) {
  return magnitude(filters.lShelf,hz,fs) * magnitude(filters.lHp,hz,fs);
}
function db(x) { return 20*Math.log10(x); }

const rates = [44100,48000,88200,96000,176400,192000];
const ref = makeKFilters(48000);
const frequencies = Array.from({length:1200},(_,i)=>20*Math.pow(1000,i/1199));
const refResponse = frequencies.map(f=>db(combined(ref,f,48000)));
const results = [];
for (const fs of rates) {
  const filters = makeKFilters(fs);
  let maxCurveError = 0;
  for (let i=0;i<frequencies.length;i++) {
    maxCurveError = Math.max(maxCurveError,Math.abs(db(combined(filters,frequencies[i],fs))-refResponse[i]));
  }
  const mono997Lufs = -0.691 + 10*Math.log10(combined(filters,997,fs)**2/2);
  for (const stage of [filters.lShelf,filters.lHp,filters.rShelf,filters.rHp]) {
    const discriminant = stage.a1*stage.a1 - 4*stage.a2;
    let roots;
    if (discriminant >= 0) {
      roots = [(-stage.a1+Math.sqrt(discriminant))/2,(-stage.a1-Math.sqrt(discriminant))/2].map(Math.abs);
    } else {
      roots = [Math.sqrt(stage.a2),Math.sqrt(stage.a2)];
    }
    assert.ok(Math.max(...roots)<1, `Filtro inestable a ${fs} Hz`);
  }
  assert.ok(maxCurveError < 0.05, `La curva se desvía ${maxCurveError} dB a ${fs} Hz`);
  assert.ok(Math.abs(mono997Lufs+3.0103)<0.05, `Calibración 997 Hz fuera de tolerancia a ${fs} Hz: ${mono997Lufs}`);
  results.push({sampleRate:fs,maxResponseDifferenceDb:Number(maxCurveError.toFixed(5)),mono997Lufs:Number(mono997Lufs.toFixed(5))});
}

const old48 = [1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,0.73248077421585];
const new48 = [ref.lShelf.b0,ref.lShelf.b1,ref.lShelf.b2,ref.lShelf.a1,ref.lShelf.a2];
for(let i=0;i<old48.length;i++) assert.ok(Math.abs(old48[i]-new48[i])<1e-12,'Los coeficientes a 48 kHz cambiaron.');
const rmsMatch = html.match(/function rmsAes17Db\\(value\\) \\{[^\\n]*\\}/);
assert.ok(rmsMatch, 'No se encontró la conversión RMS AES17.');
const rmsAes17Db = vm.runInNewContext(`${rmsMatch[0]}; rmsAes17Db;`);
assert.equal(rmsAes17Db(0),-120,'El silencio debe permanecer en el piso de -120 dBFS.');
assert.ok(Math.abs(rmsAes17Db(1/Math.sqrt(2)))<1e-9,'Una senoide full-scale debe leer 0 dBFS AES17.');
assert.ok(Math.abs(rmsAes17Db(0.1/Math.sqrt(2))+20)<1e-9,'Una senoide a -20 dBFS debe leer -20 dBFS AES17.');

console.log('K_WEIGHTING_MULTIRATE: PASS');
console.log('RATE_RESULTS:',JSON.stringify(results));
console.log('48KHZ_COEFFICIENT_MATCH: PASS');
