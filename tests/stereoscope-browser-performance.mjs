import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appPath=fileURLToPath(new URL('../preview/index.html',import.meta.url));
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.addInitScript(()=>{
    window.__lmFramePerf={durations:[],rafCount:0};
    const nativeRAF=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=function(callback){
      return nativeRAF(function(timestamp){
        const start=performance.now();
        try{return callback(timestamp);}
        finally{
          const elapsed=performance.now()-start;
          window.__lmFramePerf.durations.push(elapsed);
          window.__lmFramePerf.rafCount++;
        }
      });
    };
  });
  await page.goto(pathToFileURL(appPath).href);
  await page.locator('#testSignalBtn').click();
  await page.waitForFunction(()=>document.querySelector('#micStatus')?.textContent.includes('TEST'),null,{timeout:10000});
  await page.waitForTimeout(2000);
  // Validate the real NORMAL/MINI controls and internal stereo test signals.
  const rack=page.locator('.rack-unit');
  await page.locator('#btnModeMini').click();
  assert.ok(await rack.evaluate(el=>el.classList.contains('is-mini')),'MINI debe activar la vista compacta.');
  await page.locator('#miniToNormBtn').click();
  assert.ok(!(await rack.evaluate(el=>el.classList.contains('is-mini'))),'El retorno desde MINI debe restaurar NORMAL.');
  await page.locator('#btnModeMini').click();
  await page.locator('#miniToNormBtn').click();
  assert.ok(!(await rack.evaluate(el=>el.classList.contains('is-mini'))),'NORMAL debe quedar activo tras el cambio.');
  const phaseBar=page.locator('#phaseBarFill');
  async function checkSignal(mode,kind){
    await page.locator('#testMode').selectOption(mode);
    await page.waitForTimeout(1100);
    const left=parseFloat(await phaseBar.evaluate(el=>el.style.left))||0;
    const rail=await phaseBar.evaluate(el=>el.parentElement.clientWidth);
    const ratio=left/Math.max(1,rail-6);
    if(kind==='positive')assert.ok(ratio>0.8,mode+' debe indicar correlación positiva; posición='+ratio);
    if(kind==='negative')assert.ok(ratio<0.2,mode+' debe indicar correlación negativa; posición='+ratio);
    if(kind==='neutral')assert.ok(ratio>0.30&&ratio<0.70,mode+' debe indicar correlación cercana a cero; posición='+ratio);
  }
  await checkSignal('c','positive');
  await checkSignal('s','negative');
  await checkSignal('invert','negative');
  await checkSignal('phase90','neutral');
  await page.locator('#testMode').selectOption('c');
  await page.waitForTimeout(500);
  await page.evaluate(()=>{window.__lmFramePerf.durations=[];window.__lmFramePerf.rafCount=0;});
  await page.waitForTimeout(7000);
  const stats=await page.evaluate(()=>{
    const values=window.__lmFramePerf.durations.slice().sort((a,b)=>a-b);
    const percentile=p=>values[Math.min(values.length-1,Math.floor((values.length-1)*p))]||0;
    return {frames:values.length,meanMs:values.reduce((a,b)=>a+b,0)/Math.max(1,values.length),
      p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),maxMs:values.at(-1)||0,
      sampleStatus:document.querySelector('#micStatus')?.textContent};
  });
  assert.ok(stats.frames>=200,'Se capturaron muy pocos frames: '+stats.frames);
  assert.ok(stats.p95Ms<16.67,'P95 de renderizado supera un frame de 60 Hz: '+stats.p95Ms+' ms');
  assert.ok(stats.p99Ms<33.34,'P99 de renderizado supera dos frames de 60 Hz: '+stats.p99Ms+' ms');
  assert.deepEqual(pageErrors,[],'La página produjo errores JavaScript.');
  console.log('STEREOSCOPE_BROWSER_RENDER: PASS');
  console.log('STEREOSCOPE_FRAME_METRICS:',JSON.stringify({...stats,
    meanMs:+stats.meanMs.toFixed(4),p50Ms:+stats.p50Ms.toFixed(4),p95Ms:+stats.p95Ms.toFixed(4),
    p99Ms:+stats.p99Ms.toFixed(4),maxMs:+stats.maxMs.toFixed(4)}));
}finally{await browser.close();}
