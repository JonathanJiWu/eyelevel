/**
 * Swipe together, for screens: a live round, who you are in it (a member, or
 * a guest with just a first name), building a round's ten films, and the
 * rounds this device joined.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GuestsOffError, useAuth } from "@/src/context/AuthContext";
import { RoundsOffError, subscribeRound, subscribeSwipers, type Round } from "@/src/data/swipes";
import { moviesApi } from "@/src/lib/api";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { canUseFirebase, withFirebase } from "@/src/lib/firebase";
import { defaultFilters, filtersToParams, parseFilters, type MovieFilters } from "@/src/lib/filters";
import { guestColor, isRoundCode, MAX_SWIPER_NAME, parseRecentRounds, pickRoundFilms, rememberRound, ROUND_SIZE, shortOverview, type RecentRound, type RoundFilm, type Swiper, RECENT_ROUNDS_KEY } from "@/src/lib/swipe";
import { sanitizeText } from "@/src/lib/validation";

export type RoundStatus = "loading" | "ready" | "missing" | "error";

/** A round as it happens: its films, and everyone's swipes once you're signed in (as a member or a guest). */
export function useRound(code: string | undefined) {
  const { user, guest } = useAuth();
  const signedInAs = user?.uid ?? guest?.uid ?? null;
  const [round, setRound] = useState<Round | null>(null);
  const [status, setStatus] = useState<RoundStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [swipers, setSwipers] = useState<Swiper[]>([]);
  // Rounds end a day after they start (then they're deleted).
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    setRound(null);
    setExpired(false);
    setError(null);
    if (!code || !isRoundCode(code)) {
      setStatus("missing");
      return;
    }
    if (!canUseFirebase()) {
      setStatus("error");
      setError("Swiping together needs the app's database, which isn't set up here.");
      return;
    }
    setStatus("loading");
    const onError = (e: unknown) => {
      setStatus("error");
      // Anyone may read a round, so a refusal means the site's database
      // rules don't have rounds yet.
      setError(errorCode(e) === "permission-denied" ? new RoundsOffError().message : friendlyError(e, "We couldn't open this round."));
    };
    return withFirebase(
      ({ db }) =>
        subscribeRound(
          db,
          code,
          (next) => {
            setRound(next);
            setExpired(next ? next.expiresAt.getTime() <= Date.now() : false);
            setStatus(next ? "ready" : "missing");
          },
          onError,
        ),
      onError,
    );
  }, [code]);

  // ...and if that happens with the round open, it says so.
  const endsAt = round?.expiresAt.getTime() ?? null;
  useEffect(() => {
    if (endsAt === null || expired) return;
    const timer = setTimeout(() => setExpired(true), Math.min(Math.max(0, endsAt - Date.now()), 2_147_000_000));
    return () => clearTimeout(timer);
  }, [endsAt, expired]);

  useEffect(() => {
    setSwipers([]);
    if (!code || !isRoundCode(code) || !signedInAs || !canUseFirebase()) return;
    return withFirebase(({ db }) => subscribeSwipers(db, code, setSwipers, () => undefined));
  }, [code, signedInAs]);

  return {
    round,
    status,
    error,
    expired,
    swipers,
    me: signedInAs ? (swipers.find((s) => s.id === signedInAs) ?? null) : null,
    myId: signedInAs,
  };
}

const NAME_KEY = "eyelevel.swipe.name";

/**
 * Who you'd be in a round. Members take part as themselves (name and colour
 * from their profile). Anyone else gives a first name and joins as a guest
 * (an anonymous sign-in, made when they first join or start a round).
 */
export function useSwipeIdentity() {
  const { user, profile, guest, startGuest, initializing } = useAuth();
  const [savedName, setSavedName] = useState("");
  useEffect(() => {
    AsyncStorage.getItem(NAME_KEY)
      .then((name) => setSavedName(name ?? ""))
      .catch(() => undefined);
  }, []);

  const member = useMemo(() => (user && profile ? { uid: user.uid, name: profile.displayName, color: profile.avatarColor } : null), [user, profile]);
  /** Signed in or a guest from before, and the name to go by. */
  const identify = useCallback(
    async (guestName: string) => {
      if (member) return { uid: member.uid, name: member.name.slice(0, MAX_SWIPER_NAME), color: member.color, account: true };
      const name = sanitizeText(guestName, MAX_SWIPER_NAME);
      if (!name) throw new NameNeededError();
      const signedIn = await startGuest();
      await AsyncStorage.setItem(NAME_KEY, name).catch(() => undefined);
      setSavedName(name);
      return { uid: signedIn.uid, name, color: guestColor(signedIn.uid), account: false };
    },
    [member, startGuest],
  );
  return {
    /** False until we know whether you're signed in (and a member's profile has loaded). */
    ready: !initializing && (!user || Boolean(profile)),
    member,
    guestId: guest?.uid ?? null,
    savedName,
    identify,
  };
}

