// Cetus Remote relay.
//
// A Mac connects as the *server* of a room (one Durable Object per server id)
// and phones connect as *clients*. The relay only shuttles bytes: everything a
// phone and the Mac say to each other is a Noise_NK session negotiated end to
// end (see backend/src/remote_secure.rs), so the relay never sees plaintext and
// can't impersonate the Mac — the phone pins the Mac's static key from the QR.
//
// Wire format between relay and the Mac (binary frames):
//   [kind:u8][client id:16 bytes][payload…]
//   kind 1 = client opened, 2 = data, 3 = client closed
// Clients just exchange raw binary payloads.
//
// Push: `POST /v1/push?sid=…` (bearer = the room key) asks the relay to wake a
// paired iPhone through APNs. The Mac encrypts the notification's text with a
// key only it and that phone hold (see backend/src/remote_push.rs); the relay
// adds a generic fallback alert and never sees what the notification says.

interface Env {
  ROOM: DurableObjectNamespace;
  /** APNs auth key (.p8 PEM contents), its key id and the Apple team id.
   *  Topic-specific keys cover one environment, so sandbox (debug builds)
   *  can have its own; it falls back to APNS_KEY. */
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_SANDBOX_KEY?: string;
  APNS_SANDBOX_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  /** The iOS app's bundle id. */
  APNS_TOPIC?: string;
  /** The same for RSI Anything (github.com/williamjinq/rsi-anything), which shares this relay. */
  OWNER_APNS_KEY?: string;
  OWNER_APNS_KEY_ID?: string;
  OWNER_APNS_SANDBOX_KEY?: string;
  OWNER_APNS_SANDBOX_KEY_ID?: string;
  OWNER_APNS_TOPIC?: string;
}

const OPEN = 1;
const DATA = 2;
const CLOSE = 3;
const CID_LEN = 16;
const MAX_FRAME = 1 << 20;
/** Close code a client sees when its Mac isn't connected. */
const MAC_OFFLINE = 4404;
const BAD_KEY = 4403;

const SID_RE = /^[0-9a-f]{32}$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response("cetus relay ok\n", {
        headers: { "content-type": "text/plain" },
      });
    }
    if (url.pathname === "/v1/push") {
      if (request.method !== "POST") return new Response("method not allowed", { status: 405 });
      const sid = url.searchParams.get("sid") ?? "";
      if (!SID_RE.test(sid)) return new Response("bad sid", { status: 400 });
      return env.ROOM.get(env.ROOM.idFromName(sid)).fetch(request);
    }
    const role =
      url.pathname === "/v1/server"
        ? "server"
        : url.pathname === "/v1/client"
          ? "client"
          : null;
    if (!role) return new Response("not found", { status: 404 });
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const sid = url.searchParams.get("sid") ?? "";
    if (!SID_RE.test(sid)) return new Response("bad sid", { status: 400 });
    const stub = env.ROOM.get(env.ROOM.idFromName(sid));
    return stub.fetch(request);
  },
};

type Attachment = { role: "server" } | { role: "client"; cid: string };

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function unhex(s: string): Uint8Array {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return hex(new Uint8Array(d));
}

function frame(kind: number, cid: string, payload?: ArrayBuffer | Uint8Array): Uint8Array {
  const body = payload ? new Uint8Array(payload) : new Uint8Array(0);
  const out = new Uint8Array(1 + CID_LEN + body.length);
  out[0] = kind;
  out.set(unhex(cid), 1);
  out.set(body, 1 + CID_LEN);
  return out;
}

function toBytes(msg: string | ArrayBuffer): Uint8Array {
  return typeof msg === "string" ? new TextEncoder().encode(msg) : new Uint8Array(msg);
}

export class Room implements DurableObject {
  /** Push send times in the last minute (rate limit). */
  private pushTimes: number[] = [];

  constructor(
    private state: DurableObjectState,
    private env: Env,
  ) {}

  /** The live Mac socket. A replaced one lingers in the list while closing. */
  private server(except?: WebSocket): WebSocket | undefined {
    return this.state
      .getWebSockets("server")
      .filter((s) => s !== except && s.readyState === WebSocket.OPEN)
      .at(-1);
  }

