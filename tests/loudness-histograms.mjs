import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const constants = html.match(/var LOUDNESS_HIST_MIN=[^;]+;/)?.[0];
const clampFn = html.match(/function clamp\(value, min, max\) \{[^\n]*\}/)?.[0];
assert.ok(constants && clampFn,'No se encontraron las constantes del histograma o clamp.');
function extract(name) {
  const found = html.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`));
  assert.ok(found,`No se encontró ${name} en el código principal.`);
  return found[0];
}
const declarations = `
var integratedHistCount=new Uint32Array(Math.round((LOUDNESS_HIST_MAX-LOUDNESS_HIST_MIN)/INTEGRATED_HIST_STEP)+1);
var integratedHistPower=new Float64Array(integratedHistCount.length),integratedHistTotal=0,integratedHistPowerTotal=0,integratedHistMaxIndex=-1;
var lraHistCount=new Uint32Array(Math.round((LOUDNESS_HIST_MAX-LOUDNESS_HIST_MIN)/LRA_HIST_STEP)+1);
var lraHistPower=new Float64Array(lraHistCount.length),lraHistTotal=0,lraHistPowerTotal=0,lraHistMaxIndex=-1;
`;
const source = [
  constants,declarations,clampFn,
  extract('addIntegratedBlock'),extract('integratedLoudness'),
  extract('addLraShortTerm'),extract('calculateLra')
].join('\n');
const ctx = vm.createContext({});
vm.runInContext(source,ctx);
assert.equal(ctx.integratedHistCount.length,120001,'El histograma integrado debe ser fijo y de alta resolución.');
assert.equal(ctx.lraHistCount.length,120001,'El histograma LRA debe ser fijo y de alta resolución.');

function reset() {
  ctx.integratedHistCount.fill(0);ctx.integratedHistPower.fill(0);ctx.integratedHistTotal=0;ctx.integratedHistPowerTotal=0;ctx.integratedHistMaxIndex=-1;
  ctx.lraHistCount.fill(0);ctx.lraHistPower.fill(0);ctx.lraHistTotal=0;ctx.lraHistPowerTotal=0;ctx.lraHistMaxIndex=-1;
}
function directIntegrated(levels) {
  const abs=levels.filter(v=>Number.isFinite(v)&&v>=-70);
  if(!abs.length)return null;
  const powers=abs.map(v=>10**((v+0.691)/10));
  const gate=(powers.reduce((a,b)=>a+b,0)/powers.length)*0.1;
  const gated=powers.filter(p=>p>=gate);
  return gated.length?-0.691+10*Math.log10(gated.reduce((a,b)=>a+b,0)/gated.length):null;
}
function directLra(levels) {
  const abs=levels.filter(v=>Number.isFinite(v)&&v>=-70);
  if(abs.length<2)return null;
  const mean=abs.reduce((s,v)=>s+10**(v/10),0)/abs.length;
  const gate=10*Math.log10(mean)-20;
  const gated=abs.filter(v=>v>=gate).sort((a,b)=>a-b);
  if(gated.length<2)return null;
  return Math.max(0,gated[Math.round((gated.length-1)*.95)]-gated[Math.round((gated.length-1)*.10)]);
}
let seed=0x12345678;
function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;}
function normal(){return Math.sqrt(-2*Math.log(Math.max(1e-12,random())))*Math.cos(2*Math.PI*random());}
let maxIntegratedError=0,maxLraError=0;
for(let set=0;set<60;set++){
  reset();
  const n=100+Math.floor(random()*2500);
  const mean=-55+random()*40,spread=1+random()*17;
  const levels=[];
  for(let i=0;i<n;i++){
    let v=mean+normal()*spread;
    if(random()<.22)v-=8+random()*18;
    v=Math.max(-85,Math.min(4,v));
    levels.push(v);
    ctx.addIntegratedBlock(10**((v+0.691)/10));
    ctx.addLraShortTerm(v);
  }
  const expectedI=directIntegrated(levels),actualI=ctx.integratedLoudness();
  const expectedL=directLra(levels),actualL=ctx.calculateLra();
  if(expectedI!==null&&actualI!==null)maxIntegratedError=Math.max(maxIntegratedError,Math.abs(expectedI-actualI));
  if(expectedL!==null&&actualL!==null)maxLraError=Math.max(maxLraError,Math.abs(expectedL-actualL));
}
assert.ok(maxIntegratedError<0.05,`Integrated histogram error too high: ${maxIntegratedError} LU`);
assert.ok(maxLraError<0.05,`LRA histogram error too high: ${maxLraError} LU`);

const patterns=[
  {values:[-20,-30],expected:10},
  {values:[-20,-15],expected:5},
  {values:[-40,-20],expected:20},
  {values:[-50,-35,-20,-35,-50],expected:15}
];
for(const p of patterns){
  reset();p.values.forEach(v=>ctx.addLraShortTerm(v));
  assert.ok(Math.abs(ctx.calculateLra()-p.expected)<0.002,`Patrón LRA incorrecto: ${p.values}`);
}
console.log('LOUDNESS_HISTOGRAMS: PASS');
console.log('RANDOM_SETS: 60');
console.log('MAX_INTEGRATED_ERROR_LU:',maxIntegratedError.toFixed(5));
console.log('MAX_LRA_ERROR_LU:',maxLraError.toFixed(5));
console.log('FIXED_HISTOGRAM_BINS:',ctx.integratedHistCount.length);
