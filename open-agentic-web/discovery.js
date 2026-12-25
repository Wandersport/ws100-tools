import { AgentNetwork, validateNetwork, allowedDownstreamSly, allowedUpstreamSly, allowedFromDownstreamSly } from "./runtime/kernel.js";
import { checkSchema, plain } from "./runtime/actions.js";

const nonempty = value => typeof value === "string" && value.trim().length > 0;
const emptyObject = value => plain(value) && Object.keys(value).length === 0;
const emptyArray = value => Array.isArray(value) && value.length === 0;

export function resolveNetworkReference(reference) {
  const url = new URL(reference);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("Use an HTTPS network URL or a loopback HTTP network URL.");
  }
  const name = decodeURIComponent(url.pathname.split("/").at(-1));
  if (!name || /[/\\]/.test(name)) throw new Error("The network URL must end in a network name.");
  return { name, base: new URL("./", url) };
}

export function selectNetwork(manifest, name) {
  if (!Array.isArray(manifest?.networks)) throw new Error("Missing manifest networks array.");
  const matches = manifest.networks.filter(entry => entry?.name === name);
  if (matches.length !== 1) throw new Error(`Expected one exact manifest entry for "${name}".`);
  const [entry] = matches;
  if (!nonempty(entry.front_man) || !nonempty(entry.hocon)) {
    throw new Error("Manifest entry must declare front_man and hocon.");
  }
  return entry;
}

function assertClosedPolicy(manifest, links, name) {
  if (manifest.peer_policy?.mode !== "closed" || !emptyArray(manifest.allowed_peers) ||
      (manifest.linking?.imports !== undefined && !emptyArray(manifest.linking.imports))) {
    throw new Error("Expected closed peer policy, an empty origin allowlist and no imports.");
  }
  if (links?.version !== 1 || !plain(links.networks) || !Object.hasOwn(links.networks, name) ||
      !emptyObject(links.networks[name])) {
    throw new Error("Expected an empty version 1 link map for the requested network.");
  }
  if (manifest.coded_tools?.bundle) throw new Error("Coded tool bundles are outside this closed graph profile.");
}

function permitsPrivateData(rule) {
  return rule === true ||
    (Array.isArray(rule) && rule.some(key => typeof key === "string")) ||
    (plain(rule) && Object.values(rule).some(target => target === true || typeof target === "string"));
}

export function inspectClosedGraph(manifest, links, graph, entry) {
  assertClosedPolicy(manifest, links, entry.name);
  if (!Array.isArray(graph?.tools) || graph.tools.some(node =>
    !plain(node) || !nonempty(node.name) || (node.tools !== undefined && !Array.isArray(node.tools)))) {
    throw new Error("Expected a graph with named tool definitions and array references.");
  }
  const network = new AgentNetwork(graph, entry.name);
  const nodes = network.config.tools;
  if (nodes.length !== new Set(nodes.map(node => node.name)).size) {
    throw new Error("Duplicate graph node name.");
  }
  if ((network.config.link_slots !== undefined && !emptyObject(network.config.link_slots)) ||
      (network.config.links !== undefined && !emptyObject(network.config.links))) {
    throw new Error("Closed graph cannot declare peer links or link slots.");
  }
  const { errors, externals, mcps } = validateNetwork(network);
  if (errors.length) throw new Error(errors.join(" "));
  if (externals.length || mcps.length) throw new Error("Closed graph cannot reference peers or MCP.");
  if (network.findFrontMan() !== entry.front_man) throw new Error("Manifest front agent does not match the graph.");

  const declared = manifest.actions?.agentTools ?? [];
  if (!Array.isArray(declared) || declared.some(name => !nonempty(name))) {
    throw new Error("Invalid manifest action list.");
  }
  const actions = new Map();
  for (const node of nodes) {
    if (node.class) throw new Error("Closed graph cannot use coded tools.");
    if ([allowedDownstreamSly(node), allowedUpstreamSly(node), allowedFromDownstreamSly(node)].some(permitsPrivateData)) {
      throw new Error("Closed graph cannot share private context.");
    }
    if (!node.toolbox) continue;
    const action = typeof node.toolbox === "string" && node.toolbox.startsWith("website_") && node.toolbox.slice(8);
    if (!action || node.args?.url || !declared.includes(action) || node.tools?.length) {
      throw new Error("Toolbox binding must name a declared local website action.");
    }
    actions.set(node.name, action);
  }

  const agents = nodes.filter(node => !actions.has(node.name)).map(node => {
    if (!nonempty(node.instructions) || !nonempty(node.function?.description)) {
      throw new Error("Expected agent instructions and a function description.");
    }
    checkSchema(node.function.parameters);
    return {
      name: node.name,
      delegates: (node.tools ?? []).filter(ref => !actions.has(ref)),
      actions: (node.tools ?? []).filter(ref => actions.has(ref)).map(ref => actions.get(ref))
    };
  });
  const byName = new Map(agents.map(agent => [agent.name, agent]));
  if (!byName.has(entry.front_man)) throw new Error("Manifest front node must be an agent.");
  const active = new Set();
  const checked = new Set();
  function visit(name) {
    if (active.has(name)) throw new Error("Graph contains a delegation cycle.");
    if (checked.has(name)) return;
    active.add(name);
    for (const child of byName.get(name).delegates) visit(child);
    active.delete(name);
    checked.add(name);
  }
  for (const agent of agents) visit(agent.name);
  return { network, agents };
}

// The supplied reader owns all I/O. Discovery reads only the three JSON artifacts.
export async function inspectClosedNetwork(reference, readJson) {
  const { name, base } = resolveNetworkReference(reference);
  const manifestUrl = new URL("agent-manifest.json", base);
  const manifest = await readJson(manifestUrl);
  const entry = selectNetwork(manifest, name);
  const definitionUrl = new URL(entry.hocon, base);
  if (definitionUrl.origin !== base.origin || !definitionUrl.pathname.startsWith(base.pathname) ||
      /%2f|%5c|%25/i.test(definitionUrl.pathname) ||
      definitionUrl.username || definitionUrl.password || definitionUrl.search || definitionUrl.hash) {
    throw new Error("Graph definition must be inside the published site directory.");
  }
  const linksUrl = new URL("links.json", base);
  const links = await readJson(linksUrl);
  assertClosedPolicy(manifest, links, name);
  const graph = await readJson(definitionUrl);
  const { network, agents } = inspectClosedGraph(manifest, links, graph, entry);
  return {
    network,
    report: {
      name,
      frontAgent: entry.front_man,
      artifacts: { manifest: manifestUrl.href, links: linksUrl.href, definition: definitionUrl.href },
      peerPolicy: "closed",
      agents
    }
  };
}
