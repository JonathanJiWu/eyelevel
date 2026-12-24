import { useLocalSearchParams, useRouter } from "expo-router";
import type { Metadata } from "expo-server";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { personTarget, ReportSheet } from "@/src/components/safety/ReportSheet";
import { PickGrid } from "@/src/components/send/PickGrid";
import { SendStatus } from "@/src/components/send/SendStatus";
import { SwipeDeck, swipeArrowRoom, useFinePointer, type DeckLabels } from "@/src/components/swipe/SwipeDeck";
import { TrailerPlayer, type TrailerFilm } from "@/src/components/trailers/TrailerPlayer";
import { ViewSwitch, type FilmView, type ViewSwitchChoice } from "@/src/components/ViewSwitch";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { FrozenLook } from "@/src/components/ui/FrozenLook";
import MaterialIcons from "@/src/components/ui/icons";
import { LiveText } from "@/src/components/ui/LiveText";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/src/components/ui/States";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useLibrary } from "@/src/context/LibraryContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useTheme } from "@/src/context/ThemeContext";
import { SendsOffError, startPick } from "@/src/data/sends";
import type { MovieSnapshot, Send, SendPick } from "@/src/data/types";
import { sendError, useFinishPick, usePick, usePickDecisions } from "@/src/hooks/usePick";
import { useResponsive } from "@/src/hooks/useResponsive";
import { getFirebase } from "@/src/lib/firebase";
import { tmdbImage } from "@/src/lib/images";
import { PICK_METADATA } from "@/src/lib/pageMetadata";
import { toRoundFilm } from "@/src/lib/sends";
import { radius, spacing } from "@/src/theme/colors";

/**
 * What a send's link shows when it's shared in a chat app. Every send has the
 * same page, built with the site, so it says what a send is, not whose.
 */
export function generateMetadata(): Metadata {
  return PICK_METADATA;
}

/** Right keeps a film, left skips it. */
const LABELS: DeckLabels = { like: "Keep", pass: "Skip", likeIcon: "check", likeStamp: "KEEP", passStamp: "SKIP" };
/** The page's widest while going through the films (the grid's room); 640 otherwise. */
const PICKING_WIDTH = 760;

type Finishing = ReturnType<typeof useFinishPick>;

/**
 * A list sent by link (/pick/<code>). Its sender sees who is going through it
 * and can stop sharing. Anyone else sees who sent what and goes through it,
 * signed in: each film as a card to swipe or in a grid, keeping or skipping
 * it, then a collection of the films they kept. A link that's stopped,
 * expired, unknown, or closed to you reads the same: "This link isn't
 * available".
 */
export default function PickScreen() {
  const params = useLocalSearchParams<{ code: string }>();
  const code = typeof params.code === "string" ? params.code.toUpperCase() : "";
  const router = useRouter();
  const { user } = useAuth();
  const { contentWidth } = useResponsive();
  const { send, pick, status, error, isSender, closed, recheck } = usePick(code);
  const finishing = useFinishPick(send, pick?.token ?? null, user?.uid ?? null, recheck);
  const [reporting, setReporting] = useState(false);

  let body: React.ReactNode;
  let picking = false;
  if (status === "loading") body = <LoadingState label="Opening the link…" />;
  else if (status === "missing" || closed) {
    body = <EmptyState icon="link-off" title="This link isn't available" message="It may have been stopped, or it has expired." testID="pick-unavailable" />;
  } else if (status === "error" || !send) body = <ErrorState message={error ?? undefined} />;
  else if (isSender) body = <SendStatus send={send} />;
  else if (!user) {
    body = (
      <Intro send={send} testID="pick-preview">
        <Button
          title="Sign in to pick"
          icon="login"
          onPress={() => router.push({ pathname: "/login", params: { redirect: `/pick/${code}` } })}
          testID="pick-sign-in"
        />
      </Intro>
    );
  } else if (!pick) body = <Start send={send} recheck={recheck} />;
  else if (pick.done) body = <Done send={send} pick={pick} finishing={finishing} />;
  else {
    picking = true;
    body = <Picking send={send} pick={pick} uid={user.uid} finishing={finishing} recheck={recheck} width={Math.min(contentWidth, PICKING_WIDTH)} />;
  }
  // Anyone signed in whom the link is open to can report its sender.
  const reportable = user && send && status === "ready" && !closed && !isSender ? send : null;

  return (
    <ScrollView contentContainerStyle={styles.page} testID="pick-screen">
      <View style={[styles.column, { maxWidth: picking ? PICKING_WIDTH : 640 }]}>
        {body}
        {reportable ? (
          <ReportLink onPress={() => setReporting(true)} />
        ) : null}
      </View>
      <ReportSheet
        target={reporting && reportable ? personTarget({ uid: reportable.createdBy, displayName: reportable.senderName }) : null}
        onClose={() => setReporting(false)}
      />
    </ScrollView>
  );
}

