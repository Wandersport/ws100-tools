import { fixtures, discover, briefHtml, CAP } from "./domain.js";
import { runNetwork } from "./network.js";
import { readLedger } from "./store.js";

const el=id=>document.getElementById(id);
const PROFILE_KEYS=["name","url","language","mobile","clearCTA","formAction"];
const buttons=["watch","run","duplicate","outage","recover","cap"].map(el);
const stages=[...document.querySelectorAll(".stage-status")];
const resultsPanel=document.querySelector(".results");
let lastReceipt,lastResult,lastSubmittedProfile,deadReceipt;
let full=false,busy=false,ledgerReady=false;
const nodes=[...document.querySelectorAll(".topology-node")];
const flows=[...document.querySelectorAll(".flow")];
function showTrace(trace) {
  el("trace").replaceChildren(...trace.map(item=>{
    const li=document.createElement("li");
    const route=document.createElement("strong");
    route.textContent=item.from.replaceAll("_"," ")+" → "+item.to.replaceAll("_"," ");
    li.append(route,paragraph(item.message));
    return li;
  }));
}
async function stageUpdate({index,state,detail,trace}) {
  const stage=stages[index];
  stage.dataset.state=state;
  nodes[index].dataset.state=state;
  stage.textContent=detail || "Executing capability";
  if(state==="running") flows[index].dataset.flow="true";
  if(state==="complete"){
    stage.dataset.complete="true";
    if(index===1) el("form-status").textContent=trace.at(-1).message;
  }
  if(trace.length) showTrace(trace);
  el("network-progress").textContent=stage.parentElement.querySelector("h3").textContent+" · "+stage.textContent;
  // Give the browser a paint opportunity without delaying the transaction artificially.
  if(state==="running" && !document.hidden) await new Promise(resolve=>requestAnimationFrame(resolve));
}

function pickProfile(profile) {
  return Object.fromEntries(PROFILE_KEYS.map(key=>[key,profile[key]]));
}
function sameProfileInput(rawText, expectedProfile) {
  if (!expectedProfile) return false;
  try {
    const parsed=JSON.parse(rawText);
    if (!parsed || typeof parsed!=="object" || Array.isArray(parsed)) return false;
    const keys=Object.keys(parsed);
    if (keys.length!==PROFILE_KEYS.length) return false;
    return PROFILE_KEYS.every(key=>Object.hasOwn(parsed,key) && parsed[key]===expectedProfile[key]);
  } catch { return false; }
}
function canExport() {
  return Boolean(lastResult && !busy && sameProfileInput(el("profile").value,lastSubmittedProfile));
}
function syncExportState() {
  const note=el("receipt-stale");
  if (!lastResult) {
    el("json").disabled=true;
    el("html").disabled=true;
    note.hidden=true;
    note.textContent="";
    delete resultsPanel.dataset.stale;
    return;
  }
  const matches=sameProfileInput(el("profile").value,lastSubmittedProfile);
  if (matches) {
    el("json").disabled=busy;
    el("html").disabled=busy;
    note.hidden=true;
    note.textContent="";
    delete resultsPanel.dataset.stale;
    el("state").textContent=busy?"Running":lastResult.decision;
  } else {
    el("json").disabled=true;
    el("html").disabled=true;
    note.hidden=false;
    note.textContent="Input changed since this receipt ("+lastResult.profile.name+"). Run again to update before exporting.";
    resultsPanel.dataset.stale="true";
    if (!busy) el("state").textContent="Stale";
  }
}
function removeCustomOption() {
  el("fixture").querySelector('option[value="custom"]')?.remove();
}
function ensureCustomOption() {
  const select=el("fixture");
  if (!select.querySelector('option[value="custom"]')) {
    const option=document.createElement("option");
    option.value="custom";
    option.textContent="Custom snapshot";
    select.append(option);
  }
}
function syncEditorToProfile(profile) {
  const normalized=JSON.stringify(profile);
  const index=fixtures.findIndex(item=>JSON.stringify(discover(item))===normalized);
  let inputProfile;
  if (index>=0) {
    removeCustomOption();
    el("fixture").value=String(index);
    inputProfile=pickProfile(fixtures[index]);
  } else {
    ensureCustomOption();
    el("fixture").value="custom";
    inputProfile=pickProfile(profile);
  }
  el("profile").value=JSON.stringify(inputProfile,null,2);
  el("selected-profile").textContent=profile.name+" · "+profile.language+" · local simulation";
  return inputProfile;
}
function fixture(){
  const index=Number(el("fixture").value);
  if (!Number.isInteger(index) || !fixtures[index]) return;
  removeCustomOption();
  const profile=fixtures[index];
  el("profile").value=JSON.stringify(profile,null,2);
  el("selected-profile").textContent=profile.name+" · "+profile.language+" · local simulation";
  syncExportState();
}
el("profile").addEventListener("input",()=>{
  el("selected-profile").textContent="Edited profile · local simulation";
  syncExportState();
});
el("watch").addEventListener("click",event=>run("normal",event.currentTarget));
fixture();

