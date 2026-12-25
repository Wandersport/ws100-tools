'use strict';
const $ = id => document.getElementById(id);
const es = () => $('lang').value === 'es';
const t = (en, spanish) => es() ? spanish : en;
const dental = () => $('business').value === 'dental';
const synth = window.speechSynthesis;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const accepted = new Map(), queue = new Map();
let call, stage, repeats, outage, activeMic, lastEvent, audio = Boolean(synth && window.SpeechSynthesisUtterance), serial = 0, currentLine, voiceFailed = false;
const scheduleZone = 'Europe/Madrid';
const scheduleDate = new Intl.DateTimeFormat('en-GB', {
  timeZone:scheduleZone, year:'numeric', month:'numeric', day:'numeric'
});
const scheduleOffset = new Intl.DateTimeFormat('en-US', {
  timeZone:scheduleZone, timeZoneName:'longOffset'
});
function tomorrowInMadrid(now) {
  const parts = Object.fromEntries(scheduleDate.formatToParts(now).map(({type,value}) => [type,Number(value)]));
  return new Date(Date.UTC(parts.year,parts.month-1,parts.day+1)).toISOString().slice(0,10);
}
function appointmentFor(date, time) {
  const wallTime = new Date(`${date}T${time}:00Z`);
  // The simulator only offers 09:00 and 14:00, outside Madrid's DST transition hours.
  const offset = scheduleOffset.formatToParts(wallTime).find(part => part.type === 'timeZoneName').value;
  const startsAt = new Date(`${date}T${time}:00${offset.slice(3) || 'Z'}`);
  return {
    startsAt:startsAt.toISOString(),
    endsAt:new Date(startsAt.getTime()+30*60*1000).toISOString(),
    timeZone:scheduleZone
  };
}
function appointmentLabel(appointment) {
  const locale = t('en-GB','es-ES');
  const start = new Date(appointment.startsAt);
  const end = new Date(appointment.endsAt);
  const date = new Intl.DateTimeFormat(locale, {timeZone:scheduleZone,dateStyle:'long'}).format(start);
  const time = new Intl.DateTimeFormat(locale, {timeZone:scheduleZone,timeStyle:'short',hourCycle:'h23'});
  return `${date}, ${time.format(start)}–${time.format(end)} (${scheduleZone})`;
}
function currentCalendar() {
  return stage === 'done' && lastEvent ? accepted.get(lastEvent.idempotencyKey) : undefined;
}
function confirmationText(event) {
  const appointment = appointmentLabel(event.appointment);
  return t(`Booked for ${appointment}.`,`Reserva confirmada para el ${appointment}.`);
}
function labels() {
  document.documentElement.lang = $('lang').value;
  const dark = document.documentElement.dataset.theme === 'dark';
  signatureLabels();
  const labels = {
    lab:t('Voice lab / 01','Laboratorio de voz / 01'),
    theme:dark?t('Light mode','Modo claro'):t('Dark mode','Modo oscuro'),
    tag:t('INTERACTIVE DEMO','DEMO INTERACTIVA'),title:t('From call to calendar.','De la llamada a la cita.'),
    sub:t('Try a booking in English or Spanish. Interrupt the agent, replay a webhook or take the CRM offline.','Prueba una reserva en inglés o español. Interrumpe a Vera, repite el webhook o desconecta el CRM.'),
    activity:t('Delivery monitor','Monitor de entregas'),local:t('Simulation','Simulación'),jobs:t('Bookings','Reservas'),ignored:t('Duplicates','Duplicados'),dead:t('Dead letters','Pendientes'),
    duplicate:t('Simulate Duplicate Webhook','Simular webhook duplicado'),outage:outage?t('Restore CRM','Restaurar CRM'):t('Simulate CRM Outage','Simular fallo del CRM'),retry:t('Retry queue','Reintentar'),
    payloadHeading:t('Booking payload','Datos de reserva'),logHeading:t('Events & escalations','Eventos y alertas'),send:t('Send','Enviar'),
    start:!stage?t('Start Call','Iniciar llamada'):stage==='done'?t('New Call','Nueva llamada'):t('End Call','Colgar'),
    audio:!synth||!window.SpeechSynthesisUtterance?t('Voice unavailable','Voz no disponible'):voiceFailed?t('Retry voice','Reintentar voz'):audio?t('Voice on','Voz activa'):t('Voice off','Sin voz'),source:t('Source code ↗','Código fuente ↗'),
    privacy:t('Fictional details only. No real calls, messages or bookings. Your browser may process microphone audio online. Use text for a local session.','Solo datos ficticios. Sin llamadas, mensajes ni reservas reales. El navegador puede procesar el audio en línea. Usa texto para una sesión local.')
  };
  for(const [id,value] of Object.entries(labels)) $(id).textContent=value;
  $('business').options[0].text=t('Home Services','Hogar'); $('business').options[1].text=t('Dental Clinic','Clínica dental');
  for(const [id,en,spanish] of [
    ['lang','Language','Idioma'],['business','Business','Negocio'],['chat','Transcript','Transcripción'],
    ['options','Quick replies','Respuestas rápidas'],['utterance','Caller reply','Respuesta del cliente']
  ]) $(id).setAttribute('aria-label',t(en,spanish));
  document.querySelector('.studio-tabs')?.setAttribute('aria-label',t('Voice lab','Laboratorio de voz'));
  $('utterance').placeholder=t('Type a reply','Escribe aquí');
  $('audio').setAttribute('aria-pressed',String(audio)); $('outage').setAttribute('aria-pressed',String(outage));
  $('audio').disabled=!synth||!window.SpeechSynthesisUtterance;
  const speaking=Boolean(stage && stage!=='done');
  const status=speaking?t('On the line','En llamada'):stage?t('Call ended','Finalizada'):t('Ready to answer','Disponible');
  if($('status').textContent!==status)$('status').textContent=status;
  for(const id of ['utterance','send','mic']) $(id).disabled=!speaking;
  micLabel();
  $('count').textContent=accepted.size; $('duplicates').textContent=repeats; $('pending').textContent=queue.size;
  $('duplicate').disabled=!lastEvent; $('retry').hidden=!queue.size; $('retry').disabled=outage;
  const confirmed = currentCalendar();
  $('calendar').hidden = !confirmed;
  $('appointment').textContent = confirmed ? appointmentLabel(confirmed.appointment) : '';
  $('downloadCalendar').textContent = t('Download calendar (.ics)','Descargar calendario (.ics)');
  const payload=JSON.stringify(lastEvent||call||{status:t('Awaiting call','En espera')},null,2);
  if($('payload').textContent!==payload)$('payload').textContent=payload;
}
function record(text){const item=document.createElement('li');item.textContent=text;$('log').prepend(item);$('log').scrollTop=0;}
function micLabel(){
  const available=Boolean(Recognition);
  const mic=$('mic');
  mic.disabled=!available||!stage||stage==='done';
  mic.textContent=activeMic?t('Stop','Parar'):t('Mic','Micrófono');
  mic.title=!available?t('Speech input unavailable. Type instead.','Sin micrófono. Usa el teclado.'):activeMic?t('Stop microphone','Parar micrófono'):t('Use microphone','Usar micrófono');
  mic.setAttribute('aria-label',`${mic.textContent}: ${mic.title}`);
  mic.setAttribute('aria-pressed',String(Boolean(activeMic)));
}
function silence(){
  currentLine=null;
  try{synth?.cancel();}catch{}
  document.body.classList.remove('speaking');
}
function stopMic(){
  const mic=activeMic;
  activeMic=null;
  if(mic){mic.onresult=mic.onend=mic.onerror=null;try{mic.abort();}catch{}}
  micLabel();
}
function voiceUnavailable(){
  audio=false;voiceFailed=true;silence();labels();
  const message=t('Local voice unavailable. Follow the transcript or retry voice.','Voz local no disponible. Lee el texto o reintenta la voz.');
  $('notice').textContent=[$('notice').textContent,message].filter(Boolean).join(' ');
}
function focusReply(){
  ($('options').querySelector('button')||$('start')).focus();
}
function bubble(text,mine=false,read=true){
  const p=document.createElement('p');p.textContent=text;p.lang=$('lang').value;if(mine)p.className='mine';$('chat').append(p);$('chat').scrollTop=$('chat').scrollHeight;
  if(!mine && read && audio){
    silence();
    try{
      const line=new SpeechSynthesisUtterance(text);line.lang=t('en-US','es-ES');
      const voices=synth.getVoices().filter(voice=>voice.localService);
      const voice=voices.find(voice=>voice.lang===line.lang)||voices.find(voice=>voice.lang.split('-')[0]===$('lang').value);
      if(!voice){voiceUnavailable();return;}
      line.voice=voice;currentLine=line;
      line.onstart=()=>{if(currentLine===line)document.body.classList.add('speaking');};
      line.onend=()=>{if(currentLine===line){currentLine=null;document.body.classList.remove('speaking');}};
      line.onerror=e=>{if(currentLine!==line)return;line.onend();if(!['interrupted','canceled'].includes(e.error))voiceUnavailable();};
      synth.speak(line);
    }catch{voiceUnavailable();}
  }
}
function ask(){
  const [text,...choices]={
    need:dental()?[t('Welcome to the clinic. What visit do you need?','Bienvenido a la clínica. ¿Qué visita necesitas?'),t('Cleaning','Limpieza'),t('Checkup','Revisión')]:[t('Hi, this is Vera. What needs fixing?','Hola, soy Vera. ¿Qué necesitas reparar?'),t('Leaking tap','Fuga de agua'),t('Heating','Calefacción')],
    zip:[t('What is your five digit ZIP code? We cover 63101 to 63105.','¿Cuál es tu código postal? Cubrimos del 63101 al 63105.'),'63101','63104','90210'],
    priority:[t('Is this routine or urgent?','¿Es una cita normal o urgente?'),t('Routine','Normal'),t('Urgent','Urgente')],
    slot:[t(`Tomorrow (${call.offeredDate}, ${scheduleZone}), I have 09:00 or 14:00. Which works?`,`Mañana (${call.offeredDate}, ${scheduleZone}) tengo las 09:00 o las 14:00. ¿Cuál prefieres?`),'09:00','14:00'],
    consent:[t('May we send a summary? Choose one channel or decline.','¿Podemos enviar un resumen? Elige un canal o recházalo.'),'SMS','WhatsApp',t('No message','Sin mensaje')]
  }[stage];
  bubble(text);$('options').replaceChildren();
  for(const choice of [...choices,t('Human','Persona')]){const b=document.createElement('button');b.textContent=choice;b.onclick=()=>{answer(choice);focusReply();};$('options').append(b);}
  labels();
}
function deliver(event){
  const id=event.idempotencyKey;
  if(accepted.has(id)||queue.has(id)){repeats++;record(t('Replay ignored. Same booking key.','Duplicado descartado. Misma clave.'));return;}
  if(outage){queue.set(id,event);record(t('CRM offline. Saved to dead letter queue.','CRM sin conexión. Entrega pendiente.'));}
  else{
    const uid = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
    accepted.set(id,{...event,calendarUid:uid+'@voice-agent-demo',confirmedAt:new Date().toISOString()});
    record(t('CRM accepted one booking.','El CRM aceptó una reserva.'));
  }
}
function finish(text){const focused=document.activeElement;stage='done';$('options').replaceChildren();stopMic();bubble(text);labels();if($('say').contains(focused)||focused===$('start'))$('start').focus();}
function escalate(reason){call.escalation=reason;record(t('Human handoff: ','Derivación: ')+reason);finish(t('I’ll flag this for a person. No booking was made. For emergencies, call local emergency services.','Te derivo al equipo. No se ha reservado cita. En emergencias llama al servicio de emergencias local.'));}
function answer(text){
  text=text.trim();if(!text||!stage||stage==='done')return;
  stopMic();if(synth?.speaking)record(t('Caller interrupted Vera.','El cliente interrumpió a Vera.'));silence();$('notice').textContent='';
  const q=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if(/\b(espanol|hola|necesito|limpieza|calefaccion|urgente|persona|manana|quiero|fuga)\b/.test(q))$('lang').value='es';
  else if(/\b(english|hello|cleaning|heating|routine|urgent|human|tomorrow)\b/.test(q))$('lang').value='en';
  call.language=$('lang').value;
  bubble(text,true);
  if(/\b(human|agent|person|persona|humano|operador|receptionist|agente)\b/.test(q))return escalate(t('Caller request','Petición'));
  if(!/\b(not urgent|no es urgente|no urgente)\b/.test(q)&&/\b(urgent|urgente|emergency|emergencia|bleeding|gas|sangrado|severe)\b/.test(q)){call.priority='urgent';return escalate(t('Urgent request','Solicitud urgente'));}
  let next;
  if(stage==='need'){
    const options=dental()?[[/clean|limpieza/,'cleaning'],[/check|revision|exam/,'checkup']]:[[/leak|tap|plumb|fuga|grifo|agua/,'plumbing'],[/heat|calef|boiler/,'heating']];
    const found=options.find(([pattern])=>pattern.test(q));if(found){call.service=found[1];next='zip';}
  }else if(stage==='zip'){
    const zip=q.replace(/\s/g,'').match(/(?<!\d)\d{5}(?!\d)/)?.[0];if(zip){call.postalCode=zip;if(!/^6310[1-5]$/.test(zip))return escalate(t('Outside service area','Fuera de zona'));next='priority';}
  }else if(stage==='priority'&&/routine|normal|not urgent|no (es )?urgente|regular/.test(q)){call.priority='routine';call.offeredDate=tomorrowInMadrid(new Date());next='slot';}
  else if(stage==='slot'){
    const slot=/\b(09|9|nine|nueve|morning)\b/.test(q)?'09:00':/\b(14|2|two|dos|tarde|afternoon)\b/.test(q)?'14:00':/\bmanana\b/.test(q)?'09:00':null;
    if(slot){call.tomorrow=slot;call.appointment=appointmentFor(call.offeredDate,slot);next='consent';}
  }else if(stage==='consent'){
    const reply=q.replace(/[.!?]+$/,'').trim();
    const no=/^(no|no,? thanks|no,? thank you|no message|no messages|no summary|decline|neither|sin mensaje[s]?|no,? gracias|sin resumen)$/.test(reply);
    const channel=reply.match(/^(?:(?:yes|si)[, ]+)?(?:(?:send (?:it )?(?:via|by)|enviar por|por) )?(sms|text|whats\s?app)(?:,? (?:please|por favor))?$/)?.[1];
    if(no||channel){call.summary=no?{consent:false}:{consent:true,channel:/^(sms|text)$/.test(channel)?'SMS':'WhatsApp'};lastEvent={...call};deliver(lastEvent);return finish(outage?t('Request saved for retry. Not confirmed yet.','Solicitud pendiente. Aún no confirmada.'):confirmationText(accepted.get(lastEvent.idempotencyKey)));}
  }
  if(!next){if(++call.misses>=3)return escalate(t('Needs clarification','Falta aclaración'));$('notice').textContent=stage==='consent'?t('Choose SMS, WhatsApp or No message explicitly.','Elige SMS, WhatsApp o Sin mensaje de forma explícita.'):t('Try a suggested reply or request a human.','Prueba una sugerencia o pide una persona.');}
  else{stage=next;call.misses=0;record(t('Captured: ','Registrado: ')+call.service+' / '+stage);}
  ask();
}
function reset(){stopMic();silence();accepted.clear();queue.clear();stage=call=lastEvent=null;outage=false;repeats=0;for(const id of ['chat','log','options','notice'])$(id).replaceChildren();$('utterance').value='';bubble(t('Start a simulated call. Use quick replies, type or speak. Ask for a human at any time.','Inicia una llamada simulada. Elige respuestas, escribe o habla. Pide una persona cuando quieras.'),false,false);record(t('Ready. No external delivery.','Listo. Sin envíos externos.'));labels();}
$('start').onclick=()=>{
  if(stage&&stage!=='done'){silence();finish(t('Call ended. No booking created.','Fin de llamada. Sin reserva.'));return;}
  $('chat').replaceChildren();$('notice').textContent='';$('utterance').value='';lastEvent=null;stage='need';call={idempotencyKey:'demo-call-'+String(++serial).padStart(3,'0'),business:$('business').value,language:$('lang').value,misses:0};record(t('Call started','Llamada iniciada'));ask();focusReply();
};
$('say').onsubmit=e=>{e.preventDefault();answer($('utterance').value);$('utterance').value='';if(stage!=='done'&&stage)$('utterance').focus();};
$('lang').onchange=()=>{if(!stage)return reset();stopMic();call.language=$('lang').value;if(stage!=='done')ask();else labels();};$('business').onchange=reset;
$('duplicate').onclick=()=>{if(lastEvent)deliver(lastEvent);labels();};
$('outage').onclick=()=>{outage=!outage;record(outage?t('CRM offline for the next booking.','CRM desconectado para la próxima reserva.'):t('CRM online. Retry pending deliveries.','CRM conectado. Reintenta las entregas.'));labels();};
$('retry').onclick=()=>{
  if(outage)return;
  const previouslyConfirmed = currentCalendar();
  for(const [id,event] of queue){queue.delete(id);deliver(event);}
  const confirmed = currentCalendar();
  if(!previouslyConfirmed && confirmed)bubble(confirmationText(confirmed));
  labels();$('outage').focus();
};
$('audio').onclick=()=>{
  audio=!audio;voiceFailed=false;
  if(!audio)silence();
  else $('notice').textContent='';
  labels();
};
$('theme').onclick=()=>{const html=document.documentElement;html.dataset.theme=html.dataset.theme==='dark'?'light':'dark';labels();};
$('mic').onclick=()=>{
  if(activeMic){stopMic();return;}
  if(!Recognition)return;
  silence();
  const unavailable=()=>{
    stopMic();
    $('notice').textContent=t('Mic unavailable. Type or tap a reply.','Micrófono no disponible. Escribe o elige una respuesta.');
    if(stage&&stage!=='done')$('utterance').focus();
  };
  try{
    const mic=new Recognition();activeMic=mic;mic.lang=t('en-US','es-ES');micLabel();
    mic.onresult=e=>{if(activeMic===mic)answer(e.results[0][0].transcript);};
    mic.onend=()=>{if(activeMic===mic){activeMic=null;micLabel();}};
    mic.onerror=e=>{if(activeMic!==mic)return;if(e.error==='aborted'){stopMic();return;}unavailable();};
    mic.start();
  }catch{unavailable();}
};
window.addEventListener('pagehide',()=>{stopMic();silence();});