/** Report: a muted link at the end of the page, 44 high. */
function ReportLink({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Report"
      onPress={onPress}
      testID="pick-report"
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.report, { opacity: pressed ? 0.7 : hovered ? 0.85 : 1 }]}
    >
      <MaterialIcons name="outlined-flag" size={18} color={colors.textMuted} />
      <AppText variant="label" color={colors.textMuted}>
        Report
      </AppText>
    </Pressable>
  );
}

/** Who sent what, the note, and the first posters, over the way in (`children`). */
function Intro({ send, testID, children }: { send: Send; testID: string; children: React.ReactNode }) {
  const count = send.films.length;
  return (
    <View testID={testID}>
      <View style={{ gap: spacing.md }}>
        <AppText variant="title" accessibilityRole="header">
          {`${send.senderName} sent you “${send.title}” · ${count} film${count === 1 ? "" : "s"}`}
        </AppText>
        {send.note ? <AppText style={styles.note}>{`“${send.note}”`}</AppText> : null}
        <PosterStrip films={send.films} />
        <AppText variant="muted">
          {`Keep the films you'd watch and skip the rest, as cards or in a grid. The films you keep become a collection in your lists, and in ${send.senderName}'s.`}
        </AppText>
        {children}
      </View>
    </View>
  );
}

/** Signed in and not started yet. */
function Start({ send, recheck }: { send: Send; recheck: () => Promise<boolean> }) {
  const { user, profile, accountReady } = useAuth();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    if (!user || !profile) return;
    setStarting(true);
    setError(null);
    try {
      await startPick(getFirebase().db, send, user.uid, profile.displayName);
    } catch (e) {
      // Refused: the send is read again first (as for a refused save or
      // finish). If it's closed to you now (stopped, expired, a block either
      // way) or has filled up, the page says the link isn't available instead.
      if (e instanceof SendsOffError && !(await recheck())) return;
      setError(sendError(e, "We couldn't start. Try again."));
    } finally {
      setStarting(false);
    }
  };
  return (
    <Intro send={send} testID="pick-intro">
      <Button title="Start" icon="start" loading={starting} disabled={!accountReady} onPress={start} testID="pick-start" />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Intro>
  );
}

