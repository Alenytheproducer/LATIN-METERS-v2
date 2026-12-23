import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const found = html.match(/function setupLoudnessProcessor\(\) \{[\s\S]*?\n  \}/);
assert.ok(found, 'No se encontró setupLoudnessProcessor().');

const harness = `
var sampleRate=1000,stereoAvailable=false;
var blockSamples=0,hopSamples=0,maxHopSamples=0,shortBlockSamples=0;
var energyRing=null,energyWrite=0,energyCount=0,energySum=0,energySinceHop=0,maxEnergySinceHop=0;
var shortEnergyRing=null,shortEnergyWrite=0,shortEnergyCount=0,shortEnergySum=0;
var truePeakBufferL=null,truePeakBufferR=null;
var integratedUpdateHops=0,loudnessElapsedSamples=0;
var momentaryLufs=null,shortTermLufs=null,maxMomentaryLufs=null,maxShortTermLufs=null;
var integratedLufs=null,lraValue=null,maxTruePeakDb=-120,truePeakDb=-120;
var kFilters={lHp:{},lShelf:{},rHp:{},rShelf:{}};
var integratedBlocks=[],lraBlocks=[],integratedCalls=0;
var source={connect:function(){}};
var audioContext={
  createScriptProcessor:function(){return {connect:function(){},onaudioprocess:null};},
  createGain:function(){return {gain:{value:1},connect:function(){}};}
};
function filterSample(f,x){return x;}
function truePeak(a){var p=0;for(var i=0;i<a.length;i++)p=Math.max(p,Math.abs(a[i]));return p;}
function db(v){return v>0?20*Math.log10(v):-120;}
function addIntegratedBlock(p){integratedBlocks.push(p);}
function addLraShortTerm(v){lraBlocks.push(v);}
function integratedLoudness(){integratedCalls++;return integratedBlocks.length? -0.691+10*Math.log10(integratedBlocks.reduce((a,b)=>a+b,0)/integratedBlocks.length):null;}
function calculateLra(){return lraBlocks.length?Math.max(...lraBlocks)-Math.min(...lraBlocks):null;}
function updateLraReadout(){}
function updateLoudnessMaxReadouts(){}
`;
const ctx = vm.createContext({});
vm.runInContext(harness + found[0], ctx);
vm.runInContext('setupLoudnessProcessor()', ctx);

function feed(level, samples=100) {
  const left = new Float32Array(samples).fill(level);
  const output = new Float32Array(samples);
  ctx.loudnessProcessor.onaudioprocess({
    inputBuffer:{numberOfChannels:1,getChannelData:()=>left},
    outputBuffer:{numberOfChannels:1,getChannelData:()=>output}
  });
  assert.ok(output.every(v=>v===0),'El nodo de procesamiento debe silenciar su salida.');
}
const expected = (amplitude)=>-0.691+10*Math.log10(amplitude*amplitude);
for(let i=0;i<29;i++)feed(0.5);
assert.ok(Math.abs(ctx.momentaryLufs-expected(0.5))<1e-9,'La ventana momentary de 400 ms no se completa correctamente.');
assert.equal(ctx.shortTermLufs,null,'Short-term no debe publicarse antes de completar 3 segundos.');
assert.ok(Math.abs(ctx.maxMomentaryLufs-expected(0.5))<1e-9,'Max Momentary no coincide con la ventana completa.');
assert.equal(ctx.maxShortTermLufs,null,'Max Short-Term no debe aparecer antes de 3 segundos.');

feed(0.5);
assert.ok(Math.abs(ctx.shortTermLufs-expected(0.5))<1e-9,'La ventana Short-Term debe completarse exactamente a los 3 segundos.');
assert.ok(Math.abs(ctx.maxShortTermLufs-expected(0.5))<1e-9,'Max Short-Term debe aparecer al completar los 3 segundos.');

for(let i=0;i<10;i++)feed(0.5);
assert.ok(Math.abs(ctx.shortTermLufs-expected(0.5))<1e-9,'La ventana Short-Term de 3 s no coincide con la referencia.');
assert.ok(Math.abs(ctx.maxShortTermLufs-expected(0.5))<1e-9,'Max Short-Term no coincide con la referencia.');

for(let i=0;i<4;i++)feed(0.25);
assert.ok(Math.abs(ctx.momentaryLufs-expected(0.25))<1e-9,'La ventana Momentary no expulsó las muestras antiguas.');
const mixedPower=(2600*0.25+400*0.0625)/3000;
const expectedShort=-0.691+10*Math.log10(mixedPower);
assert.ok(Math.abs(ctx.shortTermLufs-expectedShort)<1e-9,'La ventana Short-Term no conserva correctamente el historial móvil.');
assert.equal(ctx.loudnessElapsedSamples,4400,'El contador de muestras no coincide con la duración procesada.');
assert.ok(ctx.integratedBlocks.length>0 && ctx.integratedCalls>0,'Integrated no está recibiendo bloques o no se actualiza.');
console.log('LOUDNESS_WINDOWS: PASS');
console.log('MOMENTARY_400MS_DB:',ctx.momentaryLufs.toFixed(5));
console.log('SHORT_TERM_3S_DB:',ctx.shortTermLufs.toFixed(5));
console.log('INTEGRATED_BLOCKS:',ctx.integratedBlocks.length);
console.log('LRA_SHORT_TERM_SAMPLES:',ctx.lraBlocks.length);
