import { validateData } from "./runtime/actions.js";

export const CAP = 2;
export const TENANT = "demo-studio-tenant-v1";
export const fixtures = [
  {name:"Casa Lumen",url:"https://casalumen.demo.invalid",language:"ES",mobile:false,clearCTA:false,formAction:"/booking/request"},
  {name:"Northline Retreat",url:"https://northline.demo.invalid",language:"EN",mobile:true,clearCTA:false,formAction:""},
  {name:"Studio Solace",url:"https://solace.demo.invalid",language:"EN",mobile:false,clearCTA:true,formAction:"#"},
  {name:"Harbour & Heath Physiotherapy",url:"https://harbourheath.demo.invalid/appointments",language:"EN",mobile:true,clearCTA:false,formAction:"mailto:appointments@harbourheath.demo.invalid"},
  {name:"Taller Azahar",url:"https://tallerazahar.demo.invalid/reservas",language:"ES",mobile:false,clearCTA:true,formAction:"javascript:submitReservation()"}
];
const string = (maxLength, minLength = 0) => ({type:"string",maxLength,minLength});
const object = properties => ({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
export const profileSchema = object({
  name:string(100,1),url:string(500,1),language:{type:"string",enum:["EN","ES"]},
  mobile:{type:"boolean"},clearCTA:{type:"boolean"},formAction:string(500)
});
export const runSchema = object({profile:profileSchema,trigger:string(100,1),outage:{type:"boolean"}});
export const emptySchema = object({});

export function publicUrl(raw) {
  if (typeof raw !== "string" || /[\s\\<>]/.test(raw)) throw Error("Invalid URL");
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/,"");
  // No DNS lookups or HTTP requests. Block IP literals and local/ambiguous names.
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) ||
      !/[a-z]/.test(host.split(".").at(-1)) ||
      /(?:^|\.)(localhost|local|internal|home|lan|test)$/.test(host)) throw Error("Only public-style HTTPS hostnames are accepted");
  return url;
}
export function discover(profile) {
  validateData(profileSchema,profile);
  const url = publicUrl(profile.url);
  if (!profile.name.trim()) throw Error("Name cannot be blank");
  return {name:profile.name.trim(),url:url.href,language:profile.language,mobile:profile.mobile,clearCTA:profile.clearCTA,formAction:profile.formAction,source:"User supplied snapshot or synthetic fixture",networkRequests:0};
}
function isPlaceholderHost(hostname) {
  return /(?:^|\.)(example\.(com|org|net)|your-?domain(?:\.[\w-]+)?|placeholder)$/i.test(hostname.toLowerCase().replace(/\.$/,""));
}
function classifyFormAction(action, base) {
  const value = action.trim();
  if (!value) return {status:"UNKNOWN_JS",placeholderHost:false};
  if (value.startsWith("#") || /^javascript:\s*(?:void\b|;?\s*$)/i.test(value)) return {status:"BROKEN",placeholderHost:false};
  if (/^javascript:/i.test(value)) return {status:"UNKNOWN_JS",placeholderHost:false};
  if (/^mailto:/i.test(value)) {
    try {
      const addresses=decodeURIComponent(value.slice(7).split("?")[0]).split(",");
      let placeholderHost=false;
      const valid=addresses.every(address=>{
        const parts=address.split("@");
        if (parts.length!==2 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(parts[0]) ||
            /^test$|^\.|\.\.|\.$/i.test(parts[0])) return false;
        const host=publicUrl("https://"+parts[1]).hostname;
        if (isPlaceholderHost(host)) { placeholderHost=true; return false; }
        return true;
      });
      return {status:valid?"WORKING_HANDLER":"BROKEN",placeholderHost};
    } catch { return {status:"BROKEN",placeholderHost:false}; }
  }
  if (/[\s<>{}\\]/.test(value) || /%(?![\da-f]{2})/i.test(value) ||
      /^\/{3}/.test(value) || /^https?:(?!\/\/[^/])/i.test(value) ||
      /^(?:\.?\/)?(?:placeholder|your[-_]?form[-_]?endpoint|your[-_]?endpoint|change[-_]?me)\/?$/i.test(value.split(/[?#]/)[0])) return {status:"BROKEN",placeholderHost:false};
  try {
    const url = publicUrl(new URL(value,base).href);
    if (isPlaceholderHost(url.hostname)) return {status:"BROKEN",placeholderHost:true};
    return {status:"WORKING_HANDLER",placeholderHost:false};
  } catch { return {status:"BROKEN",placeholderHost:false}; }
}
export function formStatus(action, base) {
  return classifyFormAction(action,base).status;
}
export function audit(profile) {
  const {status,placeholderHost} = classifyFormAction(profile.formAction,profile.url);
  const gaps = [];
  if (!profile.mobile) gaps.push("Improve mobile layout");
  if (!profile.clearCTA) gaps.push("Clarify booking call to action");
  if (status !== "WORKING_HANDLER") gaps.push("Verify form submission with owner");
  const evidence = placeholderHost
    ? "Static supplied fields only. Handler presence is not delivery verification. Resolved form action uses a placeholder host, so it is classified as BROKEN."
    : "Static supplied fields only. Handler presence is not delivery verification.";
  return {status,score:gaps.length,improvements:gaps,evidence};
}
export async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function identifiers(profile,trigger) {
  const tenantHash = await digest(TENANT);
  return {tenantHash,id:await digest(JSON.stringify([tenantHash,profile.url,trigger]))};
}
export function dispatchMessage(profile,auditResult) {
  const es = profile.language === "ES";
  return {
    language:profile.language,
    message:es ? `Borrador interno para ${profile.name}: revisar la experiencia de reserva y confirmar el formulario con una persona.` : `Internal draft for ${profile.name}: review the booking experience and confirm the form with a human.`,
    handoff:auditResult.status !== "WORKING_HANDLER" ? (es ? "Revisión humana obligatoria" : "Human review required") : (es ? "Aprobación humana antes de contactar" : "Human approval before contact")
  };
}
export function budgetDecision(existing,count,outage=false) {
  if (existing) return existing.status === "DEAD_LETTER" && !outage ? "RETRY" : "REPLAY";
  return count >= CAP ? "CAP_REJECTED" : "RESERVED";
}
export function bookingRecord({id,tenantHash,day,profile,trigger,outage,auditResult,existing}) {
  const attempt = (existing?.attempt || 0)+1;
  const now = new Date().toISOString();
  return {id,tenantHash,day,profile,trigger,audit:auditResult,attempt,
    createdAt:existing?.createdAt || now,
    updatedAt:now,
    status:outage ? "DEAD_LETTER" : "HUMAN_HANDOFF",
    cost:0,delivery:"Local simulation only",...dispatchMessage(profile,auditResult)};
}
export function escapeHtml(value) {
  return String(value).replace(/[&<>"'\r]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;","\r":"&#13;"}[c]));
}
export function briefHtml(result) {
  const {profile = {}, audit: review = {}, receipt, decision, count, cap, trace = []} = result;
  const e=escapeHtml;
  const es=profile.language==="ES";
  const t=(en,spanish)=>es?spanish:en;
  const missing=t("Not available","Sin datos");
  const row=(label,value)=>`<dt>${e(label)}</dt><dd>${e(value ?? missing)}</dd>`;
  const status=review.status;
  const next=[];
  if(profile.mobile===false) next.push(t("Review booking layout at narrow screen widths.","Revisar el diseño de reservas en pantallas estrechas."));
  if(profile.clearCTA===false) next.push(t("Make the primary booking action visible and explicit.","Hacer visible y clara la acción principal de reserva."));
  if(status==="UNKNOWN_JS") next.push(t("Ask the owner to verify the JavaScript submission and confirmation flow.","Pedir al propietario que compruebe el envío por JavaScript y la confirmación."));
  if(status==="BROKEN") next.push(t("Replace or repair the invalid action and verify it with the owner.","Reparar o sustituir la acción inválida y comprobarla con el propietario."));
  if(status==="WORKING_HANDLER") next.push(t("Confirm the destination and an end-to-end booking with the owner before contact.","Confirmar el destino y una reserva completa con el propietario antes del contacto."));
  const recovery={
    DEAD_LETTER:t("Recover the saved outage using its original reservation.","Recuperar el fallo guardado con su reserva original."),
    HUMAN_HANDOFF:t("Review the internal draft and approve any future contact personally.","Revisar el borrador interno y aprobar personalmente cualquier contacto futuro.")
  };
  const decisionNotes={
    RESERVED:t("A new local slot was reserved.","Se reservó una nueva plaza local."),
    REPLAY:t("The existing receipt was reused.","Se reutilizó el recibo existente."),
    RETRY:t("The original reservation was reused for recovery.","Se reutilizó la reserva original para la recuperación."),
    CAP_REJECTED:t("Daily cap reached. No new receipt was created. New slots open on the next UTC date.","Límite diario alcanzado. No se creó un recibo nuevo. Las plazas se renuevan en la siguiente fecha UTC."),
    TRIGGER_CONFLICT:t("The trigger conflicts with the saved payload. No write occurred.","El identificador entra en conflicto con los datos guardados. No se realizó ninguna escritura.")
  };
  const showUpdatedAt=typeof receipt?.updatedAt==="string" && receipt.updatedAt.trim()!=="" &&
    (receipt.updatedAt!==receipt.createdAt || (Number.isSafeInteger(receipt.attempt) && receipt.attempt>1));
  return `<!doctype html><html lang="${es?"es":"en"}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(t("Booking audit","Auditoría de reservas"))} | Lead Atelier</title>
<style> *{box-sizing:border-box}body{max-width:860px;margin:0 auto;padding:32px;font:16px/1.6 system-ui,sans-serif;color:#172b23;background:#f4f2eb;overflow-wrap:anywhere}header{border-bottom:2px solid #356852;padding-bottom:16px}h1,h2{font-family:Georgia,serif;font-weight:400;line-height:1.2}h1{font-size:clamp(28px,5vw,46px);margin:8px 0}section{background:#fffdf7;border:1px solid #c9cfc5;padding:20px;margin-top:18px;border-radius:6px}h2{margin-top:0}dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:8px 16px}dt{font-weight:650}dd{margin:0}li{margin-bottom:8px}small{color:#52635a}@media(max-width:500px){body{padding:16px}dl{display:block}dd{margin-bottom:12px}}@media print{body{background:white;padding:0;max-width:none;font-size:11pt}section{background:white;border:0;border-top:1px solid #aaa;padding:12px 0;margin:0}h2{break-after:avoid}dt,dd,li{break-inside:avoid}header{break-after:avoid}}</style></head>
<body><main><header><small>LEAD ATELIER · ${e(result.network || "lead_hub")}</small><h1>${e(profile.name || t("Booking audit","Auditoría de reservas"))}</h1><p>${e(t("Local simulation. No messages sent. Static supplied evidence only.","Simulación local. No se enviaron mensajes. Solo evidencia estática aportada."))}</p></header>
<section><h2>${t("Booking evidence","Evidencia de reservas")}</h2><dl>${row("URL",profile.url)}${row(t("Language","Idioma"),profile.language)}${row(t("Mobile layout","Diseño móvil"),profile.mobile===undefined?undefined:profile.mobile?t("Yes","Sí"):t("Needs review","Requiere revisión"))}${row(t("Clear booking action","Acción de reserva clara"),profile.clearCTA===undefined?undefined:profile.clearCTA?t("Yes","Sí"):t("Needs review","Requiere revisión"))}${row(t("Form action","Acción del formulario"),profile.formAction || t("Empty","Vacía"))}${row(t("Form classification","Clasificación del formulario"),status)}${row(t("Remote requests","Solicitudes remotas"),profile.networkRequests)}</dl><p>${t("Handler presence is not delivery verification.","La presencia de una acción de formulario no verifica la entrega.")}</p></section>
<section><h2>${t("Triage and next actions","Prioridades y próximos pasos")}</h2><p>${e(t("Audit gaps","Deficiencias detectadas"))} · ${e(review.score ?? missing)}</p><ol>${next.map(item=>`<li>${e(item)}</li>`).join("")}</ol></section>
<section><h2>${t("Budget decision","Decisión de presupuesto")}</h2><dl>${row(t("Decision","Decisión"),decision)}${row(t("Daily slots (UTC)","Plazas diarias (UTC)"),`${count ?? missing} / ${cap ?? missing}`)}${row(t("Cost","Coste"),"€0")}</dl><p>${e(Object.hasOwn(decisionNotes,decision)?decisionNotes[decision]:"")}</p></section>
<section><h2>${t("Handoff and recovery","Traspaso y recuperación")}</h2>${receipt?`<dl>${row(t("Receipt","Recibo"),receipt.id)}${row(t("Status","Estado"),receipt.status)}${row(t("Attempt","Intento"),receipt.attempt)}${row(t("Reservation date","Fecha de reserva"),receipt.day)}${row(t("Created","Creación"),receipt.createdAt)}${showUpdatedAt?row(t("Updated","Actualización"),receipt.updatedAt):""}${row(t("Trigger","Identificador"),receipt.trigger)}${row(t("Tenant digest","Huella del espacio"),receipt.tenantHash)}</dl><p>${e(receipt.message)}</p><p><strong>${e(receipt.handoff)}</strong></p><p>${e(Object.hasOwn(recovery,receipt.status)?recovery[receipt.status]:"")}</p>`:`<p>${t("No receipt returned.","No se devolvió un recibo.")}</p>`}</section>
<section><h2>${t("Execution trace","Traza de ejecución")}</h2><ol>${trace.map(item=>`<li><strong>${e(item.from)} → ${e(item.to)}</strong><br>${e(item.message)}</li>`).join("")}</ol></section></main></body></html>`;
}
