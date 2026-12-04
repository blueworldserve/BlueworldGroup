/**
 * Loads the public CMS content for route loaders (server side first).
 *
 * The server asks the API for /cms/bootstrap once every 30 seconds and shares the answer between
 * visitors, so every page can be rendered with its real content already inside the HTML that
 * Google, Bing and AI crawlers download. If the API is down the loaders get null and the page
 * falls back to the normal loading behaviour (the failure is only remembered for 5 seconds).
 */
import type { QueryClient } from "@tanstack/react-query";
import { API_BASE_URL, ENDPOINTS } from "@/lib/api";
import { readyCmsState, stateFromBundle, type CmsState } from "@/lib/cms-store";
import type { CmsPage } from "@/lib/types";

export type Bootstrap = Record<string, unknown>;

const OK_MS = 30_000;
const FAIL_MS = 5_000;
const TIMEOUT_MS = 4_000;

let cached: { at: number; ttl: number; promise: Promise<Bootstrap | null> } | null = null;

async function fetchBootstrap(): Promise<Bootstrap | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/cms/bootstrap`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    if (json && typeof json === "object" && !Array.isArray(json) && "settings" in json) return json as Bootstrap;
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function loadBootstrap(): Promise<Bootstrap | null> {
  const now = Date.now();
  if (cached && now - cached.at < cached.ttl) return cached.promise;
  const entry = { at: now, ttl: OK_MS, promise: fetchBootstrap() };
  void entry.promise.then((value) => {
    if (!value) entry.ttl = FAIL_MS;
  });
  cached = entry;
  return entry.promise;
}

/** The whole public content as the pages see it, or null when the API cannot be reached. */
export async function loadCmsState(): Promise<CmsState | null> {
  if (typeof window !== "undefined") {
    const ready = readyCmsState();
    if (ready) return ready;
  }
  return stateFromBundle(await loadBootstrap());
}

/**
 * One CMS page (Who We Are, Vision & Mission, ...) for a route loader. In the browser it reuses a copy the site
 * already fetched, so moving between pages stays instant. Null when the page is unpublished or the API is down.
 */
export async function loadCmsPage(slug: string, client?: QueryClient): Promise<CmsPage | null> {
  const hit = client?.getQueryData<CmsPage>(["cms", "page", slug]);
  if (hit) return hit;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}${ENDPOINTS.pages}/${slug}`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as CmsPage;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
