import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('preview/index.html', 'utf8');
const marker = 'function updateAiVocalPauseTracking(';
const start = html.indexOf(marker);
assert.notEqual(start, -1, 'pause tracker must exist in the application');
const braceStart = html.indexOf('{', start);
let depth = 0, end = -1;
for (let i = braceStart; i < html.length; i++) {
  if (html[i] === '{') depth++;
  if (html[i] === '}' && --depth === 0) { end = i + 1; break; }
}
assert.ok(end > braceStart, 'pause tracker function must be complete');
const tracker = vm.runInNewContext('(' + html.slice(start, end) + ')');

function state() {
  return { lowActive:false, lowStartTime:0, lowCounted:false,
    lowDuration:0, lowSegments:0, analyzedDuration:0, lastTime:0 };
}
function feed(s, levels, interval=50) {
  levels.forEach((low, index) => tracker(s, low ? -50 : -20, -40, index * interval));
  return s;
}

const brief = feed(state(), [true,true,false,false,false,false,false,false,false,false]);
assert.equal(brief.lowSegments, 0, 'brief low-level transient must not count');
assert.equal(brief.lowDuration, 0, 'brief transient must add no pause duration');

const sustained = feed(state(), Array(20).fill(true));
assert.equal(sustained.lowSegments, 1, 'one sustained pause must count once');
assert.ok(sustained.lowDuration >= 0.9, 'sustained pause duration must accumulate');
assert.ok(sustained.lowPercent === undefined, 'percentage belongs to the snapshot, not tracker state');

const separated = feed(state(), [...Array(8).fill(true), false, false, ...Array(8).fill(true)]);
assert.equal(separated.lowSegments, 2, 'separated pauses must count independently');

const interrupted = feed(state(), [...Array(5).fill(true), false, ...Array(3).fill(true)]);
assert.equal(interrupted.lowSegments, 1, 'a short second segment must not inherit first segment duration');

const capped = state();
tracker(capped, -50, -40, 0);
tracker(capped, -50, -40, 1000);
assert.ok(capped.analyzedDuration <= 0.1, 'elapsed time per update must be capped at 100 ms');

const resumed = state();
feed(resumed, [true,true,true,true,true,false,true,true,true,true,true]);
assert.equal(resumed.lowSegments, 2, 'high-level interruption must allow a new independent sustained segment');


const flatMarker = 'function measureAiVocalSpectralFlatness(';
const flatStart = html.indexOf(flatMarker);
assert.notEqual(flatStart, -1, 'spectral texture helper must exist in the application');
const flatBrace = html.indexOf('{', flatStart);
let flatDepth = 0, flatEnd = -1;
for (let i = flatBrace; i < html.length; i++) {
  if (html[i] === '{') flatDepth++;
  if (html[i] === '}' && --flatDepth === 0) { flatEnd = i + 1; break; }
}
assert.ok(flatEnd > flatBrace, 'spectral texture helper must be complete');
const flatness = vm.runInNewContext('(' + html.slice(flatStart, flatEnd) + ')');
const analyser = {fftSize:2048};
const tonalBins = new Float32Array(1024).fill(-120);
tonalBins[20] = -20;
const noiseBins = new Float32Array(1024);
for (let i = 1; i < noiseBins.length; i++) noiseBins[i] = -45 - (i % 7);
const tonalFlatness = flatness(tonalBins, analyser, 48000);
const noiseFlatness = flatness(noiseBins, analyser, 48000);
assert.ok(tonalFlatness < 0.15, 'tonal spectrum should have low flatness');
assert.ok(noiseFlatness > 0.35, 'broadband spectrum should have higher flatness');

assert.equal(flatness(null, analyser, 48000), null, 'missing spectrum must be unavailable');

const highBandMarker = 'function measureAiVocalHighBandRatio(';
const highBandStart = html.indexOf(highBandMarker);
assert.notEqual(highBandStart, -1, 'high-frequency energy descriptor must exist');
const highBandBrace = html.indexOf('{', highBandStart);
let highBandDepth = 0, highBandEnd = -1;
for (let i = highBandBrace; i < html.length; i++) {
  if (html[i] === '{') highBandDepth++;
  if (html[i] === '}' && --highBandDepth === 0) { highBandEnd = i + 1; break; }
}
assert.ok(highBandEnd > highBandBrace, 'high-frequency descriptor function must be complete');
const highBandRatio = vm.runInNewContext('(' + html.slice(highBandStart, highBandEnd) + ')');
const highBins = new Float32Array(1024).fill(-120);
for (let i = 180; i < 340; i++) highBins[i] = -30;
const lowBins = new Float32Array(1024).fill(-120);
for (let i = 20; i < 80; i++) lowBins[i] = -30;
const highRatio = highBandRatio(highBins, analyser, 48000);
const lowRatio = highBandRatio(lowBins, analyser, 48000);
assert.ok(highRatio > 0.95, 'energy concentrated above 4 kHz should produce a high-band ratio near 100%');
assert.ok(lowRatio < 0.05, 'energy concentrated below 4 kHz should produce a low high-band ratio');
assert.equal(highBandRatio(null, analyser, 48000), null, 'missing spectrum must return unavailable');


