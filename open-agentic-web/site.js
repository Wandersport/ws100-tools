import { boot } from "./runtime/index.js";
try {
  const {engine}=await boot("#agent-app",{originUrl:new URL("./",import.meta.url).href,sandboxWorkerUrl:new URL("./runtime/sandbox-worker.js",import.meta.url).href});
  document.querySelector("#assistant-status").textContent=engine.byokKey ? "Model settings loaded. Chat uses your selected provider when you send." : "Optional chat ready. Add a provider key in AI model settings to use it.";
} catch(error) {
  document.querySelector("#assistant-status").textContent="Chat setup failed: "+error.message;
}
