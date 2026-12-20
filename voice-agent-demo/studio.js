'use strict';
const $ = id => document.getElementById(id);
const es = () => $('lang').value === 'es';
const t = (en, spanish) => es() ? spanish : en;
const dental = () => $('business').value === 'dental';
const synth = window.speechSynthesis;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const accepted = new Map(), queue = new Map();
let call, stage, repeats, outage, activeMic, lastEvent, audio = Boolean(synth), serial = 0;
function labels() {
  document.documentElement.lang = $('lang').value;
  const dark = document.documentElement.dataset.theme === 'dark';
  const labels = {
    theme:dark?t('Light mode','Modo claro'):t('Dark mode','Modo oscuro'),
    tag:t('INTERACTIVE DEMO','DEMO INTERACTIVA'),title:t('From call to calendar.','De la llamada a la cita.'),
    sub:t('Try a booking in English or Spanish. Interrupt the agent, replay a webhook or take the CRM offline.','Prueba una reserva en inglés o español. Interrumpe a Vera, repite el webhook o desconecta el CRM.'),
    activity:t('Delivery monitor','Monitor de entregas'),local:t('Simulation','Simulación'),jobs:t('Bookings','Reservas'),ignored:t('Duplicates','Duplicados'),dead:t('Dead letters','Pendientes'),
    duplicate:t('Simulate Duplicate Webhook','Simular webhook duplicado'),outage:outage?t('Restore CRM','Restaurar CRM'):t('Simulate CRM Outage','Simular fallo del CRM'),retry:t('Retry queue','Reintentar'),
    payloadHeading:t('Booking payload','Datos de reserva'),logHeading:t('Events & escalations','Eventos y alertas'),send:t('Send','Enviar'),
    start:!stage?t('Start Call','Iniciar llamada'):stage==='done'?t('New Call','Nueva llamada'):t('End Call','Colgar'),
    audio:audio?t('Voice on','Voz activa'):t('Voice off','Sin voz'),source:t('Source code ↗','Código fuente ↗'),
    privacy:t('Fictional details only. No real calls, messages or bookings. Your browser may process microphone audio online. Use text for a local session.','Solo datos ficticios. Sin llamadas, mensajes ni reservas reales. El navegador puede procesar el audio en línea. Usa texto para una sesión local.')
  };
  for(const [id,value] of Object.entries(labels)) $(id).textContent=value;
  $('business').options[0].text=t('Home Services','Hogar'); $('business').options[1].text=t('Dental Clinic','Clínica dental');
  $('utterance').placeholder=t('Type a reply','Escribe aquí');
  $('audio').setAttribute('aria-pressed',String(audio)); $('outage').setAttribute('aria-pressed',String(outage));
  $('audio').disabled=!synth;
  const speaking=stage && stage!=='done';
  $('status').textContent=speaking?t('On the line','En llamada'):stage?t('Call ended','Finalizada'):t('Ready to answer','Disponible');
  for(const id of ['utterance','send','mic']) $(id).disabled=!speaking;
  $('mic').disabled ||= !Recognition; $('mic').title=Recognition?t('Use microphone','Usar micrófono'):t('Speech input unavailable. Type instead.','Sin micrófono. Usa el teclado.');
  $('count').textContent=accepted.size; $('duplicates').textContent=repeats; $('pending').textContent=queue.size;
  $('duplicate').disabled=!lastEvent; $('retry').hidden=!queue.size; $('retry').disabled=outage;
  $('payload').textContent=JSON.stringify(lastEvent||call||{status:t('Awaiting call','En espera')},null,2);
}
function record(text){const item=document.createElement('li');item.textContent=text;$('log').prepend(item);$('log').scrollTop=0;}
function silence(){synth?.cancel();document.body.classList.remove('speaking');}
function stopMic(){if(activeMic){activeMic.onresult=null;activeMic.abort();activeMic=null;}$('mic').textContent='Mic';}
function bubble(text,mine=false,read=true){
  const p=document.createElement('p');p.textContent=text;p.lang=$('lang').value;if(mine)p.className='mine';$('chat').append(p);$('chat').scrollTop=$('chat').scrollHeight;
  if(!mine && read && audio){
    silence();const line=new SpeechSynthesisUtterance(text);line.lang=t('en-US','es-ES');
    line.onstart=()=>document.body.classList.add('speaking');
    line.onend=()=>document.body.classList.remove('speaking');
    line.onerror=e=>{line.onend();if(!['interrupted','canceled'].includes(e.error))$('notice').textContent=t('Voice unavailable. Follow the transcript.','Voz no disponible. Lee el texto.');};
    synth.speak(line);
  }
}
function ask(){
  const [text,...choices]={
    need:dental()?[t('Welcome to the clinic. What visit do you need?','Bienvenido a la clínica. ¿Qué visita necesitas?'),t('Cleaning','Limpieza'),t('Checkup','Revisión')]:[t('Hi, this is Vera. What needs fixing?','Hola, soy Vera. ¿Qué necesitas reparar?'),t('Leaking tap','Fuga de agua'),t('Heating','Calefacción')],
    zip:[t('What is your five digit ZIP code? We cover 63101 to 63105.','¿Cuál es tu código postal? Cubrimos del 63101 al 63105.'),'63101','63104','90210'],
    priority:[t('Is this routine or urgent?','¿Es una cita normal o urgente?'),t('Routine','Normal'),t('Urgent','Urgente')],
    slot:[t('Tomorrow, I have 9 AM or 2 PM. Which works?','Mañana tengo las 9 o las 14 horas. ¿Cuál prefieres?'),'09:00','14:00'],
    consent:[t('May we send a summary? Choose one channel or decline.','¿Podemos enviar un resumen? Elige un canal o recházalo.'),'SMS','WhatsApp',t('No message','Sin mensaje')]
  }[stage];
  bubble(text);$('options').replaceChildren();
  for(const choice of [...choices,t('Human','Persona')]){const b=document.createElement('button');b.textContent=choice;b.onclick=()=>answer(choice);$('options').append(b);}
  labels();
}
function deliver(event){
  const id=event.idempotencyKey;
  if(accepted.has(id)||queue.has(id)){repeats++;record(t('Replay ignored. Same booking key.','Duplicado descartado. Misma clave.'));return;}
  if(outage){queue.set(id,event);record(t('CRM offline. Saved to dead letter queue.','CRM sin conexión. Entrega pendiente.'));}
  else{accepted.set(id,event);record(t('CRM accepted one booking.','El CRM aceptó una reserva.'));}
}
function finish(text){stage='done';$('options').replaceChildren();stopMic();bubble(text);labels();}
function escalate(reason){call.escalation=reason;record(t('Human handoff: ','Derivación: ')+reason);finish(t('I’ll flag this for a person. No booking was made. For emergencies, call local emergency services.','Te derivo al equipo. No se ha reservado cita. En emergencias llama al servicio de emergencias local.'));}
function answer(text){
  text=text.trim();if(!text||!stage||stage==='done')return;
  stopMic();if(synth?.speaking)record(t('Caller interrupted Vera.','El cliente interrumpió a Vera.'));silence();$('notice').textContent='';bubble(text,true);
  const q=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if(/\b(espanol|hola|necesito|limpieza|calefaccion|urgente|persona|manana|quiero|fuga)\b/.test(q))$('lang').value='es';
  else if(/\b(english|hello|cleaning|heating|routine|urgent|human|tomorrow)\b/.test(q))$('lang').value='en';
  call.language=$('lang').value;
  if(/\b(human|agent|person|persona|humano|operador|receptionist|agente)\b/.test(q))return escalate(t('Caller request','Petición'));
  if(!/\b(not urgent|no es urgente|no urgente)\b/.test(q)&&/\b(urgent|urgente|emergency|emergencia|bleeding|gas|sangrado|severe)\b/.test(q)){call.priority='urgent';return escalate(t('Urgent request','Solicitud urgente'));}
  let next;
  if(stage==='need'){
    const options=dental()?[[/clean|limpieza/,'cleaning'],[/check|revision|exam/,'checkup']]:[[/leak|tap|plumb|fuga|grifo|agua/,'plumbing'],[/heat|calef|boiler/,'heating']];
    const found=options.find(([pattern])=>pattern.test(q));if(found){call.service=found[1];next='zip';}
  }else if(stage==='zip'){
    const zip=q.replace(/\s/g,'').match(/(?<!\d)\d{5}(?!\d)/)?.[0];if(zip){call.postalCode=zip;if(!/^6310[1-5]$/.test(zip))return escalate(t('Outside service area','Fuera de zona'));next='priority';}
  }else if(stage==='priority'&&/routine|normal|not urgent|no (es )?urgente|regular/.test(q)){call.priority='routine';next='slot';}
  else if(stage==='slot'){
    const slot=/\b(09|9|nine|nueve|morning)\b/.test(q)?'09:00':/\b(14|2|two|dos|tarde|afternoon)\b/.test(q)?'14:00':null;
    if(slot){call.tomorrow=slot;next='consent';}
  }else if(stage==='consent'){
    const no=/\b(no|sin|decline|stop|never|not|don.t|neither)\b/.test(q);
    const sms=/\b(sms|text)\b/.test(q),wa=/whats\s?app/.test(q);
    if(no||sms!==wa){call.summary=no?{consent:false}:{consent:true,channel:sms?'SMS':'WhatsApp'};lastEvent={...call};deliver(lastEvent);return finish(outage?t('Request saved for retry. Not confirmed yet.','Solicitud pendiente. Aún no confirmada.'):t(`Booked for tomorrow at ${call.tomorrow}.`,`Reserva para mañana a las ${call.tomorrow}.`));}
  }
  if(!next){if(++call.misses>=3)return escalate(t('Needs clarification','Falta aclaración'));$('notice').textContent=t('Try a suggested reply or request a human.','Prueba una sugerencia o pide una persona.');}
  else{stage=next;call.misses=0;record(t('Captured: ','Registrado: ')+call.service+' / '+stage);}
  ask();
}
function reset(){stopMic();silence();accepted.clear();queue.clear();stage=call=lastEvent=null;outage=false;repeats=0;for(const id of ['chat','log','options','notice'])$(id).replaceChildren();$('utterance').value='';bubble(t('Start a simulated call. Use quick replies, type or speak. Ask for a human at any time.','Inicia una llamada simulada. Elige respuestas, escribe o habla. Pide una persona cuando quieras.'),false,false);record(t('Ready. No external delivery.','Listo. Sin envíos externos.'));labels();}
$('start').onclick=()=>{
  if(stage&&stage!=='done'){silence();finish(t('Call ended. No booking created.','Fin de llamada. Sin reserva.'));return;}
  $('chat').replaceChildren();$('notice').textContent='';$('utterance').value='';lastEvent=null;stage='need';call={idempotencyKey:'demo-call-'+String(++serial).padStart(3,'0'),business:$('business').value,language:$('lang').value,misses:0};record(t('Call started','Llamada iniciada'));ask();
};
$('say').onsubmit=e=>{e.preventDefault();answer($('utterance').value);$('utterance').value='';};
$('lang').onchange=()=>{if(!stage)return reset();stopMic();call.language=$('lang').value;if(stage!=='done')ask();else labels();};$('business').onchange=reset;
$('duplicate').onclick=()=>{if(lastEvent)deliver(lastEvent);labels();};
$('outage').onclick=()=>{outage=!outage;record(outage?t('CRM offline for the next booking.','CRM desconectado para la próxima reserva.'):t('CRM online. Retry pending deliveries.','CRM conectado. Reintenta las entregas.'));labels();};
$('retry').onclick=()=>{if(outage)return;for(const [id,event] of queue){queue.delete(id);deliver(event);}labels();};
$('audio').onclick=()=>{audio=!audio;if(!audio)silence();labels();};
$('theme').onclick=()=>{const html=document.documentElement;html.dataset.theme=html.dataset.theme==='dark'?'light':'dark';labels();};
$('mic').onclick=()=>{
  if(activeMic){stopMic();return;}silence();const mic=new Recognition();activeMic=mic;mic.lang=t('en-US','es-ES');$('mic').textContent=t('Stop','Parar');
  mic.onresult=e=>{if(activeMic===mic)answer(e.results[0][0].transcript);};
  mic.onend=()=>{if(activeMic===mic){activeMic=null;$('mic').textContent='Mic';}};
  mic.onerror=e=>{if(e.error!=='aborted')$('notice').textContent=t('Mic unavailable. Type or tap a reply.','Usa el teclado o una respuesta rápida.');mic.onend();};
  try{mic.start();}catch{mic.onerror({error:'unavailable'});}
};
window.addEventListener('pagehide',()=>{stopMic();silence();});reset();
