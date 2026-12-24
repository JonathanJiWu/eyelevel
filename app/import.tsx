/**
 * Bringing your history over from Letterboxd or IMDb: choose the export,
 * the films are found in the movie database, you choose what comes along,
 * and it's saved. The files are read in the browser; only film titles,
 * years and IMDb ids are sent, to look the films up.
 */
import { Stack, useRouter } from "expo-router";
import { unzipSync } from "fflate";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { RequireAccount } from "@/src/components/AppChrome";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Segmented } from "@/src/components/ui/Chip";
import { Card, PageTitle, ScrollScreen, SectionHeader, ToggleRow } from "@/src/components/ui/Layout";
import { EmptyState, LoadingState, Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { diaryError } from "@/src/context/DiaryContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useTheme } from "@/src/context/ThemeContext";
import { fetchImportedLogIds, planImport, sourceName, type ImportOptions, type ImportPlan, type Matches } from "@/src/data/imports";
import { DEFAULT_PRIVACY, LIMITS } from "@/src/data/types";
import { importApi } from "@/src/lib/api";
import { getFirebase } from "@/src/lib/firebase";
import { filmsToMatch, parseExport, type FilmRef, type ImportFile, type ImportSource, type ParsedImport } from "@/src/lib/imports";
import { radius, spacing } from "@/src/theme/colors";

export default function ImportScreen() {
  return (
    <ScrollScreen narrow testID="import-screen">
      <Stack.Screen options={{ title: "Import" }} />
      <RequireAccount icon="file-upload" title="Sign in to import" message="Bring your diary and lists from Letterboxd or IMDb.">
        {Platform.OS === "web" ? (
          <ImportWizard />
        ) : (
          <EmptyState
            icon="computer"
            title="Import on the website"
            message="Importing from Letterboxd or IMDb works in a web browser. Open eyelevel on a computer and choose Import in your diary."
          />
        )}
      </RequireAccount>
    </ScrollScreen>
  );
}

// ---------------------------------------------------------------------------
// Reading the files
// ---------------------------------------------------------------------------

/** Far bigger than any export. */
const MAX_FILE = 50 * 1024 * 1024;

/** Text from an export: UTF-8, or Windows Latin-1 for older IMDb files. */
function decode(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8").decode(bytes);
  if (!text.includes("�")) return text;
  try {
    return new TextDecoder("windows-1252").decode(bytes);
  } catch {
    return text;
  }
}

const isZip = (file: File, bytes: Uint8Array) => /\.zip$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b);

class ReadError extends Error {}