const broadbandMarker = 'function updateAiVocalBroadbandTracking(';
const broadbandStart = html.indexOf(broadbandMarker);
assert.notEqual(broadbandStart, -1, 'broadband candidate tracker must exist');
const broadbandBrace = html.indexOf('{', broadbandStart);
let broadbandDepth = 0, broadbandEnd = -1;
for (let i = broadbandBrace; i < html.length; i++) {
  if (html[i] === '{') broadbandDepth++;
  if (html[i] === '}' && --broadbandDepth === 0) { broadbandEnd = i + 1; break; }
}
assert.ok(broadbandEnd > broadbandBrace, 'broadband tracker must be complete');
const broadbandTracker = vm.runInNewContext('(' + html.slice(broadbandStart, broadbandEnd) + ')', {describeAiVocalEventProfile:(flatness,highBandRatio,features)=>{if(flatness===null||flatness<0.35||!features||highBandRatio===null)return 'unspecified';if(highBandRatio>=0.35&&features.centroidHz>=3500)return 'highFrequency';if(highBandRatio<0.35&&features.centroidHz<3500)return 'midLow';return 'mixed';}});
function textureState(){return {active:false,startTime:0,counted:false,lastTime:0,segments:0,duration:0};}
function feedTexture(s,values,interval=50){values.forEach((v,i)=>broadbandTracker(s,v.level,v.threshold,v.flatness,i*interval));return s;}
const textureBrief=feedTexture(textureState(),Array.from({length:10},(_,i)=>({level:-30,threshold:-40,flatness:i<2?0.6:0.1})));
assert.equal(textureBrief.segments,0,'brief broadband burst must not count');
const textureSustain=feedTexture(textureState(),Array.from({length:12},()=>({level:-30,threshold:-40,flatness:0.6})));
assert.equal(textureSustain.segments,1,'sustained broadband event above floor must count');
assert.ok(textureSustain.duration>=0.5,'sustained broadband duration must accumulate');
const textureBelowFloor=feedTexture(textureState(),Array.from({length:12},()=>({level:-55,threshold:-40,flatness:0.8})));
assert.equal(textureBelowFloor.segments,0,'broadband floor noise below threshold must not count as an active candidate');
const textureTonal=feedTexture(textureState(),Array.from({length:12},()=>({level:-20,threshold:-40,flatness:0.05})));
assert.equal(textureTonal.segments,0,'tonal vocal signal must not count as broadband candidate');
const textureSeparated=feedTexture(textureState(),[...Array.from({length:8},()=>({level:-30,threshold:-40,flatness:0.6})),{level:-20,threshold:-40,flatness:0.1},...Array.from({length:8},()=>({level:-30,threshold:-40,flatness:0.6}))]);
assert.equal(textureSeparated.segments,2,'separated broadband events must count independently');


const eventMarker = 'function measureAiVocalEventFeatures(';
const eventStart = html.indexOf(eventMarker);
assert.notEqual(eventStart, -1, 'vocal event feature helper must exist');
const eventBrace = html.indexOf('{', eventStart);
let eventDepth = 0, eventEnd = -1;
for (let i = eventBrace; i < html.length; i++) {
  if (html[i] === '{') eventDepth++;
  if (html[i] === '}' && --eventDepth === 0) { eventEnd = i + 1; break; }
}
assert.ok(eventEnd > eventBrace, 'vocal event feature helper must be complete');
const eventFeatures = vm.runInNewContext('(' + html.slice(eventStart, eventEnd) + ')');
const fftBins = new Float32Array(1024).fill(-120);
fftBins[21] = -20; // alrededor de 492 Hz
const highFftBins = new Float32Array(1024).fill(-120);
for (let i = 180; i < 240; i++) highFftBins[i] = -35;
const timeSamples = new Float32Array(2048);
for (let i = 0; i < timeSamples.length; i++) timeSamples[i] = Math.sin(2 * Math.PI * 500 * i / 48000);
const noiseSamples = new Float32Array(2048);
let noiseSeed = 123456789;
for (let i = 0; i < noiseSamples.length; i++) { noiseSeed = (1664525 * noiseSeed + 1013904223) >>> 0; noiseSamples[i] = (noiseSeed / 0xffffffff) * 2 - 1; }
const lowToneFeatures = eventFeatures(fftBins, timeSamples, analyser, 48000);
const highNoiseFeatures = eventFeatures(highFftBins, noiseSamples, analyser, 48000);
assert.ok(lowToneFeatures.centroidHz > 400 && lowToneFeatures.centroidHz < 600, '500 Hz tone should have a low spectral centroid');
assert.ok(highNoiseFeatures.centroidHz > 4000, 'high-band noise should have a high spectral centroid');
assert.ok(highNoiseFeatures.rolloff85Hz > lowToneFeatures.rolloff85Hz, 'high-band noise should have a higher 85% rolloff than a low tone');
assert.ok(highNoiseFeatures.zeroCrossingRate > lowToneFeatures.zeroCrossingRate * 5, 'noise should have a much higher zero-crossing rate than a 500 Hz tone');
assert.equal(eventFeatures(null, timeSamples, analyser, 48000), null, 'missing spectrum must return unavailable');


