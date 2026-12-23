import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../preview/index.html', import.meta.url), 'utf8');
const match = html.match(/function calcCorrelation\(l,r\) \{[\s\S]*?\n  \}/);
assert.ok(match, 'No se encontró calcCorrelation() en preview/index.html');
const ctx = vm.createContext({});
vm.runInContext('function clamp(v,a,b){return Math.max(a,Math.min(b,v));}\n'+match[0], ctx);

const n = 16384, bin = 37;
function pair(amplitude=0.5, offsetL=0, offsetR=0, mode='same') {
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i=0;i<n;i++) {
    const p=2*Math.PI*bin*i/n;
    const a=amplitude*Math.sin(p);
    l[i]=offsetL+a;
    r[i]=offsetR+(mode==='invert'?-a:mode==='quadrature'?amplitude*Math.cos(p):mode==='different'?amplitude*Math.sin(2*Math.PI*53*i/n):mode==='gain'?0.1*a:a);
  }
  return [l,r];
}
function correlation(mode, amplitude=0.5, offsetL=0, offsetR=0) {
  const [l,r]=pair(amplitude,offsetL,offsetR,mode);
  return ctx.calcCorrelation(l,r);
}
const cases = [
  ['idéntica',correlation('same'),1,1e-5],
  ['invertida',correlation('invert'),-1,1e-5],
  ['cuadratura',correlation('quadrature'),0,0.02],
  ['frecuencias ortogonales',correlation('different'),0,0.02],
  ['ganancia distinta',correlation('gain'),1,1e-5],
  ['offset DC eliminado',correlation('same',0.5,0.25,-0.15),1,1e-5],
  ['nivel -80 dBFS',correlation('same',1e-4),1,1e-4],
  ['nivel -100 dBFS',correlation('same',1e-5),1,0.002]
];
for (const [name,value,expected,tolerance] of cases) {
  assert.ok(Math.abs(value-expected)<=tolerance, name+': correlación '+value+' esperada '+expected);
}
const silence = new Float32Array(n);
assert.equal(ctx.calcCorrelation(silence,silence),0,'El silencio debe devolver correlación neutra.');
const oneSilent = new Float32Array(n);
const [active] = pair(0.5);
assert.equal(ctx.calcCorrelation(active,oneSilent),0,'Un canal silencioso no debe producir correlación indefinida.');

const smoothMatch=html.match(/function smoothCorrelation[(]value, returningToCenter[)] [{][\s\S]*?\n  }/);
assert.ok(smoothMatch,'No se encontró smoothCorrelation().');
const smoothContext=vm.createContext({});
vm.runInContext(`
var fakeNow=1000,performance={now:function(){return fakeNow;}};
var correlationLastTime=0,correlationSmooth=null;
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
`+smoothMatch[0],smoothContext);
const initial=vm.runInContext('smoothCorrelation(0,false)',smoothContext);
assert.equal(initial,0);
const after150=vm.runInContext('fakeNow=1150;smoothCorrelation(1,false)',smoothContext);
assert.ok(Math.abs(after150-(1-Math.exp(-0.15/0.6)))<1e-12,'El suavizado debe seguir el delta monotónico de 150 ms.');
const afterClockJump=vm.runInContext('fakeNow=1100;smoothCorrelation(-1,false)',smoothContext);
assert.equal(afterClockJump,after150,'Un salto atrás del reloj no debe invertir el suavizado.');
const afterLongPause=vm.runInContext('fakeNow=10000;smoothCorrelation(-1,false)',smoothContext);
const expectedLong=afterClockJump+(1-Math.exp(-0.25/0.6))*(-1-afterClockJump);
assert.ok(Math.abs(afterLongPause-expectedLong)<1e-12,'El delta temporal debe limitarse a 250 ms.');

console.log('STEREOSCOPE_CORRELATION: PASS');
console.log('STEREOSCOPE_RESULTS:',JSON.stringify(cases.map(([name,value])=>({name,value:Number(value.toFixed(6))}))));
