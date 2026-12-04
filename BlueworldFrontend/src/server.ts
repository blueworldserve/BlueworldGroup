import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

// Origin of the FastAPI backend (scheme + host + port only). In dev it is plain http, which `https:` alone does not cover.
const API_ORIGIN = (() => {
  const raw = (import.meta.env["VITE_API_BASE_URL"] as string | undefined) ?? "http://localhost:8000";
  try {
    return new URL(raw).origin;
  } catch {
    return raw;
  }
})();

// The content security policy, enforced on every page. Each line says where one kind of resource may come from;
// anything else is refused by the browser, so an injected <script src>, a stray iframe, or a fetch() to a stranger's
// server is blocked even if an attacker finds a way to put HTML on a page.
//
// 'unsafe-inline' stays on script-src for one reason: the server writes small inline scripts into every page
// (the page data and the search-engine structured data), and the CDN keeps the page for 5 minutes. A per-visit
// nonce would be cached and reused, and the inline text changes with every page, so hashes cannot work either.
// Everything else below is strict.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  // Pictures and video are allowed from any https address because the CMS lets editors paste image and video links.
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  // YouTube/Instagram videos, Google/OpenStreetMap maps, and the CMS resume preview (blob: or the API).
  `frame-src 'self' blob: ${API_ORIGIN} https://www.youtube.com https://www.youtube-nocookie.com https://www.instagram.com https://www.google.com https://maps.google.com https://www.openstreetmap.org`,
  // Data requests may only go to this site and the API.
  `connect-src 'self' ${API_ORIGIN}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

// Sent with every page. The API sets its own headers; this covers the website itself.
const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=15552000",
  "content-security-policy": CSP,
};

// Public pages are the same for every visitor and already contain the CMS content, so a CDN may keep the
// rendered HTML for 5 minutes and rebuild it quietly in the background. The server then renders a page once
// per few minutes, not once per visitor. The CMS (/admin) is never kept.
function cacheHeader(request: Request, response: Response): string | null {
  if (response.headers.has("cache-control")) return null;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) return null;
  if (new URL(request.url).pathname.startsWith("/admin")) return "private, no-store";
  if (request.method === "GET" && response.status === 200) {
    return "public, max-age=0, s-maxage=300, stale-while-revalidate=600";
  }
  return null;
}

function withSecurityHeaders(response: Response, request?: Request): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!headers.has(name)) headers.set(name, value);
  const cache = request ? cacheHeader(request, response) : null;
  if (cache) headers.set("cache-control", cache);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"}, try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        }),
      );
    }
  },
};
