/**
 * Helpers shared by the /api route handlers: JSON responses, error mapping,
 * input validation, cache headers and per-client rate limiting.
 */
import { FilterValidationError } from "@/src/lib/filters";
import { checkRateLimit, takeFactsBudget, takeImportBudget } from "./rateLimit";
import { TmdbError } from "./tmdb";

export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}

export const CACHE = {
  list: "public, max-age=60, s-maxage=600, stale-while-revalidate=3600",
  details: "public, max-age=600, s-maxage=21600, stale-while-revalidate=86400",
  reference: "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
  trailersFound: "public, s-maxage=604800, stale-while-revalidate=86400",
  trailersNone: "public, s-maxage=86400",
  none: "no-store",
} as const;

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export function json(body: unknown, init: { status?: number; cache?: string; headers?: Record<string, string> } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": init.cache ?? CACHE.none,
      ...SECURITY_HEADERS,
      ...init.headers,
    },
  });
}

export function errorResponse(status: number, code: string, message: string, headers: Record<string, string> = {}) {
  return json({ error: { code, message } }, { status, cache: CACHE.none, headers });
}

export function parsePage(value: string | null): number {
  if (value === null || value === "") return 1;
  if (!/^\d+$/.test(value)) throw new BadRequestError('"page" must be a positive whole number.');
  const page = Number(value);
  if (page < 1 || page > 500) throw new BadRequestError('"page" must be between 1 and 500.');
  return page;
}

/** Optional cursor for filtered search (see MoviePage.nextStart). */
export function parseStart(value: string | null, max: number): number | null {
  if (value === null || value === "") return null;
  if (!/^\d{1,6}$/.test(value) || Number(value) > max) throw new BadRequestError(`"start" must be a whole number between 0 and ${max}.`);
  return Number(value);
}

/** The `q` of a name lookup (people, themes, studios): 2–100 characters. */
export function parseLookupQuery(url: URL): string {
  const query = (url.searchParams.get("q") ?? "").replace(/\s+/g, " ").trim();
  if (query.length < 2) throw new BadRequestError("Type at least 2 characters.");
  if (query.length > 100) throw new BadRequestError("That search is too long.");
  return query;
}

/** Optional comma-separated list of positive ids, at most `max`. */
export function parseIdList(value: string | null, name: string, max: number): number[] {
  if (value === null || value === "") return [];
  const parts = value.split(",").filter(Boolean);
  if (parts.length > max) throw new BadRequestError(`At most ${max} ids in "${name}".`);
  if (parts.some((p) => !/^\d{1,9}$/.test(p) || Number(p) < 1)) throw new BadRequestError(`"${name}" must be positive ids.`);
  return Array.from(new Set(parts.map(Number)));
}

/** A required ISO 3166-1 country code for streaming availability, e.g. "US" (any letter case). */
export function parseRegion(value: string | null): string {
  if (!value) throw new BadRequestError('"region" is required: a 2-letter country code such as US.');
  if (!/^[A-Za-z]{2}$/.test(value)) throw new BadRequestError('"region" must be a 2-letter ISO 3166-1 country code.');
  return value.toUpperCase();
}

export function parseMovieId(value: string | undefined): number {
  if (!value || !/^\d{1,9}$/.test(value) || Number(value) < 1) {
    throw new BadRequestError("Movie id must be a positive whole number.");
  }
  return Number(value);
}

// ---------------------------------------------------------------------------
// Rate limiting: see rateLimit.ts (per-instance bucket + optional shared
// window across instances). CDN caching (s-maxage) absorbs most repeated
// traffic before it reaches the API.
// ---------------------------------------------------------------------------
export { __resetRateLimits } from "./rateLimit";

/** Thrown when an import asks about more films than its budget allows right now. */
export class BudgetError extends Error {
  retryAfter: number;
  constructor(retryAfter: number) {
    super("Too many films looked up at once. Please wait a moment.");
    this.name = "BudgetError";
    this.retryAfter = retryAfter;
  }
}

/** Spends `films` of this client's import budget, or throws BudgetError. */
export function spendImportBudget(request: Request, films: number) {
  const result = takeImportBudget(clientKey(request), films);
  if (!result.ok) throw new BudgetError(result.retryAfter);
}

/** Spends `films` of this client's film facts budget, or throws BudgetError. */
export function spendFactsBudget(request: Request, films: number) {
  if (films <= 0) return;
  const result = takeFactsBudget(clientKey(request), films);
  if (!result.ok) throw new BudgetError(result.retryAfter);
}

/** A TMDB person id from a route segment. */
export function parsePersonId(value: string | undefined): number {
  if (!value || !/^\d{1,9}$/.test(value) || Number(value) < 1) throw new BadRequestError("Person id must be a positive whole number.");
  return Number(value);
}

/**
 * Client address for rate limiting. Clients can put anything at the start of
 * X-Forwarded-For, so use the value added by the platform: Vercel's own
 * header on Vercel (anywhere else a client could send it), otherwise the LAST
 * X-Forwarded-For entry (appended by the proxy in front of the Node server).
 */
export function clientKey(request: Request, onVercel = Boolean(process.env.VERCEL)): string {
  const vercel = onVercel ? request.headers.get("x-vercel-forwarded-for") : null;
  if (vercel) return vercel.split(",")[0].trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((h) => h.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return request.headers.get("x-real-ip") ?? "local";
}

/** Wrap an API handler with rate limiting and consistent error responses. */
export async function handle(request: Request, fn: (url: URL) => Promise<Response>): Promise<Response> {
  const limit = await checkRateLimit(clientKey(request));
  if (!limit.ok) {
    return errorResponse(429, "rate_limited", "Too many requests. Please slow down.", {
      "Retry-After": String(limit.retryAfter),
    });
  }
  try {
    return await fn(new URL(request.url));
  } catch (error) {
    if (error instanceof BadRequestError || error instanceof FilterValidationError) {
      return errorResponse(400, "invalid_request", error.message);
    }
    if (error instanceof BudgetError) {
      return errorResponse(429, "rate_limited", error.message, { "Retry-After": String(error.retryAfter) });
    }
    if (error instanceof TmdbError) {
      const headers: Record<string, string> = {};
      if (error.retryAfterSeconds) headers["Retry-After"] = String(error.retryAfterSeconds);
      return errorResponse(error.status, error.code, error.message, headers);
    }
    console.error("[api] Unexpected error:", error);
    return errorResponse(500, "internal_error", "Something went wrong on our side.");
  }
}
