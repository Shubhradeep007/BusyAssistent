import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleApiRequest, MAX_MESSAGES_LOG } from "./src/app-core.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.join(__dirname, ".env"));

function readLocalDb() {
  try {
    if (!fs.existsSync(STATE_FILE)) return { state: null, messages: [] };
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { state: null, messages: [] };
  }
}

function writeLocalDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(db, null, 2), "utf8");
}

const localStore = {
  isPersistent: true,
  async getState() {
    return readLocalDb().state || null;
  },
  async setState(nextState) {
    const db = readLocalDb();
    db.state = nextState;
    writeLocalDb(db);
  },
  async getMessages() {
    const db = readLocalDb();
    return Array.isArray(db.messages) ? db.messages : [];
  },
  async addMessage(record) {
    const db = readLocalDb();
    const list = Array.isArray(db.messages) ? db.messages : [];
    db.messages = [record, ...list].slice(0, MAX_MESSAGES_LOG);
    writeLocalDb(db);
    const shortMsg = record.message ? record.message.slice(0, 100) : "(voice recording)";
    console.log(
      `[CALL MESSAGE] From: ${record.callerName} (${record.callerPhone || "no number"}) | Urgency: ${record.urgency} | Delivered: ${record.deliveredTo?.join(", ") || "local-log-only"} | "${shortMsg}"`
    );
  },
};

function resolveStaticPath(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0]);
  if (clean === "/") return path.join(PUBLIC_DIR, "index.html");
  if (clean === "/admin" || clean === "/admin/") return path.join(PUBLIC_DIR, "admin.html");
  const candidate = path.normalize(path.join(PUBLIC_DIR, clean));
  if (!candidate.startsWith(PUBLIC_DIR)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  if (!path.extname(candidate) && fs.existsSync(`${candidate}.html`)) return `${candidate}.html`;
  return null;
}

const PORT = Number(process.env.PORT) || 8787;

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || `127.0.0.1:${PORT}`;
    const fullUrl = `http://${host}${req.url || "/"}`;
    const parsedUrl = new URL(fullUrl);

    if (parsedUrl.pathname.startsWith("/api/")) {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      }

      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const bodyBuffer = Buffer.concat(chunks);
      const hasBody = !["GET", "HEAD"].includes(req.method || "GET") && bodyBuffer.length > 0;

      const webRequest = new Request(fullUrl, {
        method: req.method || "GET",
        headers,
        body: hasBody ? bodyBuffer : undefined,
      });

      const webResponse = await handleApiRequest(webRequest, process.env, localStore, {
        isLocalDev: true,
      });

      res.statusCode = webResponse.status;
      webResponse.headers.forEach((value, key) => res.setHeader(key, value));
      const respBuf = Buffer.from(await webResponse.arrayBuffer());
      res.end(respBuf);
      return;
    }

    const filePath = resolveStaticPath(parsedUrl.pathname);
    if (!filePath) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache");
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error("[SERVER ERROR]", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Internal server error" }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  const channels = [
    process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID ? "Telegram" : null,
    process.env.NTFY_TOPIC ? "ntfy" : null,
    process.env.DISCORD_WEBHOOK_URL ? "Discord" : null,
  ].filter(Boolean);

  console.log(`\nBusy Call Assistant running locally:`);
  console.log(`  Caller page : http://127.0.0.1:${PORT}/?from=+919876543210`);
  console.log(`  Owner panel : http://127.0.0.1:${PORT}/admin`);
  console.log(`  Alerts      : ${channels.length ? channels.join(", ") : "None yet (saving to data/state.json)"}`);
  console.log(`  AI extras   : Groq=${Boolean(process.env.GROQ_API_KEY)} | Gemini=${Boolean(process.env.GEMINI_API_KEY)}\n`);
});