const sampleUrl = 'https://voice.example.invalid/webhook?region=demo';
const sampleBody = 'CallSid=CA_DEMO_001&CallStatus=completed&From=%2B15550101000&Tag=booking&Tag=demo&Tag=demo';
const sampleKey = 'FICTIONAL_DEMO_KEY_ONLY';
const encoder = new TextEncoder();
let signatureRevision = 0;
let signatureResult = 'pending';

function canonicalForm(url, body) {
  const values = new Map();
  const raw = body.startsWith('?') ? '%3F' + body.slice(1) : body;
  for (const [name, value] of new URLSearchParams(raw)) {
    if (!values.has(name)) values.set(name, new Set());
    values.get(name).add(value);
  }
  return url + [...values.keys()].sort().map(name =>
    [...values.get(name)].sort().map(value => name + value).join('')
  ).join('');
}

async function signatureBytes(key, url, body) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(canonicalForm(url, body))));
}

const base64 = bytes => btoa(String.fromCharCode(...bytes));
let originalSignature;
async function verifySignature() {
  const revision = ++signatureRevision;
  signatureResult = 'pending';
  $('signatureComputed').textContent = '…';
  renderSignatureStatus();
  try {
    if (!window.crypto?.subtle) throw new Error('Web Crypto unavailable');
    const key = await crypto.subtle.importKey('raw', encoder.encode(sampleKey), {name:'HMAC', hash:'SHA-1'}, false, ['sign','verify']);
    const original = originalSignature || await signatureBytes(key, sampleUrl, sampleBody);
    const url = $('signatureUrl').value;
    const body = $('signatureBody').value;
    const computed = await signatureBytes(key, url, body);
    const matches = await crypto.subtle.verify('HMAC', key, original, encoder.encode(canonicalForm(url, body)));
    if (revision !== signatureRevision) return;
    originalSignature = original;
    $('signatureOriginal').textContent = base64(original);
    $('signatureComputed').textContent = base64(computed);
    signatureResult = matches ? 'pass' : 'fail';
  } catch {
    if (revision !== signatureRevision) return;
    signatureResult = 'error';
    $('signatureComputed').textContent = '';
  }
  renderSignatureStatus();
}

