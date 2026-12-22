#!/usr/bin/env node
/**
 * Checks a deployed eyelevel site end to end:
 *
 *   npm run verify:deploy -- https://your-domain.example
 *
 * Health and TMDB configuration, pages (Watch together, Editor's Choice and the community rules included), movie data,
 * cinephile filters, where-to-watch availability, Watch together's lookups, security headers, static
 * asset and font caching (and font format), the 404 page, and whether the client bundle carries the
 * Firebase configuration.
 * Exits with status 1 if a required check fails.
 */
const target = process.argv[2];
if (!target || !/^https?:\/\//.test(target)) {
  console.error("Usage: npm run verify:deploy -- https://your-domain.example");
  process.exit(2);
}
const base = target.replace(/\/+$/, "");

/** The app's scripts that a page loads, each once. */
const pageScripts = (page) => [...new Set([...page.matchAll(/src="(\/_expo\/static\/js\/web\/[^"]+\.js)"/g)].map((m) => m[1]))];
const results = [];

async function check(name, fn, { required = true } = {}) {
  try {
    const detail = await fn();
    results.push({ ok: true, name, detail });
  } catch (error) {
    results.push({ ok: false, required, name, detail: error.message });
  }
}

async function get(path, init) {
  const response = await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(20000), ...init });
  return response;
}

