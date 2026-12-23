import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html=await readFile(new URL('../preview/index.html',import.meta.url),'utf8');
function extract(name){
  const m=html.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`));
  assert.ok(m,`No se encontró ${name}()`);
  return m[0];
}
const fir=html.match(/var truePeakFir = (\[[\s\S]*?\n  \]);/);
assert.ok(fir,'No se encontró FIR True Peak.');
const funcs=[
  extract('filterSample'),extract('makeKFilters'),extract('db'),extract('clamp'),
  'function truePeak(samples){var peak=0;for(var i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));return peak;}',extract('addIntegratedBlock'),extract('integratedLoudness'),
  extract('addLraShortTerm'),extract('calculateLra'),extract('setupLoudnessProcessor'),
  extract('resetMeters')
].join('\n');
const sampleRate=8000,minutes=10,blockSize=8192,totalBlocks=Math.ceil(sampleRate*60*minutes/blockSize);
const harness=`
var sampleRate=${sampleRate},stereoAvailable=true;
var LOUDNESS_HIST_MIN=-100,LOUDNESS_HIST_MAX=20,INTEGRATED_HIST_STEP=0.001,LRA_HIST_STEP=0.001;
var integratedHistCount=new Uint32Array(120001),integratedHistPower=new Float64Array(120001),integratedHistTotal=0,integratedHistPowerTotal=0,integratedHistMaxIndex=-1;
var lraHistCount=new Uint32Array(120001),lraHistPower=new Float64Array(120001),lraHistTotal=0,lraHistPowerTotal=0,lraHistMaxIndex=-1;
var blockSamples=Math.round(sampleRate*.4),hopSamples=Math.round(sampleRate*.1),maxHopSamples=Math.round(sampleRate*.01),shortBlockSamples=Math.round(sampleRate*3);
var energyRing=null,energyWrite=0,energyCount=0,energySum=0,energySinceHop=0,maxEnergySinceHop=0;
var shortEnergyRing=null,shortEnergyWrite=0,shortEnergyCount=0,shortEnergySum=0;
var truePeakBufferL=null,truePeakBufferR=null,loudnessProcessor=null,silentGain=null;
var integratedUpdateHops=0,loudnessElapsedSamples=0;
var momentaryLufs=null,shortTermLufs=null,maxMomentaryLufs=null,maxShortTermLufs=null;
var integratedLufs=null,lraValue=null,maxTruePeakDb=-120,truePeakDb=-120,plrDb=null;\nvar leftPeakDb=-120,rightPeakDb=-120,leftRms=0,rightRms=0;\nvar tonalPowerAccum=new Float32Array(16),tonalSpectrumAccum=new Float32Array(16),tonalAccumSeconds=0,tonalLastTime=0;\nvar history=[],meterSmoothL=0,meterSmoothR=0,meterLastTime=0,spectrumLastTime=0;\nvar spectrumSmooth=null,spectrumPeak=null,spectrumPeakHoldUntil=null,spectrumBinPowerReady=false,spectrumBinPower=null;\nvar correlation=null,correlationSmooth=null,correlationLastTime=0;
var kFilters=makeKFilters(sampleRate),truePeakFir=${fir[1]};
var source={connect:function(){}},audioContext={sampleRate:${sampleRate},destination:{},
createScriptProcessor:function(){return {connect:function(){},disconnect:function(){},onaudioprocess:null};},
createGain:function(){return {gain:{value:1},connect:function(){},disconnect:function(){}};}};
function updateLraReadout(){} function updateLoudnessMaxReadouts(){}
function setText(){} function setDynamicPlrColor(){} function byId(){return null;}
`;
const ctx=vm.createContext({});
vm.runInContext(harness+funcs,ctx);
vm.runInContext('setupLoudnessProcessor();truePeakBufferL=new Float32Array(8192+12);truePeakBufferR=new Float32Array(8192+12)',ctx);
const results=vm.runInContext(`
const left=new Float32Array(${blockSize}),right=new Float32Array(${blockSize}),output=new Float32Array(${blockSize});
const event={inputBuffer:{numberOfChannels:2,getChannelData:(ch)=>ch===0?left:right},outputBuffer:{numberOfChannels:1,getChannelData:()=>output}};
const callback=loudnessProcessor.onaudioprocess;
const refs={energyRing,shortEnergyRing,truePeakBufferL,truePeakBufferR,integratedHistCount,lraHistCount,integratedHistPower,lraHistPower};
let seed=0x12345678;
for(let block=0;block<${totalBlocks};block++){
  const segment=Math.min(3,Math.floor(block/Math.max(1,Math.ceil(${totalBlocks}/4))));
  for(let i=0;i<${blockSize};i++){
    const n=block*${blockSize}+i;
    let value;
    if(segment===0)value=.5*Math.sin(2*Math.PI*997*n/sampleRate);
    else if(segment===1)value=.1*Math.sin(2*Math.PI*997*n/sampleRate);
    else if(segment===2)value=0;
    else {seed=(1664525*seed+1013904223)>>>0;value=((seed/4294967296)*2-1)*.3;}
    left[i]=value;right[i]=segment===3?-value:value;
  }
  callback(event);
  if(block===Math.floor(${totalBlocks}/2)){
    const before=integratedHistTotal;
    // Verify the accumulators have progressed before exercising reset.
    if(before<100)throw new Error('No se acumularon bloques antes del reset.');
  }
}
const beforeReset={integrated:integratedHistTotal,lra:lraHistTotal,elapsed:loudnessElapsedSamples,
momentary:momentaryLufs,shortTerm:shortTermLufs,integratedLufs,lraValue,truePeakDb};
if(!Number.isFinite(energySum)||!Number.isFinite(shortEnergySum)||!Number.isFinite(truePeakDb))throw new Error('Estado numérico no finito tras estrés.');
if(energyRing.length!==Math.round(sampleRate*.4)||shortEnergyRing.length!==Math.round(sampleRate*3))throw new Error('Los anillos cambiaron de tamaño.');
if(integratedHistCount.length!==120001||lraHistCount.length!==120001)throw new Error('Los histogramas crecieron.');
if(energyRing!==refs.energyRing||shortEnergyRing!==refs.shortEnergyRing||truePeakBufferL!==refs.truePeakBufferL||truePeakBufferR!==refs.truePeakBufferR)throw new Error('Se reemplazó un buffer durante el flujo.');
if(integratedHistCount!==refs.integratedHistCount||lraHistCount!==refs.lraHistCount||integratedHistPower!==refs.integratedHistPower||lraHistPower!==refs.lraHistPower)throw new Error('Se reemplazó un histograma durante el flujo.');
if(beforeReset.elapsed<${totalBlocks}*${blockSize})throw new Error('Contador de muestras inconsistente.');
resetMeters(true);
if(integratedHistTotal!==0||lraHistTotal!==0||loudnessElapsedSamples!==0||energyCount!==0||shortEnergyCount!==0||truePeakBufferL!==null||truePeakBufferR!==null)throw new Error('Reset tras estrés incompleto.');
({blocks:${totalBlocks},samples:${totalBlocks}*${blockSize},simulatedMinutes:${minutes},integratedBlocks:beforeReset.integrated,lraSamples:beforeReset.lra,finalIntegrated:beforeReset.integratedLufs,finalLra:beforeReset.lraValue,finalTruePeak:beforeReset.truePeakDb,ringSamples:energyRing.length+shortEnergyRing.length,histogramBins:integratedHistCount.length+lraHistCount.length});
`,ctx);
assert.ok(results.integratedBlocks>4000,'Muy pocos bloques Integrated para 10 minutos con un segmento de silencio.');
assert.ok(results.lraSamples>1000,'Muy pocas muestras LRA.');
console.log('LOUDNESS_10MIN_SESSION_STRESS: PASS');
console.log('STRESS_RESULTS:',JSON.stringify(results));
