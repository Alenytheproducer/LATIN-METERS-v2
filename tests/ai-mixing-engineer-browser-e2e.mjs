import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appPath=fileURLToPath(new URL('../preview/index.html',import.meta.url));
const wavPath=join(tmpdir(),'latin-meters-vocal-calibration-silence.wav');
function makeSilentWav(seconds=8,sampleRate=48000){
  const samples=seconds*sampleRate, dataBytes=samples*2, wav=Buffer.alloc(44+dataBytes);
  wav.write('RIFF',0);wav.writeUInt32LE(36+dataBytes,4);wav.write('WAVE',8);
  wav.write('fmt ',12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);
  wav.writeUInt16LE(1,22);wav.writeUInt32LE(sampleRate,24);
  wav.writeUInt32LE(sampleRate*2,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(dataBytes,40);
  return wav;
}
await writeFile(wavPath,makeSilentWav());
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(appPath).href);
  const file=page.locator('#aiAudioFile');
  await file.setInputFiles({name:'vocal-calibration-silence.wav',mimeType:'audio/wav',buffer:makeSilentWav()});
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('AUDIO LISTO'),null,{timeout:15000});
  assert.equal(await page.locator('#aiAudioPlay').isDisabled(),false,'play must enable after WAV decode');
  await page.locator('#aiSignalContext').selectOption('vocal');
  assert.equal(await page.locator('#aiVocalCalibrate').isDisabled(),true,'calibration stays disabled before playback');
  await page.locator('#aiAudioPlay').click();
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('ANALIZANDO'),null,{timeout:10000});
  await page.waitForFunction(()=>document.querySelector('#aiVocalCalibrate')?.disabled===false,null,{timeout:5000});
  await page.locator('#aiVocalCalibrate').click();
  await page.waitForFunction(()=>document.querySelector('#aiVocalCalibrationStatus')?.textContent.includes('FONDO CALIBRADO'),null,{timeout:7000});
  const calibration=await page.locator('#aiVocalCalibrationStatus').textContent();
  assert.match(calibration,/FONDO CALIBRADO/,'stable silent calibration should be accepted');
  await page.locator('#aiAudioStop').click();
  assert.match(await page.locator('#aiAudioStatus').textContent(),/ANÁLISIS DETENIDO/);
  assert.equal(await page.locator('#aiAudioPlay').isDisabled(),false,'play must re-enable after stop');
  assert.equal(await page.locator('#aiAudioStop').isDisabled(),true,'stop must disable after stop');
  assert.equal(await page.locator('#aiVocalCalibrate').isDisabled(),true,'calibration must disable after stop');
  assert.deepEqual(errors,[],'browser must not report uncaught JavaScript errors');
  console.log('AI_MIXING_ENGINEER_BROWSER_E2E: PASS');
  console.log('AI_VOCAL_CALIBRATION_RESULT:',calibration);
  console.log('AI_BROWSER_ERRORS:',JSON.stringify(errors));
}finally{
  await browser.close();
}
