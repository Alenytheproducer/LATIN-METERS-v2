import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appPath=fileURLToPath(new URL('../preview/index.html',import.meta.url));
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
try{
  const results=[];
  for(const requestedRate of [48000,96000,192000]){
    const page=await browser.newPage();
    const pageErrors=[];
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.addInitScript(()=>{
      const requestedRate=Number(location.hash.replace('#rate=',''))||48000;
      window.__lmPerf={durations:[],sampleRate:0,requestedRate};
      const NativeAudioContext=window.AudioContext;
      window.AudioContext=new Proxy(NativeAudioContext,{
        construct(target,args){
          const options={...(args[0]||{}),sampleRate:requestedRate};
          return Reflect.construct(target,[options]);
        }
      });
      const original=NativeAudioContext.prototype.createScriptProcessor;
      NativeAudioContext.prototype.createScriptProcessor=function(...args){
        const node=original.apply(this,args);
        window.__lmPerf.sampleRate=this.sampleRate;
        let proto=Object.getPrototypeOf(node),descriptor=null;
        while(proto&&!descriptor){descriptor=Object.getOwnPropertyDescriptor(proto,'onaudioprocess');proto=Object.getPrototypeOf(proto);}
        if(!descriptor||!descriptor.set)throw new Error('No se pudo instrumentar onaudioprocess.');
        Object.defineProperty(node,'onaudioprocess',{
          configurable:true,
          get(){return descriptor.get?descriptor.get.call(node):null;},
          set(fn){
            if(typeof fn!=='function'){descriptor.set.call(node,fn);return;}
            const wrapped=function(event){
              const start=performance.now();
              try{return fn.call(node,event);}
              finally{window.__lmPerf.durations.push(performance.now()-start);}
            };
            descriptor.set.call(node,wrapped);
          }
        });
        return node;
      };
    });
    await page.goto(pathToFileURL(appPath).href+'#rate='+requestedRate);
    await page.locator('#testSignalBtn').click();
    await page.waitForFunction(()=>document.querySelector('#micStatus')?.textContent.includes('TEST'),null,{timeout:10000});
    await page.waitForTimeout(7000);
    const stats=await page.evaluate(()=>{
      const values=window.__lmPerf.durations.slice().sort((a,b)=>a-b);
      const mean=values.reduce((a,b)=>a+b,0)/Math.max(1,values.length);
      const p95=values[Math.floor((values.length-1)*0.95)]||0;
      return {count:values.length,meanMs:mean,p95Ms:p95,maxMs:values[values.length-1]||0,sampleRate:window.__lmPerf.sampleRate,status:document.querySelector('#micStatus')?.textContent};
    });
    assert.ok(stats.count>=100,`Se recibieron pocos callbacks a ${requestedRate} Hz: ${stats.count}`);
    assert.equal(stats.sampleRate,requestedRate,`El navegador no respetó ${requestedRate} Hz.`);
    const budget=1024/stats.sampleRate*1000;
    assert.ok(stats.p95Ms<budget*0.75,`El p95 supera el 75% del bloque a ${requestedRate} Hz: ${stats.p95Ms} ms / ${budget} ms`);
    assert.deepEqual(pageErrors,[],`La página produjo errores JavaScript a ${requestedRate} Hz.`);
    results.push({...stats,meanMs:+stats.meanMs.toFixed(4),p95Ms:+stats.p95Ms.toFixed(4),maxMs:+stats.maxMs.toFixed(4),blockBudgetMs:+budget.toFixed(3),p95BudgetPercent:+(stats.p95Ms/budget*100).toFixed(2)});
    await page.close();
  }
  console.log('LOUDNESS_BROWSER_CALLBACK: PASS');
  console.log('BROWSER_CALLBACK_METRICS:',JSON.stringify(results));
}finally{await browser.close();}
