import { fixtures, briefHtml } from "./domain.js";
import { runNetwork } from "./network.js";
import { readLedger } from "./store.js";

const el=id=>document.getElementById(id);
let lastArgs,lastResult,deadArgs;
const buttons=["run","duplicate","outage","recover","cap"].map(el);
let full=false;
el("cap").disabled=true;
function fixture(){el("profile").value=JSON.stringify(fixtures[Number(el("fixture").value)],null,2);}
fixture();
readLedger().then(records=>{
  const today=new Date().toISOString().slice(0,10);
  const used=records.filter(record=>record.day===today).length;
  el("slots").textContent=used+" / 2";
  full=used>=2;
  el("cap").disabled=!full;
}).catch(error=>{el("state").textContent="Storage error";el("output").replaceChildren(paragraph(error.message));});
el("fixture").addEventListener("change",fixture);
el("theme").addEventListener("click",()=>{
  document.documentElement.dataset.theme=document.documentElement.dataset.theme==="dark"?"light":"dark";
});
function paragraph(text) {
  const p=document.createElement("p");p.textContent=text;return p;
}
function render(result) {
  lastResult=result;
  el("state").textContent=result.decision;
  el("form-status").textContent=result.audit.status;
  el("slots").textContent=result.count+" / "+result.cap;
  full=result.count>=result.cap;
  const receipt=result.receipt;
  el("output").replaceChildren(paragraph(result.profile.name+" · "+result.profile.language),
    paragraph(result.audit.improvements.join(" · ") || "No gaps in supplied fields."),
    paragraph(result.audit.evidence),
    paragraph(receipt?receipt.status+" · Attempt "+receipt.attempt+" · €0":result.decision==="TRIGGER_CONFLICT"?"Trigger payload conflict. No write.":"Daily cap reached. No receipt created."));
  if(receipt) el("output").append(paragraph(receipt.message),paragraph(receipt.handoff),paragraph("Receipt "+receipt.id.slice(0,16)));
  el("trace").replaceChildren(...result.trace.map(item=>{const li=document.createElement("li");li.textContent=item.from+" → "+item.to+" | "+item.message;return li;}));
  el("json").disabled=false;el("html").disabled=false;
}
async function run(mode) {
  buttons.forEach(b=>b.disabled=true);
  el("state").textContent="Running";
  try {
    let args;
    if(mode==="duplicate") {
      if(!lastArgs) {
        const ledger=await readLedger();
        const prior=ledger.sort((a,b)=>b.createdAt?.localeCompare(a.createdAt || "") || 0)[0];
        if(prior) {
          const {name,url,language,mobile,clearCTA,formAction}=prior.profile;
          lastArgs={profile:{name,url,language,mobile,clearCTA,formAction},trigger:prior.trigger,outage:prior.status==="DEAD_LETTER"};
        }
      }
      if(!lastArgs) throw Error("Run a profile first.");
      args={...lastArgs};
    } else if(mode==="recover") {
      if(!deadArgs) {
        const ledger=await readLedger();
        const dead=ledger.find(r=>r.status==="DEAD_LETTER");
        if(dead){const {name,url,language,mobile,clearCTA,formAction}=dead.profile;deadArgs={profile:{name,url,language,mobile,clearCTA,formAction},trigger:dead.trigger,outage:true};}
      }
      if(!deadArgs) throw Error("No durable outage to recover.");
      args={...deadArgs,outage:false};
    } else {
      args={profile:JSON.parse(el("profile").value),trigger:crypto.randomUUID(),outage:mode==="outage"};
    }
    const result=await runNetwork(args);
    if(result.receipt) lastArgs=args;
    if(result.receipt?.status==="DEAD_LETTER") deadArgs=args;
    if(mode==="recover" && result.receipt?.status==="HUMAN_HANDOFF") deadArgs=null;
    render(result);
  } catch(error) {
    el("state").textContent="Error";
    el("json").disabled=true;el("html").disabled=true;
    el("output").replaceChildren(paragraph(error.message));
  } finally {buttons.forEach(b=>b.disabled=false);el("cap").disabled=!full;}
}
for(const [id,mode] of [["run","normal"],["duplicate","duplicate"],["outage","outage"],["recover","recover"],["cap","cap"]]) el(id).addEventListener("click",()=>run(mode));
function download(content,type,filename) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
el("json").addEventListener("click",()=>download(JSON.stringify(lastResult,null,2),"application/json","lead-receipt.json"));
el("html").addEventListener("click",()=>download(briefHtml(lastResult),"text/html","lead-brief.html"));