/** Going through the films: as cards or in a grid, with how many are decided and Finish. */
function Picking({
  send,
  pick,
  uid,
  finishing,
  recheck,
  width,
}: {
  send: Send;
  pick: SendPick;
  uid: string;
  finishing: Finishing;
  recheck: () => Promise<boolean>;
  width: number;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { confirm } = useFeedback();
  const library = useLibrary();
  const { genreName } = useReferenceData();
  const { height: windowHeight } = useResponsive();
  const fine = useFinePointer();
  const { decided, progress, choose, undo, canUndo, close, reopen } = usePickDecisions(send, pick, uid, recheck);
  const [view, setView] = useState<FilmView>("cards");
  const choices = useRef<Partial<Record<FilmView, ViewSwitchChoice | null>>>({});
  const [trailer, setTrailer] = useState<TrailerFilm | null>(null);
  const films = useMemo(() => send.films.map((film) => toRoundFilm(film, genreName)), [send.films, genreName]);
  const undecided = useMemo(() => films.filter((film) => decided[film.id] === undefined), [films, decided]);

  // Finishing takes the decisions as they are then, final from then on.
  const { finish, busy } = finishing;
  const end = useCallback(
    async (onItsOwn: boolean) => {
      const { kept, skipped } = close();
      if (!(await finish(kept, skipped, onItsOwn))) reopen();
    },
    [close, finish, reopen],
  );
  // Once every film is decided it finishes on its own (when your lists have
  // loaded: the collection's name mustn't be one you have).
  const allDecided = progress.total > 0 && progress.decided === progress.total;
  useEffect(() => {
    if (allDecided && library.ready) void end(true);
  }, [allDecided, library.ready, end]);

  const finishNow = async () => {
    const left = progress.total - progress.decided;
    // With every film decided, nothing is lost by finishing: nothing to ask.
    if (left > 0) {
      const ok = await confirm({
        title: "Finish now?",
        message: `The ${left === 1 ? "film" : `${left} films`} you haven't decided won't be kept. You can't come back to this link after, but you can change your collection like any list.`,
        confirmLabel: "Finish",
      });
      if (!ok) return;
    }
    void end(false);
  };

  // The cards as big as fit in the window, with the page's top and the deck's
  // buttons (and with a mouse, the line about the keys) round them.
  const arrowRoom = 2 * swipeArrowRoom(fine);
  const arrows = width - arrowRoom >= 220;
  const cardRoom = width - (arrows ? arrowRoom : 0);
  const deckHeight = Math.round(Math.max(300, Math.min(cardRoom * 1.5, windowHeight - (fine ? 340 : 300))));
  const deckWidth = Math.min(cardRoom, Math.round(deckHeight / 1.5));

  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* The cards view keeps its header as it was: the deck below is frozen, and anything above it keeps its height. */}
          {view === "cards" ? (
            <AppText variant="eyebrow" color={colors.primary} numberOfLines={1}>
              {`${send.senderName} sent you`}
            </AppText>
          ) : null}
          <AppText variant="title" numberOfLines={1}>
            {send.title}
          </AppText>
        </View>
        <LiveText variant="subtitle" testID="pick-progress">{`${progress.decided} of ${progress.total}`}</LiveText>
      </View>
      {/* Over the cards this row keeps its look too, as Discover's row with the switch does: a taller Finish would move the deck down the page, and drawn lower, its posters and shading come out a shade different. */}
      <FrozenLook off={view !== "cards"}>
      <View style={styles.row}>
        <ViewSwitch value={view} onChange={setView} choices={choices} />
        <Button title="Finish" icon="done" variant={view === "cards" ? "outline" : "main"} size="sm" loading={busy} disabled={!library.ready} onPress={finishNow} testID="pick-finish" />
      </View>
      </FrozenLook>
      {view === "grid" ? (
        <PickGrid films={films} decided={decided} onDecide={(film, keep) => choose(film.id, keep)} />
      ) : undecided.length ? (
        // The deck keeps its look from before the declutter.
        <FrozenLook>
        <SwipeDeck
          films={undecided}
          index={0}
          onSwipe={(film, keep) => choose(film.id, keep)}
          width={deckWidth}
          height={deckHeight}
          showKeys={fine}
          arrows={arrows}
          onUndo={undo}
          canUndo={canUndo}
          labels={LABELS}
          onTap={(film) => router.push({ pathname: "/movie/[id]", params: { id: String(film.id) } })}
          onTrailer={(film) => setTrailer({ id: film.id, title: film.title, year: film.year })}
          testIDPrefix="pick"
        />
        </FrozenLook>
      ) : (
        <EmptyState icon="done-all" title="That's every film" message={busy ? "Finishing…" : "Finish to make your collection."} />
      )}
      <AppText variant="caption" center>
        Finish whenever you like: the films you haven&apos;t decided aren&apos;t kept.
      </AppText>
      <TrailerPlayer film={trailer} onClose={() => setTrailer(null)} />
    </View>
  );
}