/** A guest didn't give a name. */
export class NameNeededError extends Error {
  constructor() {
    super("Add your first name, so everyone knows who's who.");
    this.name = "NameNeededError";
  }
}

/** There aren't ten films with posters to pick from (a very narrow lens, or few films on your services). */
export class NotEnoughFilmsError extends Error {
  constructor() {
    super("There aren't enough films here for a round of ten. Try something else.");
    this.name = "NotEnoughFilmsError";
  }
}

/** Why starting or joining a round failed, and whether signing in would help. */
export function swipeError(error: unknown, fallback: string): { message: string; signIn: boolean } {
  if (error instanceof GuestsOffError) return { message: error.message, signIn: true };
  if (error instanceof RoundsOffError || error instanceof NotEnoughFilmsError || error instanceof NameNeededError) {
    return { message: error.message, signIn: false };
  }
  return { message: friendlyError(error, fallback), signIn: false };
}

export interface RoundSource {
  /** Discover URL filter params (a lens), or none for what's popular now. */
  params: Record<string, string> | null;
  /** Only films on these services, in this country. */
  services?: { region: string; ids: number[] } | null;
  /** Films to leave out: the rounds before, films you've seen. */
  exclude?: ReadonlySet<number>;
  genreName: (id: number) => string | undefined;
}

/**
 * Ten films for a round, picked at random from near the top of the source
 * (deeper when earlier rounds' films are left out), with runtime and genres
 * for the cards. `query` is the source as a query string, saved with the
 * round so "ten more" can pick from the same place.
 */
export async function buildRoundFilms(source: RoundSource): Promise<{ films: RoundFilm[]; query: string }> {
  const filters: MovieFilters = source.params ? parseFilters(source.params) : defaultFilters();
  if (source.services?.ids.length) {
    filters.providers = source.services.ids;
    filters.watchRegion = source.services.region;
  }
  const depth = 40 + (source.exclude?.size ?? 0);
  const candidates = [];
  for (let page = 1; page <= 6 && candidates.length < depth; page++) {
    const result = await moviesApi.discover(filters, page);
    candidates.push(...result.results);
    if (page >= result.totalPages) break;
  }
  const picked = pickRoundFilms(candidates, { exclude: source.exclude, from: depth });
  if (picked.length < ROUND_SIZE) throw new NotEnoughFilmsError();
  const query = new URLSearchParams(filtersToParams(filters)).toString().slice(0, 500);
  const facts = await moviesApi
    .facts(picked.map((m) => m.id))
    .then((r) => r.facts)
    .catch(() => ({}) as Record<string, null>);
  const films = picked.map((m) => {
    const known = facts[String(m.id)] ?? null;
    return {
      id: m.id,
      title: m.title.slice(0, 200),
      posterPath: m.posterPath && m.posterPath.length <= 200 ? m.posterPath : null,
      year: m.year,
      runtime: known?.runtime ?? null,
      voteAverage: m.voteCount > 0 ? Math.round(m.voteAverage * 10) / 10 : null,
      genres: (known?.genreIds ?? m.genreIds)
        .map(source.genreName)
        .filter((g): g is string => Boolean(g))
        .slice(0, 3),
      overview: shortOverview(m.overview, 280),
    };
  });
  return { films, query };
}

/** A round's saved source back as Discover URL params. */
export function sourceParams(query: string): Record<string, string> | null {
  const entries = Array.from(new URLSearchParams(query).entries());
  return entries.length ? Object.fromEntries(entries) : null;
}

const RECENT_KEY = RECENT_ROUNDS_KEY;

/** The rounds this device joined in the last day, newest first. */
export function useRecentRounds() {
  const [rounds, setRounds] = useState<RecentRound[]>([]);
  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY)
      .then((raw) => setRounds(parseRecentRounds(raw, Date.now())))
      .catch(() => undefined);
  }, []);
  const remember = useCallback(async (code: string) => {
    const now = Date.now();
    const stored = await AsyncStorage.getItem(RECENT_KEY).catch(() => null);
    const next = rememberRound(parseRecentRounds(stored, now), code, now);
    setRounds(next);
    await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);
  return { rounds, remember };
}