const profileMarker = 'function describeAiVocalEventProfile(';
const profileStart = html.indexOf(profileMarker);
assert.notEqual(profileStart, -1, 'descriptive vocal event profiler must exist');
const profileBrace = html.indexOf('{', profileStart);
let profileDepth = 0, profileEnd = -1;
for (let i = profileBrace; i < html.length; i++) {
  if (html[i] === '{') profileDepth++;
  if (html[i] === '}' && --profileDepth === 0) { profileEnd = i + 1; break; }
}
assert.ok(profileEnd > profileBrace, 'vocal event profiler must be complete');
const profileEvent = vm.runInNewContext('(' + html.slice(profileStart, profileEnd) + ')');
assert.equal(profileEvent(0.6, 0.55, {centroidHz:5200}), 'highFrequency', 'bright broadband event should be described as high-frequency');
assert.equal(profileEvent(0.7, 0.12, {centroidHz:1800}), 'midLow', 'lower-centroid broadband event should be described as mid/low');
assert.equal(profileEvent(0.6, 0.45, {centroidHz:2200}), 'mixed', 'conflicting descriptors should remain mixed');
assert.equal(profileEvent(0.1, 0.8, {centroidHz:6000}), 'unspecified', 'tonal or low-flatness signal must not be profiled as broadband');
assert.equal(profileEvent(0.6, null, {centroidHz:6000}), 'unspecified', 'missing high-band data must remain unspecified');


const beatGuidanceMarker = 'function buildAiVocalBeatGuidance('; 
const beatGuidanceStart = html.indexOf(beatGuidanceMarker);
assert.notEqual(beatGuidanceStart,-1,'voice-beat guidance helper must exist');
const beatGuidanceBrace=html.indexOf('{',beatGuidanceStart);
let beatDepth=0,beatEnd=-1;
for(let i=beatGuidanceBrace;i<html.length;i++){if(html[i]==='{')beatDepth++;if(html[i]==='}'&&--beatDepth===0){beatEnd=i+1;break;}}
assert.ok(beatEnd>beatGuidanceBrace,'voice-beat guidance helper must be complete');
const beatGuidance=vm.runInNewContext('('+html.slice(beatGuidanceStart,beatEnd)+')');
const beatCase=(concern,result='pending')=>beatGuidance({context:'mix',vocalBeatConcern:concern,vocalBeatResult:result});
assert.ok(beatCase('buried')[0].includes('+1 dB')&&beatCase('buried')[0].includes('no cambies EQ'),'buried vocal should start with one small fader move');
assert.ok(beatCase('too-loud')[0].includes('baja solo')&&beatCase('too-loud')[0].includes('1 dB'),'overly loud vocal should start with a small fader reduction');
assert.ok(beatCase('masking')[0].includes('1–2 dB')&&beatCase('masking')[0].includes('EQ dinámica sidechain'),'masking should suggest restrained vocal-triggered dynamic EQ');
assert.ok(beatCase('low-end')[0].includes('No cortes graves de la voz automáticamente'),'low-end guidance must avoid automatic vocal high-pass');
assert.ok(beatCase('space')[0].includes('predelay inicial 20–40 ms'),'space guidance should provide cautious reverb starting point');
assert.ok(beatCase('balanced')[0].includes('No añadas procesamiento por rutina'),'balanced mix must not trigger processing');
assert.ok(beatCase('uncertain')[0].includes('aún no está claro'),'uncertain mix must request listening');
assert.ok(beatCase('buried','worse')[0].includes('Deshaz únicamente ese cambio'),'worse result must require undo before next step');
assert.ok(beatCase('buried','same')[0].includes('no produjo una mejora clara'),'unchanged result must not stack processing');
assert.ok(beatCase('buried','better')[0].includes('escucha otra sección'),'better result must be checked in another section');
assert.deepEqual(Array.from(beatGuidance({context:'vocal',vocalBeatConcern:'buried'})),[],'voice-beat guidance must only run for full mixes');

const guidanceMarker = 'function buildAiVocalReviewGuidance(';
const guidanceStart = html.indexOf(guidanceMarker);
assert.notEqual(guidanceStart, -1, 'vocal review guidance helper must exist');
const guidanceBrace = html.indexOf('{', guidanceStart);
let guidanceDepth = 0, guidanceEnd = -1;
for (let i = guidanceBrace; i < html.length; i++) {
  if (html[i] === '{') guidanceDepth++;
  if (html[i] === '}' && --guidanceDepth === 0) { guidanceEnd = i + 1; break; }
}
assert.ok(guidanceEnd > guidanceBrace, 'vocal review guidance helper must be complete');
const reviewGuidance = vm.runInNewContext('(' + html.slice(guidanceStart, guidanceEnd) + ')');
const guidanceSnapshot = (profiles, segments=Object.values(profiles).reduce((a,b)=>a+b,0)) => ({
  context:'vocal', vocalBroadbandCandidates:{segments,profiles}
});
const highGuidance = reviewGuidance(guidanceSnapshot({highFrequency:2,midLow:0,mixed:0,unspecified:0}));
assert.ok(highGuidance.some(x=>x.includes('Confirma abajo')), 'high-frequency profile must request listening confirmation before suggesting processing');
const confirmedGuidance = reviewGuidance({...guidanceSnapshot({highFrequency:2,midLow:0,mixed:0,unspecified:0}),vocalSibilanceCheck:'confirmed'});
assert.ok(confirmedGuidance.some(x=>x.includes('5–9 kHz')&&x.includes('1–3 dB')), 'confirmed sibilance should provide cautious de-esser starting ranges');
const deesserAdvanced = (mode,zone) => reviewGuidance({...guidanceSnapshot({highFrequency:2,midLow:0,mixed:0,unspecified:0}),vocalSibilanceCheck:'confirmed',vocalDeesserMode:mode,vocalSibilanceZone:zone});
assert.ok(deesserAdvanced('split','low').some(x=>x.includes('5–7 kHz')&&x.includes('Split Band')), 'split-band mode should guide lower sibilance region');
assert.ok(deesserAdvanced('wide','high').some(x=>x.includes('7–9 kHz')&&x.includes('Wide Band')), 'wide-band mode should guide upper sibilance region');
assert.ok(deesserAdvanced('pending','broad').some(x=>x.includes('elige Split Band o Wide Band')&&x.includes('Audition/Listen')), 'unknown mode should request plugin mode choice and audition');
assert.ok(deesserAdvanced('split','low').some(x=>x.includes('Range/Amount')&&x.includes('ceceante')), 'advanced de-esser guidance should limit range and warn against lisping');

