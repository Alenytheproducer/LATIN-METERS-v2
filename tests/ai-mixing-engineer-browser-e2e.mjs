import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appPath=fileURLToPath(new URL('../preview/index.html',import.meta.url));
function makeVoicePauseWav(seconds=11,sampleRate=48000){
  const samples=seconds*sampleRate,dataBytes=samples*2,wav=Buffer.alloc(44+dataBytes);
  wav.write('RIFF',0);wav.writeUInt32LE(36+dataBytes,4);wav.write('WAVE',8);
  wav.write('fmt ',12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);
  wav.writeUInt16LE(1,22);wav.writeUInt32LE(sampleRate,24);
  wav.writeUInt32LE(sampleRate*2,28);wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(dataBytes,40);
  // Xorshift32 determinista: ruido blanco con RMS objetivo cercano a -60 dBFS.
  let seed=0x1a2b3c4d;
  function randomSigned(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/0xffffffff*2-1;}
  const noiseRms=Math.pow(10,-60/20),noisePeak=noiseRms*Math.sqrt(3);
  for(let i=0;i<samples;i++){
    const t=i/sampleRate;
    const active=(t<1.5)||(t>=5&&t<6);
    const broadbandEvent=t>=7&&t<8.5;
    const tone=active?Math.SQRT2*Math.pow(10,-18/20)*Math.sin(2*Math.PI*220*t):0;
    const eventNoise=broadbandEvent?randomSigned()*Math.pow(10,-35/20)*Math.sqrt(3):0;
    const noise=active?0:(broadbandEvent?eventNoise:randomSigned()*noisePeak);
    const sample=Math.max(-1,Math.min(1,tone+noise));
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
  await page.locator('#aiAudioFile').setInputFiles({name:'synthetic-vocal-with-minus-60dbfs-noise-floor.wav',mimeType:'audio/wav',buffer:wav});
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('AUDIO LISTO'),null,{timeout:15000});

  assert.equal(await page.locator('#aiReferenceCompare').isDisabled(),true,'reference comparison must wait for both files');
  await page.locator('#aiReferenceFile').setInputFiles({name:'synthetic-reference-same-as-premaster.wav',mimeType:'audio/wav',buffer:wav});
  await page.waitForFunction(()=>document.querySelector('#aiReferenceComparison')?.textContent.includes('LISTA PARA COMPARAR'),null,{timeout:15000});
  assert.equal(await page.locator('#aiReferenceCompare').isDisabled(),false,'reference comparison should enable after both files decode');
  await page.locator('#aiReferenceCompare').click();
  await page.waitForFunction(()=>document.querySelector('#aiReferenceComparison')?.textContent.includes('NIVEL YA IGUALADO'),null,{timeout:10000});
  const referenceComparison=await page.locator('#aiReferenceComparison').textContent();
  assert.match(referenceComparison,/REFERENCIA .*LUFS-I .*PREMASTER .*LUFS-I/,'A/B comparison must show both integrated loudness readings');
  assert.match(referenceComparison,/GANANCIA REFERENCIA: 0.0 dB/,'identical reference and premaster should require no monitor gain offset');

  assert.match(referenceComparison,/ANÁLISIS TONAL · VENTANAS/,'A/B comparison must calculate offline tonal spectrum windows');
  assert.match(referenceComparison,/SUB 20–60 Hz/,'tonal comparison must report SUB band');
  assert.match(referenceComparison,/AIR 8–20 kHz/,'tonal comparison must report AIR band');
  assert.match(referenceComparison,/no son objetivos de EQ/,'tonal guidance must not prescribe EQ from spectrum alone');

  const tonalEqGuidance=await page.locator('#aiTonalEqGuidance').textContent();
  assert.match(tonalEqGuidance,/SIN AJUSTE TONAL SUGERIDO/,'identical reference and premaster should not suggest unnecessary EQ');
  const tonalEqPanel=await page.locator('#aiTonalEqGuidance').evaluate(el=>el.parentElement.textContent);
  assert.match(tonalEqPanel,/GUÍA PARA FRUITY PARAMETRIC EQ 2/,'the tonal EQ panel should explain which EQ the coaching targets');



  await page.locator('#aiSignalContext').selectOption('vocal');
  assert.equal(await page.locator('#aiCoachTitle').textContent(),'LIMPIEZA DE VOZ','the coach should show only the current vocal task');
  assert.match(await page.locator('#aiCoachProgress').textContent(),/PASO 1 DE 7/,'the coach should show discreet progress without listing future tasks');
  assert.equal(await page.locator('#aiVocalCleanupConcern').isVisible(),false,'legacy vocal controls must be hidden behind the sequential coach');
  await page.locator('#aiCoachChoice').selectOption('breaths');
  await page.locator('#aiCoachConfirm').click();
  assert.match(await page.locator('#aiCoachGuide').textContent(),/2–6 dB/,'the current step should show one concrete cleanup recommendation');
  assert.equal(await page.locator('#aiVocalCleanupConcern').inputValue(),'breaths','the coach should sync its choice to the existing cleanup logic');
  await page.locator('#aiCoachResult').selectOption('better');
  await page.locator('#aiCoachConfirm').click();
  assert.equal(await page.locator('#aiCoachNext').isDisabled(),false,'next step should unlock only after a better result is confirmed');
  await page.locator('#aiCoachNext').click();
  assert.equal(await page.locator('#aiCoachTitle').textContent(),'PLOSIVAS Y GRAVES','the next task should appear only after confirmation');
  await page.locator('#aiCoachChoice').selectOption('plosives');
  await page.locator('#aiCoachConfirm').click();
  await page.locator('#aiCoachResult').selectOption('worse');
  await page.locator('#aiCoachConfirm').click();
  assert.equal(await page.locator('#aiCoachNext').isDisabled(),true,'a worse result must block progression');
  assert.match(await page.locator('#aiCoachStatus').textContent(),/Deshaz únicamente el último cambio/,'a worse result must instruct undoing only the last change');
  await page.locator('#aiCoachResult').selectOption('help');
  await page.locator('#aiCoachConfirm').click();
  assert.equal(await page.locator('#aiCoachNext').isDisabled(),true,'asking for help must not advance the session');
  await page.locator('#aiVocalCleanupConcern').evaluate(el=>{el.value='pending';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#aiVocalPlosiveConcern').evaluate(el=>{el.value='pending';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#aiAudioPlay').click();
  await page.waitForFunction(()=>document.querySelector('#aiAudioStatus')?.textContent.includes('ANALIZANDO'),null,{timeout:10000});
  // El tono termina a 1,5 s; calibrar dentro del fondo determinista de aproximadamente -60 dBFS.
  await page.waitForTimeout(1800);
  assert.equal(await page.locator('#aiVocalCalibrate').isDisabled(),false,'calibration must be available during vocal playback');
  await page.locator('#aiVocalCalibrate').click();
  await page.waitForFunction(()=>document.querySelector('#aiVocalCalibrationStatus')?.textContent.includes('FONDO CALIBRADO'),null,{timeout:7000});
  const calibration=await page.locator('#aiVocalCalibrationStatus').textContent();
  assert.match(calibration,/FONDO CALIBRADO/,'stable non-silent background should calibrate');
  const floorMatch=calibration.match(/FONDO CALIBRADO · (-?[0-9.]+) dBFS · UMBRAL (-?[0-9.]+) dBFS/);
  assert.ok(floorMatch,'calibration must expose measured floor and threshold');
  const measuredFloor=Number(floorMatch[1]),measuredThreshold=Number(floorMatch[2]);
  assert.ok(measuredFloor>=-66&&measuredFloor<=-54,`noise floor should be near -60 dBFS, got ${measuredFloor}`);
  assert.ok(Math.abs(measuredThreshold-(measuredFloor+10))<=0.11,'threshold must be measured floor + 10 dB');
  // El tono vuelve de 5 a 6 s para interrumpir la pausa; luego vuelve el fondo bajo.
  await page.waitForTimeout(5500);
  const metrics=await page.locator('#aiMetricsSnapshot').textContent();
  assert.equal(await page.locator('#aiVocalSibilanceCheck').count(),1,'manual sibilance confirmation control must be present');
  assert.equal(await page.locator('#aiVocalCleanupConcern').count(),1,'vocal cleanup concern control must be present');
  assert.equal(await page.locator('#aiVocalCleanupConcern').inputValue(),'pending','vocal cleanup must default to pending');
  assert.equal(await page.locator('#aiVocalPlosiveConcern').count(),1,'manual plosive confirmation control must be present');
  assert.equal(await page.locator('#aiVocalPlosiveConcern').inputValue(),'pending','plosive decision must default to pending');
  await page.locator('#aiSignalContext').selectOption('mix');
  assert.equal(await page.locator('#aiVocalBeatConcern').inputValue(),'pending','voice-beat concern must default to pending');
  assert.equal(await page.locator('#aiVocalBeatResult').inputValue(),'pending','voice-beat check must require one adjustment first');
  await page.locator('#aiVocalBeatConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'buried');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('+1 dB'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/no cambies EQ ni compresión todavía/,'buried voice should receive a single fader-first action');
  await page.locator('#aiVocalBeatResult').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'worse');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('Deshaz únicamente ese cambio'),null,{timeout:3000});
  await page.locator('#aiVocalBeatResult').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'better');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('escucha otra sección'),null,{timeout:3000});
  await page.locator('#aiSignalContext').selectOption('vocal');
  await page.locator('#aiVocalPlosiveConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'plosives');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('2–6 dB'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/No uses un pasa-altos global/,'plosive coach should recommend localized edits');
  await page.locator('#aiVocalPlosiveConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'low-rumble');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('80–150 Hz'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/2–4 dB/,'rumble coach should offer restrained dynamic EQ starting point');
  await page.locator('#aiVocalPlosiveConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'none');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('No edites ni filtres por rutina'),null,{timeout:3000});
  await page.locator('#aiVocalCleanupConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'breaths');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('2–6 dB'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/clip gain\/automatización/,'breath coach should recommend localized gain edits');
  await page.locator('#aiVocalCleanupConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'room-noise');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('1.5:1–2:1'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/por debajo de las palabras suaves/,'noise coach should protect quiet words');
  await page.locator('#aiVocalCleanupConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'natural');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('No limpies por rutina'),null,{timeout:3000});

  assert.equal(await page.locator('#aiVocalEqConcern').count(),1,'manual vocal EQ concern control must be present');
  assert.equal(await page.locator('#aiVocalCompConcern').count(),1,'manual compressor concern control must be present');
  assert.equal(await page.locator('#aiVocalDeesserMode').count(),1,'advanced de-esser mode control must be present');
  assert.equal(await page.locator('#aiVocalSibilanceZone').count(),1,'advanced sibilance zone control must be present');
  assert.equal(await page.locator('#aiVocalSibilanceCheck').inputValue(),'pending','sibilance decision must default to pending');
  await page.locator('#aiVocalSibilanceCheck').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'confirmed');
  await page.locator('#aiVocalDeesserMode').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'split');
  await page.locator('#aiVocalSibilanceZone').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'low');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('Split Band'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/5–7 kHz/,'de-esser coach should use selected frequency zone');
  await page.locator('#aiVocalDeesserMode').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'wide');
  await page.locator('#aiVocalSibilanceZone').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'high');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('Wide Band'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/7–9 kHz/,'de-esser coach should update to upper frequency zone');

  assert.equal(await page.locator('#aiVocalCompConcern').inputValue(),'pending','compressor concern must default to pending');
  await page.locator('#aiVocalCompConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'uneven');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('10–30 ms'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/2–4 dB/,'compressor coach should show restrained gain reduction');
  await page.locator('#aiVocalCompConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'already-controlled');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('No añadas otro compresor'),null,{timeout:3000});
  assert.equal(await page.locator('#aiVocalEqConcern').inputValue(),'pending','EQ concern must default to pending');
  await page.locator('#aiVocalEqConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'muddy');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('200–500 Hz'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/-1 a -3 dB/,'muddy EQ guidance should show conservative starting cut');
  await page.locator('#aiVocalEqConcern').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'none');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('No hagas cortes ni realces'),null,{timeout:3000});

  const initialDiagnostic=await page.locator('#aiDiagnosticReport').textContent();
  if(/PERFIL AGUDO [1-9]/.test(metrics)){
    await page.locator('#aiVocalSibilanceCheck').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'confirmed');
    await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('7–9 kHz'),null,{timeout:3000});
    const deEsserGuidance=await page.locator('#aiDiagnosticReport').textContent();
    assert.match(deEsserGuidance,/1–3 dB/,'confirmed sibilance should expose cautious starting reduction');
    await page.locator('#aiVocalSibilanceCheck').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'not-sibilance');
    await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('No uses de-esser'),null,{timeout:3000});
  }else{
    assert.match(initialDiagnostic,/confirma abajo|sibilancias molestas/i,'without confirmed profile, guidance must remain a listening check');
  }
  assert.match(metrics,/VOZ · PAUSAS ≥150 ms [1-9]\d*/,'post-calibration silence must register at least one sustained low-level segment');
  const broadbandMatch=metrics.match(/VOZ · TRAMOS DE BANDA ANCHA ≥150 ms ([1-9]\d*) · DURACIÓN ([0-9.]+) s/);
  assert.ok(broadbandMatch,'synthetic broadband event above the calibrated floor should be reported as a texture candidate. Metrics: '+metrics);
  assert.ok(Number(broadbandMatch[2])>=0.15,'broadband candidate duration must be at least 150 ms');
  const durationMatch=metrics.match(/DURACIÓN ([0-9.]+) s/);
  assert.ok(durationMatch&&Number(durationMatch[1])>=0.15,'detected segment duration must be at least 150 ms');
  const percentMatch=metrics.match(/BAJO UMBRAL ([0-9.]+)%/);
  if(percentMatch)assert.ok(Number(percentMatch[1])<=100,'low-level percentage must never exceed 100%');
  assert.ok(!/VOZ · PAUSAS ≥150 ms 0(?:\D|$)/.test(metrics),'active tone must not erase all detected low-level pauses');
  await page.locator('#aiSignalContext').selectOption('premaster');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('OBJETIVO RMS'),null,{timeout:5000});
  const masterMetrics=await page.locator('#aiMetricsSnapshot').textContent();
  const masterReport=await page.locator('#aiDiagnosticReport').textContent();
  assert.match(masterMetrics,/RMS PROGRAMA .*dB RMS AES17/,'mastering metrics must expose full-program AES17 RMS');
  assert.match(masterMetrics,/OBJETIVO ORIENTATIVO · −9 a −7 dB RMS AES17 · TRUE PEAK ≤ −1.0 dBTP/,'mastering target and true-peak ceiling must be visible');
  assert.match(masterReport,/TRUE PEAK · .*Dentro del techo preventivo|TRUE PEAK · .*Supera el techo preventivo/,'mastering diagnostic must evaluate true peak against the conservative ceiling');
  assert.match(masterReport,/el medidor no puede garantizar ausencia de saturación audible/,'mastering diagnostic must retain the listening limitation');

  assert.equal(await page.locator('#aiMasteringStep').inputValue(),'prep','mastering chain should start at premaster preparation');
  await page.locator('#aiMasteringStep').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'eq');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('PASO 2 · EQ CORRECTIVA'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/0.5–1.5 dB/,'EQ stage should provide restrained corrective starting values');
  await page.locator('#aiMasteringResult').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'worse');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('Deshaz únicamente ese cambio'),null,{timeout:3000});
  await page.locator('#aiMasteringResult').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'pending');
  await page.locator('#aiMasteringStep').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'limiter');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('limitador con True Peak'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/−1.0 dBTP/,'limiter stage must specify conservative true-peak ceiling');
  await page.locator('#aiMasteringStep').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'verify');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('24-bit'),null,{timeout:3000});
  assert.match(await page.locator('#aiMetricsSnapshot').textContent(),/CADENA · VERIFY · RESULTADO PENDING/,'mastering stage and result should be reflected in metrics');

  assert.equal(await page.locator('#aiMasteringListenCheck').inputValue(),'pending','mastering listening approval must start unverified');
  await page.locator('#aiMasteringListenCheck').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'distortion');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('se reporta distorsión o aspereza'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/No apruebes el máster/,'reported audible distortion must block mastering approval');
  await page.locator('#aiMasteringListenCheck').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},'clean');
  await page.waitForFunction(()=>document.querySelector('#aiDiagnosticReport')?.textContent.includes('comprobación manual'),null,{timeout:3000});
  assert.match(await page.locator('#aiDiagnosticReport').textContent(),/archivo de distribución codificado/,'clean listening report must still request lossy delivery verification');
  assert.match(await page.locator('#aiMetricsSnapshot').textContent(),/ESCUCHA · CLEAN/,'manual listening status should be visible in the mastering snapshot');
  await page.locator('#aiAudioStop').click();
  assert.match(await page.locator('#aiAudioStatus').textContent(),/ANÁLISIS DETENIDO/);
  assert.deepEqual(errors,[],'browser must not report uncaught JavaScript errors');
  console.log('AI_MIXING_ENGINEER_VOCAL_NOISE_FLOOR_ADVANCED_DEESSER_EQ_COMPRESSOR_AND_CLEANUP_COACH_BROWSER_E2E: PASS');
  console.log('CALIBRATION:',calibration);
  console.log('MEASURED_FLOOR_DBFS:',measuredFloor,'THRESHOLD_DBFS:',measuredThreshold);
  console.log('METRICS:',metrics.split('\n').filter(x=>x.includes('VOZ · PAUSAS')||x.includes('VOZ · TIEMPO ANALIZADO')).join(' | '));
  console.log('BROWSER_ERRORS:',JSON.stringify(errors));
}finally{
  await browser.close();
}
