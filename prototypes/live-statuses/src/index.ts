// PROTOTYPE — throwaway (PRD-20). One room per organisation; pages hold hibernating
// WebSockets; the server publishes events into a room; health checks are fetches.
import { DurableObject } from 'cloudflare:workers';

interface Env {
  ROOM: DurableObjectNamespace<Room>;
  PUBLISH_KEY: string;
}

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // the page's keepalive is answered by the runtime without waking the object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Send one event to every page open on this organisation; returns how many got it. */
  publish(event: unknown): number {
    const data = JSON.stringify(event);
    const sockets = this.ctx.getWebSockets();
    console.log(`pub ${sockets.length}`);
    for (const ws of sockets) {
      try {
        ws.send(data);
      } catch {
        /* a socket closing under us — the close handler cleans up */
      }
    }
    return sockets.length;
  }

  async webSocketMessage(): Promise<void> {
    /* pages send nothing but the keepalive, which never reaches here */
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      /* already closed by the runtime */
    }
  }
}

/* The real upgrade checks the session cookie; this spends the same CPU on an ES256 verify. */
let verifyKey: CryptoKey | null = null;
async function simulateSessionCheck(token: string): Promise<void> {
  if (!verifyKey) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    verifyKey = pair.publicKey;
  }
  const signature = new Uint8Array(64);
  crypto.getRandomValues(signature);
  await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, signature, new TextEncoder().encode(token));
}

const ORG = /^[a-z0-9-]{1,40}$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/live') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426 });
      const org = url.searchParams.get('org') ?? '';
      if (!ORG.test(org)) return new Response('bad org', { status: 400 });
      await simulateSessionCheck(url.searchParams.get('t') ?? 'header.payload');
      return env.ROOM.getByName(org).fetch(request);
    }

    if (request.headers.get('x-proto-key') !== env.PUBLISH_KEY) return new Response('no', { status: 403 });

    if (url.pathname === '/publish' && request.method === 'POST') {
      const events = (await request.json()) as { org: string; e: unknown }[];
      const counts = await Promise.all(events.map((ev) => env.ROOM.getByName(ev.org).publish(ev.e)));
      return Response.json({ n: counts.length, delivered: counts.reduce((a, b) => a + b, 0) });
    }

    if (url.pathname === '/check' && request.method === 'POST') {
      const { targets } = (await request.json()) as { targets: string[] };
      const started = Date.now();
      const results = await Promise.all(
        targets.map(async (target) => {
          const t0 = Date.now();
          try {
            const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
            await res.arrayBuffer();
            return { ok: res.ok, ms: Date.now() - t0 };
          } catch {
            return { ok: false, ms: Date.now() - t0 };
          }
        }),
      );
      return Response.json({ wallMs: Date.now() - started, ok: results.filter((r) => r.ok).length, ms: results.map((r) => r.ms) });
    }

    return new Response('not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
