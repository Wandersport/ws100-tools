import { validateData, checkSchema } from "./runtime/actions.js";
import { inspectClosedGraph, inspectClosedNetwork, selectNetwork } from "./discovery.js";
import { discover, audit, CAP, fixtures, runSchema, profileSchema, emptySchema } from "./domain.js";
import { commit } from "./store.js";

export const capabilities = {
  discover_profile:{schema:{type:"object",properties:{profile:profileSchema},additionalProperties:false},effect:"read",description:"Read synthetic profile fixtures or normalize a supplied profile. No remote scans.",execute:args=>args.profile?discover(args.profile):({fixtures,policy:"Only supplied static evidence; no outbound scanning."})},
  audit_profile:{schema:profileSchema,effect:"read",description:"Audit supplied profile fields and classify the form handler without network requests.",execute:profile=>audit(discover(profile))},
  budget_policy:{schema:emptySchema,effect:"read",description:"Read the synthetic tenant budget and replay rules.",execute:()=>({dailyCap:CAP,unit:"simulation slots",cost:0,policy:"Atomic UTC daily cap; a retry uses the original reservation."})},
  simulate_booking:{schema:runSchema,effect:"irreversible",description:"Run the four-agent graph to reserve a synthetic slot and create a local bilingual handoff. Never sends a message.",execute:args=>runNetwork(args)}
};
const base = new URL("./",import.meta.url);
async function get(url) {
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw Error("Discovery path outside site");
  const res = await fetch(url,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw Error("Discovery HTTP "+res.status);
  return res.json();
}
export function handshake(manifest,links,graph) {
  const entry=selectNetwork(manifest,"lead_hub");
  return simulationStages(inspectClosedGraph(manifest,links,graph,entry),entry.front_man);
}
function simulationStages({network,agents},frontAgent) {
  const stages=[];
  const byName=new Map(agents.map(agent=>[agent.name,agent]));
  let current=frontAgent;
  while(current) {
    if (stages.length>=4) throw Error("Excessive network depth");
    const agent=byName.get(current);
    if (agent.actions.length!==1 || agent.delegates.length>1) throw Error("Unsupported agent capability shape");
    const [action]=agent.actions;
    if (!Object.hasOwn(capabilities,action)) throw Error("Unregistered capability");
    checkSchema(capabilities[action].schema);
    stages.push({agent:current,action,schema:network.getAgentSpec(current).function.parameters});
    [current]=agent.delegates;
  }
  if (stages.map(s=>s.action).join(",")!=="discover_profile,audit_profile,budget_policy,simulate_booking") throw Error("Incompatible capability order");
  return stages;
}
export async function runNetwork(args, onStage = () => {}) {
  validateData(runSchema,args);
  const {network,report}=await inspectClosedNetwork(new URL("lead_hub",base),get);
  const stages=simulationStages({network,agents:report.agents},report.frontAgent);
  const trace=[{from:"Browser",to:"Discovery",message:"Manifest, links and graph fetched; four schemas and capabilities validated."}];
  let profile,auditResult,transaction;
  for (const [index,stage] of stages.entries()) {
    await onStage({index,state:"running",trace:[...trace]});
    try {
    validateData(stage.schema,{request:JSON.stringify(args)});
    trace.push({from:index?stages[index-1].agent:"Browser",to:stage.agent,message:"Invoke "+stage.action});
    switch(stage.action) {
      case "discover_profile": profile=capabilities.discover_profile.execute({profile:args.profile}); break;
      case "audit_profile": auditResult=capabilities.audit_profile.execute(args.profile); trace.push({from:stage.agent,to:"Trace",message:auditResult.status}); break;
      case "budget_policy": {
        const policy=capabilities.budget_policy.execute({});
        trace.push({from:stage.agent,to:"Trace",message:"Cap "+policy.dailyCap+"; atomic decision delegated to transaction."});
        break;
      }
      case "simulate_booking": transaction=await commit(profile,args.trigger,args.outage,auditResult); trace.push({from:"budget_guard",to:stage.agent,message:transaction.decision+" · "+transaction.count+"/"+transaction.cap+" slots"}); trace.push({from:stage.agent,to:"Trace",message:transaction.receipt?.status || "No write"}); break;
    }
    const detail = [
      () => "Validated snapshot · "+profile.name,
      () => "Form evidence · "+auditResult.status,
      () => "Policy read · "+CAP+" slots per UTC day",
      () => transaction.decision+" · "+(transaction.receipt?.status || "No write")
    ][index]();
    await onStage({index,state:"complete",detail,trace:[...trace]});
    } catch (error) {
      await onStage({index,state:"error",detail:error.message,trace:[...trace]});
      throw error;
    }
  }
  return {network:report.name,profile,audit:auditResult,...transaction,trace};
}