const eqCase = (concern) => reviewGuidance({...guidanceSnapshot({highFrequency:0,midLow:0,mixed:0,unspecified:0},0),vocalEqConcern:concern});
assert.ok(eqCase('muddy').some(x=>x.includes('200–500 Hz')&&x.includes('-1 a -3 dB')), 'muddy EQ guidance should provide a cautious cut range');
assert.ok(eqCase('boxy').some(x=>x.includes('300–700 Hz')&&x.includes('Q 0.8–1.4')), 'boxy EQ guidance should provide a cautious Q range');
assert.ok(eqCase('nasal').some(x=>x.includes('700 Hz–1.5 kHz')), 'nasal EQ guidance should provide a bounded frequency range');
assert.ok(eqCase('harsh').some(x=>x.includes('2–5 kHz')), 'harsh EQ guidance should provide a presence-region cut range');
assert.ok(eqCase('thin').some(x=>x.includes('+1 a +2 dB')), 'thin vocal guidance should offer a restrained broad boost');
assert.ok(eqCase('rumble').some(x=>x.includes('70–100 Hz')&&x.includes('12 dB/octava')), 'rumble guidance should provide a cautious high-pass starting point');
assert.ok(eqCase('none').some(x=>x.includes('No hagas cortes ni realces')), 'no tonal concern must not recommend corrective EQ');
assert.ok(eqCase('pending').some(x=>x.includes('selecciona un problema tonal')), 'pending EQ decision must request listening confirmation');
const compCase = (concern) => reviewGuidance({...guidanceSnapshot({highFrequency:0,midLow:0,mixed:0,unspecified:0},0),vocalCompConcern:concern});
assert.ok(compCase('uneven').some(x=>x.includes('2:1–3:1')&&x.includes('10–30 ms')&&x.includes('50–120 ms')), 'uneven vocal dynamics should provide cautious compressor starting ranges');
assert.ok(compCase('uneven').some(x=>x.includes('2–4 dB')), 'compressor guidance should target restrained gain reduction');
assert.ok(compCase('peaks').some(x=>x.includes('clip gain/automatización')), 'isolated peaks should suggest clip gain before over-compression');
assert.ok(compCase('already-controlled').some(x=>x.includes('No añadas otro compresor')), 'controlled dynamics must not trigger unnecessary compression');
assert.ok(compCase('uncertain').some(x=>x.includes('no insertes compresión')), 'uncertain dynamics must not trigger compression');
assert.ok(compCase('pending').some(x=>x.includes('Confirma si hay variaciones')), 'pending compressor decision must request listening confirmation');

