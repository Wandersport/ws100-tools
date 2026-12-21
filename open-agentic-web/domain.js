import { validateData } from "./runtime/actions.js";

export const CAP = 2;
export const TENANT = "demo-studio-tenant-v1";
export const fixtures = [
  {name:"Casa Lumen",url:"https://casalumen.demo.invalid",language:"ES",mobile:false,clearCTA:false,formAction:"/booking/request"},
  {name:"Northline Retreat",url:"https://northline.demo.invalid",language:"EN",mobile:true,clearCTA:false,formAction:""},
  {name:"Studio Solace",url:"https://solace.demo.invalid",language:"EN",mobile:false,clearCTA:true,formAction:"#"}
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
export function formStatus(action, base) {
  const value = action.trim();
  if (!value) return "UNKNOWN_JS";
  if (value.startsWith("#") || /^javascript:\s*(?:void\b|;?\s*$)/i.test(value)) return "BROKEN";
  if (/^javascript:/i.test(value)) return "UNKNOWN_JS";
  if (/^mailto:/i.test(value)) {
    try {
      const addresses=decodeURIComponent(value.slice(7).split("?")[0]).split(",");
      return addresses.every(address=>{
        const parts=address.split("@");
        return parts.length===2 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(parts[0]) &&
          !/^test$|^\.|\.\.|\.$/i.test(parts[0]) &&
          !/(?:^|\.)(example\.(com|org|net)|your-?domain(?:\.[\w-]+)?|placeholder)$/.test(parts[1]) &&
          !!publicUrl("https://"+parts[1]);
      })?"WORKING_HANDLER":"BROKEN";
    } catch { return "BROKEN"; }
  }
  if (/[\s<>{}\\]/.test(value) || /%(?![\da-f]{2})/i.test(value) ||
      /^\/{3}/.test(value) || /^https?:(?!\/\/[^/])/i.test(value) ||
      /^(?:\.?\/)?(?:placeholder|your[-_]?form[-_]?endpoint|your[-_]?endpoint|change[-_]?me)\/?$/i.test(value.split(/[?#]/)[0])) return "BROKEN";
  try {
    const url = publicUrl(new URL(value,base).href);
    if (/(?:^|\.)(example\.(com|org|net)|your-?domain(?:\.[\w-]+)?|placeholder)$/.test(url.hostname)) return "BROKEN";
    return "WORKING_HANDLER";
  } catch { return "BROKEN"; }
}
export function audit(profile) {
  const status = formStatus(profile.formAction,profile.url);
  const gaps = [];
  if (!profile.mobile) gaps.push("Improve mobile layout");
  if (!profile.clearCTA) gaps.push("Clarify booking call to action");
  if (status !== "WORKING_HANDLER") gaps.push("Verify form submission with owner");
  return {status,score:gaps.length,improvements:gaps,evidence:"Static supplied fields only. Handler presence is not delivery verification."};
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
  return {id,tenantHash,day,profile,trigger,audit:auditResult,attempt,
    createdAt:existing?.createdAt || new Date().toISOString(),
    status:outage ? "DEAD_LETTER" : "HUMAN_HANDOFF",
    cost:0,delivery:"Local simulation only",...dispatchMessage(profile,auditResult)};
}
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
export function briefHtml(result) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Lead brief</title><h1>Agent network brief</h1><p>Local simulation. No messages sent.</p><pre>'+escapeHtml(JSON.stringify(result,null,2))+'</pre></html>';
}
