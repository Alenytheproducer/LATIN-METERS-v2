import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html=await readFile(new URL('../preview/index.html',import.meta.url),'utf8');
function extract(name){
  const m=html.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`));
  assert.ok(m,`No se encontró ${name}()`);
  return m[0];
}
const drawGrid=extract('drawGrid'),drawVector=extract('drawVector');
const context=vm.createContext({});
vm.runInContext(`
var leftTime=new Float32Array(16384),rightTime=new Float32Array(16384);
for(var i=0;i<leftTime.length;i++){leftTime[i]=Math.sin(i*.1);rightTime[i]=Math.cos(i*.1);}
var stereoAvailable=true;
var calls={lineTo:0,labels:[]};
var ctx={clearRect:function(){},beginPath:function(){},moveTo:function(){},lineTo:function(){calls.lineTo++;},
stroke:function(){},arc:function(){},save:function(){},clip:function(){},restore:function(){},
fillText:function(v){calls.labels.push(v);}};
`+drawGrid+'\\n'+drawVector,context);
vm.runInContext('drawVector(ctx,260,205,false)',context);
const normal=vm.runInContext('({lineTo:calls.lineTo,labels:calls.labels.slice()})',context);
assert.equal(normal.lineTo,4099,'El vectorscope normal debe trazar 4096 puntos más la cuadrícula.');
assert.deepEqual(Array.from(normal.labels),['M','S','L','R'],'NORMAL debe mostrar exclusivamente M, L, R y S.');
vm.runInContext('calls.lineTo=0;calls.labels=[];drawVector(ctx,74,74,true)',context);
const mini=vm.runInContext('({lineTo:calls.lineTo,labels:calls.labels.slice()})',context);
assert.equal(mini.lineTo,2051,'El vectorscope MINI debe trazar 2048 puntos más la cuadrícula.');
assert.deepEqual(Array.from(mini.labels),[],'MINI no debe mostrar letras.');
console.log('STEREOSCOPE_RENDERING: PASS');
console.log('VECTORSCOPE_SAMPLE_POINTS:',JSON.stringify({normal:4096,mini:2048}));
console.log('VECTORSCOPE_LABELS:',JSON.stringify({normal:normal.labels,mini:mini.labels}));
