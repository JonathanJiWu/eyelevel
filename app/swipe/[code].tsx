import { useLocalSearchParams, useRouter } from "expo-router";
import type { Metadata } from "expo-server";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { RoundPeople } from "@/src/components/swipe/RoundPeople";
import { RoundResults } from "@/src/components/swipe/RoundResults";
import { ShareRound } from "@/src/components/swipe/ShareRound";
import { SwipeDeck, swipeArrowRoom, useFinePointer } from "@/src/components/swipe/SwipeDeck";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { FrozenLook } from "@/src/components/ui/FrozenLook";
import { Card } from "@/src/components/ui/Layout";
import { LiveText } from "@/src/components/ui/LiveText";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useTheme } from "@/src/context/ThemeContext";
import { joinRound, recordSwipe, removeSwiper, startNextRound, undoSwipe } from "@/src/data/swipes";
import { useResponsive } from "@/src/hooks/useResponsive";
import { buildRoundFilms, sourceParams, swipeError, useRecentRounds, useRound, useSwipeIdentity } from "@/src/hooks/useSwipe";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase, loadFirebase } from "@/src/lib/firebase";
import { tmdbImage } from "@/src/lib/images";
import { SWIPE_METADATA } from "@/src/lib/pageMetadata";
import { formatRoundCode, MAX_SWIPER_NAME, nextFilmIndex, type RoundFilm, type Swiper } from "@/src/lib/swipe";
import { radius, spacing } from "@/src/theme/colors";

/**
 * What a round's link shows when it's shared in a chat app. Every round has
 * the same page, built with the site, so it says what a round is, not whose.
 */
export function generateMetadata(): Metadata {
  return SWIPE_METADATA;
}

/**
 * A round of Swipe together (/swipe/<code>): where its link, QR code and code
 * lead. Before joining: who started it and what's in it, and a first name for
 * guests (members join as themselves). Then the ten films to swipe, and the
 * matches as everyone swipes. The invite panel is always one tap away.
 */