  private client(cid: string): WebSocket | undefined {
    return this.state.getWebSockets(`c:${cid}`)[0];
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/v1/push") return this.push(request);
    // Only from apnsJwt(): the worker never passes this path on.
    if (url.pathname === JWT_PATH) return this.sharedJwt(url.searchParams.get("kid") ?? "");
    const pair = new WebSocketPair();
    const [outer, inner] = [pair[0], pair[1]];

    if (url.pathname === "/v1/server") {
      // The first Mac to claim a room fixes its key (trust on first use). A
      // stranger can't take over a claimed room, and even an unclaimed one
      // gets nothing: phones verify the Mac's Noise static key end to end.
      const key = url.searchParams.get("key") ?? "";
      if (key.length < 32) return new Response("bad key", { status: 400 });
      const keyHash = await sha256Hex(key);
      const stored = await this.state.storage.get<string>("keyHash");
      if (stored && stored !== keyHash) {
        this.state.acceptWebSocket(inner, ["rejected"]);
        inner.close(BAD_KEY, "room claimed by another key");
        return new Response(null, { status: 101, webSocket: outer });
      }
      if (!stored) await this.state.storage.put("keyHash", keyHash);
      // One Mac per room: a reconnect replaces the stale socket.
      for (const old of this.state.getWebSockets("server")) {
        try {
          old.close(1012, "replaced");
        } catch {}
      }
      this.state.acceptWebSocket(inner, ["server"]);
      inner.serializeAttachment({ role: "server" } satisfies Attachment);
      // Clients that were waiting on the old socket are gone from its view;
      // drop them so they reconnect and re-handshake.
      for (const ws of this.state.getWebSockets()) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.role === "client") {
          try {
            ws.close(1012, "mac reconnected");
          } catch {}
        }
      }
      return new Response(null, { status: 101, webSocket: outer });
    }

    // Client.
    const server = this.server();
    const cid = hex(crypto.getRandomValues(new Uint8Array(CID_LEN)));
    this.state.acceptWebSocket(inner, ["client", `c:${cid}`]);
    inner.serializeAttachment({ role: "client", cid } satisfies Attachment);
    if (!server) {
      inner.close(MAC_OFFLINE, "mac offline");
    } else {
      server.send(frame(OPEN, cid));
    }
    return new Response(null, { status: 101, webSocket: outer });
  }

  /** Only the Mac that claimed this room may push to its phones. */
  private async push(request: Request): Promise<Response> {
    const auth = request.headers.get("authorization") ?? "";
    const key = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const stored = await this.state.storage.get<string>("keyHash");
    if (key.length < 32 || !stored || stored !== (await sha256Hex(key))) {
      return json({ error: "forbidden" }, 403);
    }
    const now = Date.now();
    this.pushTimes = this.pushTimes.filter((t) => now - t < 60_000);
    if (this.pushTimes.length >= PUSH_PER_MINUTE) return json({ error: "rate limited" }, 429);
    let body: PushRequest;
    try {
      body = (await request.json()) as PushRequest;
    } catch {
      return json({ error: "bad json" }, 400);
    }
    const err = validatePush(body);
    if (err) return json({ error: err }, 400);
    this.pushTimes.push(now);
    const res = await sendApns(this.env, body);
    return json(res, res.status === 200 ? 200 : 502);
  }

  /** In the one room named JWT_ROOM: the token every other room signs pushes with. */
  private sharedJwt(kid: string): Promise<Response> {
    return this.state.blockConcurrencyWhile(async () => {
      const stored = await this.state.storage.get<Jwt>(`jwt:${kid}`);
      if (stored && Date.now() - stored.at < JWT_LIFE) return json(stored);
      const key = apnsKeys(this.env).find((k) => k.kid === kid);
      if (!key) return json({ error: "unknown key" }, 404);
      const fresh = { token: await signJwt(this.env, key), at: Date.now() };
      await this.state.storage.put(`jwt:${kid}`, fresh);
      return json(fresh);
    });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a) return;
    const bytes = toBytes(message);
    if (bytes.length > MAX_FRAME) {
      ws.close(1009, "frame too large");
      return;
    }
    if (a.role === "client") {
      const server = this.server();
      if (!server) {
        ws.close(MAC_OFFLINE, "mac offline");
        return;
      }
      server.send(frame(DATA, a.cid, bytes));
      return;
    }
    // From the Mac: route by client id.
    if (bytes.length < 1 + CID_LEN) return;
    const kind = bytes[0];
    const cid = hex(bytes.subarray(1, 1 + CID_LEN));
    const client = this.client(cid);
    if (!client) {
      if (kind === DATA) ws.send(frame(CLOSE, cid));
      return;
    }
    if (kind === DATA) client.send(bytes.subarray(1 + CID_LEN));
    else if (kind === CLOSE) client.close(1000, "closed by mac");
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.closed(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {}
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.closed(ws);
  }

  private closed(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a) return;
    if (a.role === "client") {
      this.server()?.send(frame(CLOSE, a.cid));
    } else if (a.role === "server" && !this.server(ws)) {
      // Mac gone: tell every phone so it can show "Mac offline" and retry.
      for (const c of this.state.getWebSockets("client")) {
        try {
          c.close(MAC_OFFLINE, "mac offline");
        } catch {}
      }
    }
  }
}

