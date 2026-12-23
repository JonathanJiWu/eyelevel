/** Movie preferences, in a sheet: favourite genres, the original language, Save and Browse my genres. */
import React, { useEffect, useState } from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Chip, ChipRow } from "@/src/components/ui/Chip";
import { GroupLabel } from "@/src/components/ui/Layout";
import { Sheet } from "@/src/components/ui/Sheet";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useReferenceData } from "@/src/context/ReferenceDataContext";
import { LIMITS } from "@/src/data/types";
import { friendlyError } from "@/src/lib/errors";
import { useTabNavigation } from "@/src/lib/navigation";
import { spacing } from "@/src/theme/colors";

export function PreferencesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { userDoc } = useAuth();
  return visible && userDoc ? <PreferencesForm onClose={onClose} /> : null;
}

// Mounted only while open, so it starts from what's saved every time.
function PreferencesForm({ onClose }: { onClose: () => void }) {
  const { userDoc, updatePreferences } = useAuth();
  const { genres, languages } = useReferenceData();
  const { toast } = useFeedback();
  const { openDiscover } = useTabNavigation();
  const [favorites, setFavorites] = useState<number[]>(userDoc?.preferences.favoriteGenres ?? []);
  const [language, setLanguage] = useState<string | null>(userDoc?.preferences.preferredLanguage ?? null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setFavorites(userDoc?.preferences.favoriteGenres ?? []);
    setLanguage(userDoc?.preferences.preferredLanguage ?? null);
  }, [userDoc]);
  if (!userDoc) return null;
  const dirty =
    JSON.stringify([...favorites].sort()) !== JSON.stringify([...userDoc.preferences.favoriteGenres].sort()) ||
    language !== userDoc.preferences.preferredLanguage;

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Movie preferences"
      testID="preferences-sheet"
      footer={
        <>
          {userDoc.preferences.favoriteGenres.length ? (
            <Button
              title="Browse my genres"
              icon="explore"
              variant="quiet"
              onPress={() => {
                onClose();
                openDiscover({
                  genres: userDoc.preferences.favoriteGenres.join(","),
                  ...(userDoc.preferences.preferredLanguage ? { language: userDoc.preferences.preferredLanguage } : {}),
                });
              }}
              testID="browse-my-genres"
            />
          ) : null}
          <Button
            title="Save preferences"
            disabled={!dirty}
            loading={saving}
            testID="save-preferences"
            onPress={async () => {
              setSaving(true);
              try {
                await updatePreferences({ favoriteGenres: favorites, preferredLanguage: language });
                toast("Preferences saved");
              } catch (e) {
                toast(friendlyError(e), { type: "error" });
              } finally {
                setSaving(false);
              }
            }}
          />
        </>
      }
    >
      <AppText variant="muted">Pick favorite genres (up to {LIMITS.favoriteGenres}) for quick “For you” browsing.</AppText>
      <ChipRow>
        {genres.map((g) => (
          <Chip
            key={g.id}
            label={g.name}
            selected={favorites.includes(g.id)}
            onPress={() =>
              setFavorites((f) => (f.includes(g.id) ? f.filter((x) => x !== g.id) : f.length >= LIMITS.favoriteGenres ? f : [...f, g.id]))
            }
            testID={`fav-genre-${g.id}`}
          />
        ))}
      </ChipRow>
      <View style={{ gap: spacing.sm }}>
        <GroupLabel>Preferred original language</GroupLabel>
        <ChipRow>
          <Chip label="Any" selected={language === null} onPress={() => setLanguage(null)} />
          {languages.slice(0, 10).map((l) => (
            <Chip key={l.code} label={l.name} selected={language === l.code} onPress={() => setLanguage(l.code)} />
          ))}
        </ChipRow>
      </View>
    </Sheet>
  );
}
