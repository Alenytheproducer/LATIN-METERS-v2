import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html=await readFile(new URL('../preview/index.html',import.meta.url),'utf8');
const match=html.match(/function resetMeters\(preserveSpectrum\) \{[\s\S]*?\n  \}/);
assert.ok(match,'No se encontró resetMeters().');

const harness=`
var leftPeakDb=0,rightPeakDb=0,truePeakDb=0,leftRms=1,rightRms=1;
var kFilters={lShelf:{},lHp:{},rShelf:{},rHp:{}};
var tonalPowerAccum=new Float32Array(4).fill(1),tonalSpectrumAccum=new Float32Array(4).fill(1),tonalAccumSeconds=5,tonalLastTime=9;
var integratedHistCount=new Uint32Array(2).fill(1),integratedHistPower=new Float64Array(2).fill(1),integratedHistTotal=2,integratedHistPowerTotal=2,integratedHistMaxIndex=1;
var lraHistCount=new Uint32Array(2).fill(1),lraHistPower=new Float64Array(2).fill(1),lraHistTotal=2,lraHistPowerTotal=2,lraHistMaxIndex=1;
var lraValue=3,loudnessElapsedSamples=100,integratedLufs=-10,momentaryLufs=-11,shortTermLufs=-12,maxMomentaryLufs=-9,maxShortTermLufs=-8,integratedUpdateHops=4,plrDb=5,maxTruePeakDb=1;
var truePeakBufferL=new Float32Array(12),truePeakBufferR=new Float32Array(12),history=[1,2],meterSmoothL=1,meterSmoothR=1,meterLastTime=4,spectrumLastTime=4;
var spectrumSmooth=null,spectrumPeak=null,spectrumPeakHoldUntil=null,spectrumBinPowerReady=false,spectrumBinPower=null;
var correlation=1,correlationSmooth=1,correlationLastTime=4;
var energyRing=new Float32Array(4).fill(1),energyWrite=2,energyCount=4,energySum=4,energySinceHop=3,maxEnergySinceHop=2;
var shortEnergyRing=new Float32Array(4).fill(1),shortEnergyWrite=2,shortEnergyCount=4,shortEnergySum=4;
function byId(){return null;}
function setText(){}
function setDynamicPlrColor(){}
`;
const ctx=vm.createContext({});
vm.runInContext(harness+match[0],ctx);
vm.runInContext('resetMeters(true)',ctx);
for(const key of ['leftPeakDb','rightPeakDb','truePeakDb','leftRms','rightRms','loudnessElapsedSamples','integratedHistTotal','integratedHistPowerTotal','lraHistTotal','lraHistPowerTotal','energyCount','shortEnergyCount','energySum','shortEnergySum','maxTruePeakDb']) assert.equal(ctx[key],key==='leftPeakDb'||key==='rightPeakDb'||key==='truePeakDb'||key==='maxTruePeakDb'?-120:key==='integratedHistMaxIndex'||key==='lraHistMaxIndex'?-1:0,key+' reset');
assert.equal(ctx.integratedHistMaxIndex,-1);
assert.equal(ctx.lraHistMaxIndex,-1);
assert.equal(ctx.integratedLufs,null);
assert.equal(ctx.momentaryLufs,null);
assert.equal(ctx.shortTermLufs,null);
assert.equal(ctx.maxMomentaryLufs,null);
assert.equal(ctx.maxShortTermLufs,null);
assert.equal(ctx.plrDb,null);
assert.equal(ctx.truePeakBufferL,null);
assert.equal(ctx.truePeakBufferR,null);
assert.equal(ctx.history.length,0);
assert.ok(ctx.integratedHistCount.every(v=>v===0));
assert.ok(ctx.lraHistPower.every(v=>v===0));
assert.ok(ctx.energyRing.every(v=>v===0));
console.log('LOUDNESS_RESET_STATE: PASS');