/** The CSV files chosen, and those inside chosen .zip files. */
async function readFiles(chosen: File[]): Promise<ImportFile[]> {
  const out: ImportFile[] = [];
  for (const file of chosen) {
    if (file.size > MAX_FILE) throw new ReadError(`“${file.name}” is too large to be an export.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isZip(file, bytes)) {
      let files: Record<string, Uint8Array>;
      try {
        files = unzipSync(bytes, {
          filter: (f) => /\.csv$/i.test(f.name) && !/(^|\/)(__MACOSX\/|\._)/.test(f.name) && f.originalSize <= MAX_FILE,
        });
      } catch {
        throw new ReadError(`“${file.name}” couldn’t be opened. Download the export again and choose the new file.`);
      }
      for (const [name, data] of Object.entries(files)) out.push({ name, text: decode(data) });
    } else if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
      out.push({ name: file.name, text: decode(bytes) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The wizard
// ---------------------------------------------------------------------------

type Step =
  | { name: "choose" }
  | { name: "reading" }
  | { name: "matching"; parsed: ParsedImport; done: number; total: number }
  | { name: "preview"; parsed: ParsedImport; matches: Matches }
  | { name: "saving"; parsed: ParsedImport; matches: Matches; done: number; total: number }
  | { name: "done"; plan: ImportPlan };

const NONE: ReadonlySet<string> = new Set();

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const toRequest = (f: FilmRef) => ({ key: f.key, imdbId: f.imdbId, title: f.title, year: f.year });

function ImportWizard() {
  const library = useLibrary();
  const { user, userDoc } = useAuth();
  const router = useRouter();
  const [source, setSource] = useState<ImportSource>("letterboxd");
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [error, setError] = useState<string | null>(null);
  const privacy = userDoc?.privacy ?? DEFAULT_PRIVACY;
  const [options, setOptions] = useState<ImportOptions>({
    logs: true,
    films: true,
    watchlist: true,
    lists: true,
    visibility: privacy.shareWatched ? "friends" : "private",
  });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // Leaving while films are looked up or saved loses the work: ask first.
  const busy = step.name === "matching" || step.name === "saving";
  useEffect(() => {
    if (!busy || typeof window === "undefined") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const lookUp = useCallback(async (parsed: ParsedImport, films: FilmRef[], known: Matches) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setStep({ name: "matching", parsed, done: 0, total: films.length });
    try {
      const { matches } = await importApi.matchAll(films.map(toRequest), {
        signal: controller.signal,
        onProgress: (done, total) => setStep((s) => (s.name === "matching" ? { ...s, done, total } : s)),
      });
      if (!controller.signal.aborted) setStep({ name: "preview", parsed, matches: { ...known, ...matches } });
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error && e.message ? e.message : "We couldn’t look the films up. Please try again.");
      setStep(Object.keys(known).length ? { name: "preview", parsed, matches: known } : { name: "choose" });
    }
  }, []);

  const start = async (chosen: File[]) => {
    setError(null);
    setStep({ name: "reading" });
    let parsed: ParsedImport | null = null;
    try {
      parsed = parseExport(await readFiles(chosen));
    } catch (e) {
      setError(e instanceof ReadError ? e.message : "Those files couldn’t be read.");
      setStep({ name: "choose" });
      return;
    }
    if (!parsed) {
      setError("These files aren’t from Letterboxd or IMDb. Choose the .zip file Letterboxd gives you, or the .csv files from IMDb.");
      setStep({ name: "choose" });
      return;
    }
    const films = filmsToMatch(parsed);
    setSource(parsed.source);
    if (!films.length) {
      setError("There are no films in these files.");
      setStep({ name: "choose" });
      return;
    }
    lookUp(parsed, films, {});
  };

  const save = async (parsed: ParsedImport, matches: Matches) => {
    setError(null);
    setStep({ name: "saving", parsed, matches, done: 0, total: 1 });
    try {
      const plan = await library.runImport(parsed, matches, options, (done, total) =>
        setStep((s) => (s.name === "saving" ? { ...s, done, total } : s)),
      );
      setStep({ name: "done", plan });
    } catch (e) {
      setError(diaryError(e, library.feedStatus, "Not everything was saved. Import again to finish: what’s saved stays, and nothing is added twice."));
      setStep({ name: "preview", parsed, matches });
    }
  };

  const restart = () => {
    abort.current?.abort();
    setError(null);
    setStep({ name: "choose" });
  };

  if (!library.ready) return library.error ? <Notice tone="danger">{library.error}</Notice> : <LoadingState label="Loading your library…" />;

  return (
    <View style={{ gap: spacing.lg }} testID="import-wizard">
      <View>
        <PageTitle>Import your film history</PageTitle>
        <AppText variant="muted">Bring your diary, ratings, likes, watchlist and lists over from Letterboxd or IMDb.</AppText>
      </View>
      {library.feedStatus === "blocked" ? (
        <Notice tone="warning" icon="hourglass-empty">
          Importing isn’t available yet. Please try again later.
        </Notice>
      ) : null}
      {error ? (
        <View testID="import-error">
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}

      {step.name === "choose" || step.name === "reading" ? (
        <Choose source={source} onSource={setSource} reading={step.name === "reading"} onFiles={start} />
      ) : step.name === "matching" ? (
        <Card testID="import-matching">
          <Progress label="Finding your films…" done={step.done} total={step.total} />
          <AppText variant="muted" style={{ marginTop: spacing.sm }}>
            Keep this page open. Large exports take a minute or two.
          </AppText>
          <Button title="Cancel" variant="quiet" onPress={restart} style={{ alignSelf: "flex-start", marginTop: spacing.sm }} testID="import-cancel" />
        </Card>
      ) : step.name === "preview" ? (
        <Preview
          parsed={step.parsed}
          matches={step.matches}
          options={options}
          onOptions={setOptions}
          blocked={library.feedStatus === "blocked"}
          onSave={() => save(step.parsed, step.matches)}
          onRetry={(missing) => lookUp(step.parsed, missing, step.matches)}
          onRestart={restart}
        />
      ) : step.name === "saving" ? (
        <Card testID="import-saving">
          <Progress label="Saving…" done={step.done} total={step.total} />
          <AppText variant="muted" style={{ marginTop: spacing.sm }}>
            Keep this page open until it’s done.
          </AppText>
        </Card>
      ) : (
        <Done
          plan={step.plan}
          onDiary={() => user && router.push({ pathname: "/diary/[uid]", params: { uid: user.uid } })}
          onLists={() => router.push("/lists")}
          onRestart={restart}
        />
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

const HOW: Record<ImportSource, { steps: string[]; accept: string }> = {
  letterboxd: {
    steps: [
      "On letterboxd.com, open Settings, then Data, and choose Export your data.",
      "Choose the .zip file you get here. There’s no need to unzip it.",
    ],
    accept: "Your diary with reviews and tags, ratings, likes, watched films, watchlist and lists.",
  },
  imdb: {
    steps: [
      "On imdb.com, open Your ratings, your Watchlist or one of your lists, and choose Export.",
      "When it’s ready on IMDb’s Exports page, download the .csv file and choose it here. You can choose several at once.",
    ],
    accept: "Ratings (IMDb’s 1–10 become ½–5 stars), your watchlist and lists. TV series and episodes are left out.",
  },
};

function Choose({ source, onSource, reading, onFiles }: { source: ImportSource; onSource: (s: ImportSource) => void; reading: boolean; onFiles: (files: File[]) => void }) {
  const { colors } = useTheme();
  const input = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const how = HOW[source];
  return (
    <View style={{ gap: spacing.md }}>
      <Segmented
        value={source}
        onChange={onSource}
        options={[
          { value: "letterboxd", label: "Letterboxd" },
          { value: "imdb", label: "IMDb" },
        ]}
        testID="import-source"
      />
      <View style={{ gap: spacing.xs }}>
        {how.steps.map((text, i) => (
          <View key={text} style={{ flexDirection: "row", gap: spacing.sm }}>
            <AppText variant="caption" style={{ width: 16, paddingTop: 4 }}>
              {i + 1}.
            </AppText>
            <AppText style={{ flex: 1 }}>{text}</AppText>
          </View>
        ))}
        <AppText variant="muted" style={{ marginTop: spacing.xs }}>
          Comes along: {how.accept}
        </AppText>
      </View>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length && !reading) onFiles(files);
        }}
      >
        <View style={[styles.drop, { borderColor: dragging ? colors.primary : colors.border, backgroundColor: dragging ? colors.primarySoft : colors.surface }]}>
          <AppText variant="subtitle" center>
            Drop your export here
          </AppText>
          <AppText variant="muted" center>
            .zip from Letterboxd · .csv from IMDb
          </AppText>
          <Button title={reading ? "Reading…" : "Choose files"} icon="file-upload" loading={reading} disabled={reading} onPress={() => input.current?.click()} testID="import-choose" />
          <input
            ref={input}
            type="file"
            accept=".zip,.csv,text/csv,application/zip"
            multiple
            hidden
            data-testid="import-file"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              e.currentTarget.value = "";
              if (files.length) onFiles(files);
            }}
          />
        </View>
      </div>
      <AppText variant="muted" testID="import-privacy-note">
        Your files are read in this browser. Only film titles, years and IMDb ids are sent, to look the films up.
      </AppText>
    </View>
  );
}

function Preview({
  parsed,
  matches,
  options,
  onOptions,
  blocked,
  onSave,
  onRetry,
  onRestart,
}: {
  parsed: ParsedImport;
  matches: Matches;
  options: ImportOptions;
  onOptions: (o: ImportOptions) => void;
  blocked: boolean;
  onSave: () => void;
  onRetry: (missing: FilmRef[]) => void;
  onRestart: () => void;
}) {
  const library = useLibrary();
  const { user } = useAuth();
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  const uid = user?.uid;
  // Diary entries imported before are skipped: count them.
  useEffect(() => {
    if (!uid || !parsed.logs.length || blocked) {
      setBefore(NONE);
      return;
    }
    let live = true;
    fetchImportedLogIds(getFirebase().db, uid, parsed.source)
      .then((ids) => live && setBefore(ids))
      .catch(() => live && setBefore(NONE));
    return () => {
      live = false;
    };
  }, [uid, parsed, blocked]);

  const plan = useMemo(
    () => planImport(library.currentState(), parsed, matches, options, before ?? NONE),
    // The library is read through currentState(); these say when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [library.library, library.lists, parsed, matches, options, before],
  );
  const missing = useMemo(() => filmsToMatch(parsed).filter((f) => !(f.key in matches)), [parsed, matches]);
  const set = (change: Partial<ImportOptions>) => onOptions({ ...options, ...change });

  const reviews = parsed.logs.filter((l) => l.review).length;
  const rated = parsed.films.filter((f) => f.rating !== null).length;
  const liked = parsed.films.filter((f) => f.liked).length;
  const watchlists = parsed.lists.filter((l) => l.kind === "watchlist");
  const lists = parsed.lists.filter((l) => l.kind === "list");
  const watchlistFilms = watchlists.reduce((n, l) => n + l.films.length, 0);
  const watchlistTarget = plan.lists.find((l) => l.kind === "watchlist");
  const nothing = !plan.entries.length && !plan.logs.length && !plan.newLists.length;
  const name = sourceName(parsed.source);

  return (
    <View style={{ gap: spacing.lg }} testID="import-preview">
      <SectionHeader title="Choose what comes along" subtitle={`From ${name}`} />
      <Card>
        {parsed.logs.length ? (
          <ToggleRow
            label={`Diary · ${count(parsed.logs.length, "entry", "entries")}`}
            description={[reviews ? count(reviews, "review") : null, "dates, ratings, likes, rewatches and tags"].filter(Boolean).join(" · ")}
            value={options.logs}
            onValueChange={(logs) => set({ logs })}
            testID="import-logs"
          />
        ) : null}
        {parsed.films.length ? (
          <ToggleRow
            label={`Films · ${count(parsed.films.length, "film")}`}
            description={`${rated.toLocaleString()} rated${liked ? `, ${liked.toLocaleString()} liked` : ""}, marked as watched. Ratings you’ve given here stay as they are.`}
            value={options.films}
            onValueChange={(films) => set({ films })}
            testID="import-films"
          />
        ) : null}
        {watchlists.length ? (
          <ToggleRow
            label={`Watchlist · ${count(watchlistFilms, "film")}`}
            description={
              watchlistTarget && !watchlistTarget.created ? `Into your list “${watchlistTarget.name}”` : "As a new list, “Watchlist”"
            }
            value={options.watchlist}
            onValueChange={(watchlist) => set({ watchlist })}
            testID="import-watchlist"
          />
        ) : null}
        {lists.length ? (
          <ToggleRow
            label={`Lists · ${lists.length.toLocaleString()}`}
            description={lists.map((l) => `${l.name} (${l.films.length})`).join(", ")}
            value={options.lists}
            onValueChange={(on) => set({ lists: on })}
            testID="import-lists"
          />
        ) : null}
      </Card>

      <View style={{ gap: spacing.sm }}>
        <AppText variant="label">Who sees imported diary entries and new lists</AppText>
        <Segmented
          value={options.visibility}
          onChange={(visibility) => set({ visibility })}
          options={[
            { value: "friends", label: "Friends" },
            { value: "private", label: "Only me" },
          ]}
          testID="import-visibility"
        />
      </View>

      <View style={{ gap: spacing.xs }} testID="import-summary">
        <AppText variant="subtitle">
          {nothing
            ? "Nothing new to import."
            : [
                plan.logs.length ? count(plan.logs.length, "diary entry", "diary entries") : null,
                plan.entries.length ? `${count(plan.entries.length, "film")} added or updated` : null,
                plan.newLists.length ? count(plan.newLists.length, "new list") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
        </AppText>
        {plan.alreadyLogged ? <AppText variant="muted">{count(plan.alreadyLogged, "diary entry was", "diary entries were")} imported before and won’t be added again.</AppText> : null}
        {plan.listsLeftOut.length ? (
          <Notice tone="warning">{`You can have up to ${LIMITS.listsPerUser} lists, so these are left out: ${plan.listsLeftOut.join(", ")}.`}</Notice>
        ) : null}
      </View>

      {missing.length ? (
        <Notice tone="warning">
          <AppText>{count(missing.length, "film")} couldn’t be looked up just now. </AppText>
          <Button title="Try them again" variant="secondary" onPress={() => onRetry(missing)} testID="import-retry" />
        </Notice>
      ) : null}
      <FilmsNotFound films={plan.notFound.filter((f) => f.key in matches)} />
      {parsed.skipped.length ? (
        <AppText variant="muted" testID="import-skipped">
          Left out: {count(parsed.skipped.length, "title")} that {parsed.skipped.length === 1 ? "isn’t a film" : "aren’t films"} or {parsed.skipped.length === 1 ? "has" : "have"} no date ({parsed.skipped
            .slice(0, 3)
            .map((s) => s.title)
            .join(", ")}
          {parsed.skipped.length > 3 ? "…" : ""}).
        </AppText>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" }}>
        <Button title="Import" icon="file-download" onPress={onSave} disabled={blocked || nothing || before === null} testID="import-save" />
        <Button title="Choose other files" variant="secondary" onPress={onRestart} testID="import-restart" />
      </View>
    </View>
  );
}

function FilmsNotFound({ films }: { films: FilmRef[] }) {
  const [all, setAll] = useState(false);
  if (!films.length) return null;
  const shown = all ? films : films.slice(0, 12);
  return (
    <View style={{ gap: spacing.xs }} testID="import-not-found">
      <AppText variant="label">
        {count(films.length, "film")} {films.length === 1 ? "wasn’t" : "weren’t"} found in the movie database
      </AppText>
      <AppText variant="muted">{shown.map((f) => (f.year ? `${f.title} (${f.year})` : f.title)).join(" · ")}</AppText>
      {films.length > shown.length ? (
        <Button title={`Show all ${films.length.toLocaleString()}`} variant="quiet" onPress={() => setAll(true)} style={{ alignSelf: "flex-start" }} />
      ) : null}
    </View>
  );
}

function Done({ plan, onDiary, onLists, onRestart }: { plan: ImportPlan; onDiary: () => void; onLists: () => void; onRestart: () => void }) {
  const lines = [
    plan.logs.length ? `${count(plan.logs.length, "diary entry", "diary entries")} added` : null,
    plan.entries.length ? `${count(plan.entries.length, "film")} added or updated` : null,
    plan.newLists.length ? `${count(plan.newLists.length, "new list")}: ${plan.newLists.map((l) => l.name).join(", ")}` : null,
    ...plan.lists.filter((l) => !l.created && l.added).map((l) => `${count(l.added, "film")} added to “${l.name}”`),
  ].filter((l): l is string => Boolean(l));
  return (
    <Card testID="import-done">
      <View style={{ gap: spacing.md }}>
        <AppText variant="heading">Imported from {sourceName(plan.source)}</AppText>
        {lines.length ? (
          lines.map((line) => (
            <AppText key={line} testID="import-done-line">
              {line}
            </AppText>
          ))
        ) : (
          <AppText>Everything was already here.</AppText>
        )}
        {plan.notFound.length ? (
          <AppText variant="muted">{`${count(plan.notFound.length, "film")} ${plan.notFound.length === 1 ? "wasn’t found and was" : "weren’t found and were"} left out.`}</AppText>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" }}>
          {plan.logs.length || plan.alreadyLogged ? <Button title="Open your diary" icon="menu-book" onPress={onDiary} testID="import-open-diary" /> : null}
          <Button title="Your lists" variant="secondary" onPress={onLists} testID="import-open-lists" />
          <Button title="Import more" variant="quiet" onPress={onRestart} testID="import-again" />
        </View>
      </View>
    </Card>
  );
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const { colors } = useTheme();
  const share = total ? Math.min(1, done / total) : 0;
  return (
    <View
      style={{ gap: spacing.sm }}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now: done }}
      testID="import-progress"
    >
      <AppText variant="subtitle">{label}</AppText>
      <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
        <View style={[styles.fill, { width: `${Math.round(share * 1000) / 10}%`, backgroundColor: colors.primary }]} />
      </View>
      <AppText variant="caption">
        {done.toLocaleString()} of {total.toLocaleString()}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  drop: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderRadius: radius.lg,
  },
  track: { height: 6, borderRadius: radius.pill, overflow: "hidden" },
  fill: { height: 6, borderRadius: radius.pill },
});
