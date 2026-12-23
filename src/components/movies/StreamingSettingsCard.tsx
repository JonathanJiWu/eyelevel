/**
 * The country and streaming services used for "where to watch". Changes save
 * immediately (to the account when signed in, otherwise to this device). They
 * are chosen in Discover's Filters ("Choose my services" opens ServicesSheet)
 * and on your profile.
 */
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { JustWatchCredit, ProviderLogo } from "@/src/components/movies/WhereToWatch";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { Card } from "@/src/components/ui/Layout";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useStreaming } from "@/src/context/StreamingContext";
import { LIMITS } from "@/src/data/types";
import { useWatchProviders, useWatchRegions } from "@/src/hooks/useWatch";
import { friendlyError } from "@/src/lib/errors";
import { spacing } from "@/src/theme/colors";

/** Services shown before searching. */
const TOP_SERVICES = 24;
const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** The picker: the country, your services, and the services to choose from. */
export function StreamingServicesPicker() {
  const streaming = useStreaming();
  const { toast } = useFeedback();
  const { providers, byId, loading, error, retry } = useWatchProviders(streaming.ready ? streaming.region : null);
  const regions = useWatchRegions();
  const [query, setQuery] = useState("");
  const [choosingRegion, setChoosingRegion] = useState(false);
  const regionName = regions.find((r) => r.code === streaming.region)?.name ?? streaming.region;

  const shown = useMemo(() => {
    const q = fold(query.trim());
    if (q) return providers.filter((p) => fold(p.name).includes(q)).slice(0, 40);
    return providers.slice(0, TOP_SERVICES);
  }, [providers, query]);
  // Services picked in another country stay saved but don't apply here.
  const mine = streaming.services.map((id) => byId.get(id)).filter((p) => p !== undefined);
  const elsewhere = streaming.services.length - mine.length;

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      toast(friendlyError(e), { type: "error" });
    }
  };

  return (
    <View testID="streaming-settings">
      <AppText variant="muted" style={{ marginBottom: spacing.sm }}>
        Pick the services you have. Movie pages put them first under “Where to watch”, and Discover can show only films streaming on them.
        {streaming.storage === "device" ? " Saved on this device — sign in to keep them with your account." : ""}
      </AppText>

      <View style={styles.regionRow}>
        <View style={{ flex: 1 }}>
          <AppText variant="eyebrow">Country</AppText>
          <AppText variant="subtitle" testID="streaming-region">
            {regionName}
          </AppText>
        </View>
        <Button title="Change" size="sm" variant="outline" onPress={() => setChoosingRegion(true)} disabled={!streaming.ready} testID="change-region" />
      </View>

      <AppText variant="label" style={{ marginTop: spacing.md, marginBottom: spacing.sm }}>
        Your services{mine.length ? ` (${mine.length})` : ""}
      </AppText>
      {mine.length ? (
        <View style={styles.mine} testID="my-services">
          {mine.map((p) => (
            <View key={p.id} style={styles.mineItem}>
              <ProviderLogo provider={p} size={24} />
              <Chip label={p.name} onRemove={() => run(() => streaming.toggleService(p.id))} testID={`my-service-${p.id}`} />
            </View>
          ))}
        </View>
      ) : (
        <AppText variant="muted">None yet — choose from the list below.</AppText>
      )}
      {elsewhere > 0 ? (
        <AppText variant="caption" style={{ marginTop: 6 }}>
          {elsewhere === 1 ? "1 service you picked isn't" : `${elsewhere} services you picked aren't`} offered in {regionName}.
        </AppText>
      ) : null}

      <View style={{ marginTop: spacing.md }}>
        <TextField
          label="Find a service"
          icon="search"
          value={query}
          onChangeText={setQuery}
          onClear={query ? () => setQuery("") : undefined}
          placeholder="e.g. Criterion, MUBI, Kanopy"
          autoCorrect={false}
          testID="service-search"
        />
      </View>
      {error ? (
        <Notice tone="danger">
          <View style={{ gap: 8 }}>
            <AppText>{error}</AppText>
            <Button title="Try again" size="sm" variant="outline" style={{ alignSelf: "flex-start" }} onPress={retry} />
          </View>
        </Notice>
      ) : loading ? (
        <AppText variant="muted">Loading services…</AppText>
      ) : (
        <ChipRow>
          {shown.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={streaming.services.includes(p.id)}
              disabled={!streaming.services.includes(p.id) && streaming.services.length >= LIMITS.streamingServices}
              onPress={() => run(() => streaming.toggleService(p.id))}
              testID={`service-${p.id}`}
            />
          ))}
          {!shown.length ? <AppText variant="muted">No service matches “{query.trim()}” in {regionName}.</AppText> : null}
        </ChipRow>
      )}
      {!query.trim() && providers.length > TOP_SERVICES ? (
        <AppText variant="caption" style={{ marginTop: spacing.sm }}>
          Showing the {TOP_SERVICES} most popular of {providers.length} services in {regionName}. Search to find the rest.
        </AppText>
      ) : null}
      <JustWatchCredit style={{ marginTop: spacing.md }} />

      {choosingRegion ? (
        <RegionSheet
          current={streaming.region}
          onClose={() => setChoosingRegion(false)}
          onPick={(code) => {
            setChoosingRegion(false);
            setQuery("");
            run(() => streaming.setRegion(code));
          }}
        />
      ) : null}
    </View>
  );
}

/** Your profile's card: the picker under its heading. */
export function StreamingSettingsCard() {
  return (
    <Card>
      <AppText variant="title" accessibilityRole="header">
        Streaming services
      </AppText>
      <StreamingServicesPicker />
    </Card>
  );
}

/** The picker in a sheet: "Choose my services", in Discover's Filters. */
export function ServicesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="My services"
      testID="services-sheet"
      footer={<Button title="Done" variant="outline" onPress={onClose} testID="services-done" />}
    >
      <StreamingServicesPicker />
    </Sheet>
  );
}

function RegionSheet({ current, onPick, onClose }: { current: string; onPick: (code: string) => void; onClose: () => void }) {
  const regions = useWatchRegions();
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const shown = q ? regions.filter((r) => fold(r.name).includes(q) || r.code.toLowerCase() === q) : regions;
  return (
    <Sheet visible onClose={onClose} title="Country" testID="region-sheet" footer={<Button title="Close" variant="outline" onPress={onClose} />}>
      <AppText variant="muted">Streaming catalogues differ by country. Pick the one you watch in.</AppText>
      <TextField label="Search countries" icon="search" value={query} onChangeText={setQuery} autoCorrect={false} testID="region-search" />
      <ChipRow>
        {shown.map((r) => (
          <Chip key={r.code} label={r.name} selected={r.code === current} onPress={() => onPick(r.code)} testID={`region-${r.code}`} />
        ))}
        {!regions.length ? <AppText variant="muted">Loading countries…</AppText> : null}
      </ChipRow>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  regionRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  mine: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  mineItem: { flexDirection: "row", alignItems: "center", gap: 6 },
});
