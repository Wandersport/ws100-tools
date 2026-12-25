import { boot } from "./runtime/index.js";

const status = document.querySelector("#assistant-status");
const mount = document.querySelector("#agent-app");
const initialSlots = mount?.innerHTML || "";
let connecting = false;

async function connectChat() {
  if (connecting) return;
  connecting = true;
  status.textContent = "Connecting local runtime…";
  if (mount) mount.innerHTML = initialSlots;
  try {
    const { engine } = await boot("#agent-app", {
      originUrl: new URL("./", import.meta.url).href,
      sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href
    });
    const chatInput = mount?.querySelector("#ns-input");
    if (chatInput && !chatInput.getAttribute("aria-label")) {
      chatInput.setAttribute("aria-label", "Message to the agents");
    }
    const agentsAside = mount?.querySelector(".ns-agents");
    if (agentsAside && !agentsAside.getAttribute("aria-label")) {
      agentsAside.setAttribute("aria-label", "Assistant agents");
    }
    status.textContent = engine.byokKey
      ? "Model settings loaded. Chat uses your selected provider when you send."
      : "Optional chat ready. Add a provider key in AI model settings to use it.";
  } catch (error) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry chat setup";
    retry.addEventListener("click", () => { connectChat(); });
    status.replaceChildren(document.createTextNode("Chat setup failed: " + error.message + " "), retry);
  } finally {
    connecting = false;
  }
}

await connectChat();