const rejectedGuidance = reviewGuidance({...guidanceSnapshot({highFrequency:2,midLow:0,mixed:0,unspecified:0}),vocalSibilanceCheck:'not-sibilance'});
assert.ok(rejectedGuidance.some(x=>x.includes('No uses de-esser')), 'unconfirmed sibilance must not recommend de-essing');
const midGuidance = reviewGuidance(guidanceSnapshot({highFrequency:0,midLow:1,mixed:0,unspecified:0}));
assert.ok(midGuidance.some(x=>x.includes('plosivas')), 'mid/low profile should prompt listening for plosives and room noise');
const mixedGuidance = reviewGuidance(guidanceSnapshot({highFrequency:0,midLow:0,mixed:1,unspecified:0}));
assert.ok(mixedGuidance.some(x=>x.includes('bypass')), 'mixed profile should prompt effects/bypass comparison');
const noneGuidance = reviewGuidance(guidanceSnapshot({highFrequency:0,midLow:0,mixed:0,unspecified:0},0));
assert.ok(noneGuidance[0].includes('No se justifica recomendar'), 'no candidates must not trigger processing recommendations');
const cleanupCase = (concern) => reviewGuidance({...guidanceSnapshot({highFrequency:0,midLow:0,mixed:0,unspecified:0},0),vocalCleanupConcern:concern,vocalCalibration:{noiseFloorDb:-60,thresholdDb:-50,lowSegments:2}});
const plosiveCase = (concern) => reviewGuidance({...guidanceSnapshot({highFrequency:0,midLow:0,mixed:0,unspecified:0},0),vocalPlosiveConcern:concern});
assert.ok(plosiveCase('plosives').some(x=>x.includes('2–6 dB')&&x.includes('No uses un pasa-altos global')), 'isolated plosives should recommend localized gain edits rather than a global high-pass');
assert.ok(plosiveCase('low-rumble').some(x=>x.includes('80–150 Hz')&&x.includes('2–4 dB')&&x.includes('70–100 Hz')), 'confirmed rumble should offer restrained dynamic-band and conditional high-pass starting points');
assert.ok(plosiveCase('none').some(x=>x.includes('No edites ni filtres por rutina')), 'no plosive concern must not trigger processing');
assert.ok(plosiveCase('uncertain').some(x=>x.includes('Aún no está clara la causa')), 'uncertain plosive cause must request listening before processing');
assert.ok(plosiveCase('pending').some(x=>x.includes('no identifica plosivas automáticamente')), 'pending plosive decision must explain analyzer limitations');
assert.ok(cleanupCase('breaths').some(x=>x.includes('clip gain/automatización')&&x.includes('2–6 dB')), 'breaths should be treated with localized clip gain, not a gate');
assert.ok(cleanupCase('room-noise').some(x=>x.includes('3–6 dB')&&x.includes('1.5:1–2:1')&&x.includes('por debajo de las palabras suaves')), 'constant room noise should provide restrained reduction and expander starting points');
assert.ok(cleanupCase('mouth-noise').some(x=>x.includes('reparación puntual')&&x.includes('No apliques una puerta global')), 'mouth clicks should be edited locally');
assert.ok(cleanupCase('natural').some(x=>x.includes('No limpies por rutina')), 'natural breaths and ambience must be preserved');
assert.ok(cleanupCase('uncertain').some(x=>x.includes('Aún no está clara la causa')), 'uncertain cleanup must request listening instead of processing');
assert.ok(cleanupCase('pending').some(x=>x.includes('no distingue respiración, ruido de sala ni silencio')), 'pending cleanup must explain limitations of level measurements');

assert.deepEqual(Array.from(reviewGuidance({context:'beat'})), [], 'vocal guidance must not run for non-vocal context');


const programRmsMarker='function calculateAiProgramRmsDb(';
const programRmsStart=html.indexOf(programRmsMarker);
assert.notEqual(programRmsStart,-1,'full-program RMS helper must exist');
const programRmsBrace=html.indexOf('{',programRmsStart);
let programRmsDepth=0,programRmsEnd=-1;
for(let i=programRmsBrace;i<html.length;i++){if(html[i]==='{')programRmsDepth++;if(html[i]==='}'&&--programRmsDepth===0){programRmsEnd=i+1;break;}}
assert.ok(programRmsEnd>programRmsBrace,'full-program RMS helper must be complete');
const programRms=vm.runInNewContext('('+html.slice(programRmsStart,programRmsEnd)+')',{rmsAes17Db:value=>value>0?Math.max(-120,20*Math.log10(value)+3.0103):-120});
assert.ok(Math.abs(programRms(1,1)-3.0103)<0.001,'full-scale constant signal should use AES17 offset');
assert.ok(Math.abs(programRms(0.25,1)-(-3.0103))<0.001,'half-amplitude constant signal should be measured correctly');
assert.ok(Math.abs(programRms(0.5,1))<0.001,'full-scale sine average power should read 0 dB RMS AES17');
assert.equal(programRms(0,100),-120,'digital silence should return the floor');
assert.equal(programRms(1,0),-120,'missing samples should return the floor');
assert.equal(programRms(Infinity,10),-120,'invalid accumulated power should be rejected');

const masteringMarker='function buildAiMasteringGuidance(';
const masteringStart=html.indexOf(masteringMarker);
assert.notEqual(masteringStart,-1,'mastering guidance helper must exist');
const masteringBrace=html.indexOf('{',masteringStart);
let masteringDepth=0,masteringEnd=-1;
for(let i=masteringBrace;i<html.length;i++){if(html[i]==='{')masteringDepth++;if(html[i]==='}'&&--masteringDepth===0){masteringEnd=i+1;break;}}
assert.ok(masteringEnd>masteringBrace,'mastering guidance helper must be complete');
const masteringGuidance=vm.runInNewContext('('+html.slice(masteringStart,masteringEnd)+')');
const masteringCase=(rms,tp,peak=-2)=>masteringGuidance({context:'premaster',programRmsDbfs:rms,truePeakDbtp:tp,maxSamplePeakDb:peak});
assert.ok(masteringCase(-8,-1.2)[0].includes('Dentro del rango acordado'),'RMS inside agreed range should be recognized');
assert.ok(masteringCase(-10,-1.2)[0].includes('por debajo del rango'),'RMS below target should be flagged without automatic limiting');
assert.ok(masteringCase(-6,-1.2)[0].includes('por encima del rango'),'RMS above target should prompt dynamics listening');
assert.ok(masteringCase(-8,-0.2)[1].includes('Supera el techo preventivo'),'true peak above -1 dBTP should be flagged');
assert.ok(masteringCase(-8,-1.2,0)[2].includes('CLIPPING DE MUESTRA'),'sample clipping should fail the technical check');
assert.ok(masteringCase(null,null)[0].includes('esperando datos'),'missing full-program RMS should remain unavailable');
assert.ok(masteringCase(-8,-1.2).some(x=>x.includes('no puede garantizar ausencia de saturación audible')),'mastering guidance must not claim distortion can be automatically ruled out');
assert.deepEqual(Array.from(masteringGuidance({context:'mix',programRmsDbfs:-8,truePeakDbtp:-1,maxSamplePeakDb:-2})),[],'mastering guidance must only run for premaster context');