function updateButtons() {
  buttons.forEach(button=>button.disabled=busy);
  el("duplicate").disabled=busy || !ledgerReady || !lastReceipt;
  el("recover").disabled=busy || !ledgerReady || !deadReceipt;
  el("cap").disabled=busy || !ledgerReady || !full;
}
function activityTime(record) {
  return record.updatedAt || record.createdAt || "";
}
function compareDesc(a,b) {
  return b>a?1:b<a?-1:0;
}
function sortByLastActivity(records) {
  return records.sort((a,b)=>
    compareDesc(activityTime(a),activityTime(b)) ||
    (b.attempt || 0)-(a.attempt || 0) ||
    compareDesc(a.createdAt || "",b.createdAt || "")
  );
}
async function refreshLedger() {
  const records=sortByLastActivity(await readLedger());
  lastReceipt=records.find(record=>record.id===lastReceipt?.id) || records[0];
  deadReceipt=records.find(record=>record.status==="DEAD_LETTER");
  const today=new Date().toISOString().slice(0,10);
  const used=records.filter(record=>record.day===today).length;
  el("slots").textContent=used+" / "+CAP;
  full=used>=CAP;
  ledgerReady=true;
  updateButtons();
}
function storageError(error) {
  ledgerReady=false;
  updateButtons();
  el("state").textContent="Storage error";
  el("output").replaceChildren(paragraph(error.message));
}
refreshLedger().then(()=>{
  if(!busy && lastReceipt && !lastResult) {
    el("output").replaceChildren(paragraph(full
      ? "Daily cap reached. Replay duplicate to review your saved receipt ("+lastReceipt.profile.name+"). New slots become available on the next UTC date."
      : "Saved receipt available ("+lastReceipt.profile.name+"). Replay duplicate to review or export it."));
    if(deadReceipt) el("output").append(paragraph("A saved outage is ready to recover ("+deadReceipt.profile.name+")."));
  }
}).catch(storageError);
window.addEventListener("focus",()=>{if(!busy) refreshLedger().catch(storageError);});
el("fixture").addEventListener("change",fixture);
el("theme").addEventListener("click",()=>{
  const dark=document.documentElement.dataset.theme!=="dark";
  document.documentElement.dataset.theme=dark?"dark":"light";
  el("theme").setAttribute("aria-pressed",String(dark));
});
function paragraph(text) {
  const p=document.createElement("p");p.textContent=text;return p;
}
function argsFor(receipt,outage) {
  const {name,url,language,mobile,clearCTA,formAction}=receipt.profile;
  return {profile:{name,url,language,mobile,clearCTA,formAction},trigger:receipt.trigger,outage};
}
function renderStages(result) {
  const decisions={
    RESERVED:"Reserved a new slot",
    REPLAY:"Reused the saved receipt",
    RETRY:"Reused the original reservation",
    CAP_REJECTED:"Daily cap reached. New slot refused",
    TRIGGER_CONFLICT:"Trigger conflict. No write"
  };
  const outcomes=[
    "Validated snapshot · "+result.profile.name,
    "Form evidence · "+result.audit.status,
    decisions[result.decision]+" · "+result.count+"/"+result.cap+" slots",
    result.receipt?result.receipt.status+" · Attempt "+result.receipt.attempt:"No write"
  ];
  stages.forEach((stage,index)=>{stage.textContent=outcomes[index];stage.dataset.complete="true";});
  el("network-progress").textContent="Trace returned. Discovery validated, audit classified, budget decided and dispatcher "+(result.receipt?"returned a receipt.":"returned no write.")+" "+outcomes.join(". ")+".";
}
function render(result, submittedProfile) {
  lastResult=result;
  lastSubmittedProfile=submittedProfile;
  el("state").textContent=result.decision;
  el("form-status").textContent=result.audit.status;
  el("slots").textContent=result.count+" / "+result.cap;
  full=result.count>=result.cap;
  const receipt=result.receipt;
  el("output").replaceChildren(paragraph(result.profile.name+" · "+result.profile.language),
    paragraph(result.audit.improvements.join(" · ") || "No gaps in supplied fields."),
    paragraph(result.audit.evidence),
    paragraph(receipt?receipt.status+" · Attempt "+receipt.attempt+" · €0":result.decision==="TRIGGER_CONFLICT"?"Trigger payload conflict. No write.":"Daily cap reached. No receipt created. Replay duplicate to review your saved receipt. The cap renews on the next UTC date."));
  if(receipt) el("output").append(paragraph(receipt.message),paragraph(receipt.handoff),paragraph("Receipt "+receipt.id.slice(0,16)));
  showTrace(result.trace);
  renderStages(result);
  if(receipt?.status==="DEAD_LETTER" || !receipt){
    nodes[3].dataset.state="blocked";
    stages[3].dataset.state="blocked";
    delete stages[3].dataset.complete;
  }
  syncExportState();
}
async function run(mode,button) {
  if(busy) return;
  busy=true;
  lastResult=null;
  lastSubmittedProfile=null;
  updateButtons();
  syncExportState();
  el("state").textContent="Running";
  el("network-progress").textContent="Running network. Waiting for the actual trace.";
  stages.forEach((stage,index)=>{
    stage.textContent="Pending";delete stage.dataset.complete;delete stage.dataset.state;
    delete nodes[index].dataset.state;delete flows[index].dataset.flow;
  });
  el("form-status").textContent="Pending";
  el("trace").replaceChildren(Object.assign(document.createElement("li"),{textContent:"Validating input and graph."}));
  // Restart presentation animations on repeated runs.
  void document.querySelector(".topology").offsetWidth;
  try {
    await refreshLedger();
    let args;
    if(mode==="duplicate") {
      if(!lastReceipt) throw Error("Run a profile first.");
      args=argsFor(lastReceipt,lastReceipt.status==="DEAD_LETTER");
    } else if(mode==="recover") {
      if(!deadReceipt) throw Error("No durable outage to recover.");
      args=argsFor(deadReceipt,false);
    } else {
      args={profile:JSON.parse(el("profile").value),trigger:crypto.randomUUID(),outage:mode==="outage"};
    }
    const result=await runNetwork(args,stageUpdate);
    if(result.receipt) lastReceipt=result.receipt;
    let submittedProfile=args.profile;
    if(mode==="duplicate" || mode==="recover") {
      submittedProfile=syncEditorToProfile(result.profile);
    } else {
      el("selected-profile").textContent=result.profile.name+" · "+result.profile.language+" · local simulation";
    }
    render(result,submittedProfile);
  } catch(error) {
    lastResult=null;
    lastSubmittedProfile=null;
    el("state").textContent="Error";
    el("network-progress").textContent="Run stopped: "+error.message+". Completed stages and any partial trace are preserved.";
    stages.forEach((stage,index)=>{
      if(!stage.dataset.state){
        stage.textContent="Not reached";stage.dataset.state="blocked";nodes[index].dataset.state="blocked";
      }
    });
    syncExportState();
    el("output").replaceChildren(paragraph(error.message));
    el("trace").append(Object.assign(document.createElement("li"),{textContent:"Run stopped: "+error.message}));
  } finally {
    try {await refreshLedger();} catch(error) {storageError(error);}
    busy=false;
    updateButtons();
    syncExportState();
    if(document.activeElement===document.body || document.activeElement===button) {
      if(button===el("watch")) button.focus({preventScroll:true});
      else el("receipt-heading").focus();
    }
  }
}
for(const [id,mode] of [["run","normal"],["duplicate","duplicate"],["outage","outage"],["recover","recover"],["cap","cap"]]) el(id).addEventListener("click",event=>run(mode,event.currentTarget));
function download(content,type,filename) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
el("json").addEventListener("click",()=>{
  if(!canExport()){syncExportState();return;}
  download(JSON.stringify(lastResult,null,2),"application/json","lead-receipt.json");
});
el("html").addEventListener("click",()=>{
  if(!canExport()){syncExportState();return;}
  download(briefHtml(lastResult),"text/html","lead-brief.html");
});
