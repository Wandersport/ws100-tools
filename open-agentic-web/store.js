import { CAP, budgetDecision, bookingRecord, identifiers } from "./domain.js";
const DB = "lead-hub-v1";
function open() {
  return new Promise((resolve,reject)=>{
    const req = indexedDB.open(DB,1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("days",{keyPath:"key"});
      req.result.createObjectStore("records",{keyPath:"id"});
    };
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error);
    req.onblocked = ()=>reject(Error("Local database blocked"));
  });
}
export async function commit(profile,trigger,outage,auditResult) {
  const {id,tenantHash} = await identifiers(profile,trigger);
  const day = new Date().toISOString().slice(0,10);
  const key = tenantHash+":"+day;
  const db = await open();
  try {
    return await new Promise((resolve,reject)=>{
      const tx = db.transaction(["days","records"],"readwrite");
      const days = tx.objectStore("days");
      const records = tx.objectStore("records");
      let result;
      tx.onerror = ()=>reject(tx.error || Error("Transaction failed"));
      tx.onabort = ()=>reject(tx.error || Error("Transaction aborted"));
      tx.oncomplete = ()=>resolve(result);
      const prior = records.get(id);
      prior.onsuccess = ()=>{
        const existing = prior.result;
        const daily = days.get(key);
        daily.onsuccess = ()=>{
          const count = daily.result === undefined ? 0 : daily.result.count;
          if (!Number.isSafeInteger(count) || count < 0 || count > CAP) {
            reject(Error("Invalid daily ledger. Reservation refused."));
            tx.abort();
            return;
          }
          if (existing && JSON.stringify(existing.profile) !== JSON.stringify(profile)) {
            result = {decision:"TRIGGER_CONFLICT",count,cap:CAP,receipt:null};
            return;
          }
          const decision = budgetDecision(existing,count,outage);
          if (decision === "CAP_REJECTED") {
            result = {decision,count,cap:CAP,receipt:null};
            return;
          }
          if (decision === "REPLAY") {
            result = {decision,count,cap:CAP,receipt:existing};
            return;
          }
          // A retry only resumes the durable original record, even on a later day.
          const receipt = bookingRecord({id,tenantHash,day:existing?.day || day,
            profile:existing?.profile || profile,trigger,outage,
            auditResult:existing?.audit || auditResult,existing});
          const next = count + (decision === "RESERVED" ? 1 : 0);
          if (decision === "RESERVED") days.put({key,count:next});
          records.put(receipt);
          result = {decision,count:next,cap:CAP,receipt};
        };
      };
    });
  } finally { db.close(); }
}
export async function readLedger() {
  const db = await open();
  try {
    return await new Promise((resolve,reject)=>{
      const req=db.transaction("records","readonly").objectStore("records").getAll();
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  } finally {db.close();}
}
