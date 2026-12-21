import { capabilities } from "./network.js";
export function registerActions(actions) {
  for (const [name,cap] of Object.entries(capabilities)) {
    actions.register({name,description:cap.description,inputSchema:cap.schema,effect:cap.effect,execute:cap.execute});
  }
}
