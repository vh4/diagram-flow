import { Agent as HttpAgent, request as httpRequest, type IncomingMessage } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { Readable } from "node:stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

// Fresh connections keep the proxy healthy when the API process restarts.
const httpAgent = new HttpAgent({ keepAlive: false });
const httpsAgent = new HttpsAgent({ keepAlive: false });

function apiTarget(): URL {
  const raw = process.env.API_INTERNAL_URL?.trim() || "http://localhost:4000";
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:") return url;
  } catch {
    // Fall back to the local API below.
  }
  return new URL("http://localhost:4000");
}

function gatewayError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function forwardRequestHeaders(request: Request, body: Buffer | null): Record<string, string> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === "host" || lower === "content-length") return;
    headers[lower] = value;
  });
  if (body !== null) headers["content-length"] = String(body.length);
  return headers;
}

function forwardResponseHeaders(upstream: IncomingMessage): Headers {
  const headers = new Headers();
  for (let index = 0; index < upstream.rawHeaders.length; index += 2) {
    const name = upstream.rawHeaders[index];
    const value = upstream.rawHeaders[index + 1];
    const lower = name.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === "content-length") continue;
    try {
      headers.append(name, value);
    } catch {
      // Ignore malformed upstream headers.
    }
  }
  return headers;
}

function proxy(request: Request): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const target = apiTarget();
  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";

  return (async () => {
    const body = hasBody ? Buffer.from(await request.arrayBuffer()) : null;
    const targetPath = `${target.pathname.replace(/\/+$/, "")}${incomingUrl.pathname}${incomingUrl.search}`;
    const transport = target.protocol === "https:" ? httpsRequest : httpRequest;

    return new Promise<Response>((resolve) => {
      let settled = false;
      const finish = (response: Response): void => {
        if (settled) return;
        settled = true;
        resolve(response);
      };

      const upstream = transport({
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        method,
        path: targetPath,
        headers: forwardRequestHeaders(request, body),
        agent: target.protocol === "https:" ? httpsAgent : httpAgent,
      });

      function onAbort(): void {
        upstream.destroy();
      }

      request.signal.addEventListener("abort", onAbort, { once: true });
      upstream.on("close", () => {
        request.signal.removeEventListener("abort", onAbort);
      });
      upstream.on("error", (error: NodeJS.ErrnoException) => {
        const refused = error.code === "ECONNREFUSED" || error.code === "ENOTFOUND";
        finish(
          gatewayError(
            503,
            "SERVICE_UNAVAILABLE",
            refused
              ? "The API server is unavailable. Make sure it is running, then try again."
              : "The API server closed the connection. Try again.",
          ),
        );
      });

      upstream.on("response", (upstreamRes) => {
        const status = upstreamRes.statusCode ?? 502;
        const headers = forwardResponseHeaders(upstreamRes);
        if (
          method === "HEAD" ||
          status === 204 ||
          status === 205 ||
          status === 304 ||
          upstreamRes.readableEnded
        ) {
          upstreamRes.resume();
          finish(new Response(null, { status, headers }));
          return;
        }
        const stream = Readable.toWeb(upstreamRes as Readable) as ReadableStream<Uint8Array>;
        finish(new Response(stream, { status, headers }));
      });

      upstream.end(body ?? undefined);
    });
  })();
}

export async function GET(request: Request): Promise<Response> {
  return proxy(request);
}

export async function HEAD(request: Request): Promise<Response> {
  return proxy(request);
}

export async function POST(request: Request): Promise<Response> {
  return proxy(request);
}

export async function PUT(request: Request): Promise<Response> {
  return proxy(request);
}

export async function PATCH(request: Request): Promise<Response> {
  return proxy(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return proxy(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return proxy(request);
}