export default function RoundScreen() {
  // invite=1: just started, so show how to get everyone in. follow=1: came
  // from the round before (ten more), so join as before.
  const params = useLocalSearchParams<{ code: string; invite?: string; follow?: string }>();
  const code = typeof params.code === "string" ? params.code.toUpperCase() : "";
  const router = useRouter();
  const { colors } = useTheme();
  const { toast, confirm } = useFeedback();
  const { height: windowHeight } = useWindowDimensions();
  const { isPhone, contentWidth } = useResponsive();
  const finePointer = useFinePointer();
  const { genreName } = useReferenceData();
  const { round, status, error, expired, swipers, me, myId } = useRound(code);
  const identity = useSwipeIdentity();
  const recent = useRecentRounds();

  const [name, setName] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<{ message: string; signIn: boolean } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(params.invite === "1");
  // Swipes on their way to the database, so the next card shows at once.
  const [pending, setPending] = useState<Record<number, boolean | null>>({});
  const [tenMoreBusy, setTenMoreBusy] = useState(false);
  const autoJoined = useRef<string | null>(null);
  useEffect(() => {
    if (identity.savedName) setName((current) => current || identity.savedName);
  }, [identity.savedName]);

  const join = useCallback(async (asName?: string) => {
    if (!round) return;
    setJoining(true);
    setJoinError(null);
    try {
      const who = await identity.identify(asName ?? name);
      const { db } = await loadFirebase();
      await joinRound(db, round, who.uid, { name: who.name, color: who.color, account: who.account });
    } catch (e) {
      setJoinError(swipeError(e, "We couldn't join this round."));
    } finally {
      setJoining(false);
    }
  }, [round, identity, name]);

  // Members join as themselves, straight away; guests give a name first,
  // unless they're following on from the round before.
  const following = params.follow === "1";
  useEffect(() => {
    if (!round || me || expired || autoJoined.current === round.code) return;
    const asGuest = following && !identity.member && identity.guestId && identity.savedName;
    if (!identity.member && !asGuest) return;
    autoJoined.current = round.code;
    void join(identity.member ? undefined : identity.savedName);
  }, [round, me, expired, following, identity.member, identity.guestId, identity.savedName, join]);

  // Remember the round on this device once you're in it.
  const { remember } = recent;
  useEffect(() => {
    if (me && code) void remember(code);
  }, [me, code, remember]);

  // Your swipes: saved ones, plus those still on their way (an undone swipe is null).
  const mine = useMemo(() => {
    if (!me) return null;
    const likes = new Set(me.likes);
    const passes = new Set(me.passes);
    for (const [key, liked] of Object.entries(pending)) {
      const id = Number(key);
      likes.delete(id);
      passes.delete(id);
      if (liked !== null) (liked ? likes : passes).add(id);
    }
    return { ...me, likes: [...likes], passes: [...passes] };
  }, [me, pending]);
  const people = useMemo(() => (mine ? swipers.map((s) => (s.id === mine.id ? mine : s)) : swipers), [swipers, mine]);

  // Forget a pending swipe (or undo) once the database has it.
  useEffect(() => {
    if (!me) return;
    setPending((current) => {
      const keys = Object.keys(current).filter((key) => {
        const id = Number(key);
        const liked = current[id];
        if (liked === null) return me.likes.includes(id) || me.passes.includes(id);
        return liked ? !me.likes.includes(id) : !me.passes.includes(id);
      });
      return keys.length === Object.keys(current).length ? current : Object.fromEntries(keys.map((k) => [k, current[Number(k)]]));
    });
  }, [me]);

  const forgetPending = useCallback((id: number) => {
    setPending((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  const swipe = useCallback(
    (film: RoundFilm, liked: boolean) => {
      if (!myId) return;
      setPending((current) => ({ ...current, [film.id]: liked }));
      recordSwipe(getFirebase().db, code, myId, film.id, liked).catch((e) => {
        forgetPending(film.id);
        toast(friendlyError(e, "That swipe didn't save. Try again."), { type: "error" });
      });
    },
    [code, myId, toast, forgetPending],
  );

  // Swipes go in order, so the last one taken back is the film just before
  // the one on top (the last film, once you're done).
  const swipedCount = round ? nextFilmIndex(mine, round.films) : 0;
  const lastSwiped = round && swipedCount > 0 ? round.films[swipedCount - 1] : null;
  const undo = useCallback(() => {
    if (!myId || !lastSwiped) return;
    const id = lastSwiped.id;
    setPending((current) => ({ ...current, [id]: null }));
    undoSwipe(getFirebase().db, code, myId, id).catch((e) => {
      forgetPending(id);
      toast(friendlyError(e, "We couldn't take that swipe back. Try again."), { type: "error" });
    });
  }, [code, myId, lastSwiped, toast, forgetPending]);

  const tenMore = async () => {
    if (!round || !mine) return;
    if (round.next) {
      router.push({ pathname: "/swipe/[code]", params: { code: round.next, follow: "1" } });
      return;
    }
    setTenMoreBusy(true);
    try {
      const { films } = await buildRoundFilms({
        params: sourceParams(round.query),
        exclude: new Set([...round.seen, ...round.films.map((f) => f.id)]),
        genreName,
      });
      const next = await startNextRound(getFirebase().db, mine.id, round, { hostName: mine.name, pool: round.pool, films });
      router.push({ pathname: "/swipe/[code]", params: { code: next, follow: "1" } });
    } catch (e) {
      toast(swipeError(e, "We couldn't start ten more.").message, { type: "error" });
    } finally {
      setTenMoreBusy(false);
    }
  };

  if (status === "loading") return <LoadingState />;
  if (status === "error") return <ErrorState message={error ?? "We couldn't open this round."} />;
  if (status === "missing" || !round) {
    return (
      <Centered>
        <EmptyState
          icon="search-off"
          title="There's no round with this code"
          message="Check the code, or start a round of your own."
          actionLabel="Start a round"
          onAction={() => router.replace("/swipe")}
          testID="round-missing"
        />
      </Centered>
    );
  }
  if (expired) {
    return (
      <Centered>
        <EmptyState
          icon="timer-off"
          title="This round has ended"
          message="Rounds last a day. Start a new one and get everyone back in."
          actionLabel="Start a round"
          onAction={() => router.replace("/swipe")}
          testID="round-expired"
        />
      </Centered>
    );
  }

  const wide = !isPhone;
  const mainWidth = wide ? Math.min(460, contentWidth - 360) : contentWidth;
  // Small arrows beside the card, where that still leaves room for a good-sized card.
  const arrowRoom = 2 * swipeArrowRoom(finePointer);
  const arrows = mainWidth - arrowRoom >= 200;
  const cardRoom = mainWidth - (arrows ? arrowRoom : 0);
  // Room around the cards for the header, who's in, "n of 10" and the
  // buttons (and on a computer the hint under them), so they all fit.
  const deckHeight = Math.max(320, Math.min(cardRoom * 1.5, windowHeight - (wide ? 350 : 300)));
  const deckWidth = Math.min(cardRoom, Math.round(deckHeight / 1.5));

  // Not in it yet: who started it, what's in it, and joining.
  if (!me) {
    return (
      <Centered>
        <Card testID="round-join">
          <View style={{ gap: spacing.md }}>
            <AppText variant="display" accessibilityRole="header" testID="round-join-title">
              {round.hostName} wants to pick a film with you
            </AppText>
            <AppText variant="muted" testID="round-join-line">
              Ten films from {round.pool}: swipe right if you&apos;d watch it.
            </AppText>
            <PosterStrip films={round.films} />
            {identity.member ? (
              <Button title={`Join as ${identity.member.name}`} loading={joining} onPress={() => join()} testID="round-join-button" />
            ) : (
              <>
                <TextField
                  label="Your first name"
                  value={name}
                  onChangeText={setName}
                  placeholder="So everyone knows who's who"
                  maxLength={MAX_SWIPER_NAME}
                  autoComplete="given-name"
                  returnKeyType="go"
                  onSubmitEditing={() => join()}
                  testID="round-join-name"
                />
                <Button title="Join and start swiping" loading={joining} disabled={!identity.ready} onPress={() => join()} testID="round-join-button" />
                <AppText variant="muted">No account needed. Have one? Sign in first to swipe as yourself and save your matches.</AppText>
              </>
            )}
            {joinError ? (
              <View style={{ gap: spacing.sm }}>
                <Notice tone="danger">{joinError.message}</Notice>
                {joinError.signIn ? (
                  <View style={styles.row}>
                    <Button title="Sign in" variant="secondary" onPress={() => router.push({ pathname: "/login", params: { redirect: `/swipe/${code}` } })} />
                    <Button title="Create account" variant="secondary" onPress={() => router.push({ pathname: "/register", params: { redirect: `/swipe/${code}` } })} />
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </Card>
      </Centered>
    );
  }

  // Matches only count once everyone in the round has swiped, so whoever
  // started it can take out someone who left without finishing.
  const takeOut = async (person: Swiper) => {
    const ok = await confirm({
      title: `Take ${person.name} out of this round?`,
      message: `Their swipes won't count, so the rest of you get your matches. They can join again with the link.`,
      confirmLabel: "Take out",
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeSwiper(getFirebase().db, round.code, person.id);
      toast(`${person.name} is out of this round`);
    } catch (e) {
      toast(friendlyError(e, "We couldn't take them out."), { type: "error" });
    }
  };

  const index = nextFilmIndex(mine, round.films);
  const finished = index >= round.films.length;
  const filmIds = round.films.map((f) => f.id);
  // The round while swiping keeps its look from before the declutter: its header row, the people, the deck and the invite panel.
  const invite = <FrozenLook><ShareRound code={round.code} hostName={round.hostName} qrSize={wide ? 200 : 180} /></FrozenLook>;

  return (
    <ScrollView contentContainerStyle={[styles.page, { alignItems: "center" }]} testID="round-screen">
      <View style={{ width: wide ? mainWidth + 360 : contentWidth, gap: spacing.lg }}>
        <FrozenLook>
        <View style={{ gap: spacing.sm }}>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <View
              style={{ gap: 2, flexShrink: 1 }} // spacing-ok: drawn in a frozen region
            >
              <AppText variant="eyebrow" color={colors.primary}>
                Round {round.number > 1 ? `${round.number} · ` : ""}
                {formatRoundCode(round.code)}
              </AppText>
              <AppText variant="caption" numberOfLines={1}>
                {round.pool}
              </AppText>
            </View>
            {!wide ? (
              <Button title={inviteOpen ? "Hide" : "Invite"} icon={inviteOpen ? "expand-less" : "qr-code-2"} variant="outline" size="sm" onPress={() => setInviteOpen((v) => !v)} testID="round-invite-toggle" />
            ) : null}
          </View>
          <RoundPeople swipers={people} filmIds={filmIds} myId={myId} onRemove={round.createdBy === myId ? takeOut : undefined} />
        </View>
        </FrozenLook>

        {round.next && finished ? (
          <Notice tone="success">
            Someone started ten more films. <AppText variant="label" color={colors.primary} onPress={() => router.push({ pathname: "/swipe/[code]", params: { code: round.next!, follow: "1" } })} testID="round-next-link">Swipe them →</AppText>
          </Notice>
        ) : null}

        <View style={[styles.columns, { flexDirection: wide ? "row" : "column" }]}>
          <View style={{ width: mainWidth, gap: spacing.md }}>
            {!wide && inviteOpen ? invite : null}
            {finished ? (
              <>
                <RoundResults round={round} swipers={people} myId={myId} width={mainWidth} onTenMore={tenMore} tenMoreBusy={tenMoreBusy} onNewRound={() => router.push("/swipe")} />
                {!round.next ? (
                  <Button title="Change my last answer" icon="undo" variant="quiet" onPress={undo} style={{ alignSelf: "center" }} testID="round-undo" />
                ) : null}
              </>
            ) : (
              <FrozenLook>
              <View style={{ gap: spacing.sm, alignItems: "center" }}>
                <LiveText variant="caption" testID="swipe-progress">{`${index + 1} of ${round.films.length}`}</LiveText>
                <SwipeDeck
                  films={round.films}
                  index={index}
                  onSwipe={swipe}
                  width={deckWidth}
                  height={deckHeight}
                  showKeys={wide}
                  arrows={arrows}
                  onUndo={undo}
                  canUndo={index > 0}
                />
              </View>
              </FrozenLook>
            )}
          </View>
          {wide ? <View style={{ width: 320, gap: spacing.md }}>{invite}</View> : null}
        </View>
      </View>
    </ScrollView>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView contentContainerStyle={[styles.page, { alignItems: "center" }]}>
      <View style={{ width: "100%", maxWidth: 560 }}>{children}</View>
    </ScrollView>
  );
}

function PosterStrip({ films }: { films: RoundFilm[] }) {
  const { colors } = useTheme();
  return (
    <View style={styles.strip} accessibilityLabel={`Films in this round include ${films.slice(0, 3).map((f) => f.title).join(", ")}`}>
      {films.slice(0, 5).map((film, i) => {
        const poster = tmdbImage(film.posterPath, "w154");
        return (
          <View
            key={film.id}
            style={[
              styles.stripPoster,
              {
                backgroundColor: colors.posterFallback,
                borderColor: colors.border,
                marginLeft: i ? -18 : 0, // spacing-ok: the posters overlap, fanned
                transform: [{ rotate: `${(i - 2) * 4}deg` }],
              },
            ]}
          >
            {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
          </View>
        );
      })}
      <AppText variant="caption" style={styles.more}>
        + {films.length - Math.min(5, films.length)} more
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: spacing.lg, paddingBottom: spacing.xxl * 2 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  columns: { gap: spacing.xl, alignItems: "flex-start" },
  strip: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.sm },
  // 64 × 96, narrower (still 2:3) when five and "+ N more" don't fit.
  stripPoster: { width: 64, aspectRatio: 2 / 3, flexShrink: 1, borderRadius: radius.md, overflow: "hidden", borderWidth: 2 },
  more: { marginLeft: spacing.md, flexShrink: 0 },
});