// ── APNs ────────────────────────────────────────────────────────────────────

const PUSH_PER_MINUTE = 120;
const CATEGORIES = ["CETUS_APPROVAL", "CETUS_QUESTION", "CETUS_DONE", "OWNER_REVIEW"] as const;
type Category = (typeof CATEGORIES)[number];

interface PushRequest {
  /** Which iOS app to notify. Cetus when absent. */
  app?: "owner";
  /** APNs device token, hex. */
  token: string;
  env: "sandbox" | "production";
  category: Category;
  /** base64(nonce ‖ ciphertext ‖ tag), ChaCha20-Poly1305 with the phone's key. */
  e: string;
  /** Room id, so the phone knows which Mac's key opens `e`. */
  sid: string;
  /** Optional: replaces an earlier notification with the same id. */
  collapseId?: string;
}

function validatePush(b: PushRequest): string | null {
  if (!b || typeof b !== "object") return "bad body";
  if (typeof b.token !== "string" || !/^[0-9a-f]{32,200}$/i.test(b.token)) return "bad token";
  if (b.env !== "sandbox" && b.env !== "production") return "bad env";
  if (b.app !== undefined && b.app !== "owner") return "bad app";
  if (!CATEGORIES.includes(b.category) || b.category.startsWith("OWNER_") !== (b.app === "owner")) {
    return "bad category";
  }
  if (typeof b.e !== "string" || b.e.length > 3000 || !/^[A-Za-z0-9+/=]+$/.test(b.e)) return "bad e";
  if (typeof b.sid !== "string" || !SID_RE.test(b.sid)) return "bad sid";
  if (b.collapseId !== undefined && (typeof b.collapseId !== "string" || b.collapseId.length > 64)) {
    return "bad collapseId";
  }
  return null;
}

/** Shown when the phone can't decrypt (e.g. it forgot this Mac). */
const FALLBACK: Record<Category, { title: string; body: string }> = {
  CETUS_APPROVAL: { title: "Cetus", body: "An agent is waiting for your approval." },
  CETUS_QUESTION: { title: "Cetus", body: "An agent has a question for you." },
  CETUS_DONE: { title: "Cetus", body: "A task finished." },
  OWNER_REVIEW: { title: "RSI Anything", body: "Something needs your review." },
};

type Jwt = { token: string; at: number };

// APNs accepts a token for an hour, and refuses pushes (429
// TooManyProviderTokenUpdates) when a key's token changes more than every 20
// minutes. Rooms run in many isolates, so one room signs for all of them.
const JWT_LIFE = 40 * 60_000;
const JWT_ROOM = "apns-jwt";
const JWT_PATH = "/apns-jwt";
const cachedJwt = new Map<string, Jwt>();

