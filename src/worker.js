import { handleApiRequest, MAX_MESSAGES_LOG } from "./app-core.js";

// Fallback in-memory store when KV namespace isn't bound yet.
let memoryState = null;
let memoryMessages = [];

function createStore(env) {
  const kv = env.CALL_STATE;
  if (kv && typeof kv.get === "function" && typeof kv.put === "function") {
    return {
      isPersistent: true,
      async getState() {
        const raw = await kv.get("busy_state", "json");
        return raw || null;
      },
      async setState(nextState) {
        await kv.put("busy_state", JSON.stringify(nextState));
      },
      async getMessages() {
        const raw = await kv.get("recent_messages", "json");
        return Array.isArray(raw) ? raw : [];
      },
      async addMessage(record) {
        const existing = (await kv.get("recent_messages", "json")) || [];
        const updated = [record, ...existing].slice(0, MAX_MESSAGES_LOG);
        await kv.put("recent_messages", JSON.stringify(updated));
      },
    };
  }

  return {
    isPersistent: false,
    async getState() {
      return memoryState;
    },
    async setState(nextState) {
      memoryState = nextState;
    },
    async getMessages() {
      return memoryMessages;
    },
    async addMessage(record) {
      memoryMessages = [record, ...memoryMessages].slice(0, MAX_MESSAGES_LOG);
    },
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const store = createStore(env);
      return handleApiRequest(request, env, store, { isLocalDev: false });
    }
    return env.ASSETS.fetch(request);
  },
};
