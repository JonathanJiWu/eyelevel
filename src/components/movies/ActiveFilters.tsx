import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { Button } from "@/src/components/ui/Button";
import { Chip } from "@/src/components/ui/Chip";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { useFilterLabels } from "@/src/hooks/useFilterLabels";
import { useProvidersLabel } from "@/src/hooks/useWatch";
import { titleCase } from "@/src/lib/text";
import {
  DECADE_OPTIONS,
  DEFAULT_FILTERS,
  defaultFilters,
  isProvidersFilter,
  personFilterLabel,
  RUNTIME_OPTIONS,
  SORT_OPTIONS,
  VOTES_MAX_OPTIONS,
  VOTES_OPTIONS,
  type MovieFilters,
  type SortKey,
} from "@/src/lib/filters";

/**
 * Removable chips summarizing the active filters, plus "Clear all". Once the
 * viewer has saved streaming services, an "On my services" toggle leads the
 * row (unless `servicesToggle` is false, e.g. for a lens everyone will use).
 */
export function ActiveFilters({
  filters,
  onChange,
  servicesToggle = true,
  sortLabels,
}: {
  filters: MovieFilters;
  onChange: (filters: MovieFilters) => void;
  servicesToggle?: boolean;
  /** Names for sort orders where they mean something else (as in FilterSheet). */
  sortLabels?: Partial<Record<SortKey, string>>;
}) {
  const { genreName, languageName, countryName } = useReferenceData();
  const labels = useFilterLabels(filters);
  const streaming = useStreaming();
  const providersLabel = useProvidersLabel(filters);
  const showToggle = servicesToggle && streaming.ready && streaming.services.length > 0;
  const onMine = isProvidersFilter(filters, streaming.services, streaming.region);
  const chips: { key: string; label: string; clear: Partial<MovieFilters>; exclude?: boolean }[] = [];
  if (filters.sort !== DEFAULT_FILTERS.sort) {
    chips.push({
      key: "sort",
      label: sortLabels?.[filters.sort] ?? SORT_OPTIONS.find((o) => o.key === filters.sort)?.label ?? filters.sort,
      clear: { sort: DEFAULT_FILTERS.sort },
    });
  }
  filters.people.forEach((person, index) => {
    chips.push({
      key: `p${person.id}-${person.role}`,
      label: personFilterLabel(person, labels.person(person.id)),
      clear: { people: filters.people.filter((_, i) => i !== index) },
    });
  });
  for (const id of filters.genres) {
    chips.push({ key: `g${id}`, label: genreName(id) ?? `Genre ${id}`, clear: { genres: filters.genres.filter((g) => g !== id) } });
  }
  if (filters.genres.length > 1 && filters.genreMode === "all") chips.push({ key: "gm", label: "All genres", clear: { genreMode: "any" } });
  for (const id of filters.excludeGenres) {
    chips.push({ key: `x${id}`, label: `Not ${genreName(id) ?? `genre ${id}`}`, clear: { excludeGenres: filters.excludeGenres.filter((g) => g !== id) }, exclude: true });
  }
  for (const id of filters.keywords) {
    chips.push({ key: `k${id}`, label: titleCase(labels.keyword(id) ?? `Theme #${id}`), clear: { keywords: filters.keywords.filter((k) => k !== id) } });
  }
  if (filters.keywords.length > 1 && filters.keywordMode === "all") chips.push({ key: "km", label: "All themes", clear: { keywordMode: "any" } });
  for (const id of filters.companies) {
    chips.push({ key: `c${id}`, label: labels.company(id) ?? `Studio #${id}`, clear: { companies: filters.companies.filter((c) => c !== id) } });
  }
  for (const decade of DECADE_OPTIONS.filter((o) => filters.decades.includes(o.key))) {
    chips.push({ key: `d${decade.key}`, label: decade.label, clear: { decades: filters.decades.filter((d) => d !== decade.key) } });
  }
  if (filters.yearFrom !== null || filters.yearTo !== null) {
    const label =
      filters.yearFrom !== null && filters.yearTo !== null
        ? filters.yearFrom === filters.yearTo
          ? `${filters.yearFrom}`
          : `${filters.yearFrom}–${filters.yearTo}`
        : filters.yearFrom !== null
          ? `From ${filters.yearFrom}`
          : `Until ${filters.yearTo}`;
    chips.push({ key: "year", label, clear: { yearFrom: null, yearTo: null } });
  }
  for (const code of filters.countries) {
    chips.push({ key: `country-${code}`, label: `Made in ${countryName(code)}`, clear: { countries: filters.countries.filter((c) => c !== code) } });
  }
  for (const code of filters.languages) {
    chips.push({ key: `lang-${code}`, label: languageName(code) ?? code, clear: { languages: filters.languages.filter((l) => l !== code) } });
  }
  if (filters.ratingMin !== null) chips.push({ key: "rating", label: `Score ${filters.ratingMin}+`, clear: { ratingMin: null } });
  if (filters.ratingMax !== null) chips.push({ key: "ratingMax", label: `Score ${filters.ratingMax} or less`, clear: { ratingMax: null } });
  if (filters.votesMin !== null) {
    chips.push({ key: "votes", label: VOTES_OPTIONS.find((v) => v.value === filters.votesMin)?.label ?? `${filters.votesMin}+ votes`, clear: { votesMin: null } });
  }
  if (filters.votesMax !== null) {
    chips.push({ key: "votesMax", label: VOTES_MAX_OPTIONS.find((v) => v.value === filters.votesMax)?.label ?? `Under ${filters.votesMax} votes`, clear: { votesMax: null } });
  }
  for (const runtime of RUNTIME_OPTIONS.filter((o) => filters.runtimes.includes(o.key))) {
    chips.push({ key: `runtime-${runtime.key}`, label: runtime.label, clear: { runtimes: filters.runtimes.filter((r) => r !== runtime.key) } });
  }
  for (const rating of filters.certifications) {
    chips.push({ key: `cert-${rating}`, label: `Rated ${rating}`, clear: { certifications: filters.certifications.filter((c) => c !== rating) } });
  }
  // The toggle stands for the viewer's own services; any other set gets a chip.
  if (providersLabel && !(showToggle && onMine)) chips.push({ key: "providers", label: providersLabel, clear: { providers: [], watchRegion: null } });

  if (!chips.length && !showToggle) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID="active-filters">
      {showToggle ? (
        <Chip
          label="On my services"
          icon="live-tv"
          selected={onMine}
          accessibilityLabel={onMine ? "Showing only films on my services. Show all films" : "Show only films streaming on my services"}
          onPress={() =>
            onChange(onMine ? { ...filters, providers: [], watchRegion: null } : { ...filters, providers: [...streaming.services], watchRegion: streaming.region })
          }
          testID="toggle-my-services"
        />
      ) : null}
      {chips.map((chip) => (
        <Chip
          key={chip.key}
          label={chip.label}
          selected={!chip.exclude}
          tone={chip.exclude ? "exclude" : "default"}
          accessibilityLabel={`Remove filter ${chip.label}`}
          onRemove={() => onChange({ ...filters, ...chip.clear })}
        />
      ))}
      {chips.length + (showToggle && onMine ? 1 : 0) > 1 ? (
        <Button title="Clear all" variant="ghost" size="sm" onPress={() => onChange(defaultFilters())} testID="filters-clear-all" />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, alignItems: "center", paddingVertical: 4 },
});
