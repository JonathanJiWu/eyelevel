import React, { useMemo, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type ScrollViewInstance } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
import { GroupLabel } from "@/src/components/ui/Layout";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useCurated } from "@/src/hooks/useCurated";
import { rememberLabel, useFilterLabels } from "@/src/hooks/useFilterLabels";
import { useWatchProviders, useWatchRegions } from "@/src/hooks/useWatch";
import { lookupApi } from "@/src/lib/api";
import { titleCase } from "@/src/lib/text";
import {
  CERTIFICATIONS,
  DECADE_OPTIONS,
  DEFAULT_WATCH_REGION,
  defaultFilters,
  discoverLimitMessage,
  FILTER_LIMITS,
  isProvidersFilter,
  maxYear,
  MIN_YEAR,
  normalizeFilters,
  PERSON_ROLES,
  RATING_MAX_OPTIONS,
  RATING_OPTIONS,
  RUNTIME_OPTIONS,
  SORT_OPTIONS,
  VOTES_MAX_OPTIONS,
  VOTES_OPTIONS,
  type MovieFilters,
  type PersonRole,
  type SortKey,
} from "@/src/lib/filters";
import { radius } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { LookupField } from "./LookupField";
import { ServicesSheet } from "./StreamingSettingsCard";
import { JustWatchCredit } from "./WhereToWatch";

/** Era chips, newest first, the silent era last. */
const ERAS = [...DECADE_OPTIONS].reverse();
/** Shown first in the country list; the rest are one tap away. */
const FEATURED_COUNTRIES = ["US", "GB", "FR", "IT", "JP", "KR", "DE", "ES", "HK", "CN", "TW", "IN", "IR", "SE", "DK", "MX", "BR", "AR"];
/** Languages shown before "Show all languages". */
const FEATURED_LANGUAGES = 12;
/** Other words people search languages by (TMDB names Chinese as Mandarin and Cantonese). */
const LANGUAGE_ALIASES: Record<string, string[]> = { zh: ["chinese"], cn: ["chinese"], fa: ["farsi"] };

/** `list` with `value` added (up to `max` values) or removed. */
function toggled<T>(list: T[], value: T, max = Number.POSITIVE_INFINITY): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value].slice(0, max);
}

function Section({ title, children, hint, onLayout }: { title: string; children: React.ReactNode; hint?: string; onLayout?: (event: LayoutChangeEvent) => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { borderTopColor: colors.border }]} onLayout={onLayout}>
      <GroupLabel>{title}</GroupLabel>
      {hint ? <AppText variant="muted">{hint}</AppText> : null}
      {children}
    </View>
  );
}

/** Popular services offered next to the viewer's own. */
const POPULAR_SERVICES = 12;

/**
 * Streaming services: the viewer's own first, then the country's most popular,
 * and "Choose my services" to say which they have (saved on the device, or on
 * the account when signed in).
 */