function renderSignatureStatus() {
  const status = $('signatureStatus');
  status.dataset.result = signatureResult;
  status.textContent = {
    pending:t('Checking signature…','Comprobando firma…'),
    pass:t('PASS · Signature matches','VÁLIDA · La firma coincide'),
    fail:t('REJECTED · Signature mismatch','RECHAZADA · La firma no coincide'),
    error:t('Web Crypto unavailable. Use HTTPS or localhost.','Web Crypto no disponible. Usa HTTPS o localhost.')
  }[signatureResult];
}

function signatureLabels() {
  const copy = {
    callTab:t('Call simulator','Simulador de llamadas'),
    signatureTab:t('HMAC Signature Verifier','Verificador de firmas HMAC'),
    signatureTag:t('WEBHOOK SECURITY','SEGURIDAD DE WEBHOOKS'),
    signatureHeading:t('Check the request signature.','Comprueba la firma de la solicitud.'),
    signatureHelp:t('Edit a synthetic Twilio form request to see whether its signature still matches the original sample. Use fictional data only.','Edita una solicitud de formulario ficticia de Twilio para comprobar si su firma coincide con la original. Usa solo datos ficticios.'),
    signatureLocal:t('Local computation','Cálculo local'),
    signatureUrlLabel:t('Exact request URL (including query)','URL exacta de la solicitud (incluida la consulta)'),
    signatureBodyLabel:t('Form payload (URL encoded)','Datos del formulario (codificados en URL)'),
    signatureBodyHelp:t('Names and decoded values are sorted. Identical repeated values for a name are collapsed, matching the Twilio Node SDK.','Se ordenan los nombres y los valores decodificados. Los valores idénticos repetidos para un nombre se unifican, como en el SDK de Twilio para Node.'),
    signatureTamper:t('Tamper with payload','Alterar datos'),
    signatureReset:t('Reset sample','Restablecer ejemplo'),
    signatureResultHeading:t('Verification result','Resultado de verificación'),
    signatureOriginalLabel:t('Original sample signature','Firma original del ejemplo'),
    signatureComputedLabel:t('Computed signature','Firma calculada'),
    signatureKeyLabel:t('Public fictional key','Clave ficticia pública'),
    signatureLimits:t('HMAC-SHA1 with Base64 output, using the exact URL and decoded form fields. This local exercise covers form webhooks only. JSON body hashes, proxy URL reconstruction, SDK port or query normalization, replay protection and server-side authorization require separate handling. A matching signature with this public key provides no real authentication.','HMAC-SHA1 con salida Base64, usando la URL exacta y los campos decodificados. Este ejercicio local solo cubre webhooks de formulario. Los hashes de cuerpos JSON, la reconstrucción de URL tras proxies, la normalización de puertos o consultas del SDK, la protección contra repeticiones y la autorización del servidor requieren tratamiento aparte. Una firma coincidente con esta clave pública no autentica solicitudes reales.'),
    exportHeading:t('Session evidence','Evidencia de la sesión'),
    exportHelp:t('Download the current transcript and delivery history, including CRM outages and replays. Fictional data only.','Descarga la transcripción actual y el historial de entregas, incluidos fallos del CRM y reintentos. Solo datos ficticios.'),
    downloadHtml:t('Download HTML','Descargar HTML'),
    downloadJson:t('Download JSON','Descargar JSON')
  };
  for (const [id,value] of Object.entries(copy)) $(id).textContent = value;
  renderSignatureStatus();
}

