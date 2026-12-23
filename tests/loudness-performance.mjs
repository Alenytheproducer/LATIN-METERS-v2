import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
function extract(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`);
  const match = html.match(re);
  assert.ok(match, `No se encontró ${name}()`);
  return match[0];
}
const firMatch = html.match(/var truePeakFir = \[[\s\S]*?\n  \];/);
assert.ok(firMatch, 'No se encontró FIR True Peak.');

const processorFunctions = [
  extract('filterSample'), extract('makeKFilters'), extract('db'), extract('clamp'),
  extract('truePeak'), extract('addIntegratedBlock'), extract('integratedLoudness'),
  extract('addLraShortTerm'), extract('calculateLra'), extract('setupLoudnessProcessor')
].join('\n');

function benchmark(sampleRate, stereo) {
  const harness = `
    var sampleRate=${sampleRate},stereoAvailable=${stereo};
    var LOUDNESS_HIST_MIN=-100,LOUDNESS_HIST_MAX=20,INTEGRATED_HIST_STEP=0.001,LRA_HIST_STEP=0.001;
    var integratedHistCount=new Uint32Array(120001),integratedHistPower=new Float64Array(120001),integratedHistTotal=0;
    var lraHistCount=new Uint32Array(120001),lraHistPower=new Float64Array(120001),lraHistTotal=0;
    var blockSamples=Math.round(sampleRate*0.4),hopSamples=Math.round(sampleRate*0.1),maxHopSamples=Math.round(sampleRate*0.01),shortBlockSamples=Math.round(sampleRate*3);
    var energyRing=null,energyWrite=0,energyCount=0,energySum=0,energySinceHop=0,maxEnergySinceHop=0;
    var shortEnergyRing=null,shortEnergyWrite=0,shortEnergyCount=0,shortEnergySum=0;
    var truePeakBufferL=null,truePeakBufferR=null,loudnessProcessor=null,silentGain=null;
    var integratedUpdateHops=0,loudnessElapsedSamples=0;
    var momentaryLufs=null,shortTermLufs=null,maxMomentaryLufs=null,maxShortTermLufs=null;
    var integratedLufs=null,lraValue=null,maxTruePeakDb=-120,truePeakDb=-120,plrDb=null;
    var kFilters=makeKFilters(sampleRate),truePeakFir=__FIR__;
    var source={connect:function(){}},audioContext={sampleRate:${sampleRate},destination:{},
      createScriptProcessor:function(){return {connect:function(){},disconnect:function(){},onaudioprocess:null};},
      createGain:function(){return {gain:{value:1},connect:function(){},disconnect:function(){}};}
    };
    function updateLraReadout(){} function updateLoudnessMaxReadouts(){}
    function setText(){} function setDynamicPlrColor(){}
  `;
  const ctx = vm.createContext({performance});
  vm.runInContext(harness.replace('__FIR__', firMatch[0].replace('var truePeakFir = ', '').replace(/;\s*$/, '')) + processorFunctions, ctx);
  vm.runInContext('setupLoudnessProcessor()', ctx);

  const stats = vm.runInContext(`
    const left = new Float32Array(1024);
    const right = stereoAvailable ? new Float32Array(1024) : null;
    const output = new Float32Array(1024);
    for (let i=0;i<1024;i++) {
      const value=0.5*Math.sin(2*Math.PI*997*i/sampleRate);
      left[i]=value;
      if(right)right[i]=value;
    }
    const channels=stereoAvailable?[left,right]:[left];
    const event={
      inputBuffer:{numberOfChannels:channels.length,getChannelData:(ch)=>channels[ch]},
      outputBuffer:{numberOfChannels:1,getChannelData:()=>output}
    };
    const callback=loudnessProcessor.onaudioprocess;
    const warmupBlocks=500, measuredBlocks=300;
    for(let i=0;i<warmupBlocks;i++)callback(event);
    const times=new Float64Array(measuredBlocks);
    for(let i=0;i<measuredBlocks;i++){
      const t0=performance.now();
      callback(event);
      times[i]=performance.now()-t0;
    }
    const sorted=Array.from(times).sort((a,b)=>a-b);
    const mean=times.reduce((a,b)=>a+b,0)/times.length;
    const p95=sorted[Math.floor((sorted.length-1)*0.95)];
    const max=sorted[sorted.length-1];
    ({
      meanMs:mean,p95Ms:p95,maxMs:max,
      integratedBlocks:integratedHistTotal,
      elapsedSamples:loudnessElapsedSamples,
      outputSilent:output.every(v=>v===0)
    });
  `,ctx);
  const blockBudgetMs=1024/sampleRate*1000;
  const utilization=stats.meanMs/blockBudgetMs*100;
  assert.ok(Number.isFinite(stats.meanMs)&&stats.meanMs>0);
  assert.ok(stats.integratedBlocks>0,'El callback no acumuló bloques Integrated.');
  assert.equal(stats.elapsedSamples,800*1024,'El contador de muestras no coincide.');
  assert.ok(stats.outputSilent,'El procesador debe mantener salida silenciosa.');
  return {
    sampleRate,channels:stereo?2:1,
    meanMs:+stats.meanMs.toFixed(4),p95Ms:+stats.p95Ms.toFixed(4),maxMs:+stats.maxMs.toFixed(4),
    blockBudgetMs:+blockBudgetMs.toFixed(3),meanBudgetPercent:+utilization.toFixed(2),
    integratedBlocks:stats.integratedBlocks
  };
}

const results=[
  benchmark(44100,false),
  benchmark(48000,true),
  benchmark(96000,true),
  benchmark(192000,true)
];
console.log('LOUDNESS_CALLBACK_PERFORMANCE: PASS');
console.log('CALLBACK_BENCHMARK_NODE_VM:',JSON.stringify(results));
console.log('NOTE: Node VM benchmark is comparative only, not a browser real-time CPU certification.');
console.log('FIXED_HISTOGRAM_MEMORY_BYTES:',2*(120001*4+120001*8));
