import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button, IconButton } from "@/src/components/ui/Button";
import { Chip, ChipRow, Segmented } from "@/src/components/ui/Chip";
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
  DEFAULT_WATCH_REGION,
  defaultFilters,
  FILTER_LIMITS,
  isProvidersFilter,
  maxYear,
  MIN_YEAR,
  PERSON_ROLES,
  RATING_OPTIONS,
  RUNTIME_OPTIONS,
  SORT_OPTIONS,
  VOTES_MAX_OPTIONS,
  VOTES_OPTIONS,
  type MovieFilters,
  type PersonRole,
} from "@/src/lib/filters";
import { radius } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";
import { LookupField } from "./LookupField";
import { JustWatchCredit } from "./WhereToWatch";

const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960, 1950, 1940, 1930];
/** Shown first in the country list; the rest are one tap away. */
const FEATURED_COUNTRIES = ["US", "GB", "FR", "IT", "JP", "KR", "DE", "ES", "HK", "CN", "TW", "IN", "IR", "SE", "DK", "MX", "BR", "AR"];

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { borderTopColor: colors.border }]}>
      <AppText variant="eyebrow" accessibilityRole="header">
        {title}
      </AppText>
      {hint ? <AppText variant="muted">{hint}</AppText> : null}
      {children}
    </View>
  );
}

/** Popular services offered next to the viewer's own. */
const POPULAR_SERVICES = 12;

/** Streaming services: the viewer's own first, then the country's most popular. */
function StreamingSection({ draft, set }: { draft: MovieFilters; set: (patch: Partial<MovieFilters>) => void }) {
  const streaming = useStreaming();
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
    <Section title="Streaming" hint={`Only films you can stream in ${regionName}, with a subscription or free. Rentals don't count.`}>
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
      {!streaming.services.length ? <AppText variant="caption">Save the services you have in your profile to pick them all in one tap.</AppText> : null}
      <JustWatchCredit />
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
}

/** Combined filter editor. The draft is created fresh each time it opens. */
export function FilterSheet(props: FilterSheetProps) {
  return props.visible ? <FilterForm {...props} /> : null;
}

function FilterForm({ filters, onApply, onClose }: FilterSheetProps) {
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

  const set = (patch: Partial<MovieFilters>) => setDraft((d) => ({ ...d, ...patch }));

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

  const shownLanguages = useMemo(() => {
    const q = languageQuery.trim().toLowerCase();
    const list = q ? languages.filter((l) => l.name.toLowerCase().includes(q) || l.code === q) : languages;
    return showAllLanguages || q ? list : list.slice(0, 12);
  }, [languages, showAllLanguages, languageQuery]);

  const shownCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (q) return countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q);
    if (showAllCountries) return countries;
    const featured = FEATURED_COUNTRIES.map((code) => countries.find((c) => c.code === code)).filter((c): c is (typeof countries)[number] => !!c);
    const selected = draft.country && !FEATURED_COUNTRIES.includes(draft.country) ? countries.filter((c) => c.code === draft.country) : [];
    return [...selected, ...featured];
  }, [countries, showAllCountries, countryQuery, draft.country]);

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
    onApply({ ...draft, yearFrom: from, yearTo: to });
    onClose();
  };

  const reset = () => {
    setDraft({ ...defaultFilters(), sort: draft.sort });
    setYearFrom("");
    setYearTo("");
    setYearError(null);
  };

  const setYears = (from: string, to: string) => {
    setYearFrom(from);
    setYearTo(to);
    setYearError(null);
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Filters"
      testID="filter-sheet"
      maxWidth={680}
      footer={
        <>
          <Button title="Reset" variant="outline" onPress={reset} testID="filters-reset" />
          <Button title="Show results" onPress={apply} testID="filters-apply" />
        </>
      }
    >
      <Section title="Sort by">
        <ChipRow>
          {SORT_OPTIONS.map((o) => (
            <Chip key={o.key} label={o.label} selected={draft.sort === o.key} onPress={() => set({ sort: o.key })} testID={`sort-${o.key}`} />
          ))}
        </ChipRow>
      </Section>

      <StreamingSection draft={draft} set={set} />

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

      <Section title="Era">
        <ChipRow>
          {DECADES.map((d) => (
            <Chip
              key={d}
              label={`${d}s`}
              selected={yearFrom === String(d) && yearTo === String(d + 9)}
              onPress={() => setYears(String(d), String(d + 9))}
              testID={`decade-${d}`}
            />
          ))}
          <Chip label="Silent era" selected={yearFrom === "" && yearTo === "1929"} onPress={() => setYears("", "1929")} testID="decade-silent" />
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
          <Chip label="Anywhere" selected={draft.country === null} onPress={() => set({ country: null })} testID="country-any" />
          {shownCountries.map((c) => (
            <Chip key={c.code} label={c.name} selected={draft.country === c.code} onPress={() => set({ country: c.code })} testID={`country-${c.code}`} />
          ))}
        </ChipRow>
        {countries.length > FEATURED_COUNTRIES.length ? (
          <Button
            title={showAllCountries ? "Show fewer countries" : "Show all countries"}
            variant="ghost"
            size="sm"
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
          <Chip label="Any" selected={draft.language === null} onPress={() => set({ language: null })} testID="language-any" />
          {shownLanguages.map((l) => (
            <Chip key={l.code} label={l.name} selected={draft.language === l.code} onPress={() => set({ language: l.code })} testID={`language-${l.code}`} />
          ))}
        </ChipRow>
        {languages.length > 12 ? (
          <Button
            title={showAllLanguages ? "Show fewer languages" : `Show all ${languages.length} languages`}
            variant="ghost"
            size="sm"
            onPress={() => setShowAllLanguages((v) => !v)}
            style={{ alignSelf: "flex-start" }}
          />
        ) : null}
      </Section>

      <Section title="Reception">
        <AppText variant="label">TMDB score</AppText>
        <ChipRow>
          {RATING_OPTIONS.map((r) => (
            <Chip key={String(r)} label={r === null ? "Any" : `${r}+`} selected={draft.ratingMin === r} onPress={() => set({ ratingMin: r })} testID={`rating-${r ?? "any"}`} />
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
          {RUNTIME_OPTIONS.map((r) => (
            <Chip key={r.key} label={r.label} selected={draft.runtime === r.key} onPress={() => set({ runtime: r.key })} testID={`runtime-${r.key}`} />
          ))}
        </ChipRow>
      </Section>

      <Section title="Age rating (US)">
        <ChipRow>
          <Chip label="Any" selected={draft.certification === null} onPress={() => set({ certification: null })} testID="cert-any" />
          {CERTIFICATIONS.map((c) => (
            <Chip key={c} label={c} selected={draft.certification === c} onPress={() => set({ certification: c })} testID={`cert-${c}`} />
          ))}
        </ChipRow>
      </Section>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: 9, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth },
  yearRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  personRow: { gap: 8, paddingBottom: 6 },
  personHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  personName: { flex: 1, fontFamily: fonts.display, fontSize: 22, lineHeight: 26, borderRadius: radius.sm },
});