/** The APNs settings of the app a push is for. */
function apnsFor(env: Env, app: PushRequest["app"]): Env {
  if (app !== "owner") return env;
  return {
    ...env,
    APNS_KEY: env.OWNER_APNS_KEY,
    APNS_KEY_ID: env.OWNER_APNS_KEY_ID,
    APNS_SANDBOX_KEY: env.OWNER_APNS_SANDBOX_KEY,
    APNS_SANDBOX_KEY_ID: env.OWNER_APNS_SANDBOX_KEY_ID,
    APNS_TOPIC: env.OWNER_APNS_TOPIC,
  };
}

function apnsKey(env: Env, which: PushRequest["env"]): { pem: string; kid: string } | null {
  if (which === "sandbox" && env.APNS_SANDBOX_KEY && env.APNS_SANDBOX_KEY_ID) {
    return { pem: env.APNS_SANDBOX_KEY, kid: env.APNS_SANDBOX_KEY_ID };
  }
  return env.APNS_KEY && env.APNS_KEY_ID ? { pem: env.APNS_KEY, kid: env.APNS_KEY_ID } : null;
}

/** Every key this relay has, for both apps. */
function apnsKeys(env: Env): { pem: string; kid: string }[] {
  return [env, apnsFor(env, "owner")].flatMap((e) =>
    (["sandbox", "production"] as const).flatMap((which) => apnsKey(e, which) ?? []),
  );
}

async function apnsJwt(env: Env, k: { pem: string; kid: string }): Promise<string> {
  const hit = cachedJwt.get(k.kid);
  if (hit && Date.now() - hit.at < JWT_LIFE) return hit.token;
  let jwt: Jwt;
  try {
    const res = await env.ROOM.get(env.ROOM.idFromName(JWT_ROOM)).fetch(
      `https://relay${JWT_PATH}?kid=${encodeURIComponent(k.kid)}`,
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    jwt = (await res.json()) as Jwt;
  } catch (e) {
    // Better our own token than no push.
    console.error("no shared APNs token:", e);
    jwt = { token: await signJwt(env, k), at: Date.now() };
  }
  cachedJwt.set(k.kid, jwt);
  return jwt.token;
}

async function signJwt(env: Env, k: { pem: string; kid: string }): Promise<string> {
  const pem = k.pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const b64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const iat = Math.floor(Date.now() / 1000);
  const head = `${enc({ alg: "ES256", kid: k.kid })}.${enc({ iss: env.APNS_TEAM_ID, iat })}`;
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(head),
  );
  return `${head}.${b64url(new Uint8Array(sig))}`;
}

async function sendApns(
  env: Env,
  b: PushRequest,
): Promise<{ status: number; reason?: string }> {
  env = apnsFor(env, b.app);
  const key = apnsKey(env, b.env);
  if (!key || !env.APNS_TEAM_ID || !env.APNS_TOPIC) {
    return { status: 503, reason: "push not configured" };
  }
  const urgent = b.category !== "CETUS_DONE";
  const payload = {
    aps: {
      alert: FALLBACK[b.category],
      sound: "default",
      category: b.category,
      "mutable-content": 1,
      "interruption-level": urgent ? "time-sensitive" : "active",
    },
    sid: b.sid,
    e: b.e,
  };
  // Apple ties a connection to the key first used on it (UnrelatedKeyIdInToken),
  // and fetch() reuses connections. Its other port keeps the two apps apart.
  const port = b.app === "owner" ? 2197 : 443;
  const host = `${b.env === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com"}:${port}`;
  const headers: Record<string, string> = {
    authorization: `bearer ${await apnsJwt(env, key)}`,
    "apns-topic": env.APNS_TOPIC,
    "apns-push-type": "alert",
    "apns-priority": "10",
    "apns-expiration": String(Math.floor(Date.now() / 1000) + 24 * 3600),
    "content-type": "application/json",
  };
  if (b.collapseId) headers["apns-collapse-id"] = b.collapseId;
  try {
    const res = await fetch(`https://${host}/3/device/${b.token}`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (res.status === 200) return { status: 200 };
    let reason: string | undefined;
    try {
      reason = ((await res.json()) as { reason?: string }).reason;
    } catch {}
    if (res.status === 403 && reason === "ExpiredProviderToken") cachedJwt.delete(key.kid);
    return { status: res.status, reason };
  } catch (e) {
    return { status: 599, reason: String(e) };
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
