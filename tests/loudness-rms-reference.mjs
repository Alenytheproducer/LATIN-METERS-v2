import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
function extract(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`);
  const match = html.match(re);
  assert.ok(match, `No se encontró ${name}()`);
  return match[0];
}

const calcChannel = vm.runInNewContext(`${extract('calcChannel')}; calcChannel;`);
const rmsMatch = html.match(/function rmsAes17Db\\(value\\) \\{[^\\n]*\\}/);
assert.ok(rmsMatch, 'No se encontró rmsAes17Db().');
const rmsAes17Db = vm.runInNewContext(`${rmsMatch[0]}; rmsAes17Db;`);

const sizes = [0,1,127,1024,16384];
let seed = 0x1234abcd;
for (const size of sizes) {
  const data = new Float32Array(size);
  let peak = 0, sum = 0;
  for (let i=0;i<size;i++) {
    seed = (1664525*seed+1013904223)>>>0;
    data[i] = (seed/2147483648-1)*0.98;
    peak = Math.max(peak,Math.abs(data[i]));
    sum += data[i]*data[i];
  }
  const result = calcChannel(data);
  const expectedRms = Math.sqrt(sum/Math.max(1,size));
  assert.ok(Math.abs(result.peak-peak)<1e-12, `Peak incorrecto con ${size} muestras.`);
  assert.ok(Math.abs(result.rms-expectedRms)<1e-12, `RMS incorrecto con ${size} muestras.`);
}
const silence = calcChannel(new Float32Array(16384));
assert.equal(silence.peak,0);
assert.equal(silence.rms,0);
assert.equal(rmsAes17Db(silence.rms),-120);

for (const amplitude of [1,0.5,0.1,0.01]) {
  const data = new Float32Array(48000);
  for(let i=0;i<data.length;i++)data[i]=amplitude*Math.sin(2*Math.PI*997*i/48000);
  const measured = calcChannel(data);
  const expectedDb = 20*Math.log10(amplitude);
  assert.ok(Math.abs(rmsAes17Db(measured.rms)-expectedDb)<0.002,
    `RMS AES17 incorrecto para senoide de amplitud ${amplitude}: ${rmsAes17Db(measured.rms)} dBFS`);
}

const displayCode = html.match(/var rmsCombined=stereoAvailable\\?Math\\.sqrt\\(\\(leftRms\\*leftRms\\+rightRms\\*rightRms\\)\\/2\\):leftRms;\\s*var rmsDisplayDb = rmsAes17Db\\(rmsCombined\\);/);
assert.ok(displayCode, 'No se encontró la combinación RMS estéreo del display.');
function displayRms(left,right,stereo) {
  const ctx=vm.createContext({leftRms:left,rightRms:right,stereoAvailable:stereo,rmsAes17Db});
  return vm.runInContext(displayCode[0]+' rmsDisplayDb;',ctx);
}
const halfSineRms=0.5/Math.sqrt(2);
assert.ok(Math.abs(displayRms(halfSineRms,halfSineRms,true)-(-6.0206))<0.001,
  'La combinación estéreo debe promediar la potencia de L/R.');
assert.ok(Math.abs(displayRms(halfSineRms,0,true)-(-9.0309))<0.001,
  'Un canal estéreo en silencio debe reducir 3.0103 dB la media de potencia.');
assert.ok(Math.abs(displayRms(halfSineRms,0,false)-(-6.0206))<0.001,
  'El modo mono debe usar el RMS del canal izquierdo.');

const firMatch=html.match(/var truePeakFir = (\\[[\\s\\S]*?\\n  \\]);/);
assert.ok(firMatch,'No se encontró la matriz FIR de True Peak.');
const sourceFir=vm.runInNewContext(firMatch[1]);
const officialFir=[
 [0.0017089843750,-0.0291748046875,-0.0189208984375,-0.0083007812500],
 [0.0109863281250,0.0292968750000,0.0330810546875,0.0148925781250],
 [-0.0196533203125,-0.0517578125000,-0.0582275390625,-0.0266113281250],
 [0.0332031250000,0.0891113281250,0.1015625000000,0.0476074218750],
 [-0.0594482421875,-0.1665039062500,-0.2003173828125,-0.1022949218750],
 [0.1373291015625,0.4650878906250,0.77978515625,0.97216796875],
 [0.97216796875,0.77978515625,0.4650878906250,0.1373291015625],
 [-0.1022949218750,-0.2003173828125,-0.16650390625,-0.0594482421875],
 [0.0476074218750,0.1015625,0.0891113281250,0.033203125],
 [-0.0266113281250,-0.0582275390625,-0.0517578125,-0.0196533203125],
 [0.0148925781250,0.0330810546875,0.029296875,-0.0109863281250],
 [-0.00830078125,-0.0189208984375,-0.0291748046875,0.001708984375]
];
assert.deepEqual(JSON.parse(JSON.stringify(sourceFir)),officialFir,
  'Los coeficientes FIR deben coincidir con la tabla oficial ITU-R BS.1770-5 Annex 2.');

console.log('LOUDNESS_RMS_AES17: PASS');
console.log('RMS_RANDOM_BUFFER_SIZES:',sizes.join(','));
console.log('RMS_SINE_LEVELS:', '0,-6.0206,-20,-40 dBFS');
console.log('STEREO_RMS_COMBINATION: PASS');
console.log('TRUE_PEAK_OFFICIAL_COEFFICIENTS: PASS');
