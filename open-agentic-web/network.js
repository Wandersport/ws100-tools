import { AgentNetwork, validateNetwork } from "./runtime/kernel.js";
import { validateData, checkSchema } from "./runtime/actions.js";
import { discover, audit, CAP, fixtures, runSchema, profileSchema, emptySchema } from "./domain.js";
import { commit } from "./store.js";

export const capabilities = {
  discover_profile:{schema:{type:"object",properties:{profile:profileSchema},additionalProperties:false},effect:"read",description:"Read synthetic profile fixtures or normalize a supplied profile. No remote scans.",execute:args=>args.profile?discover(args.profile):({fixtures,policy:"Only supplied static evidence; no outbound scanning."})},
  audit_profile:{schema:profileSchema,effect:"read",description:"Audit supplied profile fields and classify the form handler without network requests.",execute:profile=>audit(discover(profile))},
  budget_policy:{schema:emptySchema,effect:"read",description:"Read the synthetic tenant budget and replay rules.",execute:()=>({dailyCap:CAP,unit:"simulation slots",cost:0,policy:"Atomic UTC daily cap; a retry uses the original reservation."})},
  simulate_booking:{schema:runSchema,effect:"irreversible",description:"Run the four-agent graph to reserve a synthetic slot and create a local bilingual handoff. Never sends a message.",execute:args=>runNetwork(args)}
};
const base = new URL("./",import.meta.url);
async function get(path) {
  const url = new URL(path,base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw Error("Discovery path outside site");
  const res = await fetch(url,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw Error("Discovery HTTP "+res.status);
  return res.json();
}
export function handshake(manifest,links,graph) {
  const matches = manifest.networks.filter(n=>n.name==="lead_hub");
  if (matches.length!==1 || links.version!==1 || !Object.hasOwn(links.networks,"lead_hub") ||
      Object.keys(links.networks.lead_hub).length || manifest.peer_policy.mode!=="closed") throw Error("Discovery policy mismatch");
  const entry=matches[0];
  const network=new AgentNetwork(graph,entry.name);
  const validation=validateNetwork(network);
  if (validation.errors.length || validation.externals.length || validation.mcps.length || network.findFrontMan()!==entry.front_man) throw Error("Invalid network: "+validation.errors.join("; "));
  const stages=[];
  const seen=new Set();
  let current=entry.front_man;
  while(current) {
    if (seen.has(current) || stages.length>=4) throw Error("Cycle or excessive network depth");
    seen.add(current);
    const agent=network.getAgentSpec(current);
    if (!agent?.function?.parameters) throw Error("Missing agent schema");
    checkSchema(agent.function.parameters);
    const actionRefs=agent.tools.filter(t=>typeof t==="string" && t.startsWith("website_"));
    const children=agent.tools.filter(t=>!actionRefs.includes(t));
    if (actionRefs.length!==1 || children.length>1) throw Error("Unsupported agent capability shape");
    const action=actionRefs[0].slice(8);
    if (!Object.hasOwn(capabilities,action) || !manifest.actions.agentTools.includes(action)) throw Error("Unregistered capability");
    checkSchema(capabilities[action].schema);
    stages.push({agent:current,action,schema:agent.function.parameters});
    current=children[0];
  }
  if (stages.map(s=>s.action).join(",")!=="discover_profile,audit_profile,budget_policy,simulate_booking") throw Error("Incompatible capability order");
  return stages;
}
export async function runNetwork(args, onStage = () => {}) {
  validateData(runSchema,args);
  const manifest=await get("agent-manifest.json");
  const entry=manifest.networks.find(n=>n.name==="lead_hub");
  if (!entry) throw Error("Exact network missing");
  const [links,graph]=await Promise.all([get("links.json"),get(entry.hocon)]);
  const stages=handshake(manifest,links,graph);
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
  return {network:entry.name,profile,audit:auditResult,...transaction,trace};
}