const chainMarker='function buildAiMasteringChainGuidance(';
const chainStart=html.indexOf(chainMarker);
assert.notEqual(chainStart,-1,'step-by-step mastering chain helper must exist');
const chainBrace=html.indexOf('{',chainStart);
let chainDepth=0,chainEnd=-1;
for(let i=chainBrace;i<html.length;i++){if(html[i]==='{')chainDepth++;if(html[i]==='}'&&--chainDepth===0){chainEnd=i+1;break;}}
assert.ok(chainEnd>chainBrace,'mastering chain helper must be complete');
const chainGuidance=vm.runInNewContext('('+html.slice(chainStart,chainEnd)+')');
const chainCase=(step,result='pending',context='premaster')=>chainGuidance({context,masteringStep:step,masteringResult:result});
assert.ok(chainCase('prep')[0].includes('sin normalización')&&chainCase('prep')[0].includes('−6 a −3 dBFS'),'premaster preparation must describe optional headroom and unnormalized WAV');
assert.ok(chainCase('eq')[0].includes('0.5–1.5 dB')&&chainCase('eq')[0].includes('No realces ni filtres por rutina'),'EQ guidance must be conservative and corrective only');
assert.ok(chainCase('compression')[0].includes('1.5:1–2:1')&&chainCase('compression')[0].includes('0.5–2 dB'),'bus compression must use restrained settings');
assert.ok(chainCase('saturation')[0].includes('Mix inicial 5–10%')&&chainCase('saturation')[0].includes('no la insertes para alcanzar RMS'),'saturation must be optional and not a loudness shortcut');
assert.ok(chainCase('clipper')[0].includes('Fruity Soft Clipper')&&chainCase('clipper')[0].includes('1 dB'),'clipper must be optional and conservative');
assert.ok(chainCase('limiter')[0].includes('True Peak')&&chainCase('limiter')[0].includes('−1.0 dBTP')&&chainCase('limiter')[0].includes('−1.5 dBFS'),'limiter must distinguish true-peak from sample-peak ceiling');
assert.ok(chainCase('verify')[0].includes('24-bit')&&chainCase('verify')[0].includes('−9 a −7 dB RMS'),'verification must check full rendered file against requested RMS target');
assert.ok(chainCase('prep','worse')[0].includes('Deshaz únicamente ese cambio'),'worse mastering result must request undo');
assert.ok(chainCase('eq','same')[0].includes('no hubo mejora clara'),'unchanged mastering result must not stack processors');
assert.ok(chainCase('compression','better')[0].includes('Escucha otra sección completa'),'better mastering result must request a second-section check');
assert.deepEqual(Array.from(chainCase('limiter','pending','mix')),[],'mastering chain must only run in premaster context');
assert.ok(html.includes('id="aiMasteringStep"')&&html.includes('id="aiMasteringResult"'),'mastering chain controls must exist');



function extractFunction(source,marker,label){
  const start=source.indexOf(marker);assert.notEqual(start,-1,label+' must exist');
  const brace=source.indexOf('{',start);let depth=0,end=-1;
  for(let i=brace;i<source.length;i++){if(source[i]==='{')depth++;if(source[i]==='}'&&--depth===0){end=i+1;break;}}
  assert.ok(end>brace,label+' must be complete');return source.slice(start,end);
}
const filterSample=vm.runInNewContext('('+extractFunction(html,'function filterSample(','filterSample')+')');
const makeKFilters=vm.runInNewContext('('+extractFunction(html,'function makeKFilters(','makeKFilters')+')');
const db=vm.runInNewContext('('+extractFunction(html,'function db(','db')+')');
const rmsAes17Db=vm.runInNewContext('('+extractFunction(html,'function rmsAes17Db(','rmsAes17Db')+')');
const measureAiBufferLoudness=vm.runInNewContext('('+extractFunction(html,'function measureAiBufferLoudness(','offline A/B loudness analyzer')+')',{makeKFilters,filterSample,db,rmsAes17Db});
const buildAiReferenceComparison=vm.runInNewContext('('+extractFunction(html,'function buildAiReferenceComparison(','A/B comparison helper')+')');
function syntheticBuffer(amplitude,seconds=2,rate=48000,frequency=1000,channels=1){
  const count=Math.floor(seconds*rate),arrays=[];
  for(let c=0;c<channels;c++){
    const data=new Float32Array(count);
    for(let i=0;i<count;i++)data[i]=amplitude*Math.sin(2*Math.PI*frequency*i/rate);
    arrays.push(data);
  }
  return {sampleRate:rate,length:count,numberOfChannels:channels,getChannelData:index=>arrays[index]};
}
const referenceBuffer=syntheticBuffer(0.1,2,48000,1000,2);
const mixBuffer=syntheticBuffer(0.2,2,48000,1000,2);
const referenceLoudness=measureAiBufferLoudness(referenceBuffer);
const mixLoudness=measureAiBufferLoudness(mixBuffer);
assert.ok(referenceLoudness.ready&&mixLoudness.ready,'valid stereo files must produce integrated loudness');
assert.ok(Math.abs((mixLoudness.integratedLufs-referenceLoudness.integratedLufs)-6.0206)<0.08,'doubling amplitude must increase integrated loudness by about 6.02 LU');
assert.ok(Math.abs(mixLoudness.programRmsDbfs-referenceLoudness.programRmsDbfs-6.0206)<0.02,'full-program RMS must track the known amplitude difference');
const comparison=buildAiReferenceComparison(referenceLoudness,mixLoudness);
assert.ok(comparison&&!comparison.matched,'louder mix should require a level-matched comparison');
assert.ok(Math.abs(comparison.mixGainDb+6.0206)<0.08&&Math.abs(comparison.referenceGainDb)<0.001,'only the louder mix should be attenuated for monitoring');
assert.ok(Math.abs(comparison.matchedTargetLufs-referenceLoudness.integratedLufs)<0.001,'matching target must be the quieter source loudness');
const equalComparison=buildAiReferenceComparison(referenceLoudness,measureAiBufferLoudness(referenceBuffer));
assert.ok(equalComparison&&equalComparison.matched,'identical files must be reported level-matched');
assert.equal(measureAiBufferLoudness(syntheticBuffer(0.1,0.2)).ready,false,'files shorter than 400 ms must not produce a loudness result');
assert.equal(measureAiBufferLoudness(syntheticBuffer(0,2)).ready,false,'digital silence must not produce a valid loudness result');
assert.equal(buildAiReferenceComparison(null,mixLoudness),null,'comparison must reject missing analysis');
assert.ok(html.includes('id="aiReferenceFile"')&&html.includes('id="aiReferenceCompare"')&&html.includes('id="aiReferenceComparison"'),'reference A/B controls must exist');