async function json(path) {
  const response = await get(path);
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return { response, body: await response.json() };
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

(async () => {
  let html = "";

  await check("API health, TMDB credential set on the server", async () => {
    const { body } = await json("/api/health");
    expect(body.ok === true, "health did not report ok");
    expect(body.tmdbConfigured === true, "TMDB_API_KEY / TMDB_READ_ACCESS_TOKEN is not set on the server");
    return "ok";
  });

  await check("Movie data from TMDB (genres, popular, search, details)", async () => {
    const genres = await json("/api/genres");
    expect(Array.isArray(genres.body.genres) && genres.body.genres.length > 5, "no genres");
    expect(genres.body.fallback !== true, "genre list is the built-in fallback: TMDB requests are failing (check the key)");
    const discover = await json("/api/movies/discover");
    expect(discover.body.results.length > 0, "discover returned no movies");
    const search = await json("/api/movies/search?q=inception");
    expect(search.body.results.length > 0, "search returned no movies");
    const details = await json("/api/movie/27205");
    expect(details.body.title, "movie details have no title");
    return `${discover.body.totalResults.toLocaleString()} popular movies; "${details.body.title}" details ok`;
  });

  await check("Cinephile filters (people, filmographies, lenses)", async () => {
    const people = await json("/api/people/search?q=christopher%20nolan");
    const nolan = people.body.results.find((p) => p.id === 525) ?? people.body.results[0];
    expect(nolan, "people search returned nobody");
    const films = await json(`/api/movies/discover?people=${nolan.id}-director`);
    expect(films.body.results.length > 0, `no films directed by ${nolan.name}`);
    const curated = await json("/api/lenses");
    const ids = curated.body.lenses.map((l) => l.id);
    expect(ids.includes("neo-noir") && ids.includes("a24"), "theme and studio lenses are missing: TMDB name lookups are failing");
    return `${films.body.results.length} films directed by ${nolan.name}; ${ids.length} lenses`;
  });

  await check("Where to watch (streaming services and availability)", async () => {
    const providers = await json("/api/watch/providers?region=US");
    expect(providers.body.providers.length > 5, "no streaming services listed for the US");
    const offers = await json("/api/watch/availability?region=US&ids=27205");
    const inception = offers.body.availability["27205"];
    expect(inception, "no availability returned for Inception");
    const count = ["stream", "free", "rent", "buy"].reduce((n, kind) => n + inception[kind].length, 0);
    expect(count > 0, "Inception has no offers in the US: watch provider lookups are failing");
    const streaming = await json(`/api/movies/discover?providers=${providers.body.providers[0].id}&watchRegion=US`);
    expect(streaming.body.results.length > 0, `nothing streams on ${providers.body.providers[0].name}`);
    return `${providers.body.providers.length} US services; Inception: ${count} offers; ${streaming.body.totalResults.toLocaleString()} films on ${providers.body.providers[0].name}`;
  });

  await check("Watch together (film facts, suggestions for a group, filmographies)", async () => {
    const facts = await json("/api/movies/facts?ids=27205,157336");
    const inception = facts.body.facts["27205"];
    expect(inception && inception.title, "no facts for Inception");
    expect(inception.runtime > 0 && inception.genreIds.length > 0, "Inception's facts have no running time or genres");
    const suggestions = await json("/api/movies/recommendations?ids=27205,157336");
    expect(suggestions.body.results.length > 0, "no suggestions for Inception and Interstellar");
    expect(suggestions.body.results.every((m) => m.because.length > 0), "suggestions don't say which films led to them");
    const films = await json("/api/people/525/films?role=director");
    expect(films.body.ids.includes(27205), "Christopher Nolan's films as director don't include Inception");
    return `Inception: ${inception.runtime} min; ${suggestions.body.results.length} suggestions; ${films.body.ids.length} films directed by Nolan`;
  });

  await check("Home page", async () => {
    const response = await get("/");
    expect(response.status === 200, `HTTP ${response.status}`);
    expect((response.headers.get("content-type") || "").includes("text/html"), "not HTML");
    html = await response.text();
    expect(html.includes("<title>eyelevel</title>"), "unexpected page content");
    return "ok";
  });

  await check("Security headers", async () => {
    const response = await get("/");
    const h = (name) => response.headers.get(name) || "";
    expect(h("content-security-policy").includes("default-src 'self'"), "Content-Security-Policy missing");
    expect(!/script-src[^;]*'unsafe-(inline|eval)'/.test(h("content-security-policy")), "CSP allows unsafe scripts");
    expect(h("x-content-type-options") === "nosniff", "X-Content-Type-Options missing");
    expect(h("referrer-policy"), "Referrer-Policy missing");
    if (base.startsWith("https://")) expect(h("strict-transport-security"), "Strict-Transport-Security missing");
    const api = await get("/api/health");
    expect((api.headers.get("content-security-policy") || "").includes("default-src 'none'"), "API responses lack their CSP");
    return "CSP, nosniff, referrer policy" + (base.startsWith("https://") ? ", HSTS" : "");
  });

  await check("Pages and routing (movie page, Watch together, Editor's Choice, sign-in, privacy, community rules, 404)", async () => {
    for (const path of ["/movie/27205", "/together", "/editors-choice", "/editors-choice/world-war-ii-in-cinema", "/editor", "/login", "/register", "/privacy", "/rules"]) {
      const response = await get(path);
      expect(response.status === 200, `${path} returned HTTP ${response.status}`);
    }
    const missing = await get("/this-page-does-not-exist");
    expect(missing.status === 404, `unknown page returned HTTP ${missing.status}, expected 404`);
    return "ok";
  });

  await check("Static assets are cached long-term", async () => {
    // Every script the page loads: one entry bundle, or (as the bundler now
    // splits it) a bundle per page plus shared code. Each name carries a hash
    // of its contents, so each can be cached for a year.
    const scripts = pageScripts(html);
    expect(scripts.length > 0, "no app scripts found in the home page");
    for (const src of scripts) {
      const response = await get(src);
      expect(response.status === 200, `${src} returned HTTP ${response.status}`);
      expect(/immutable|max-age=31536000/.test(response.headers.get("cache-control") || ""), `no long-term cache header on ${src.split("/").pop()}`);
    }
    return `${scripts.length} ${scripts.length === 1 ? "script" : "scripts"}`;
  });

  await check("Fonts are WOFF2 and cached long-term", async () => {
    // The fonts each page preloads (their @font-face rules are in the page).
    const fonts = [...new Set([...html.matchAll(/<link[^>]+href="([^"]+)"[^>]*as="font"/g)].map((m) => m[1]))];
    expect(fonts.length > 0, "no preloaded fonts found in the home page");
    let bytes = 0;
    for (const href of fonts) {
      const name = href.split("/").pop();
      expect(/\.woff2$/.test(href), `${name} isn't WOFF2`);
      const response = await get(href);
      expect(response.status === 200, `${name} returned HTTP ${response.status}`);
      expect(/immutable|max-age=31536000/.test(response.headers.get("cache-control") || ""), `no long-term cache header on ${name}`);
      bytes += (await response.arrayBuffer()).byteLength;
    }
    expect(/font-display:swap/.test(html), "the text fonts' @font-face rules have no font-display: swap");
    return `${fonts.length} fonts, ${Math.round(bytes / 1024)} KB`;
  });

  await check(
    "Firebase configuration is in the client bundle (sign-in works)",
    async () => {
      for (const src of pageScripts(html)) {
        const code = await (await get(src)).text();
        if (/\.firebaseapp\.com|firebasestorage\.app|\.web\.app/.test(code)) return "found";
      }
      throw new Error("no Firebase auth domain found: set the EXPO_PUBLIC_FIREBASE_* variables and redeploy");
    },
    { required: false },
  );

  let failed = 0;
  for (const r of results) {
    const mark = r.ok ? "✓" : r.required ? "✗" : "!";
    if (!r.ok && r.required) failed++;
    console.log(`${mark} ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
  }
  console.log(failed ? `\n${failed} required check(s) failed for ${base}` : `\nAll required checks passed for ${base}`);
  process.exit(failed ? 1 : 0);
})();
