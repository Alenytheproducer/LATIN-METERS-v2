import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
function extract(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`);
  const match = html.match(re);
  assert.ok(match, `No se encontró ${name}() en preview/index.html`);
  return match[0];
}
const firMatch = html.match(/var truePeakFir = \[[\s\S]*?\n  \];/);
assert.ok(firMatch, 'No se encontró la tabla FIR True Peak.');

const functions = [
  extract('filterSample'), extract('makeKFilters'), extract('db'), extract('clamp'),
  extract('truePeak'), extract('addIntegratedBlock'), extract('integratedLoudness'),
  extract('addLraShortTerm'), extract('calculateLra'), extract('setupLoudnessProcessor')
].join('\n');

function runSignal(sampleRate, stereo, invertRight=false) {
  const harness = `
    var sampleRate=${sampleRate},stereoAvailable=${stereo};
    var LOUDNESS_HIST_MIN=-100,LOUDNESS_HIST_MAX=20,INTEGRATED_HIST_STEP=0.001,LRA_HIST_STEP=0.001;
    var integratedHistCount=new Uint32Array(120001),integratedHistPower=new Float64Array(120001),integratedHistTotal=0,integratedHistPowerTotal=0,integratedHistMaxIndex=-1;
    var lraHistCount=new Uint32Array(120001),lraHistPower=new Float64Array(120001),lraHistTotal=0,lraHistPowerTotal=0,lraHistMaxIndex=-1;
    var blockSamples=0,hopSamples=0,maxHopSamples=0,shortBlockSamples=0;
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
  const ctx = vm.createContext({});
  vm.runInContext(harness.replace('__FIR__', firMatch[0].replace('var truePeakFir = ','').replace(/;\s*$/, '')) + functions, ctx);
  vm.runInContext('setupLoudnessProcessor()', ctx);

  const totalSamples = sampleRate * 4;
  const blockSize = 1024;
  let sampleIndex = 0;
  while (sampleIndex < totalSamples) {
    const count = Math.min(blockSize, totalSamples - sampleIndex);
    const left = new Float32Array(count);
    const right = stereo ? new Float32Array(count) : null;
    for (let i=0;i<count;i++) {
      const value = 0.5 * Math.sin(2*Math.PI*997*(sampleIndex+i)/sampleRate);
      left[i] = value;
      if (right) right[i] = invertRight ? -value : value;
    }
    const output = new Float32Array(count);
    const channels = stereo ? [left,right] : [left];
    ctx.loudnessProcessor.onaudioprocess({
      inputBuffer:{numberOfChannels:channels.length,getChannelData:(channel)=>channels[channel]},
      outputBuffer:{numberOfChannels:1,getChannelData:()=>output}
    });
    assert.ok(output.every(v=>v===0), 'El procesador debe mantener la salida silenciosa.');
    sampleIndex += count;
  }

  const expectedMono = -9.0303;
  const expected = expectedMono + (stereo ? 3.0103 : 0);
  assert.ok(ctx.integratedLufs!==null, 'Integrated no produjo lectura.');
  assert.ok(Math.abs(ctx.integratedLufs-expected)<0.12,
    `LUFS incorrectos a ${sampleRate} Hz ${stereo?'estéreo':'mono'}: ${ctx.integratedLufs} vs ${expected}`);
  assert.ok(ctx.momentaryLufs!==null && Math.abs(ctx.momentaryLufs-expected)<0.12,
    `Momentary incorrecto a ${sampleRate} Hz: ${ctx.momentaryLufs}`);
  assert.ok(ctx.shortTermLufs!==null && Math.abs(ctx.shortTermLufs-expected)<0.15,
    `Short-Term incorrecto a ${sampleRate} Hz: ${ctx.shortTermLufs}`);
  assert.ok(ctx.truePeakDb!==-120 && Math.abs(ctx.truePeakDb-(-6.0206))<0.25,
    `True Peak incorrecto a ${sampleRate} Hz: ${ctx.truePeakDb}`);
  assert.ok(ctx.loudnessElapsedSamples>=totalSamples);
  assert.ok(ctx.maxMomentaryLufs!==null && ctx.maxMomentaryLufs>=ctx.momentaryLufs-0.01,'Max Momentary no puede quedar por debajo de la lectura actual.');
  assert.ok(ctx.maxShortTermLufs!==null && ctx.maxShortTermLufs>=ctx.shortTermLufs-0.01,'Max Short-Term no puede quedar por debajo de la lectura actual.');
  assert.ok(Math.abs(ctx.plrDb-(ctx.maxTruePeakDb-ctx.integratedLufs))<1e-9,'PLR debe ser Max True Peak menos Integrated Loudness.');
  return {
    sampleRate,channels:stereo?2:1,
    integrated:Number(ctx.integratedLufs.toFixed(4)),
    momentary:Number(ctx.momentaryLufs.toFixed(4)),
    shortTerm:Number(ctx.shortTermLufs.toFixed(4)),
    truePeak:Number(ctx.truePeakDb.toFixed(4)),
    lra:ctx.lraValue===null?null:Number(ctx.lraValue.toFixed(4))
  };
}

const results=[];
for (const rate of [44100,48000,96000,192000]) results.push(runSignal(rate,false));
results.push(runSignal(48000,true));
results.push(runSignal(48000,true,true));
console.log('LOUDNESS_END_TO_END: PASS');
console.log('REFERENCE_TONE_RESULTS:',JSON.stringify(results));