const measureAiBufferSpectrum=vm.runInNewContext('('+extractFunction(html,'function measureAiBufferSpectrum(','offline spectrum analyzer')+')');
const buildAiTonalReferenceComparison=vm.runInNewContext('('+extractFunction(html,'function buildAiTonalReferenceComparison(','tonal reference comparison')+')');
const buildAiTonalComparisonGuidance=vm.runInNewContext('('+extractFunction(html,'function buildAiTonalComparisonGuidance(','tonal comparison guidance')+')');
function syntheticToneBuffer(tones,seconds=2,rate=48000,channels=2){
  const count=Math.floor(seconds*rate),arrays=[];
  for(let c=0;c<channels;c++){
    const data=new Float32Array(count);
    for(let i=0;i<count;i++){
      for(const tone of tones)data[i]+=tone.amplitude*Math.sin(2*Math.PI*tone.frequency*i/rate);
    }
    arrays.push(data);
  }
  return {sampleRate:rate,length:count,numberOfChannels:channels,getChannelData:index=>arrays[index]};
}
const tonalReferenceBuffer=syntheticToneBuffer([{frequency:50,amplitude:0.1}]);
const tonalMixBuffer=syntheticToneBuffer([{frequency:50,amplitude:0.1},{frequency:10000,amplitude:0.05}]);
const tonalReference=measureAiBufferSpectrum(tonalReferenceBuffer);
const tonalMix=measureAiBufferSpectrum(tonalMixBuffer);
assert.ok(tonalReference.ready&&tonalMix.ready,'valid files must yield spectral band measurements');
assert.equal(tonalReference.bands.length,6,'tonal comparison must expose six named bands');
const tonalResult=buildAiTonalReferenceComparison(tonalReference,tonalMix,0,0);
assert.equal(tonalResult.length,6,'comparison must preserve all six bands');
const airResult=tonalResult.find(band=>band.key==='AIR');
assert.ok(airResult&&airResult.differenceDb>3&&airResult.status==='above-reference','added 10 kHz energy must be reported as above reference in AIR');
const subResult=tonalResult.find(band=>band.key==='SUB');
assert.ok(subResult&&Math.abs(subResult.differenceDb)<0.5,'unchanged 50 Hz content must remain similar in SUB');
const tonalGuidance=buildAiTonalComparisonGuidance(tonalResult).join(' ');
assert.ok(tonalGuidance.includes('escucha')&&tonalGuidance.includes('no son objetivos de EQ'),'tonal guidance must remain listening-led and non-prescriptive');
const identicalTonal=buildAiTonalReferenceComparison(tonalReference,measureAiBufferSpectrum(tonalReferenceBuffer),0,0);
assert.ok(identicalTonal.every(band=>band.differenceDb===null||Math.abs(band.differenceDb)<1e-9),'identical reference files must produce zero tonal difference');
assert.deepEqual(Array.from(buildAiTonalComparisonGuidance(null)),['COMPARACIÓN TONAL NO DISPONIBLE · se necesitan archivos con al menos una ventana FFT completa.'],'short files must not receive fabricated tonal results');
assert.ok(html.includes('function measureAiBufferSpectrum(')&&html.includes('function buildAiTonalReferenceComparison('),'offline tonal analysis functions must be present');