/**
 * Finished: what you kept, and your collection of it (known by your picks'
 * token). If it isn't in your lists (making it failed, the page closed first,
 * or you deleted it), it can be made here.
 */
function Done({ send, pick, finishing }: { send: Send; pick: SendPick; finishing: Finishing }) {
  const router = useRouter();
  const library = useLibrary();
  const collection = library.lists.find((l) => l.id === pick.token || l.collection?.source === pick.token) ?? null;
  const name = collection?.name ?? finishing.made;
  const keptFilms = send.films.filter((f) => pick.kept.includes(f.movieId));
  const count = keptFilms.length;
  return (
    <View testID="pick-done">
      <View style={{ gap: spacing.md }}>
        <AppText variant="title" accessibilityRole="header">
          {count ? `You kept ${count} film${count === 1 ? "" : "s"}` : "You kept nothing"}
        </AppText>
        {count ? <PosterStrip films={keptFilms} /> : null}
        {!count ? (
          <AppText variant="muted">{`So there's no collection this time. ${send.senderName} can see that you went through it.`}</AppText>
        ) : name ? (
          <>
            <AppText>{`${count === 1 ? "It's" : "They're"} in your lists now, as “${name}”.`}</AppText>
            <Button
              title="Open your collection"
              onPress={() => router.push({ pathname: "/list/[id]", params: { id: collection?.id ?? pick.token } })}
              testID="pick-open-collection"
              style={styles.alignStart}
            />
          </>
        ) : finishing.busy ? (
          <LoadingState label="Making your collection…" />
        ) : !library.ready ? (
          <LoadingState label="Loading your lists…" />
        ) : (
          <>
            {finishing.error ? <Notice tone="danger">{finishing.error}</Notice> : <AppText variant="muted">There&apos;s no collection of them in your lists.</AppText>}
            <Button
              title={finishing.error ? "Try again" : "Make your collection"}
              variant="secondary"
              onPress={() => finishing.make(keptFilms.map((f) => f.movieId))}
              testID="pick-make-collection"
              style={styles.alignStart}
            />
          </>
        )}
      </View>
    </View>
  );
}

/** The first few posters, fanned out, and how many more. */
function PosterStrip({ films }: { films: MovieSnapshot[] }) {
  const { colors } = useTheme();
  const shown = films.slice(0, 5);
  return (
    <View style={styles.strip} accessibilityLabel={`Films in it include ${shown.slice(0, 3).map((f) => f.title).join(", ")}`}>
      {shown.map((film, i) => {
        const poster = tmdbImage(film.posterPath, "w154");
        return (
          <View
            key={film.movieId}
            testID={`pick-poster-${film.movieId}`}
            style={[
              styles.poster,
              {
                backgroundColor: colors.posterFallback,
                borderColor: colors.border,
                marginLeft: i ? -18 : 0, // spacing-ok: the posters overlap, fanned
                transform: [{ rotate: `${(i - (shown.length - 1) / 2) * 4}deg` }],
              },
            ]}
          >
            {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
          </View>
        );
      })}
      {films.length > shown.length ? (
        <AppText variant="caption" style={styles.more}>
          {`+ ${films.length - shown.length} more`}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, alignItems: "center" },
  column: { width: "100%", gap: spacing.lg },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  note: { fontStyle: "italic" },
  report: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md },
  strip: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.sm, paddingLeft: spacing.sm },
  // 64 × 96, narrower (still 2:3) when five and "+ N more" don't fit.
  poster: { width: 64, aspectRatio: 2 / 3, flexShrink: 1, borderRadius: radius.md, overflow: "hidden", borderWidth: 2 },
  more: { marginLeft: spacing.md, flexShrink: 0 },
  alignStart: { alignSelf: "flex-start" },
});