function StreamingSection({
  draft,
  set,
  onLayout,
}: {
  draft: MovieFilters;
  set: (patch: Partial<MovieFilters>) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const streaming = useStreaming();
  const [choosing, setChoosing] = useState(false);
  const region = draft.watchRegion ?? (streaming.ready ? streaming.region : DEFAULT_WATCH_REGION);
  const regions = useWatchRegions();
  const { providers, byId, error } = useWatchProviders(region);
  const regionName = regions.find((r) => r.code === region)?.name ?? region;
  const mine = isProvidersFilter(draft, streaming.services, streaming.region);
  const ids = Array.from(new Set([...draft.providers, ...streaming.services, ...providers.slice(0, POPULAR_SERVICES).map((p) => p.id)]));
  const toggle = (id: number) => {
    const next = draft.providers.includes(id) ? draft.providers.filter((p) => p !== id) : [...draft.providers, id].slice(0, FILTER_LIMITS.providers);
    set({ providers: next, watchRegion: next.length ? region : null });
  };
  return (
    <Section title="Streaming" hint={`Only films you can stream in ${regionName}, with a subscription or free. Rentals don't count.`} onLayout={onLayout}>
      <Button title="Choose my services" variant="quiet" onPress={() => setChoosing(true)} style={styles.start} testID="choose-services" />
      <ChipRow>
        {streaming.services.length ? (
          <Chip
            label="All my services"
            icon="live-tv"
            selected={mine}
            onPress={() => set(mine ? { providers: [], watchRegion: null } : { providers: [...streaming.services], watchRegion: streaming.region })}
            testID="streaming-mine"
          />
        ) : null}
        {ids.map((id) => (
          <Chip key={id} label={byId.get(id)?.name ?? `Service #${id}`} selected={draft.providers.includes(id)} onPress={() => toggle(id)} testID={`provider-${id}`} />
        ))}
      </ChipRow>
      {error ? <AppText variant="caption">{error}</AppText> : null}
      <JustWatchCredit />
      {/* Over Filters, which stay as they were underneath. */}
      <ServicesSheet visible={choosing} onClose={() => setChoosing(false)} />
    </Section>
  );
}

/** The role a person usually has, from their TMDB known-for department. */
function defaultRole(department: string | null): PersonRole {
  switch (department) {
    case "Directing":
      return "director";
    case "Acting":
      return "cast";
    case "Writing":
      return "writer";
    case "Camera":
      return "cinematography";
    case "Sound":
      return "composer";
    case "Editing":
      return "editor";
    default:
      return "any";
  }
}

interface FilterSheetProps {
  visible: boolean;
  filters: MovieFilters;
  onApply: (filters: MovieFilters) => void;
  onClose: () => void;
  /** Names for sort orders where they mean something else (e.g. "Most wanted" for a group). */
  sortLabels?: Partial<Record<SortKey, string>>;
  /**
   * Whether to hold the filters to what one Discover request can combine.
   * Lists filtered in the app (e.g. Watch together) don't need that.
   */
  discoverLimits?: boolean;
  /** Opens scrolled to this section ("Add my services" on a film page opens them at Streaming). */
  startAt?: "streaming";
}

/** Combined filter editor. The draft is created fresh each time it opens. */
export function FilterSheet(props: FilterSheetProps) {
  return props.visible ? <FilterForm {...props} /> : null;
}

function FilterForm({ filters, onApply, onClose, sortLabels, discoverLimits = true, startAt }: FilterSheetProps) {
  const { genres, languages, countries } = useReferenceData();
  const { suggestions } = useCurated();
  const [draft, setDraft] = useState<MovieFilters>(filters);
  const labels = useFilterLabels(draft);
  const [yearFrom, setYearFrom] = useState(filters.yearFrom?.toString() ?? "");
  const [yearTo, setYearTo] = useState(filters.yearTo?.toString() ?? "");
  const [yearError, setYearError] = useState<string | null>(null);
  const [showAllLanguages, setShowAllLanguages] = useState(false);
  const [languageQuery, setLanguageQuery] = useState("");
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  // More filters (Themes & movements, Studios, Country of origin, Original language, Reception, Runtime, Age rating (US)) starts open when one of them is set.
  const [moreOpen, setMoreOpen] = useState(
    () =>
      filters.keywords.length > 0 ||
      filters.companies.length > 0 ||
      filters.countries.length > 0 ||
      filters.languages.length > 0 ||
      filters.ratingMin !== null ||
      filters.ratingMax !== null ||
      filters.votesMin !== null ||
      filters.votesMax !== null ||
      filters.runtimes.length > 0 ||
      filters.certifications.length > 0,
  );

  const set = (patch: Partial<MovieFilters>) => setDraft((d) => ({ ...d, ...patch }));

  // Opening at Streaming: scrolled so the section starts at the top, once, when it's first laid out.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const startedAt = useRef(false);
  const scrollToStart = (event: LayoutChangeEvent) => {
    if (startedAt.current) return;
    startedAt.current = true;
    scrollRef.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
  };

  /** Genre chips cycle: off → included → excluded → off. */
  const cycleGenre = (id: number) => {
    if (draft.genres.includes(id)) {
      set({ genres: draft.genres.filter((g) => g !== id), excludeGenres: [...draft.excludeGenres, id].slice(0, FILTER_LIMITS.excludeGenres) });
    } else if (draft.excludeGenres.includes(id)) {
      set({ excludeGenres: draft.excludeGenres.filter((g) => g !== id) });
    } else {
      set({ genres: [...draft.genres, id].slice(0, FILTER_LIMITS.genres) });
    }
  };

  const toggleKeyword = (id: number, name: string) => {
    rememberLabel("keywords", id, name);
    set({ keywords: draft.keywords.includes(id) ? draft.keywords.filter((k) => k !== id) : [...draft.keywords, id].slice(0, FILTER_LIMITS.keywords) });
  };
  const toggleCompany = (id: number, name: string) => {
    rememberLabel("companies", id, name);
    set({ companies: draft.companies.includes(id) ? draft.companies.filter((c) => c !== id) : [...draft.companies, id].slice(0, FILTER_LIMITS.companies) });
  };

  // Collapsed lists still show every chosen value.
  const shownLanguages = useMemo(() => {
    const q = languageQuery.trim().toLowerCase();
    if (q) return languages.filter((l) => l.name.toLowerCase().includes(q) || l.code === q || LANGUAGE_ALIASES[l.code]?.some((a) => a.includes(q)));
    if (showAllLanguages) return languages;
    const featured = languages.slice(0, FEATURED_LANGUAGES);
    return [...featured, ...languages.filter((l) => draft.languages.includes(l.code) && !featured.includes(l))];
  }, [languages, showAllLanguages, languageQuery, draft.languages]);

  const shownCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (q) return countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q);
    if (showAllCountries) return countries;
    const featured = FEATURED_COUNTRIES.map((code) => countries.find((c) => c.code === code)).filter((c): c is (typeof countries)[number] => !!c);
    const chosen = countries.filter((c) => draft.countries.includes(c.code) && !FEATURED_COUNTRIES.includes(c.code));
    return [...chosen, ...featured];
  }, [countries, showAllCountries, countryQuery, draft.countries]);

  const tooBroad = discoverLimits ? discoverLimitMessage(draft) : null;

  const extraThemes = draft.keywords.filter((id) => !suggestions.themes.some((t) => t.id === id));
  const extraStudios = draft.companies.filter((id) => !suggestions.studios.some((s) => s.id === id));

  const apply = () => {
    const parse = (value: string) => (value.trim() ? Number(value.trim()) : null);
    const from = parse(yearFrom);
    const to = parse(yearTo);
    const valid = (y: number | null) => y === null || (Number.isInteger(y) && y >= MIN_YEAR && y <= maxYear());
    if (!valid(from) || !valid(to)) {
      setYearError(`Years must be between ${MIN_YEAR} and ${maxYear()}.`);
      return;
    }
    if (from !== null && to !== null && from > to) {
      setYearError("“From” must be before “To”.");
      return;
    }
    if (tooBroad) return;
    onApply(normalizeFilters({ ...draft, yearFrom: from, yearTo: to }));
    onClose();
  };

  const reset = () => {
    setDraft({ ...defaultFilters(), sort: draft.sort });
    setYearFrom("");
    setYearTo("");
    setYearError(null);
  };

  /** Typing a range replaces the decade chips. */
  const setYears = (from: string, to: string) => {
    setYearFrom(from);
    setYearTo(to);
    setYearError(null);
    if (draft.decades.length) set({ decades: [] });
  };

  /** Decade chips replace a typed range. */
  const toggleDecade = (key: string) => {
    set({ decades: toggled(draft.decades, key) });
    setYearFrom("");
    setYearTo("");
    setYearError(null);
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Filters"
      testID="filter-sheet"
      maxWidth={680}
      scrollRef={scrollRef}
      footer={
        <View style={styles.footer}>
          {tooBroad ? <Notice tone="danger">{tooBroad}</Notice> : null}
          <View style={styles.footerButtons}>
            <Button title="Reset" variant="secondary" onPress={reset} testID="filters-reset" />
            <Button title="Show results" onPress={apply} disabled={!!tooBroad} testID="filters-apply" />
          </View>
        </View>
      }
    >
      <Section title="Sort">
        <ChipRow>
          {SORT_OPTIONS.map((o) => (
            <Chip key={o.key} label={sortLabels?.[o.key] ?? o.label} selected={draft.sort === o.key} onPress={() => set({ sort: o.key })} testID={`sort-${o.key}`} />
          ))}
        </ChipRow>
      </Section>

      <StreamingSection draft={draft} set={set} onLayout={startAt === "streaming" ? scrollToStart : undefined} />

      <Section title="Genres" hint="Tap once to include a genre, twice to exclude it.">
        <ChipRow>
          {genres.map((g) => (
            <Chip
              key={g.id}
              label={g.name}
              selected={draft.genres.includes(g.id)}
              tone={draft.excludeGenres.includes(g.id) ? "exclude" : "default"}
              onPress={() => cycleGenre(g.id)}
              testID={`genre-${g.id}`}
            />
          ))}
        </ChipRow>
        {draft.genres.length > 1 ? (
          <Segmented
            value={draft.genreMode}
            onChange={(genreMode) => set({ genreMode })}
            options={[
              { value: "any", label: "Match any genre" },
              { value: "all", label: "Match all genres" },
            ]}
          />
        ) : null}
      </Section>

      <Section title="Era">
        <ChipRow>
          {ERAS.map((era) => (
            <Chip
              key={era.key}
              label={era.label}
              selected={draft.decades.includes(era.key)}
              onPress={() => toggleDecade(era.key)}
              testID={`decade-${era.from ?? "silent"}`}
            />
          ))}
        </ChipRow>
        <View style={styles.yearRow}>
          <View style={{ flex: 1 }}>
            <TextField
              placeholder="From"
              value={yearFrom}
              onChangeText={(t) => setYears(t.replace(/\D/g, "").slice(0, 4), yearTo)}
              keyboardType="number-pad"
              accessibilityLabel="Release year from"
              testID="year-from"
            />
          </View>
          <AppText variant="caption">to</AppText>
          <View style={{ flex: 1 }}>
            <TextField
              placeholder="To"
              value={yearTo}
              onChangeText={(t) => setYears(yearFrom, t.replace(/\D/g, "").slice(0, 4))}
              keyboardType="number-pad"
              accessibilityLabel="Release year to"
              testID="year-to"
            />
          </View>
        </View>
        {yearError ? <Notice tone="danger">{yearError}</Notice> : null}
      </Section>

      <Section title="Who made it" hint="Directors, cast, writers, cinematographers, composers, editors. Every person must match.">
        {draft.people.map((person, index) => (
          <View key={`${person.id}-${index}`} style={styles.personRow} testID={`person-${person.id}`}>
            <View style={styles.personHeader}>
              <AppText style={styles.personName} numberOfLines={1}>
                {labels.person(person.id) ?? `Person #${person.id}`}
              </AppText>
              <IconButton
                icon="close"
                size={18}
                label={`Remove ${labels.person(person.id) ?? "person"}`}
                onPress={() => set({ people: draft.people.filter((_, i) => i !== index) })}
                testID={`person-${person.id}-remove`}
              />
            </View>
            <ChipRow>
              {PERSON_ROLES.map((role) => (
                <Chip
                  key={role.key}
                  label={role.label}
                  selected={person.role === role.key}
                  onPress={() => set({ people: draft.people.map((p, i) => (i === index ? { ...p, role: role.key } : p)) })}
                  testID={`person-${person.id}-role-${role.key}`}
                />
              ))}
            </ChipRow>
          </View>
        ))}
        {draft.people.length < FILTER_LIMITS.people ? (
          <LookupField
            placeholder="Search a director, actor, cinematographer…"
            search={async (q, signal) => (await lookupApi.people(q, signal)).results}
            describe={(p) => [p.department, p.knownFor.join(", ")].filter(Boolean).join(" · ") || null}
            exclude={draft.people.map((p) => p.id)}
            onPick={(p) => {
              rememberLabel("people", p.id, p.name);
              set({ people: [...draft.people, { id: p.id, role: defaultRole(p.department) }] });
            }}
            testID="people-search"
          />
        ) : null}
      </Section>

      <Button
        title={moreOpen ? "Fewer filters" : "More filters"}
        variant="quiet"
        onPress={() => setMoreOpen((open) => !open)}
        aria-expanded={moreOpen}
        style={styles.start}
        testID="filters-more"
      />
      {moreOpen ? (
        <>
          <Section title="Themes & movements">
            <ChipRow>
              {suggestions.themes.map((t) => (
                <Chip key={t.id} label={titleCase(t.name)} selected={draft.keywords.includes(t.id)} onPress={() => toggleKeyword(t.id, t.name)} testID={`theme-${t.id}`} />
              ))}
              {extraThemes.map((id) => (
                <Chip key={id} label={titleCase(labels.keyword(id) ?? `Theme #${id}`)} selected onPress={() => toggleKeyword(id, labels.keyword(id) ?? "")} testID={`theme-${id}`} />
              ))}
            </ChipRow>
            <LookupField
              placeholder="Search themes: noir, heist, road movie…"
              search={async (q, signal) => (await lookupApi.keywords(q, signal)).results.map((k) => ({ ...k, name: titleCase(k.name) }))}
              exclude={draft.keywords}
              disabled={draft.keywords.length >= FILTER_LIMITS.keywords}
              onPick={(k) => toggleKeyword(k.id, k.name)}
              testID="theme-search"
            />
            {draft.keywords.length > 1 ? (
              <Segmented
                value={draft.keywordMode}
                onChange={(keywordMode) => set({ keywordMode })}
                options={[
                  { value: "any", label: "Any of these" },
                  { value: "all", label: "All of these" },
                ]}
              />
            ) : null}
          </Section>

          <Section title="Studios">
            <ChipRow>
              {suggestions.studios.map((s) => (
                <Chip key={s.id} label={s.name} selected={draft.companies.includes(s.id)} onPress={() => toggleCompany(s.id, s.name)} testID={`studio-${s.id}`} />
              ))}
              {extraStudios.map((id) => (
                <Chip key={id} label={labels.company(id) ?? `Studio #${id}`} selected onPress={() => toggleCompany(id, labels.company(id) ?? "")} testID={`studio-${id}`} />
              ))}
            </ChipRow>
            <LookupField
              placeholder="Search studios"
              search={async (q, signal) => (await lookupApi.companies(q, signal)).results}
              describe={(c) => c.country}
              exclude={draft.companies}
              disabled={draft.companies.length >= FILTER_LIMITS.companies}
              onPick={(c) => toggleCompany(c.id, c.name)}
              testID="studio-search"
            />
          </Section>

          <Section title="Country of origin">
            {showAllCountries ? (
              <TextField placeholder="Search countries" value={countryQuery} onChangeText={setCountryQuery} icon="search" accessibilityLabel="Search countries" />
            ) : null}
            <ChipRow>
              <Chip label="Anywhere" selected={!draft.countries.length} onPress={() => set({ countries: [] })} testID="country-any" />
              {shownCountries.map((c) => (
                <Chip
                  key={c.code}
                  label={c.name}
                  selected={draft.countries.includes(c.code)}
                  onPress={() => set({ countries: toggled(draft.countries, c.code, FILTER_LIMITS.countries) })}
                  testID={`country-${c.code}`}
                />
              ))}
            </ChipRow>
            {countries.length > FEATURED_COUNTRIES.length ? (
              <Button
                title={showAllCountries ? "Show fewer countries" : "Show all countries"}
                variant="quiet"
                onPress={() => setShowAllCountries((v) => !v)}
                style={{ alignSelf: "flex-start" }}
              />
            ) : null}
          </Section>

          <Section title="Original language">
            {showAllLanguages ? (
              <TextField placeholder="Search languages" value={languageQuery} onChangeText={setLanguageQuery} icon="search" accessibilityLabel="Search languages" />
            ) : null}
            <ChipRow>
              <Chip label="Any" selected={!draft.languages.length} onPress={() => set({ languages: [] })} testID="language-any" />
              {shownLanguages.map((l) => (
                <Chip
                  key={l.code}
                  label={l.name}
                  selected={draft.languages.includes(l.code)}
                  onPress={() => set({ languages: toggled(draft.languages, l.code, FILTER_LIMITS.languages) })}
                  testID={`language-${l.code}`}
                />
              ))}
            </ChipRow>
            {languages.length > FEATURED_LANGUAGES ? (
              <Button
                title={showAllLanguages ? "Show fewer languages" : `Show all ${languages.length} languages`}
                variant="quiet"
                onPress={() => setShowAllLanguages((v) => !v)}
                style={{ alignSelf: "flex-start" }}
              />
            ) : null}
          </Section>

          <Section title="Reception">
            <AppText variant="label">TMDB score</AppText>
            <ChipRow>
              {RATING_OPTIONS.map((r) => (
                <Chip
                  key={String(r)}
                  label={r === null ? "Any" : `${r}+`}
                  selected={draft.ratingMin === r}
                  onPress={() => set({ ratingMin: r, ratingMax: r !== null && draft.ratingMax !== null && r > draft.ratingMax ? null : draft.ratingMax })}
                  testID={`rating-${r ?? "any"}`}
                />
              ))}
            </ChipRow>
            <AppText variant="label">Or disliked</AppText>
            <ChipRow>
              {RATING_MAX_OPTIONS.map((r) => (
                <Chip
                  key={String(r)}
                  label={r === null ? "Any" : `${r} or less`}
                  selected={draft.ratingMax === r}
                  onPress={() => set({ ratingMax: r, ratingMin: r !== null && draft.ratingMin !== null && draft.ratingMin > r ? null : draft.ratingMin })}
                  testID={`rating-max-${r ?? "any"}`}
                />
              ))}
            </ChipRow>
            <AppText variant="label">Seen by many</AppText>
            <ChipRow>
              {VOTES_OPTIONS.map((v) => (
                <Chip key={String(v.value)} label={v.label} selected={draft.votesMin === v.value} onPress={() => set({ votesMin: v.value })} testID={`votes-${v.value ?? "any"}`} />
              ))}
            </ChipRow>
            <AppText variant="label">Or lesser-known</AppText>
            <ChipRow>
              {VOTES_MAX_OPTIONS.map((v) => (
                <Chip
                  key={String(v.value)}
                  label={v.label}
                  selected={draft.votesMax === v.value}
                  onPress={() => set({ votesMax: v.value, votesMin: v.value !== null && draft.votesMin !== null && draft.votesMin > v.value ? null : draft.votesMin })}
                  testID={`votes-max-${v.value ?? "any"}`}
                />
              ))}
            </ChipRow>
          </Section>

          <Section title="Runtime">
            <ChipRow>
              <Chip label="Any length" selected={!draft.runtimes.length} onPress={() => set({ runtimes: [] })} testID="runtime-any" />
              {RUNTIME_OPTIONS.map((r) => (
                <Chip
                  key={r.key}
                  label={r.label}
                  selected={draft.runtimes.includes(r.key)}
                  onPress={() => {
                    // Every length is the same as any length.
                    const runtimes = toggled(draft.runtimes, r.key);
                    set({ runtimes: runtimes.length === RUNTIME_OPTIONS.length ? [] : runtimes });
                  }}
                  testID={`runtime-${r.key}`}
                />
              ))}
            </ChipRow>
          </Section>

          <Section title="Age rating (US)">
            <ChipRow>
              <Chip label="Any" selected={!draft.certifications.length} onPress={() => set({ certifications: [] })} testID="cert-any" />
              {CERTIFICATIONS.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  selected={draft.certifications.includes(c)}
                  onPress={() => set({ certifications: toggled<string>(draft.certifications, c) })}
                  testID={`cert-${c}`}
                />
              ))}
            </ChipRow>
          </Section>
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: "flex-start" },
  footer: { flex: 1, gap: 12 },
  footerButtons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 },
  section: { gap: 8, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
  yearRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  personRow: { gap: 8, paddingBottom: 8 },
  personHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  personName: { flex: 1, fontFamily: fonts.display, fontSize: 22, lineHeight: 26, borderRadius: radius.sm },
});
