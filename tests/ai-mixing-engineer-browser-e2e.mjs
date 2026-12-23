import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appPath=fileURLToPath(new URL('../preview/index.html',import.meta.url));
function makeVoicePauseWav(seconds=12,sampleRate=48000){
  const samples=seconds*sampleRate,dataBytes=samples*2,wav=Buffer.alloc(44+dataBytes);
  wav.write('RIFF',0);wav.writeUInt32LE(36+dataBytes,4);wav.write('WAVE',8);
  wav.write('fmt ',12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);
  wav.writeUInt16LE(1,22);wav.writeUInt32LE(sampleRate,24);
  wav.writeUInt32LE(sampleRate*2,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(dataBytes,40);
  for(let i=0;i<samples;i++){
    const t=i/sampleRate;
    const active=(t<2)||(t>=5&&t<7);
    const envelope=active?0.16*(0.75+0.25*Math.sin(2*Math.PI*3*t)):0;
    const sample=Math.max(-1,Math.min(1,envelope*Math.sin(2*Math.PI*220*t)));
    wav.writeInt16LE(Math.round(sample*32767),44+i*2);
  }
  return wav;
}
const wav=makeVoicePauseWav();
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(appPath).href);
  await page.locator('#aiAudioFile').setInputFiles({name:'synthetic-vocal-with-pauses.wav',mimeType:'audio/wav',buffer:wav});
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('AUDIO LISTO'),null,{timeout:15000});
  await page.locator('#aiSignalContext').selectOption('vocal');
  await page.locator('#aiAudioPlay').click();
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('ANALIZANDO'),null,{timeout:10000});
  // Primeros 2 s son tono; la pausa calibrable comienza después.
  await page.waitForTimeout(2300);
  assert.equal(await page.locator('#aiVocalCalibrate').isDisabled(),false,'calibration must be available during vocal playback');
  await page.locator('#aiVocalCalibrate').click();
  await page.waitForFunction(()=>document.querySelector('#aiVocalCalibrationStatus')?.textContent.includes('FONDO CALIBRADO'),null,{timeout:7000});
  const calibration=await page.locator('#aiVocalCalibrationStatus').textContent();
  assert.match(calibration,/FONDO CALIBRADO/,'stable pause should calibrate');
  // Let the tracker observe the remainder of the first pause.
  await page.waitForTimeout(1800);
  const metrics=await page.locator('#aiMetricsSnapshot').textContent();
  assert.match(metrics,/VOZ · PAUSAS ≥150 ms [1-9]\d*/,'post-calibration silence must register at least one sustained low-level segment');
  const durationMatch=metrics.match(/DURACIÓN ([0-9.]+) s/);
  assert.ok(durationMatch&&Number(durationMatch[1])>=0.15,'detected segment duration must be at least 150 ms');
  await page.locator('#aiAudioStop').click();
  assert.match(await page.locator('#aiAudioStatus').textContent(),/ANÁLISIS DETENIDO/);
  assert.deepEqual(errors,[],'browser must not report uncaught JavaScript errors');
  console.log('AI_MIXING_ENGINEER_VOCAL_PAUSE_BROWSER_E2E: PASS');
  console.log('CALIBRATION:',calibration);
  console.log('METRICS:',metrics.split('\n').filter(x=>x.includes('VOZ · PAUSAS')||x.includes('VOZ · TIEMPO ANALIZADO')).join(' | '));
  console.log('BROWSER_ERRORS:',JSON.stringify(errors));
}finally{
  await browser.close();
}