function resetSignature() {
  $('signatureUrl').value = sampleUrl;
  $('signatureBody').value = sampleBody;
  verifySignature();
}
$('signatureUrl').oninput = $('signatureBody').oninput = verifySignature;
$('signatureTamper').onclick = () => {
  $('signatureBody').value = sampleBody.replace('completed','failed');
  verifySignature();
};
$('signatureReset').onclick = resetSignature;
$('signatureKey').textContent = sampleKey;

const tabs = [$('callTab'), $('signatureTab')];
function selectTab(tab) {
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
    $(item.getAttribute('aria-controls')).hidden = !selected;
  }
}
for (const tab of tabs) {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = event => {
    const next = {ArrowLeft:tabs[1-tabs.indexOf(tab)], ArrowRight:tabs[1-tabs.indexOf(tab)], Home:tabs[0], End:tabs[1]}[event.key];
    if (!next) return;
    event.preventDefault();
    selectTab(next);
    next.focus();
  };
}

function sessionEvidence() {
  return {
    simulation:true,
    exportedAt:new Date().toISOString(),
    language:$('lang').value,
    sector:$('business').value,
    call:call || null,
    stage:stage || 'idle',
    transcript:call ? [...$('chat').children].map(line => ({
      speaker:line.classList.contains('mine') ? 'caller' : 'Vera',
      language:line.lang,
      text:line.textContent
    })) : [],
    delivery:{
      crmOffline:outage,
      bookings:accepted.size,
      duplicates:repeats,
      pending:queue.size,
      accepted:[...accepted.values()],
      queued:[...queue.values()],
      events:[...$('log').children].reverse().map(line => line.textContent)
    }
  };
}
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
function evidenceHtml(data) {
  const heading = t('Simulated call report','Informe de llamada simulada');
  const transcript = data.transcript.map(line =>
    '<p><strong>'+escapeHtml(line.speaker)+'</strong> <span lang="'+escapeHtml(line.language)+'">'+escapeHtml(line.text)+'</span></p>'
  ).join('');
  const summary = [
    [t('Bookings','Reservas'),data.delivery.bookings],
    [t('Duplicates','Duplicados'),data.delivery.duplicates],
    [t('Pending','Pendientes'),data.delivery.pending],
    ['CRM',data.delivery.crmOffline?t('Offline','Sin conexión'):t('Online','Conectado')]
  ].map(([label,value]) => '<dt>'+escapeHtml(label)+'</dt><dd>'+escapeHtml(value)+'</dd>').join('');
  return '<!doctype html><html lang="'+escapeHtml(data.language)+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+escapeHtml(heading)+'</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:780px;padding:24px;margin:auto;color:#18342b}h1,h2{line-height:1.2}dt{font-weight:bold}dd{margin:0 0 8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eef5f0;padding:16px}p{overflow-wrap:anywhere}</style><main><h1>'+escapeHtml(heading)+'</h1><p>'+escapeHtml(data.exportedAt)+'</p><h2>'+escapeHtml(t('Transcript','Transcripción'))+'</h2>'+(transcript||'<p>'+escapeHtml(t('No call yet.','Sin llamada.'))+'</p>')+'<h2>'+escapeHtml(t('Delivery summary','Resumen de entregas'))+'</h2><dl>'+summary+'</dl><h2>'+escapeHtml(t('Events','Eventos'))+'</h2><ol>'+data.delivery.events.map(line=>'<li>'+escapeHtml(line)+'</li>').join('')+'</ol><h2>'+escapeHtml(t('Call and delivery data','Datos de llamada y entrega'))+'</h2><pre>'+escapeHtml(JSON.stringify({call:data.call,accepted:data.delivery.accepted,queued:data.delivery.queued},null,2))+'</pre></main></html>';
}
function downloadEvidence(format) {
  const data = sessionEvidence();
  const blob = new Blob([format === 'json' ? JSON.stringify(data,null,2) : evidenceHtml(data)],{type:format === 'json' ? 'application/json' : 'text/html;charset=utf-8'});
  downloadBlob(blob,'voice-session.'+format);
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('downloadCalendar').onclick = () => {
  const event = currentCalendar();
  if (!event) return;
  const timestamp = iso => iso.slice(0,19).replace(/[-:]/g,'')+'Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Voice Agent Demo//Calendar Export//EN',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:'+event.calendarUid,
    'DTSTAMP:'+timestamp(event.confirmedAt),
    'DTSTART:'+timestamp(event.appointment.startsAt),
    'DTEND:'+timestamp(event.appointment.endsAt),
    'SUMMARY:'+(event.language === 'es' ? 'Cita simulada confirmada' : 'Confirmed demo appointment'),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',''
  ];
  downloadBlob(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}),'voice-demo-booking.ics');
};
$('downloadHtml').onclick = () => downloadEvidence('html');
$('downloadJson').onclick = () => downloadEvidence('json');
resetSignature();
reset();