const buildAiTonalEqGuidance=vm.runInNewContext('('+extractFunction(html,'function buildAiTonalEqGuidance(','conservative tonal EQ coaching')+')');
const eqGuidance=buildAiTonalEqGuidance([
  {key:'SUB',label:'SUB 20–60 Hz',differenceDb:3.5},
  {key:'BASS',label:'BASS 60–120 Hz',differenceDb:2.0},
  {key:'LOW-MID',label:'LOW-MID 120–500 Hz',differenceDb:-4.2},
  {key:'MID',label:'MID 500 Hz–2 kHz',differenceDb:0.5},
  {key:'HIGH-MID',label:'HIGH-MID 2–8 kHz',differenceDb:5.1},
  {key:'AIR',label:'AIR 8–20 kHz',differenceDb:-3.2}
]);
assert.ok(eqGuidance.includes('HIGH-MID 2–8 kHz')&&eqGuidance.includes('4000 Hz'),'EQ coaching must prioritize the largest measured band deviation');
assert.ok(eqGuidance.includes('RECORTE INICIAL')&&eqGuidance.includes('-0.5 a -1.5 dB'),'positive deviation must yield a small cut starting point');
assert.ok(eqGuidance.includes('Fruity Parametric EQ 2')&&eqGuidance.includes('BW 1.0–1.5 octavas'),'EQ coaching must give actionable FL Parametric EQ 2 settings');
assert.ok(eqGuidance.includes('solo este cambio')&&eqGuidance.includes('bypass'),'EQ coaching must require one change and level-matched bypass');
const subCutGuidance=buildAiTonalEqGuidance([{key:'SUB',label:'SUB 20–60 Hz',differenceDb:6}]);
assert.ok(subCutGuidance.includes('40 Hz')&&subCutGuidance.includes('-0.5 a -1.0 dB'),'SUB excess must receive a conservative small cut');
const subBoostGuidance=buildAiTonalEqGuidance([{key:'SUB',label:'SUB 20–60 Hz',differenceDb:-6}]);
assert.ok(subBoostGuidance.includes('+0.3 a +0.5 dB')&&subBoostGuidance.includes('verifica kick, bajo'),'SUB deficit must not prompt an aggressive boost');
const noEqGuidance=buildAiTonalEqGuidance([{key:'MID',label:'MID 500 Hz–2 kHz',differenceDb:2.9}]);
assert.ok(noEqGuidance.includes('SIN AJUSTE TONAL SUGERIDO'),'differences under 3 dB must not suggest EQ');
const missingEqGuidance=buildAiTonalEqGuidance([{key:'AIR',label:'AIR 8–20 kHz',differenceDb:null}]);
assert.ok(missingEqGuidance.includes('faltan datos'),'missing bands must not fabricate EQ values');
assert.ok(html.includes('id="aiTonalEqGuidance"'),'tonal EQ guidance output must be present in panel');

const listenMarker='function buildAiMasteringListeningGuidance(';
const listenStart=html.indexOf(listenMarker);
assert.notEqual(listenStart,-1,'manual mastering listening gate helper must exist');
const listenBrace=html.indexOf('{',listenStart);
let listenDepth=0,listenEnd=-1;
for(let i=listenBrace;i<html.length;i++){if(html[i]==='{')listenDepth++;if(html[i]==='}'&&--listenDepth===0){listenEnd=i+1;break;}}
assert.ok(listenEnd>listenBrace,'manual mastering listening helper must be complete');
const listenGuidance=vm.runInNewContext('('+html.slice(listenStart,listenEnd)+')');
const listenCase=(status,context='premaster')=>listenGuidance({context,masteringListenCheck:status});
assert.ok(listenCase('pending')[0].includes('REVISIÓN AUDITIVA PENDIENTE'),'pending listening check must block approval');
assert.ok(listenCase('clean')[0].includes('comprobación manual')&&listenCase('clean')[0].includes('archivo de distribución codificado'),'clean check must remain a manual, non-certifying result');
assert.ok(listenCase('distortion')[0].includes('No apruebes')&&listenCase('distortion')[0].includes('saturación y clipper'),'distortion must block approval and guide troubleshooting');
assert.ok(listenCase('pumping')[0].includes('bombeo')&&listenCase('pumping')[0].includes('Reduce la reducción de ganancia'),'pumping must guide limiter/compressor reduction');
assert.ok(listenCase('punch-loss')[0].includes('pérdida de pegada')&&listenCase('punch-loss')[0].includes('no fuerces el objetivo RMS'),'punch loss must prevent loudness chasing');
assert.ok(listenCase('harsh')[0].includes('agudos duros')&&listenCase('harsh')[0].includes('bypass uno por uno'),'harshness must prompt isolated processor checks');
assert.ok(listenCase('bass')[0].includes('graves sucios')&&listenCase('bass')[0].includes('no intentes arreglarlo con más limitación global'),'bass distortion must not be treated with more global limiting');
assert.deepEqual(Array.from(listenCase('clean','mix')),[],'manual mastering check must only run in premaster context');
assert.ok(html.includes('id="aiMasteringListenCheck"'),'manual listening selector must exist');
assert.ok(html.includes('ESCUCHA · '+''),'metrics output must include listening state label');

console.log('AI_VOCAL_PAUSE_TRACKING: PASS (6 pause scenarios + 3 spectral texture checks + 5 broadband tracking checks + 5 event descriptor checks + 5 conservative event profile checks + 47 vocal review guidance, advanced de-esser, EQ, compressor, cleanup, plosive and voice-beat coaching checks + 5 full-program RMS checks + 8 mastering target checks + 11 step-by-step mastering chain coaching checks + 8 manual mastering listening gate checks + 9 loudness-matched reference A/B checks + 9 six-band tonal reference checks + 7 conservative tonal EQ coaching checks)');
