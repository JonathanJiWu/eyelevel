import { useLocalSearchParams, useRouter } from "expo-router";
import type { Metadata } from "expo-server";
import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip } from "@/src/components/ui/Chip";
import { PageTitle, ScrollScreen, SectionHeader, ToggleRow } from "@/src/components/ui/Layout";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useLibrary } from "@/src/context/LibraryContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { createRound, fetchRound, joinRound } from "@/src/data/swipes";
import { useCurated } from "@/src/hooks/useCurated";
import { usePublishedProgramme } from "@/src/hooks/useProgramme";
import { buildRoundFilms, swipeError, useRecentRounds, useSwipeIdentity } from "@/src/hooks/useSwipe";
import { loadFirebase } from "@/src/lib/firebase";
import { SWIPE_METADATA } from "@/src/lib/pageMetadata";
import { liveLenses } from "@/src/lib/programme";
import { formatRoundCode, MAX_SWIPER_NAME, parseRoundCode } from "@/src/lib/swipe";
import { spacing } from "@/src/theme/colors";

/** What a link to this page shows in a chat app: the same as a round's link. */
export function generateMetadata(): Metadata {
  return SWIPE_METADATA;
}

/** How many sources show before "More…". */
const FIRST_SOURCES = 5;

const POPULAR = { id: "popular", title: "Popular right now", blurb: "What everyone's watching", params: null as Record<string, string> | null };

/**
 * Starting a round of Swipe together (/swipe): pick what to swipe through,
 * give a first name if you're not signed in, and go. Or join one with its
 * code (/swipe?code=… fills it in).
 */
export default function StartRoundScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string }>();
  const identity = useSwipeIdentity();
  const streaming = useStreaming();
  const library = useLibrary();
  const { genreName } = useReferenceData();
  const recent = useRecentRounds();
  const curated = useCurated();
  const programme = usePublishedProgramme();
  const lenses = useMemo(() => {
    const list = programme.programme ? liveLenses(programme.programme.lenses) : curated.lenses;
    return [POPULAR, ...list.slice(0, 9)];
  }, [programme.programme, curated.lenses]);

  const [source, setSource] = useState(POPULAR.id);
  const [moreSources, setMoreSources] = useState(false);
  const [onServices, setOnServices] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; signIn: boolean } | null>(null);
  const [code, setCode] = useState(typeof params.code === "string" ? params.code : "");
  const [codeError, setCodeError] = useState<string | null>(null);
  useEffect(() => {
    if (identity.savedName) setName((current) => current || identity.savedName);
  }, [identity.savedName]);

  const chosen = lenses.find((l) => l.id === source) ?? POPULAR;
  const hasServices = streaming.services.length > 0;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const watched = new Set(library.library.filter((e) => e.watched).map((e) => e.movieId));
      const { films, query } = await buildRoundFilms({
        params: chosen.params,
        services: onServices && hasServices ? { region: streaming.region, ids: streaming.services } : null,
        exclude: watched,
        genreName,
      });
      const me = await identity.identify(name);
      const { db } = await loadFirebase();
      const pool = onServices && hasServices ? `${chosen.title}, on my services` : chosen.title;
      const roundCode = await createRound(db, me.uid, { hostName: me.name, pool, query, films });
      const round = await fetchRound(db, roundCode);
      if (!round) throw new Error("We couldn't open the new round.");
      await joinRound(db, round, me.uid, { name: me.name, color: me.color, account: me.account });
      await recent.remember(roundCode);
      router.replace({ pathname: "/swipe/[code]", params: { code: roundCode, invite: "1" } });
    } catch (e) {
      setError(swipeError(e, "We couldn't start the round."));
      setBusy(false);
    }
  };

  const join = () => {
    const parsed = parseRoundCode(code);
    if (!parsed.code) {
      setCodeError(parsed.lookAlike ? "Codes never use 0, O, 1, I or L: check those letters." : "A code is six letters and numbers, like K7P 4QX.");
      return;
    }
    setCodeError(null);
    router.push({ pathname: "/swipe/[code]", params: { code: parsed.code } });
  };

  // Five sources, then More…. A source chosen from the rest stays shown when they fold away again.
  const shown = moreSources ? lenses : lenses.filter((l, i) => i < FIRST_SOURCES || l.id === source);

  return (
    <ScrollScreen narrow testID="swipe-start">
      <View style={{ gap: spacing.xl }}>
        <View style={{ gap: spacing.md }} testID="swipe-new">
          <PageTitle>Swipe together</PageTitle>
          <AppText variant="muted" testID="swipe-start-line">
            Everyone swipes the same ten films. Whatever you all like is a match.
          </AppText>

          <AppText variant="label" style={{ marginTop: spacing.sm }}>
            What should we swipe through?
          </AppText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }} testID="swipe-sources">
            {shown.map((lens) => (
              <Chip key={lens.id} label={lens.title} selected={lens.id === source} onPress={() => setSource(lens.id)} testID={`swipe-source-${lens.id}`} />
            ))}
            {lenses.length > FIRST_SOURCES ? <Chip label={moreSources ? "Fewer" : "More…"} onPress={() => setMoreSources((v) => !v)} testID="swipe-sources-more" /> : null}
          </View>
          <AppText variant="caption">{chosen.blurb}</AppText>
          {hasServices ? (
            <ToggleRow
              label="Only on my services"
              description={`Films you can stream tonight on your ${streaming.services.length === 1 ? "service" : `${streaming.services.length} services`}`}
              value={onServices}
              onValueChange={setOnServices}
              testID="swipe-my-services"
            />
          ) : null}
          {identity.member ? (
            <AppText variant="muted">You&apos;ll swipe as {identity.member.name}.</AppText>
          ) : (
            <TextField
              label="Your first name"
              value={name}
              onChangeText={setName}
              placeholder="So everyone knows who's who"
              maxLength={MAX_SWIPER_NAME}
              autoComplete="given-name"
              returnKeyType="go"
              onSubmitEditing={start}
              testID="swipe-name"
            />
          )}
          {error ? (
            <View style={{ gap: spacing.sm }}>
              <Notice tone="danger">{error.message}</Notice>
              {error.signIn ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                  <Button title="Sign in" variant="secondary" onPress={() => router.push({ pathname: "/login", params: { redirect: "/swipe" } })} />
                  <Button title="Create account" variant="secondary" onPress={() => router.push({ pathname: "/register", params: { redirect: "/swipe" } })} />
                </View>
              ) : null}
            </View>
          ) : null}
          <Button title="Start a round" icon="style" loading={busy} disabled={busy || !identity.ready} onPress={start} testID="swipe-start-round" />
        </View>

        <View style={{ gap: spacing.md }} testID="swipe-got-code">
          <SectionHeader title="Got a code?" />
          <TextField
            label="Round code"
            value={code}
            onChangeText={(text) => {
              setCode(text);
              setCodeError(null);
            }}
            placeholder="K7P 4QX"
            autoCapitalize="characters"
            autoCorrect={false}
            error={codeError}
            returnKeyType="go"
            onSubmitEditing={join}
            testID="swipe-join-code"
          />
          <Button title="Join the round" variant="secondary" icon="login" onPress={join} testID="swipe-join" />
        </View>

        {recent.rounds.length ? (
          <View style={{ gap: spacing.sm }} testID="swipe-recent">
            <SectionHeader title="Your rounds today" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
              {recent.rounds.map((r) => (
                <Chip key={r.code} label={formatRoundCode(r.code)} icon="style" href={`/swipe/${r.code}`} onPress={() => router.push({ pathname: "/swipe/[code]", params: { code: r.code } })} />
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </ScrollScreen>
  );
}
