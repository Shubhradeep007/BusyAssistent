import assert from "node:assert/strict";
import { handleApiRequest } from "../src/app-core.js";

function createMemoryStore() {
  let state = null;
  let messages = [];
  return {
    isPersistent: false,
    async getState() {
      return state;
    },
    async setState(s) {
      state = s;
    },
    async getMessages() {
      return messages;
    },
    async addMessage(m) {
      messages = [m, ...messages];
    },
  };
}

async function runTests() {
  const store = createMemoryStore();
  const baseEnv = {
    OWNER_NAME: "TestUser",
    DEFAULT_BUSY: "true",
    ADMIN_TOKEN: "super-secret-token",
    MAX_AUDIO_MB: "1",
  };

  // 1. Public status must not leak secrets
  {
    const req = new Request("https://example.com/api/status");
    const res = await handleApiRequest(req, baseEnv, store, { isLocalDev: false });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.busy, true);
    assert.equal(data.ownerName, "TestUser");
    assert.equal("ADMIN_TOKEN" in data, false);
    console.log("PASS: GET /api/status");
  }

  // 2. Production fail-closed when ADMIN_TOKEN missing
  {
    const req = new Request("https://example.com/api/busy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ busy: false }),
    });
    const res = await handleApiRequest(req, { OWNER_NAME: "X" }, store, { isLocalDev: false });
    assert.equal(res.status, 503);
    console.log("PASS: /api/busy fails closed without ADMIN_TOKEN in production");
  }

  // 3. Reject invalid token with 401
  {
    const req = new Request("https://example.com/api/busy", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token",
      },
      body: JSON.stringify({ busy: false }),
    });
    const res = await handleApiRequest(req, baseEnv, store, { isLocalDev: false });
    assert.equal(res.status, 401);
    console.log("PASS: /api/busy rejects invalid token");
  }

  // 4. Valid token toggles Busy Mode OFF then ON
  {
    const req = new Request("https://example.com/api/busy", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer super-secret-token",
      },
      body: JSON.stringify({ busy: false, source: "macrodroid" }),
    });
    const res = await handleApiRequest(req, baseEnv, store, { isLocalDev: false });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.busy, false);

    const statusRes = await handleApiRequest(
      new Request("https://example.com/api/status"),
      baseEnv,
      store,
      { isLocalDev: false }
    );
    const statusData = await statusRes.json();
    assert.equal(statusData.busy, false);
    console.log("PASS: /api/busy updates state with valid token");
  }

  // 5. Reject empty message
  {
    const req = new Request("https://example.com/api/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callerName: "A", transcript: "   " }),
    });
    const res = await handleApiRequest(req, baseEnv, store, { isLocalDev: false });
    assert.equal(res.status, 400);
    console.log("PASS: /api/message rejects empty payload");
  }

  // 6. Reject disallowed audio MIME type
  {
    const form = new FormData();
    form.append("callerPhone", "+919999999999");
    form.append("audio", new Blob(["fake"], { type: "application/x-msdownload" }), "bad.exe");
    const req = new Request("https://example.com/api/message", {
      method: "POST",
      body: form,
    });
    const res = await handleApiRequest(req, baseEnv, store, { isLocalDev: false });
    assert.equal(res.status, 415);
    console.log("PASS: /api/message rejects disallowed upload MIME");
  }

  // 7. Forward JSON + audio message to mocked Telegram, ntfy, Discord & verify HTML escaping
  {
    const calls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || "GET", body: init.body, headers: init.headers });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      const env = {
        ...baseEnv,
        TELEGRAM_BOT_TOKEN: "123:ABC",
        TELEGRAM_CHAT_ID: "987654321",
        NTFY_TOPIC: "secret-topic-test",
        DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/test/hook",
      };

      const form = new FormData();
      form.append("callerName", "<script>alert(1)</script>");
      form.append("callerPhone", "+91 98765 43210");
      form.append("transcript", "Need urgent callback & invoice check");
      form.append("urgency", "HIGH");
      form.append("audio", new Blob(["OggS"], { type: "audio/ogg" }), "msg.ogg");

      const req = new Request("https://example.com/api/message", {
        method: "POST",
        body: form,
      });
      const res = await handleApiRequest(req, env, store, { isLocalDev: false });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.deepEqual(data.deliveredTo.sort(), ["discord", "ntfy", "telegram"]);

      const tgTextCall = calls.find((c) => c.url.endsWith("/sendMessage"));
      assert.ok(tgTextCall, "Expected Telegram sendMessage call");
      const tgPayload = JSON.parse(tgTextCall.body);
      assert.ok(tgPayload.text.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "Telegram HTML must be escaped");
      assert.ok(tgPayload.text.includes("&amp; invoice"), "Ampersand must be escaped");

      const tgAudioCall = calls.find((c) => c.url.endsWith("/sendAudio"));
      assert.ok(tgAudioCall, "Expected Telegram sendAudio call");

      const ntfyCall = calls.find((c) => c.url.includes("ntfy.sh"));
      assert.ok(ntfyCall, "Expected ntfy call");
      assert.equal(ntfyCall.headers.Priority, "5");
      assert.equal(ntfyCall.headers.Actions, "view, Call Back, tel:+919876543210");

      const discordCall = calls.find((c) => c.url.includes("discord.com"));
      assert.ok(discordCall, "Expected Discord webhook call");
      console.log("PASS: /api/message forwards safely to Telegram (+audio), ntfy, and Discord");
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  // 8. Telegram webhook enforces secret and owner chat_id
  {
    const env = {
      ...baseEnv,
      TELEGRAM_BOT_TOKEN: "123:ABC",
      TELEGRAM_CHAT_ID: "555",
      TELEGRAM_WEBHOOK_SECRET: "wh-secret",
    };

    const badReq = new Request("https://example.com/api/telegram/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wrong" },
      body: JSON.stringify({ message: { chat: { id: 555 }, text: "/busy" } }),
    });
    assert.equal((await handleApiRequest(badReq, env, store)).status, 401);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
    try {
      // Stranger chat_id cannot toggle busy mode
      const strangerReq = new Request("https://example.com/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wh-secret" },
        body: JSON.stringify({ message: { chat: { id: 999 }, text: "/busy" } }),
      });
      await handleApiRequest(strangerReq, env, store);
      assert.equal((await store.getState()).busy, false);

      // Owner chat_id CAN toggle busy mode
      const ownerReq = new Request("https://example.com/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": "wh-secret" },
        body: JSON.stringify({ message: { chat: { id: 555 }, text: "/busy" } }),
      });
      await handleApiRequest(ownerReq, env, store);
      assert.equal((await store.getState()).busy, true);
      console.log("PASS: /api/telegram/webhook validates secret and chat_id");
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  console.log("\nAll smoke tests passed!");
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
