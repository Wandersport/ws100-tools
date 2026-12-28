'use strict';
const $ = id => document.getElementById(id);
const es = () => $('lang').value === 'es';
const t = (en, spanish) => es() ? spanish : en;
const dental = () => $('business').value === 'dental';
const synth = window.speechSynthesis;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const accepted = new Map(), queue = new Map(), canceledKeys = new Set(), callHistory = [], bookingRevisions = new Map();
const OFFERED_SLOTS = ['09:00','14:00'];
const SERVICE_LABELS = {
  cleaning:['cleaning','limpieza'],
  checkup:['checkup','revisión'],
  plumbing:['plumbing','fuga de agua'],
  heating:['heating','calefacción']
};
const STAGE_LABELS = {
  need:['service','servicio'],
  zip:['ZIP code','código postal'],
  priority:['priority','prioridad'],
  slot:['slot','horario'],
  consent:['consent','consentimiento'],
  manage:['booking change','gestión de cita'],
  done:['done','finalizado']
};
let call, stage, repeats, outage, activeMic, lastEvent, manageContext = null, canceled = [], conflicts = [], bookingListSignature = '', audio = Boolean(synth && window.SpeechSynthesisUtterance), serial = 0, currentLine, voiceFailed = false;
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
function serviceLabel(service){
  const pair = SERVICE_LABELS[service];
  return pair ? t(pair[0], pair[1]) : String(service || '');
}
function stageLabel(name){
  const pair = STAGE_LABELS[name];
  return pair ? t(pair[0], pair[1]) : String(name || '');
}
function appointmentsOverlap(a, b) {
  if (!a || !b) return false;
  return Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(a.endsAt);
}
function findConflict(event, includeQueue = false) {
  for (const existing of accepted.values()) {
    if (existing.idempotencyKey !== event.idempotencyKey && existing.business === event.business && appointmentsOverlap(existing.appointment, event.appointment)) {
      return { status:'accepted', booking:existing };
    }
  }
  if (includeQueue) {
    for (const existing of queue.values()) {
      if (existing.idempotencyKey !== event.idempotencyKey && existing.business === event.business && appointmentsOverlap(existing.appointment, event.appointment)) {
        return { status:'queued', booking:existing };
      }
    }
  }
  return null;
}
function slotState(date, slot, business = $('business').value, ignoreKey = null) {
  const candidate = appointmentFor(date, slot);
  for (const existing of accepted.values()) {
    if (existing.idempotencyKey !== ignoreKey && existing.business === business && appointmentsOverlap(existing.appointment, candidate)) return 'booked';
  }
  for (const existing of queue.values()) {
    if (existing.idempotencyKey !== ignoreKey && existing.business === business && appointmentsOverlap(existing.appointment, candidate)) return 'pending';
  }
  return 'open';
}
function availableSlots(date, business = $('business').value, ignoreKey = null) {
  return OFFERED_SLOTS.filter(slot => slotState(date, slot, business, ignoreKey) === 'open');
}
function alternateOpenSlot(booking) {
  if (!booking?.offeredDate) return null;
  return availableSlots(booking.offeredDate, booking.business, booking.idempotencyKey).find(slot => slot !== booking.tomorrow) || null;
}
function activeBookings() {
  return [
    ...[...accepted.values()].map(booking => ({ status:'accepted', booking })),
    ...[...queue.values()].map(booking => ({ status:'queued', booking }))
  ];
}
function findCanceled(id) {
  return canceled.find(item => item.idempotencyKey === id);
}
function cloneValue(value) {
  return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
}
function bumpRevision(id) {
  const next = (bookingRevisions.get(id) || 0) + 1;
  bookingRevisions.set(id, next);
  return next;
}
function recordCallState(id, status, booking = null) {
  const entry = callHistory.find(item => item.call === call);
  if (!entry) return;
  entry.recordedState = {
    idempotencyKey:id,
    status,
    tomorrow:booking?.tomorrow || null,
    startsAt:booking?.appointment?.startsAt || null,
    sequence:status === 'conflict' ? null : (booking?.sequence || 0),
    revision:bookingRevisions.get(id) || 0
  };
}
function explicitBookingKeys(q) {
  return [...new Set([...String(q || '').matchAll(/\bdemo-call-\d+\b/g)].map(match => match[0]))];
}
function stripBookingKeys(q) {
  return String(q || '').replace(/\bdemo-call-\d+\b/g,' ').replace(/\s+/g,' ').trim();
}
function missingKeyNotice(key) {
  const keyLower = key.toLowerCase();
  const isCanceled = [...canceledKeys].some(item => item.toLowerCase() === keyLower);
  return isCanceled
    ? t(`Booking ${key} was already canceled. No other booking was changed.`,`La reserva ${key} ya fue cancelada. No se modificó ninguna otra reserva.`)
    : t(`Active booking ${key} was not found. No other booking was changed.`,`No se encontró la reserva activa ${key}. No se modificó ninguna otra reserva.`);
}
function statusLabel(status) {
  return ({
    accepted:t('Confirmed','Confirmada'),
    queued:t('Pending CRM','Pendiente CRM'),
    canceled:t('Canceled','Cancelada'),
    conflict:t('Conflict','Conflicto'),
    none:t('No booking created','Sin reserva creada')
  })[status] || String(status || '');
}
function currentCalendar() {
  if (lastEvent && accepted.has(lastEvent.idempotencyKey)) return accepted.get(lastEvent.idempotencyKey);
  let latest;
  for (const booking of accepted.values()) latest = booking;
  return latest;
}
function confirmationText(event) {
  const appointment = appointmentLabel(event.appointment);
  return t(`Booked for ${appointment}.`,`Reserva confirmada para el ${appointment}.`);
}
function unavailableSlotReason(slot, state) {
  return state === 'pending'
    ? t(`${slot} is pending CRM delivery.`,`Las ${slot} están pendientes de entrega al CRM.`)
    : t(`${slot} is already booked.`,`Las ${slot} ya están reservadas.`);
}
function conflictText(event, conflict, alternative) {
  const slot = event.tomorrow || '';
  const base = unavailableSlotReason(slot, conflict.status === 'queued' ? 'pending' : 'booked');
  const rejected = t(`Could not confirm ${event.idempotencyKey}: ${base}`,`No se pudo confirmar ${event.idempotencyKey}: ${base}`);
  const alt = alternative
    ? t(` Next open slot: ${alternative}.`,` Próximo horario libre: ${alternative}.`)
    : t(' No other slots remain tomorrow. Ask for a human.',' No quedan otros horarios mañana. Pide una persona.');
  return rejected + alt;
}
function parseSlot(q) {
  const cleaned = String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.!?¿¡,]+$/g,'').trim();
  if (!cleaned) return null;
  if (/\b(thirty|forty[- ]five|fifteen|quarter|half past|y media|y cuarto|menos cuarto)\b/.test(cleaned)) return null;
  if (/\b(?:not|no|except|instead of|menos|sin)\s+(?:at\s+|a\s+las\s+|las\s+|the\s+)?(?:0?9|14|2|nine|nueve|two|dos|morning|afternoon|manana|tarde)(?:[:.]\d{2})?(?:\s*(?:h(?:rs?|s)?|a\.?\s?m\.?|p\.?\s?m\.?))?(?![a-z0-9])/.test(cleaned)) return null;
  if (/\b(evening|night|noche|madrugada)\b/.test(cleaned)) return null;

  const tokenRe = /(?<![a-z0-9:/-])(\d{1,2})(?:([:.h])(\d{1,2}))?(?:\s*(a\.?\s?m\.?|p\.?\s?m\.?|h(?:rs?|s)?|de la manana|de la tarde|de la noche))?(?![a-z0-9:/-])/g;
  const numericTokens = [];
  let match;
  while ((match = tokenRe.exec(cleaned)) !== null) numericTokens.push(match);
  if (numericTokens.length > 0) {
    const resolved = new Set();
    for (const [, hourStr, sep, minStr, suffixRaw] of numericTokens) {
      const hour = Number(hourStr);
      const hasMinutes = sep !== undefined;
      const minutes = hasMinutes ? Number(minStr) : 0;
      const suffix = (suffixRaw || '').replace(/[.\s]/g,'');
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
      if (hasMinutes && (minStr.length !== 2 || minutes !== 0)) return null;
      if (sep === 'h' && suffix) return null;
      const isAm = suffix === 'am' || suffix === 'delamanana';
      const isPm = suffix === 'pm' || suffix === 'delatarde' || suffix === 'delanoche';
      const is24h = sep === 'h' || suffix === 'h' || suffix === 'hs' || suffix === 'hrs';
      if (isPm) {
        if (hour === 2) resolved.add('14:00');
        else return null;
      } else if (isAm) {
        if (hour === 9) resolved.add('09:00');
        else return null;
      } else if (is24h) {
        if (hour === 9) resolved.add('09:00');
        else if (hour === 14) resolved.add('14:00');
        else return null;
      } else if (sep === ':' || sep === '.') {
        if (hour === 9) resolved.add('09:00');
        else if (hour === 14) resolved.add('14:00');
        else return null;
      } else {
        if (hour === 9 && !/\bafternoon\b|\btarde\b/.test(cleaned)) resolved.add('09:00');
        else if ((hour === 14 || hour === 2) && !(hour === 2 && /\bmorning\b|\bmanana\b/.test(cleaned))) resolved.add('14:00');
        else return null;
      }
    }
    return resolved.size === 1 ? [...resolved][0] : null;
  }

  const hasMorning = /\b(morning|nine|nueve)\b/.test(cleaned) || /\b(?:por|en|de)\s+la\s+manana\b/.test(cleaned) || /^(?:la\s+)?manana$/.test(cleaned);
  const hasAfternoon = /\b(afternoon|tarde|two|dos)\b/.test(cleaned);
  if (hasMorning && hasAfternoon) return null;
  if (hasMorning) return '09:00';
  if (hasAfternoon) return '14:00';
  return null;
}
function extractRequestedSlot(q) {
  const timeHint = /\d|\b(morning|afternoon|manana|tarde|nine|nueve|two|dos|am|pm)\b/;
  const target = q.match(/.*\b(?:to|at|for|a las|para las|al|a)\s+(.+)$/);
  if (target && timeHint.test(target[1])) return { attempted:true, slot:parseSlot(target[1]) };
  return timeHint.test(q) ? { attempted:true, slot:parseSlot(q) } : { attempted:false, slot:null };
}
function hasActiveEmergency(q) {
  const withoutNegated = q
    .replace(/\b(?:not|no|never|without|sin|ningun[ao]?|nada)\s+(?:(?:a|an|the|really|very|es|es\s+un|es\s+una|hay)\s+)*(?:urgent|urgente|emergency|emergencia|bleeding|sangrado|gas(?:\s+(?:leak|fuga))?|fuga\s+de\s+gas|severe)\b/g,' ');
  return /\b(urgent|urgente|emergency|emergencia|bleeding|sangrado|gas|severe)\b/.test(withoutNegated);
}
function downloadIcsFor(event, filename = 'voice-demo-booking.ics') {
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
    'SEQUENCE:'+String(event.sequence || 0),
    'SUMMARY:'+t('Confirmed demo appointment','Cita simulada confirmada'),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',''
  ];
  downloadBlob(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}), filename);
}
function focusAfterBookingMutation() {
  if (!$('featuredBooking').hidden) $('downloadCalendar').focus();
  else $('start').focus();
}
function renderBookings(confirmed) {
  const otherConfirmed = [...accepted.values()].filter(b => !confirmed || b.idempotencyKey !== confirmed.idempotencyKey);
  const pendingBookings = [...queue.values()];
  $('calendar').hidden = !confirmed && pendingBookings.length === 0;
  $('calendarHeading').textContent = t('Bookings & calendar','Reservas y calendario');
  $('featuredBooking').hidden = !confirmed;
  $('appointment').textContent = confirmed ? appointmentLabel(confirmed.appointment) : '';
  $('downloadCalendar').textContent = t('Download calendar (.ics)','Descargar calendario (.ics)');
  const offlineTitle = t('Restore CRM before modifying confirmed bookings.','Restaura el CRM antes de modificar reservas confirmadas.');
  if (confirmed) {
    const alt = alternateOpenSlot(confirmed);
    $('rescheduleFeatured').hidden = !alt;
    if (alt) {
      $('rescheduleFeatured').textContent = t(`Move to ${alt}`,`Cambiar a ${alt}`);
      $('rescheduleFeatured').disabled = outage;
      $('rescheduleFeatured').title = outage ? offlineTitle : '';
      $('rescheduleFeatured').setAttribute('aria-label', t(`Move to ${alt}: ${confirmed.idempotencyKey}`,`Cambiar a ${alt}: ${confirmed.idempotencyKey}`));
      $('rescheduleFeatured').onclick = () => handleUiReschedule(confirmed.idempotencyKey, alt);
    }
    $('cancelFeatured').hidden = false;
    $('cancelFeatured').textContent = t('Cancel booking','Cancelar reserva');
    $('cancelFeatured').disabled = outage;
    $('cancelFeatured').title = outage ? offlineTitle : '';
    $('cancelFeatured').setAttribute('aria-label', t(`Cancel booking: ${confirmed.idempotencyKey} (${confirmed.tomorrow})`,`Cancelar reserva: ${confirmed.idempotencyKey} (${confirmed.tomorrow})`));
    $('cancelFeatured').onclick = () => handleUiCancel(confirmed.idempotencyKey);
  } else {
    $('rescheduleFeatured').hidden = true;
    $('cancelFeatured').hidden = true;
  }

  const nextSig = JSON.stringify({
    lang:$('lang').value,
    outage,
    other:otherConfirmed.map(b => [b.idempotencyKey, b.service, b.tomorrow, b.sequence || 0, alternateOpenSlot(b)]),
    pending:pendingBookings.map(b => [b.idempotencyKey, b.service, b.tomorrow])
  });
  if (nextSig === bookingListSignature) return;
  bookingListSignature = nextSig;
  const list = $('bookingList');
  list.replaceChildren();
  const appendItem = (booking, state) => {
    const card = document.createElement('div');
    card.className = 'booking-item';
    const meta = document.createElement('div');
    meta.className = 'booking-meta';
    const title = document.createElement('strong');
    title.textContent = `${booking.idempotencyKey} · ${serviceLabel(booking.service)}`;
    const badge = document.createElement('span');
    badge.className = 'booking-badge';
    badge.dataset.state = state;
    badge.textContent = state === 'pending' ? t('Pending CRM','Pendiente CRM') : t('Confirmed','Confirmada');
    meta.append(title, badge);
    const when = document.createElement('p');
    when.textContent = appointmentLabel(booking.appointment);
    const actions = document.createElement('div');
    actions.className = 'actions';
    if (state === 'confirmed') {
      const ics = document.createElement('button');
      ics.type = 'button';
      ics.textContent = t('Download .ics','Descargar .ics');
      ics.setAttribute('aria-label', t(`Download .ics: ${booking.idempotencyKey} (${booking.tomorrow})`,`Descargar .ics: ${booking.idempotencyKey} (${booking.tomorrow})`));
      ics.onclick = () => downloadIcsFor(booking, `voice-demo-${booking.idempotencyKey}.ics`);
      actions.append(ics);
      const alt = alternateOpenSlot(booking);
      if (alt) {
        const move = document.createElement('button');
        move.type = 'button';
        move.textContent = t(`Move to ${alt}`,`Cambiar a ${alt}`);
        move.disabled = outage;
        move.title = outage ? offlineTitle : '';
        move.setAttribute('aria-label', t(`Move to ${alt}: ${booking.idempotencyKey}`,`Cambiar a ${alt}: ${booking.idempotencyKey}`));
        move.onclick = () => handleUiReschedule(booking.idempotencyKey, alt);
        actions.append(move);
      }
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = t('Cancel','Cancelar');
      cancel.disabled = outage;
      cancel.title = outage ? offlineTitle : '';
      cancel.setAttribute('aria-label', t(`Cancel: ${booking.idempotencyKey} (${booking.tomorrow})`,`Cancelar: ${booking.idempotencyKey} (${booking.tomorrow})`));
      cancel.onclick = () => handleUiCancel(booking.idempotencyKey);
      actions.append(cancel);
    } else {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = t('Cancel pending','Cancelar pendiente');
      cancel.setAttribute('aria-label', t(`Cancel pending: ${booking.idempotencyKey} (${booking.tomorrow})`,`Cancelar pendiente: ${booking.idempotencyKey} (${booking.tomorrow})`));
      cancel.onclick = () => handleUiCancel(booking.idempotencyKey);
      actions.append(cancel);
    }
    card.append(meta, when, actions);
    list.append(card);
  };
  for (const booking of otherConfirmed) appendItem(booking, 'confirmed');
  for (const booking of pendingBookings) appendItem(booking, 'pending');
}
function labels() {
  document.documentElement.lang = $('lang').value;
  document.title = t('Call studio | Wandersport','Estudio de llamadas | Wandersport');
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
  renderBookings(confirmed);
  const shownPayload = (lastEvent && (accepted.get(lastEvent.idempotencyKey) || findCanceled(lastEvent.idempotencyKey) || queue.get(lastEvent.idempotencyKey) || lastEvent)) || call || {status:t('Awaiting call','En espera')};
  const payload = JSON.stringify(shownPayload, null, 2);
  if ($('payload').textContent !== payload) $('payload').textContent = payload;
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
function slotPromptAndChoices() {
  const open = availableSlots(call.offeredDate, call.business);
  const booked = OFFERED_SLOTS.filter(slot => slotState(call.offeredDate, slot, call.business) === 'booked');
  const pending = OFFERED_SLOTS.filter(slot => slotState(call.offeredDate, slot, call.business) === 'pending');
  let text;
  if (open.length === OFFERED_SLOTS.length) {
    text = t(`Tomorrow (${call.offeredDate}, ${scheduleZone}), I have 09:00 or 14:00. Which works?`,`Mañana (${call.offeredDate}, ${scheduleZone}) tengo las 09:00 o las 14:00. ¿Cuál prefieres?`);
  } else if (open.length > 0) {
    const reasons = [
      ...booked.map(slot => unavailableSlotReason(slot, 'booked')),
      ...pending.map(slot => unavailableSlotReason(slot, 'pending'))
    ].join(' ');
    text = t(
      `Tomorrow (${call.offeredDate}, ${scheduleZone}), ${reasons} Only ${open.join(', ')} is available. Which works?`,
      `Mañana (${call.offeredDate}, ${scheduleZone}), ${reasons} Solo tengo las ${open.join(', ')}. ¿Cuál prefieres?`
    );
  } else {
    const reasons = [
      ...booked.map(slot => unavailableSlotReason(slot, 'booked')),
      ...pending.map(slot => unavailableSlotReason(slot, 'pending'))
    ].join(' ');
    text = t(
      `Tomorrow (${call.offeredDate}, ${scheduleZone}), no slots are open. ${reasons} Request a human or manage an existing booking.`,
      `Mañana (${call.offeredDate}, ${scheduleZone}) no quedan horarios libres. ${reasons} Pide una persona o gestiona una reserva existente.`
    );
  }
  const choices = [...open, t('Back','Atrás')];
  if (open.length === 0 && activeBookings().length > 0) choices.push(t('Manage bookings','Gestionar citas'));
  return { text, choices };
}
function managePromptAndChoices() {
  const list = activeBookings();
  const action = manageContext?.action || 'cancel';
  const target = manageContext?.targetId ? list.find(item => item.booking.idempotencyKey === manageContext.targetId) : (list.length === 1 ? list[0] : null);
  const choices = [];
  let text;
  if (list.length === 0) {
    text = t('There are no active bookings in this session. Nothing was canceled or changed.','No hay reservas activas en esta sesión. No se ha cancelado ni cambiado nada.');
    choices.push(t('Keep call','Seguir llamada'));
    return { text, choices };
  }
  if (target) {
    const { booking, status } = target;
    const alt = alternateOpenSlot(booking);
    const offlineConfirmed = status === 'accepted' && outage;
    if (offlineConfirmed) {
      text = t(
        `CRM is offline, so confirmed booking ${booking.idempotencyKey} (${booking.tomorrow}) cannot be canceled or changed yet. Restore CRM first or ask for a human.`,
        `El CRM está sin conexión, así que la reserva confirmada ${booking.idempotencyKey} (${booking.tomorrow}) no puede cancelarse ni cambiarse aún. Restaura el CRM primero o pide una persona.`
      );
    } else if (action === 'reschedule' && manageContext?.requestedSlot) {
      const requested = manageContext.requestedSlot;
      const state = slotState(booking.offeredDate, requested, booking.business, booking.idempotencyKey);
      if (state === 'open') {
        text = t(
          `Found ${booking.idempotencyKey} (${booking.tomorrow}). Confirm moving it to ${requested} in this simulation?`,
          `Encontré ${booking.idempotencyKey} (${booking.tomorrow}). ¿Confirmas cambiarla a las ${requested} en esta simulación?`
        );
        choices.push(t(`Move ${booking.tomorrow} to ${requested}`,`Cambiar ${booking.tomorrow} a ${requested}`));
      } else {
        text = t(
          `${unavailableSlotReason(requested, state)} ${alt ? `You can move ${booking.idempotencyKey} to ${alt} or cancel it.` : `No other slots are open for ${booking.idempotencyKey}. You can cancel it or ask for a human.`}`,
          `${unavailableSlotReason(requested, state)} ${alt ? `Puedes cambiar ${booking.idempotencyKey} a las ${alt} o cancelarla.` : `No quedan otros horarios libres para ${booking.idempotencyKey}. Puedes cancelarla o pedir una persona.`}`
        );
        if (alt) choices.push(t(`Move ${booking.tomorrow} to ${alt}`,`Cambiar ${booking.tomorrow} a ${alt}`));
      }
      choices.push(t(`Cancel ${booking.tomorrow}`,`Cancelar ${booking.tomorrow}`));
    } else if (action === 'cancel') {
      const label = status === 'queued' ? t('pending request','solicitud pendiente') : t('simulated booking','reserva simulada');
      text = t(
        `Found ${label} ${booking.idempotencyKey} (${booking.tomorrow}). Confirm canceling it?`,
        `Encontré la ${label} ${booking.idempotencyKey} (${booking.tomorrow}). ¿Confirmas cancelarla?`
      );
      choices.push(t(`Confirm cancel ${booking.tomorrow}`,`Confirmar cancelar ${booking.tomorrow}`));
      if (alt) choices.push(t(`Move ${booking.tomorrow} to ${alt}`,`Cambiar ${booking.tomorrow} a ${alt}`));
    } else {
      text = t(
        `Found ${booking.idempotencyKey} (${booking.tomorrow}). ${alt ? `You can move it to ${alt} or cancel it.` : 'No other slots are open tomorrow. You can cancel it or ask for a human.'}`,
        `Encontré ${booking.idempotencyKey} (${booking.tomorrow}). ${alt ? `Puedes cambiarla a las ${alt} o cancelarla.` : 'No quedan otros horarios libres mañana. Puedes cancelarla o pedir una persona.'}`
      );
      if (alt) choices.push(t(`Move ${booking.tomorrow} to ${alt}`,`Cambiar ${booking.tomorrow} a ${alt}`));
      choices.push(t(`Cancel ${booking.tomorrow}`,`Cancelar ${booking.tomorrow}`));
    }
    choices.push(t('Keep booking','Mantener reserva'));
    return { text, choices };
  }
  const summary = list.map(({ booking, status }) =>
    `${booking.idempotencyKey} (${booking.tomorrow}${status === 'queued' ? t(', pending',', pendiente') : ''})`
  ).join(', ');
  text = action === 'reschedule'
    ? t(`I found ${list.length} active bookings: ${summary}. Choose one to change or cancel, or request a human.`,`Encontré ${list.length} reservas activas: ${summary}. Elige cuál cambiar o cancelar, o pide una persona.`)
    : t(`I found ${list.length} active bookings: ${summary}. Which booking should I cancel in this simulation?`,`Encontré ${list.length} reservas activas: ${summary}. ¿Qué reserva debo cancelar en esta simulación?`);
  for (const { booking, status } of list) {
    if (status === 'accepted' && outage) continue;
    choices.push(t(`Cancel ${booking.tomorrow}`,`Cancelar ${booking.tomorrow}`));
    const alt = alternateOpenSlot(booking);
    if (alt) choices.push(t(`Move ${booking.tomorrow} to ${alt}`,`Cambiar ${booking.tomorrow} a ${alt}`));
  }
  choices.push(t('Keep bookings','Mantener reservas'));
  return { text, choices };
}
function promptSpec() {
  if (stage === 'slot') return slotPromptAndChoices();
  if (stage === 'manage') return managePromptAndChoices();
  const map = {
    need:dental()?[t('Welcome to the clinic. What visit do you need?','Bienvenido a la clínica. ¿Qué visita necesitas?'),t('Cleaning','Limpieza'),t('Checkup','Revisión')]:[t('Hi, this is Vera. What needs fixing?','Hola, soy Vera. ¿Qué necesitas reparar?'),t('Leaking tap','Fuga de agua'),t('Heating','Calefacción')],
    zip:[t('What is your five digit ZIP code? We cover 63101 to 63105.','¿Cuál es tu código postal? Cubrimos del 63101 al 63105.'),'63101','63104','90210',t('Back','Atrás')],
    priority:[t('Is this routine or urgent?','¿Es una cita normal o urgente?'),t('Routine','Normal'),t('Urgent','Urgente'),t('Back','Atrás')],
    consent:[t('May we send a summary? Choose one channel or decline.','¿Podemos enviar un resumen? Elige un canal o recházalo.'),'SMS','WhatsApp',t('No message','Sin mensaje'),t('Back','Atrás')]
  };
  const [text, ...choices] = map[stage];
  return { text, choices };
}
function renderOptions(choices) {
  const list = choices || promptSpec().choices;
  $('options').replaceChildren();
  for (const choice of [...list, t('Human','Persona')]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = choice;
    b.onclick = () => { answer(choice); focusReply(); };
    $('options').append(b);
  }
}
function ask(){
  const { text, choices } = promptSpec();
  bubble(text);
  renderOptions(choices);
  labels();
}
function deliver(event){
  const id = event.idempotencyKey;
  if (canceledKeys.has(id)) {
    repeats++;
    record(t('Replay ignored. Booking was already canceled.','Duplicado descartado. La reserva ya fue cancelada.'));
    return { status:'canceled', booking:event };
  }
  if (accepted.has(id) || queue.has(id)) {
    repeats++;
    record(t('Replay ignored. Same booking key.','Duplicado descartado. Misma clave.'));
    return { status:'duplicate', booking:event };
  }
  const conflict = findConflict(event, outage);
  if (conflict) {
    const alternative = event.offeredDate ? (availableSlots(event.offeredDate, event.business, id)[0] || null) : null;
    conflicts.push({
      idempotencyKey:id,
      business:event.business,
      service:event.service,
      requestedSlot:event.tomorrow,
      appointment:event.appointment,
      conflictsWith:conflict.booking.idempotencyKey,
      conflictStatus:conflict.status,
      alternative,
      rejectedAt:new Date().toISOString()
    });
    record(conflictText(event, conflict, alternative));
    return { status:'conflict', booking:event, conflict, alternative };
  }
  if (outage) {
    queue.set(id, event);
    bumpRevision(id);
    record(t('CRM offline. Saved to dead letter queue.','CRM sin conexión. Entrega pendiente.'));
    return { status:'queued', booking:event };
  }
  const uid = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
  const confirmed = { ...event, calendarUid:uid+'@voice-agent-demo', confirmedAt:new Date().toISOString(), sequence:event.sequence || 0 };
  accepted.set(id, confirmed);
  bumpRevision(id);
  record(t('CRM accepted one booking.','El CRM aceptó una reserva.'));
  return { status:'accepted', booking:confirmed };
}
function cancelBooking(id) {
  if (accepted.has(id)) {
    if (outage) return { ok:false, reason:'offline' };
    const booking = accepted.get(id);
    accepted.delete(id);
    const recordItem = { ...booking, status:'canceled', previousStatus:'accepted', canceledAt:new Date().toISOString() };
    canceled.push(recordItem);
    canceledKeys.add(id);
    bumpRevision(id);
    if (lastEvent?.idempotencyKey === id || !stage || stage === 'done') lastEvent = { ...recordItem };
    record(t(`Booking canceled (simulation): ${id} (${booking.tomorrow}). Slot released.`,`Reserva cancelada (simulación): ${id} (${booking.tomorrow}). Horario liberado.`));
    if (stage === 'slot' || stage === 'manage') renderOptions();
    return { ok:true, status:'accepted', booking:recordItem };
  }
  if (queue.has(id)) {
    const booking = queue.get(id);
    queue.delete(id);
    const recordItem = { ...booking, status:'canceled', previousStatus:'queued', canceledAt:new Date().toISOString() };
    canceled.push(recordItem);
    canceledKeys.add(id);
    bumpRevision(id);
    if (lastEvent?.idempotencyKey === id || !stage || stage === 'done') lastEvent = { ...recordItem };
    record(t(`Pending request canceled locally: ${id} (${booking.tomorrow}). Slot released.`,`Solicitud pendiente cancelada localmente: ${id} (${booking.tomorrow}). Horario liberado.`));
    if (stage === 'slot' || stage === 'manage') renderOptions();
    return { ok:true, status:'queued', booking:recordItem };
  }
  return { ok:false, reason:'missing' };
}
function rescheduleBooking(id, newSlot) {
  if (!OFFERED_SLOTS.includes(newSlot)) return { ok:false, reason:'invalid' };
  const map = accepted.has(id) ? accepted : (queue.has(id) ? queue : null);
  if (!map) return { ok:false, reason:'missing' };
  const status = map === accepted ? 'accepted' : 'queued';
  if (status === 'accepted' && outage) return { ok:false, reason:'offline' };
  const existing = map.get(id);
  if (existing.tomorrow === newSlot) return { ok:false, reason:'same' };
  const state = slotState(existing.offeredDate, newSlot, existing.business, id);
  if (state !== 'open') return { ok:false, reason:'unavailable', state };
  const oldSlot = existing.tomorrow;
  const updated = {
    ...existing,
    tomorrow:newSlot,
    appointment:appointmentFor(existing.offeredDate, newSlot),
    sequence:status === 'accepted' ? (existing.sequence || 0) + 1 : (existing.sequence || 0),
    confirmedAt:status === 'accepted' ? new Date().toISOString() : existing.confirmedAt
  };
  map.set(id, updated);
  bumpRevision(id);
  if (lastEvent?.idempotencyKey === id || !stage || stage === 'done') lastEvent = { ...updated };
  record(
    status === 'accepted'
      ? t(`Booking rescheduled (simulation): ${id} ${oldSlot} to ${newSlot}.`,`Reserva cambiada (simulación): ${id} de ${oldSlot} a ${newSlot}.`)
      : t(`Pending request updated (simulation): ${id} ${oldSlot} to ${newSlot}.`,`Solicitud pendiente actualizada (simulación): ${id} de ${oldSlot} a ${newSlot}.`)
  );
  if (stage === 'slot' || stage === 'manage') renderOptions();
  return { ok:true, status, booking:updated, oldSlot };
}
function handleUiCancel(id) {
  const result = cancelBooking(id);
  if (!result.ok) {
    $('notice').textContent = result.reason === 'offline'
      ? t('CRM is offline. Confirmed bookings cannot be canceled until CRM is restored.','El CRM está sin conexión. Las reservas confirmadas no pueden cancelarse hasta restaurar el CRM.')
      : t('Booking not found. Nothing was canceled.','Reserva no encontrada. No se canceló nada.');
  } else {
    const message = result.status === 'queued'
      ? t(`Canceled pending local request ${id} (${result.booking.tomorrow}). Nothing was sent to the CRM and the slot is open again.`,`Se canceló la solicitud pendiente ${id} (${result.booking.tomorrow}). No se envió al CRM y el horario vuelve a estar libre.`)
      : t(`Canceled simulated booking ${id} (${result.booking.tomorrow}). That slot is open again.`,`Se canceló la reserva simulada ${id} (${result.booking.tomorrow}). Ese horario vuelve a estar libre.`);
    $('notice').textContent = message;
    bubble(message, false, false);
  }
  labels();
  focusAfterBookingMutation();
}
function handleUiReschedule(id, newSlot) {
  const result = rescheduleBooking(id, newSlot);
  if (!result.ok) {
    $('notice').textContent = result.reason === 'offline'
      ? t('CRM is offline. Confirmed bookings cannot be moved until CRM is restored.','El CRM está sin conexión. Las reservas confirmadas no pueden cambiarse hasta restaurar el CRM.')
      : result.reason === 'unavailable'
        ? unavailableSlotReason(newSlot, result.state)
        : t('Booking could not be rescheduled.','No se pudo cambiar la reserva.');
  } else {
    const message = result.status === 'queued'
      ? t(`Updated pending request ${id} from ${result.oldSlot} to ${newSlot}.`,`Solicitud pendiente ${id} actualizada de ${result.oldSlot} a ${newSlot}.`)
      : t(`Moved simulated booking ${id} from ${result.oldSlot} to ${newSlot}. ${result.oldSlot} is open again.`,`Reserva simulada ${id} cambiada de ${result.oldSlot} a ${newSlot}. Las ${result.oldSlot} vuelven a estar libres.`);
    $('notice').textContent = message;
    bubble(message, false, false);
  }
  labels();
}
function finish(text){const focused=document.activeElement;stage='done';manageContext=null;$('options').replaceChildren();stopMic();bubble(text);labels();if($('say').contains(focused)||focused===$('start'))$('start').focus();}
function escalate(reason){call.escalation=reason;record(t('Human handoff: ','Derivación: ')+reason);finish(t('I’ll flag this for a person. No booking was made. For emergencies, call local emergency services.','Te derivo al equipo. No se ha reservado cita. En emergencias llama al servicio de emergencias local.'));}
function matchService(q) {
  const options = dental()
    ? [[/clean|limpieza/,'cleaning'],[/check|revision|exam/,'checkup']]
    : [[/leak|tap|plumb|fuga|grifo|agua/,'plumbing'],[/heat|calef|boiler/,'heating']];
  return options.find(([pattern]) => pattern.test(q))?.[1] || null;
}
function stepBackStage() {
  const prevMap = { zip:'need', priority:'zip', slot:'priority', consent:'slot' };
  const prev = prevMap[stage];
  if (!prev) return false;
  if (stage === 'slot') { delete call.tomorrow; delete call.appointment; }
  if (stage === 'priority') { delete call.priority; delete call.offeredDate; delete call.tomorrow; delete call.appointment; }
  if (stage === 'zip') { delete call.postalCode; delete call.priority; delete call.offeredDate; delete call.tomorrow; delete call.appointment; }
  if (prev === 'slot') { delete call.tomorrow; delete call.appointment; }
  if (prev === 'priority') { delete call.priority; delete call.offeredDate; delete call.tomorrow; delete call.appointment; }
  if (prev === 'zip') { delete call.postalCode; }
  if (prev === 'need') { delete call.service; }
  stage = prev;
  call.misses = 0;
  record(t('Stepped back to: ','Paso anterior: ') + stageLabel(stage));
  ask();
  return true;
}
function handleManageUtterance(q) {
  const list = activeBookings();
  if (/^(keep(?: (?:booking|bookings|call))?|no|no thanks|no gracias|never\s?mind|mantener(?: (?:reserva|reservas))?|seguir llamada|back|volver|atras)$/.test(q)) {
    const returnStage = manageContext?.returnStage || 'need';
    manageContext = null;
    if (returnStage === 'need') {
      call.outcome = 'no-change';
      record(t('Caller kept existing bookings.','El cliente mantuvo sus reservas.'));
      return finish(t('Okay, no bookings were canceled or changed.','De acuerdo, no se ha cancelado ni cambiado ninguna reserva.'));
    }
    stage = returnStage;
    return ask();
  }
  if (/\b(cancel (?:this |the )?(?:call|intake|request)|cancelar (?:esta |la )?(?:llamada|solicitud)|dejalo|olvidalo)\b/.test(q)) {
    call.outcome = 'canceled';
    record(t('Call canceled by caller. No booking created.','Llamada cancelada por el cliente. Sin reserva.'));
    return finish(t('Okay, I canceled this call. No booking was made and existing bookings were not changed.','De acuerdo, he cancelado esta llamada. No se ha creado ninguna reserva ni se han modificado reservas existentes.'));
  }
  if (list.length === 0) {
    call.escalation = t('Cancel/reschedule request','Solicitud de cancelación o cambio');
    record(t('Human handoff: ','Derivación: ') + call.escalation);
    return finish(t('I could not find an active booking in this session, so nothing was canceled or changed. I’ll flag this for a person.','No encontré una reserva activa en esta sesión, así que no se ha cancelado ni cambiado nada. Lo derivo al equipo.'));
  }
  const hasCancelWord = /\b(cancel|cancelar|confirm cancel|confirmar cancelar)\b/.test(q);
  const hasMoveWord = /\b(move|reschedule|rebook|change|cambiar|reprogramar|reagendar|mover|posponer)\b/.test(q);
  const hasConfirmWord = /^(yes|si|confirm|confirmar|ok|okay|hazlo|adelante)$/.test(q);
  const explicitKeys = explicitBookingKeys(q);
  const qNoKeys = stripBookingKeys(q);
  const slotInfo = extractRequestedSlot(qNoKeys);
  if (explicitKeys.length > 1) {
    $('notice').textContent = t('Specify one booking ID at a time. No booking was changed.','Indica una sola clave de reserva a la vez. No se modificó ninguna reserva.');
    return ask();
  }
  const targetByKey = explicitKeys.length === 1
    ? list.find(({ booking }) => booking.idempotencyKey.toLowerCase() === explicitKeys[0])
    : null;
  if (explicitKeys.length === 1 && !targetByKey) {
    $('notice').textContent = missingKeyNotice(explicitKeys[0]);
    return ask();
  }
  const targetBySlot = !targetByKey && !hasMoveWord ? list.find(({ booking }) => {
    const parsed = parseSlot(qNoKeys);
    return parsed && booking.tomorrow === parsed;
  }) : null;
  if (hasCancelWord && !hasMoveWord && slotInfo.attempted && (!slotInfo.slot || (!targetByKey && !targetBySlot) || (targetByKey && targetByKey.booking.tomorrow !== slotInfo.slot))) {
    $('notice').textContent = t('No active booking matches that time. No booking was changed.','No hay ninguna reserva activa a esa hora. No se modificó ninguna reserva.');
    return ask();
  }
  const target = targetByKey || targetBySlot || (manageContext?.targetId ? list.find(item => item.booking.idempotencyKey === manageContext.targetId) : (list.length === 1 ? list[0] : null));

  if (hasCancelWord && !hasMoveWord && target) {
    const result = cancelBooking(target.booking.idempotencyKey);
    if (!result.ok) {
      $('notice').textContent = result.reason === 'offline'
        ? t('CRM is offline. Confirmed booking was not canceled.','El CRM está sin conexión. La reserva confirmada no se canceló.')
        : t('Booking not found. Nothing was canceled.','Reserva no encontrada. No se canceló nada.');
      return ask();
    }
    call.outcome = 'canceled-booking';
    call.canceledBookingKey = target.booking.idempotencyKey;
    call.canceledSlot = target.booking.tomorrow;
    recordCallState(target.booking.idempotencyKey, 'canceled', result.booking);
    return finish(
      result.status === 'queued'
        ? t(`Canceled pending local request ${target.booking.idempotencyKey} (${target.booking.tomorrow}). Nothing was sent to the CRM and the slot is open again.`,`Se canceló la solicitud pendiente ${target.booking.idempotencyKey} (${target.booking.tomorrow}). No se envió al CRM y el horario vuelve a estar libre.`)
        : t(`Canceled simulated booking ${target.booking.idempotencyKey} (${target.booking.tomorrow}). That slot is open again.`,`Se canceló la reserva simulada ${target.booking.idempotencyKey} (${target.booking.tomorrow}). Ese horario vuelve a estar libre.`)
    );
  }
  if (hasConfirmWord && target && manageContext?.action === 'cancel') {
    const result = cancelBooking(target.booking.idempotencyKey);
    if (!result.ok) {
      $('notice').textContent = t('CRM is offline. Confirmed booking was not canceled.','El CRM está sin conexión. La reserva confirmada no se canceló.');
      return ask();
    }
    call.outcome = 'canceled-booking';
    call.canceledBookingKey = target.booking.idempotencyKey;
    call.canceledSlot = target.booking.tomorrow;
    recordCallState(target.booking.idempotencyKey, 'canceled', result.booking);
    return finish(
      result.status === 'queued'
        ? t(`Canceled pending local request ${target.booking.idempotencyKey} (${target.booking.tomorrow}). Nothing was sent to the CRM and the slot is open again.`,`Se canceló la solicitud pendiente ${target.booking.idempotencyKey} (${target.booking.tomorrow}). No se envió al CRM y el horario vuelve a estar libre.`)
        : t(`Canceled simulated booking ${target.booking.idempotencyKey} (${target.booking.tomorrow}). That slot is open again.`,`Se canceló la reserva simulada ${target.booking.idempotencyKey} (${target.booking.tomorrow}). Ese horario vuelve a estar libre.`)
    );
  }
  if ((hasMoveWord || hasConfirmWord) && target) {
    const moveTargetSlot = hasMoveWord ? (slotInfo.attempted ? slotInfo.slot : null) : manageContext?.requestedSlot;
    if (hasMoveWord && slotInfo.attempted && !slotInfo.slot) {
      $('notice').textContent = t('Use an offered exact hour: 09:00 (9am/9h) or 14:00 (2pm/14h).','Usa una hora exacta ofrecida: 09:00 (9h) o 14:00 (14h).');
      return ask();
    }
    if (moveTargetSlot) {
      const result = rescheduleBooking(target.booking.idempotencyKey, moveTargetSlot);
      if (!result.ok) {
        $('notice').textContent = result.reason === 'offline'
          ? t('CRM is offline. Confirmed booking was not changed.','El CRM está sin conexión. La reserva confirmada no se cambió.')
          : result.reason === 'unavailable'
            ? unavailableSlotReason(moveTargetSlot, result.state)
            : result.reason === 'same'
              ? t(`Booking ${target.booking.idempotencyKey} is already at ${moveTargetSlot}.`,`La reserva ${target.booking.idempotencyKey} ya está a las ${moveTargetSlot}.`)
              : t('Could not change the booking.','No se pudo cambiar la reserva.');
        manageContext = { ...manageContext, action:'reschedule', targetId:target.booking.idempotencyKey, requestedSlot:null };
        return ask();
      }
      call.outcome = 'rescheduled-booking';
      call.rescheduledBookingKey = target.booking.idempotencyKey;
      call.rescheduledFromSlot = result.oldSlot;
      call.rescheduledToSlot = moveTargetSlot;
      recordCallState(target.booking.idempotencyKey, result.status, result.booking);
      return finish(
        result.status === 'queued'
          ? t(`Updated pending request ${target.booking.idempotencyKey} from ${result.oldSlot} to ${moveTargetSlot}.`,`Solicitud pendiente ${target.booking.idempotencyKey} actualizada de ${result.oldSlot} a ${moveTargetSlot}.`)
          : t(`Moved simulated booking ${target.booking.idempotencyKey} from ${result.oldSlot} to ${moveTargetSlot}. ${result.oldSlot} is open again.`,`Reserva simulada ${target.booking.idempotencyKey} cambiada de ${result.oldSlot} a ${moveTargetSlot}. Las ${result.oldSlot} vuelven a estar libres.`)
      );
    }
    manageContext = { ...manageContext, action:'reschedule', targetId:target.booking.idempotencyKey, requestedSlot:null };
    return ask();
  }
  if (hasMoveWord && !target && slotInfo.attempted && slotInfo.slot) {
    const state = slotState(list[0].booking.offeredDate, slotInfo.slot, list[0].booking.business);
    manageContext = { ...manageContext, action:'reschedule', targetId:null, requestedSlot:slotInfo.slot };
    if (state !== 'open') $('notice').textContent = unavailableSlotReason(slotInfo.slot, state);
    return ask();
  }
  if (hasCancelWord || hasMoveWord) {
    manageContext = { ...manageContext, action:hasCancelWord ? 'cancel' : 'reschedule', requestedSlot:slotInfo.slot || null };
    return ask();
  }
  $('notice').textContent = t('Choose a booking action, say Keep booking, or ask for a human.','Elige una acción, di Mantener reserva o pide una persona.');
  return ask();
}
function answer(text){
  text=text.trim();if(!text||!stage||stage==='done')return;
  stopMic();if(synth?.speaking)record(t('Caller interrupted Vera.','El cliente interrumpió a Vera.'));silence();$('notice').textContent='';
  const q=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const qClean=q.replace(/[.!?¿¡]+$/,'').trim();
  if(/\b(espanol|hola|necesito|limpieza|revision|calefaccion|urgente|persona|manana|quiero|fuga|grifo|agua|cita|reserva|reservar|cancelar|cambiar|reprogramar|reagendar|posponer|tarde|nueve|dos|sin mensajes?|sin resumen|no gracias|no es urgente|no urgente|no es (?:una )?emergencia|sangrado|emergencia|operador|agente|atras|volver|anterior|corregir|mejor|perdon|por favor|codigo postal|clinica|hogar|reparar|caldera|dejalo|olvidalo)\b/.test(q))$('lang').value='es';
  else if(/\b(english|hello|cleaning|checkup|leaking|leak|tap|plumbing|heating|boiler|routine|urgent|human|tomorrow|morning|afternoon|nine|two|cancel|reschedule|rebook|change|booking|appointment|no message|no summary|no thanks|not urgent|not (?:an )?emergency|emergency|bleeding|severe|receptionist|operator|back|previous|actually|never mind|decline|please)\b/.test(q))$('lang').value='en';
  call.language=$('lang').value;
  bubble(text,true);
  if(/\b(human|agent|person|persona|humano|operador|receptionist|agente)\b/.test(q))return escalate(t('Caller request','Petición'));
  if(hasActiveEmergency(q)){call.priority='urgent';return escalate(t('Urgent request','Solicitud urgente'));}
  if(stage==='manage')return handleManageUtterance(qClean);

  if(/\b(cancel (?:this |the )?(?:call|intake|request)|never\s?mind|forget it|stop (?:the )?call|hang up|cancelar (?:esta |la )?(?:llamada|solicitud)|dejalo|olvidalo|colgar|ya no quiero)\b/.test(qClean)){
    call.outcome='canceled';
    record(t('Call canceled by caller. No booking created.','Llamada cancelada por el cliente. Sin reserva.'));
    return finish(t('Okay, I canceled this call. No booking was made and existing bookings were not changed.','De acuerdo, he cancelado esta llamada. No se ha creado ninguna reserva ni se han modificado reservas existentes.'));
  }

  const explicitKeys = explicitBookingKeys(qClean);
  const qNoKeys = stripBookingKeys(qClean);
  const mentionsExisting = /\b(my |the |an )?(?:appointment|booking|reservation)|(?:mi |la |una )?(?:cita|reserva)\b/.test(qNoKeys) || explicitKeys.length > 0;
  const cancelExisting = /\b(cancel(?:ing)? (?:my |an |the )?(?:appointment|booking|reservation|visit)|cancelar (?:mi |una |la )?(?:cita|reserva|visita))\b/.test(qNoKeys) || (/\b(?:cancel|cancelar)\b/.test(qNoKeys) && explicitKeys.length > 0) || (stage==='need' && /^(cancel|cancelar)$/.test(qClean) && activeBookings().length>0);
  const manageWord = /\b(manage bookings?|gestionar citas?)\b/.test(qClean);
  const rescheduleExisting = /\b(reschedule|rebook|move (?:my |the )?(?:appointment|booking|reservation)|change (?:my |the )?(?:appointment|booking|reservation)|reprogramar|reagendar|posponer|cambiar (?:mi |la )?(?:cita|reserva)|mover (?:mi |la )?(?:cita|reserva))\b/.test(qNoKeys) || (/\b(?:move|change|cambiar|mover)\b/.test(qNoKeys) && explicitKeys.length > 0) || (stage==='need' && /\b(change|cambiar)\b/.test(qClean) && /\b(time|slot|hora|horario)\b/.test(qClean));
  const intakeTimeCorrection = (stage==='slot'||stage==='consent') && !mentionsExisting && /\b(actually|sorry|wait|change|instead|meant|make it|better|prefer|reschedule|move|cambiar|en realidad|perdon|mejor|quise decir|prefiero)\b/.test(qClean);

  if(manageWord||cancelExisting||(rescheduleExisting&&!intakeTimeCorrection)){
    const list=activeBookings();
    if(list.length===0){
      call.escalation=t('Cancel/reschedule request','Solicitud de cancelación o cambio');
      record(t('Human handoff: ','Derivación: ')+call.escalation);
      return finish(t('I could not find an active booking in this session, so nothing was canceled or changed. I’ll flag this for a person.','No encontré una reserva activa en esta sesión, así que no se ha cancelado ni cambiado nada. Lo derivo al equipo.'));
    }
    if(explicitKeys.length>1){
      $('notice').textContent=t('Specify one booking ID at a time. No booking was changed.','Indica una sola clave de reserva a la vez. No se modificó ninguna reserva.');
      return ask();
    }
    const matchedByKey=explicitKeys.length===1?list.find(item=>item.booking.idempotencyKey.toLowerCase()===explicitKeys[0]):null;
    if(explicitKeys.length===1&&!matchedByKey){
      $('notice').textContent=missingKeyNotice(explicitKeys[0]);
      return ask();
    }
    const slotInfo=extractRequestedSlot(qNoKeys);
    const matchedBySlot=cancelExisting&&!matchedByKey&&slotInfo.attempted&&slotInfo.slot?list.find(item=>item.booking.tomorrow===slotInfo.slot):null;
    if(cancelExisting&&slotInfo.attempted&&(!slotInfo.slot||(!matchedByKey&&!matchedBySlot)||(matchedByKey&&matchedByKey.booking.tomorrow!==slotInfo.slot))){
      $('notice').textContent=t('No active booking matches that time. No booking was changed.','No hay ninguna reserva activa a esa hora. No se modificó ninguna reserva.');
      return ask();
    }
    const targetId=matchedByKey?.booking.idempotencyKey||matchedBySlot?.booking.idempotencyKey||(list.length===1?list[0].booking.idempotencyKey:null);
    manageContext={returnStage:stage,action:cancelExisting?'cancel':'reschedule',targetId,requestedSlot:cancelExisting?null:(slotInfo.slot||null)};
    stage='manage';
    call.misses=0;
    record(t('Entered booking management.','Gestión de reserva iniciada.'));
    if(!cancelExisting&&slotInfo.attempted&&!slotInfo.slot)$('notice').textContent=t('Use an offered exact hour: 09:00 (9am/9h) or 14:00 (2pm/14h).','Usa una hora exacta ofrecida: 09:00 (9h) o 14:00 (14h).');
    return ask();
  }

  if(/^(cancel|cancelar)$/.test(qClean)){
    call.outcome='canceled';
    record(t('Call canceled by caller. No booking created.','Llamada cancelada por el cliente. Sin reserva.'));
    return finish(t('Okay, I canceled this call. No booking was made and existing bookings were not changed.','De acuerdo, he cancelado esta llamada. No se ha creado ninguna reserva ni se han modificado reservas existentes.'));
  }

  if(/^(?:go |step )?back$|^previous$|^undo$|^atras$|^volver$|^anterior$|^corregir$/.test(qClean)){
    if(stepBackStage())return;
  }

  const hasCorrectionCue=/\b(actually|sorry|wait|change|instead|meant|make it|better|prefer|update|reschedule|move|cambiar|reprogramar|mover|en realidad|perdon|mejor|quise decir|prefiero|corregir)\b/.test(qClean);
  if(hasCorrectionCue && stage!=='need'){
    if(stage==='consent' || stage==='slot'){
      const slotInfo=extractRequestedSlot(qClean);
      const explicitTimeCue=slotInfo.attempted && /\b(time|slot|hora|horario|make it|reschedule|move|prefiero|mejor|actually|instead|sorry|wait)\b/.test(qClean);
      if(explicitTimeCue && !/\b(zip|postal|codigo)\b/.test(qClean)){
        if(!slotInfo.slot){
          $('notice').textContent=t('Use an offered exact hour: 09:00 (9am/9h) or 14:00 (2pm/14h).','Usa una hora exacta ofrecida: 09:00 (9h) o 14:00 (14h).');
          return ask();
        }
        const state=slotState(call.offeredDate,slotInfo.slot,call.business);
        if(state!=='open'){
          const open=availableSlots(call.offeredDate,call.business);
          $('notice').textContent=unavailableSlotReason(slotInfo.slot,state)+' '+(open.length?t(`Choose ${open.join(', ')} or ask for a human.`,`Elige ${open.join(', ')} o pide una persona.`):t('No other slots remain tomorrow. Ask for a human.','No quedan otros horarios mañana. Pide una persona.'));
          return ask();
        }
        call.tomorrow=slotInfo.slot;
        call.appointment=appointmentFor(call.offeredDate,slotInfo.slot);
        call.misses=0;
        record(t(`Updated slot: ${slotInfo.slot}`,`Horario actualizado: ${slotInfo.slot}`));
        if(stage==='slot')stage='consent';
        return ask();
      }
    }
    const zipMatch=qClean.replace(/\s/g,'').match(/(?<!\d)\d{5}(?!\d)/)?.[0];
    if(zipMatch && (/\b(zip|postal|codigo)\b/.test(qClean) || stage!=='zip')){
      call.postalCode=zipMatch;
      if(!/^6310[1-5]$/.test(zipMatch))return escalate(t('Outside service area','Fuera de zona'));
      call.misses=0;
      record(t(`Updated ZIP code: ${zipMatch}`,`Código postal actualizado: ${zipMatch}`));
      return ask();
    }
    const correctedService=matchService(qClean);
    if(correctedService && (/\b(service|visit|servicio|visita|actually|instead|sorry|meant|mejor|quise decir|en realidad|perdon)\b/.test(qClean))){
      call.service=correctedService;
      call.misses=0;
      record(t('Updated service: ','Servicio actualizado: ')+serviceLabel(correctedService));
      return ask();
    }
  }

  let next;
  let capturedStage=stage;
  let customNotice='';
  if(stage==='need'){
    const found=matchService(q);if(found){call.service=found;next='zip';}
  }else if(stage==='zip'){
    const zip=q.replace(/\s/g,'').match(/(?<!\d)\d{5}(?!\d)/)?.[0];if(zip){call.postalCode=zip;if(!/^6310[1-5]$/.test(zip))return escalate(t('Outside service area','Fuera de zona'));next='priority';}
  }else if(stage==='priority'&&/\b(routine|normal|not urgent|no (?:es )?urgente|regular|not (?:an )?emergency|no (?:es )?(?:una )?emergencia)\b/.test(q)){call.priority='routine';call.offeredDate=tomorrowInMadrid(new Date());next='slot';}
  else if(stage==='slot'){
    const slot=parseSlot(qClean);
    if(!slot){
      customNotice=t('Use an offered exact hour: 09:00 (9am/9h) or 14:00 (2pm/14h).','Usa una hora exacta ofrecida: 09:00 (9h) o 14:00 (14h).');
    }else{
      const state=slotState(call.offeredDate,slot,call.business);
      if(state!=='open'){
        const open=availableSlots(call.offeredDate,call.business);
        customNotice=unavailableSlotReason(slot,state)+' '+(open.length?t(`Choose ${open.join(', ')} or ask for a human.`,`Elige ${open.join(', ')} o pide una persona.`):t('No slots remain tomorrow. Ask for a human.','No quedan horarios mañana. Pide una persona.'));
      }else{
        call.tomorrow=slot;call.appointment=appointmentFor(call.offeredDate,slot);next='consent';
      }
    }
  }else if(stage==='consent'){
    const reply=qClean;
    const no=/^(no|no,? thanks|no,? thank you|no message|no messages|no summary|decline|neither|sin mensaje[s]?|no,? gracias|sin resumen)$/.test(reply);
    const channel=reply.match(/^(?:(?:yes|si)[, ]+)?(?:(?:send (?:it )?(?:via|by)|enviar por|por) )?(sms|text|whats\s?app)(?:,? (?:please|por favor))?$/)?.[1];
    if(no||channel){
      call.summary=no?{consent:false}:{consent:true,channel:/^(sms|text)$/.test(channel)?'SMS':'WhatsApp'};
      const event=cloneValue(call);
      const result=deliver(event);
      if(result.status==='conflict'){
        call.outcome='conflict';
        call.conflict={conflictsWith:result.conflict.booking.idempotencyKey,status:result.conflict.status,alternative:result.alternative};
        recordCallState(event.idempotencyKey,'conflict',event);
        return finish(conflictText(event,result.conflict,result.alternative));
      }
      call.outcome=result.status;
      recordCallState(event.idempotencyKey,result.status,result.booking);
      lastEvent=result.status==='accepted'?{...result.booking}:event;
      return finish(result.status==='queued'?t('Request saved for retry. Not confirmed yet.','Solicitud pendiente. Aún no confirmada.'):confirmationText(result.booking));
    }
  }
  if(!next){
    if(++call.misses>=3)return escalate(t('Needs clarification','Falta aclaración'));
    $('notice').textContent=customNotice||(stage==='consent'?t('Choose SMS, WhatsApp or No message explicitly.','Elige SMS, WhatsApp o Sin mensaje de forma explícita.'):t('Try a suggested reply or request a human.','Prueba una sugerencia o pide una persona.'));
  }else{
    stage=next;call.misses=0;record(t('Captured: ','Registrado: ')+serviceLabel(call.service)+' / '+stageLabel(capturedStage));
  }
  ask();
}
function reset(){stopMic();silence();accepted.clear();queue.clear();canceledKeys.clear();callHistory.length=0;bookingRevisions.clear();canceled=[];conflicts=[];bookingListSignature='';manageContext=null;stage=call=lastEvent=null;outage=false;repeats=0;for(const id of ['chat','log','options','notice'])$(id).replaceChildren();$('utterance').value='';bubble(t('Start a simulated call. Use quick replies, type or speak. Ask for a human at any time.','Inicia una llamada simulada. Elige respuestas, escribe o habla. Pide una persona cuando quieras.'),false,false);record(t('Ready. No external delivery.','Listo. Sin envíos externos.'));labels();}
$('start').onclick=()=>{
  if(stage&&stage!=='done'){silence();finish(t('Call ended. No booking created.','Fin de llamada. Sin reserva.'));return;}
  $('chat').replaceChildren();$('notice').textContent='';$('utterance').value='';lastEvent=null;manageContext=null;stage='need';call={idempotencyKey:'demo-call-'+String(++serial).padStart(3,'0'),business:$('business').value,language:$('lang').value,misses:0};callHistory.push({call,recordedState:null});record(t('Call started','Llamada iniciada'));ask();focusReply();
};
$('say').onsubmit=e=>{e.preventDefault();answer($('utterance').value);$('utterance').value='';if(stage!=='done'&&stage)$('utterance').focus();};
$('lang').onchange=()=>{if(!stage)return reset();stopMic();if(stage!=='done'){call.language=$('lang').value;ask();}else labels();};$('business').onchange=reset;
$('duplicate').onclick=()=>{if(lastEvent)deliver(lastEvent);labels();};
$('outage').onclick=()=>{outage=!outage;record(outage?t('CRM offline for the next booking.','CRM desconectado para la próxima reserva.'):t('CRM online. Retry pending deliveries.','CRM conectado. Reintenta las entregas.'));if(stage==='manage')renderOptions();labels();};
$('retry').onclick=()=>{
  if(outage)return;
  const queuedEntries=[...queue.entries()];
  queue.clear();
  const acceptedNow=[];
  const conflictNow=[];
  for(const [,event] of queuedEntries){
    const result=deliver(event);
    if(result.status==='accepted'){acceptedNow.push(result.booking);lastEvent={...result.booking};}
    else if(result.status==='conflict'){conflictNow.push(result);}
  }
  if(acceptedNow.length>0){
    const summary=acceptedNow.map(b=>`${b.idempotencyKey}: ${appointmentLabel(b.appointment)}`).join('; ');
    bubble(acceptedNow.length===1?confirmationText(acceptedNow[0]):t(`Confirmed ${acceptedNow.length} queued bookings: ${summary}.`,`Confirmadas ${acceptedNow.length} reservas pendientes: ${summary}.`));
  }
  if(conflictNow.length>0){
    const messages=conflictNow.map(c=>conflictText(c.booking,c.conflict,c.alternative));
    $('notice').textContent=messages.join(' ');
    bubble(messages.join(' '));
  }
  if(stage==='slot'||stage==='manage')renderOptions();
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

function authoritativeBookingFor(id, recordedState = null) {
  if (!id) return { idempotencyKey:null, status:'none', authoritative:true, booking:null };
  if (accepted.has(id)) return { idempotencyKey:id, status:'accepted', authoritative:true, booking:cloneValue(accepted.get(id)) };
  if (queue.has(id)) return { idempotencyKey:id, status:'queued', authoritative:true, booking:cloneValue(queue.get(id)) };
  const canceledItem = findCanceled(id);
  if (canceledItem) return { idempotencyKey:id, status:'canceled', authoritative:true, booking:null, canceled:cloneValue(canceledItem) };
  if (recordedState?.status === 'conflict') {
    const conflictItem = [...conflicts].reverse().find(item => item.idempotencyKey === id) || null;
    return { idempotencyKey:id, status:'conflict', authoritative:true, booking:null, conflict:cloneValue(conflictItem) };
  }
  return { idempotencyKey:id, status:'none', authoritative:true, booking:null };
}
function callHistoryRecord(entry) {
  const refKey = entry.recordedState?.idempotencyKey || entry.call.rescheduledBookingKey || entry.call.canceledBookingKey || entry.call.idempotencyKey;
  const current = authoritativeBookingFor(refKey, entry.recordedState);
  const currentRevision = refKey ? (bookingRevisions.get(refKey) || 0) : 0;
  const modifiedAfterCall = Boolean(
    entry.recordedState && (
      current.status !== entry.recordedState.status ||
      currentRevision !== entry.recordedState.revision
    )
  );
  return {
    snapshot:{
      ...cloneValue(entry.call),
      recordRole:'call-history',
      authoritative:false,
      referencedBookingKey:refKey,
      currentBookingStatus:current.status,
      modifiedAfterCall
    },
    current:{
      ...current,
      modifiedAfterCall
    }
  };
}
function sessionEvidence() {
  const history = callHistory.map(callHistoryRecord);
  const latestEntry = history.length ? history[history.length - 1] : null;
  return {
    simulation:true,
    exportedAt:new Date().toISOString(),
    language:$('lang').value,
    sector:$('business').value,
    authoritativeSource:'delivery',
    currentBooking:latestEntry ? latestEntry.current : null,
    call:latestEntry ? latestEntry.snapshot : null,
    callHistory:history.map(item => item.snapshot),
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
      accepted:[...accepted.values()].map(cloneValue),
      queued:[...queue.values()].map(cloneValue),
      canceled:canceled.map(cloneValue),
      conflicts:conflicts.map(cloneValue),
      events:[...$('log').children].reverse().map(line => line.textContent)
    }
  };
}
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
function bookingSummaryText(record, status) {
  if (!record) return statusLabel(status);
  const when = record.appointment ? appointmentLabel(record.appointment) : (record.tomorrow || '');
  const parts = [record.idempotencyKey, statusLabel(status)];
  if (record.service) parts.push(serviceLabel(record.service));
  if (when) parts.push(when);
  if (status === 'accepted') parts.push(`seq ${record.sequence || 0}`);
  if (status === 'canceled' && record.previousStatus) parts.push(t(`prior: ${statusLabel(record.previousStatus)}`,`anterior: ${statusLabel(record.previousStatus)}`));
  if (status === 'canceled' && record.canceledAt) parts.push(t(`canceledAt: ${record.canceledAt}`,`cancelada: ${record.canceledAt}`));
  return parts.join(' · ');
}
function currentBookingHtml(current) {
  if (!current) return '<p>'+escapeHtml(t('No booking in this session yet.','Todavía no hay reservas en esta sesión.'))+'</p>';
  const changed = current.modifiedAfterCall ? ' · '+t('Modified after call','Modificada tras la llamada') : '';
  if (current.status === 'accepted' || current.status === 'queued') {
    return '<p><strong>'+escapeHtml(bookingSummaryText(current.booking, current.status)+changed)+'</strong></p>';
  }
  if (current.status === 'canceled') {
    return '<p><strong>'+escapeHtml(bookingSummaryText(current.canceled, 'canceled')+changed)+'</strong></p>';
  }
  if (current.status === 'conflict') {
    const conflictNote = current.conflict?.conflictsWith ? ` (${t('with','con')} ${current.conflict.conflictsWith})` : '';
    return '<p><strong>'+escapeHtml(`${current.idempotencyKey} · ${statusLabel('conflict')}${conflictNote}`)+'</strong></p>';
  }
  return '<p>'+escapeHtml(`${current.idempotencyKey} · ${statusLabel('none')}`)+'</p>';
}
function callHistoryHtml(history) {
  if (!history.length) return '<p>'+escapeHtml(t('No call yet.','Sin llamada.'))+'</p>';
  return '<ul>'+history.map(item => {
    const parts = [item.idempotencyKey];
    if (item.outcome) parts.push(t(`call outcome: ${item.outcome}`,`resultado de llamada: ${item.outcome}`));
    if (item.rescheduledBookingKey) parts.push(t(`rescheduled ${item.rescheduledBookingKey} (${item.rescheduledFromSlot || ''} to ${item.rescheduledToSlot || ''})`,`cambió ${item.rescheduledBookingKey} (${item.rescheduledFromSlot || ''} a ${item.rescheduledToSlot || ''})`));
    else if (item.canceledBookingKey) parts.push(t(`canceled ${item.canceledBookingKey} (${item.canceledSlot || ''})`,`canceló ${item.canceledBookingKey} (${item.canceledSlot || ''})`));
    else if (item.appointment) parts.push(t(`original request: ${appointmentLabel(item.appointment)}`,`solicitud original: ${appointmentLabel(item.appointment)}`));
    else if (item.tomorrow) parts.push(t(`original request: ${item.tomorrow}`,`solicitud original: ${item.tomorrow}`));
    parts.push(t(`current status of ${item.referencedBookingKey}: ${statusLabel(item.currentBookingStatus)}`,`estado actual de ${item.referencedBookingKey}: ${statusLabel(item.currentBookingStatus)}`));
    if (item.modifiedAfterCall) parts.push(t('modified after call (see authoritative state above)','modificada tras la llamada (ver estado autoritativo arriba)'));
    return '<li>'+escapeHtml(parts.join(' · '))+'</li>';
  }).join('')+'</ul>';
}
function evidenceHtml(data) {
  const heading = t('Simulated call report','Informe de llamada simulada');
  const transcript = data.transcript.map(line =>
    '<p><strong>'+escapeHtml(line.speaker === 'caller' ? t('Caller','Cliente') : line.speaker)+'</strong> <span lang="'+escapeHtml(line.language)+'">'+escapeHtml(line.text)+'</span></p>'
  ).join('');
  const summary = [
    [t('Bookings','Reservas'),data.delivery.bookings],
    [t('Duplicates','Duplicados'),data.delivery.duplicates],
    [t('Pending','Pendientes'),data.delivery.pending],
    [t('Canceled','Canceladas'),data.delivery.canceled.length],
    [t('Conflicts','Conflictos'),data.delivery.conflicts.length],
    ['CRM',data.delivery.crmOffline?t('Offline','Sin conexión'):t('Online','Conectado')]
  ].map(([label,value]) => '<dt>'+escapeHtml(label)+'</dt><dd>'+escapeHtml(value)+'</dd>').join('');
  const bookingListItems = [
    ...data.delivery.accepted.map(item => '<li>'+escapeHtml(bookingSummaryText(item, 'accepted'))+'</li>'),
    ...data.delivery.queued.map(item => '<li>'+escapeHtml(bookingSummaryText(item, 'queued'))+'</li>'),
    ...data.delivery.canceled.map(item => '<li>'+escapeHtml(bookingSummaryText(item, 'canceled'))+'</li>')
  ].join('');
  const authoritativeSection = '<h3>'+escapeHtml(t('Latest call booking status','Estado de la reserva de la última llamada'))+'</h3>'
    +currentBookingHtml(data.currentBooking)
    +'<h3>'+escapeHtml(t('All bookings (authoritative)','Todas las reservas (autoritativo)'))+'</h3>'
    +(bookingListItems ? '<ul>'+bookingListItems+'</ul>' : '<p>'+escapeHtml(t('No active or canceled bookings.','No hay reservas activas ni canceladas.'))+'</p>');
  const historySection = '<h2>'+escapeHtml(t('Call history (original, not authoritative)','Historial de llamadas (original, no autoritativo)'))+'</h2>'
    +'<p>'+escapeHtml(t('Original call records stay unchanged as history. Use the authoritative booking state above for current times and cancellations.','Los registros originales de llamada se conservan sin cambios como historial. Usa el estado autoritativo de arriba para los horarios actuales y las cancelaciones.'))+'</p>'
    +callHistoryHtml(data.callHistory);
  const dataPayload = {
    authoritativeSource:data.authoritativeSource,
    currentBooking:data.currentBooking,
    accepted:data.delivery.accepted,
    queued:data.delivery.queued,
    canceled:data.delivery.canceled,
    conflicts:data.delivery.conflicts,
    call:data.call,
    callHistory:data.callHistory
  };
  return '<!doctype html><html lang="'+escapeHtml(data.language)+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+escapeHtml(heading)+'</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:780px;padding:24px;margin:auto;color:#18342b}h1,h2,h3{line-height:1.25}dt{font-weight:bold}dd{margin:0 0 8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eef5f0;padding:16px}p,li{overflow-wrap:anywhere}ul,ol{padding-left:20px}</style><main><h1>'+escapeHtml(heading)+'</h1><p>'+escapeHtml(data.exportedAt)+'</p><h2>'+escapeHtml(t('Delivery summary','Resumen de entregas'))+'</h2><dl>'+summary+'</dl><h2>'+escapeHtml(t('Current booking state (authoritative)','Estado actual de las reservas (autoritativo)'))+'</h2>'+authoritativeSection+'<h2>'+escapeHtml(t('Transcript','Transcripción'))+'</h2>'+(transcript||'<p>'+escapeHtml(t('No call yet.','Sin llamada.'))+'</p>')+'<h2>'+escapeHtml(t('Events','Eventos'))+'</h2><ol>'+data.delivery.events.map(line=>'<li>'+escapeHtml(line)+'</li>').join('')+'</ol>'+historySection+'<h2>'+escapeHtml(t('Call and delivery data','Datos de llamada y entrega'))+'</h2><pre>'+escapeHtml(JSON.stringify(dataPayload,null,2))+'</pre></main></html>';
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
  downloadIcsFor(currentCalendar(), 'voice-demo-booking.ics');
};
$('downloadHtml').onclick = () => downloadEvidence('html');
$('downloadJson').onclick = () => downloadEvidence('json');
resetSignature();
reset();
