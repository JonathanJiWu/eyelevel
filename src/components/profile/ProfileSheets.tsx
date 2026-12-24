/** The sheets behind the profile page: Edit profile, Blocked people, Change password and Delete account. */
import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Avatar } from "@/src/components/ui/Avatar";
import { Button } from "@/src/components/ui/Button";
import { Divider } from "@/src/components/ui/Layout";
import { Sheet } from "@/src/components/ui/Sheet";
import { Notice } from "@/src/components/ui/States";
import { TextField } from "@/src/components/ui/TextField";
import { isUsernameAvailable, ProfileModerationError, UsernameTakenError } from "@/src/data/profile";
import { AVATAR_COLORS, LIMITS } from "@/src/data/types";
import { useAuth } from "@/src/context/AuthContext";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useSocial } from "@/src/context/SocialContext";
import { useTheme } from "@/src/context/ThemeContext";
import { useDebouncedValue } from "@/src/hooks/useDebouncedValue";
import { useProfiles } from "@/src/hooks/useProfiles";
import { friendlyError } from "@/src/lib/errors";
import { getFirebase } from "@/src/lib/firebase";
import { isAllowed, MODERATION_MESSAGE } from "@/src/lib/moderation";
import { useTabNavigation } from "@/src/lib/navigation";
import { validateDisplayName, validatePassword, validateUsername } from "@/src/lib/validation";
import { radius, spacing } from "@/src/theme/colors";

/** The names of AVATAR_COLORS, in order. */
const COLOR_NAMES = ["Indigo", "Blue", "Teal", "Green", "Orange", "Purple", "Pink", "Brown", "Navy", "Cyan"];

/** Everyone you've blocked, by name, each with Unblock (which doesn't make you friends again). */
export function BlockedPeopleSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { blocked, unblock } = useSocial();
  const { toast } = useFeedback();
  const { colors } = useTheme();
  const people = useProfiles([...blocked]);
  const [busy, setBusy] = useState<string | null>(null);
  // A failure shows in the sheet: in the apps a toast would be hidden under it.
  const [error, setError] = useState<string | null>(null);
  const rows = [...blocked]
    .map((uid) => ({ uid, profile: people[uid] ?? null, loaded: uid in people }))
    .sort((a, b) => (a.profile?.displayName ?? "~").localeCompare(b.profile?.displayName ?? "~") || a.uid.localeCompare(b.uid));

  const remove = async (uid: string, name: string) => {
    setBusy(uid);
    setError(null);
    try {
      await unblock(uid);
      toast(`Unblocked ${name}`);
    } catch (e) {
      setError(friendlyError(e, `We couldn't unblock ${name}. Please try again.`));
    } finally {
      setBusy(null);
    }
  };
  const close = () => {
    setError(null);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={close} title="Blocked people" testID="blocked-sheet">
      {rows.map(({ uid, profile, loaded }, i) => {
        const name = profile?.displayName ?? (loaded ? "Deleted account" : "…");
        return (
          <View key={uid}>
            {i ? <Divider /> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm }}>
              <Avatar name={profile?.displayName ?? "?"} color={profile?.avatarColor} size={40} />
              <View style={{ flex: 1 }}>
                <AppText variant="label">{name}</AppText>
                {profile ? (
                  <AppText variant="caption" color={colors.textMuted}>
                    @{profile.username}
                  </AppText>
                ) : null}
              </View>
              <Button
                title="Unblock"
                variant="secondary"
                loading={busy === uid}
                disabled={busy !== null}
                onPress={() => remove(uid, name)}
                testID={`unblock-${profile?.username ?? uid}`}
              />
            </View>
          </View>
        );
      })}
      {error ? (
        <Notice tone="danger" testID="unblock-error">
          {error}
        </Notice>
      ) : null}
    </Sheet>
  );
}

// Sheets mount their form only while open so state is initialized
// synchronously on every open (no reset effect racing user input).
export function EditProfileSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { profile } = useAuth();
  return visible && profile ? <EditProfileForm onClose={onClose} /> : null;
}

function EditProfileForm({ onClose }: { onClose: () => void }) {
  const { profile, updateProfile, user } = useAuth();
  const { toast } = useFeedback();
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [color, setColor] = useState(profile?.avatarColor ?? AVATAR_COLORS[0]);
  const [errors, setErrors] = useState<{ displayName?: string | null; username?: string | null; bio?: string | null; form?: string | null }>({});
  const [availability, setAvailability] = useState<"idle" | "checking" | "available" | "taken" | "refused">("idle");
  const [saving, setSaving] = useState(false);
  const debouncedUsername = useDebouncedValue(username.trim(), 400);

  useEffect(() => {
    if (!profile || debouncedUsername.toLowerCase() === profile.usernameLower || validateUsername(debouncedUsername)) {
      setAvailability("idle");
      return;
    }
    let cancelled = false;
    setAvailability("checking");
    // The word filter's answer too: a name it refuses is never "available".
    Promise.all([isUsernameAvailable(getFirebase().db, debouncedUsername, user?.uid), isAllowed(debouncedUsername, "name")])
      .then(([free, allowed]) => !cancelled && setAvailability(!allowed ? "refused" : free ? "available" : "taken"))
      .catch(() => !cancelled && setAvailability("idle"));
    return () => {
      cancelled = true;
    };
  }, [debouncedUsername, profile, user]);

  // The colour that's in the tab order: the chosen one (the first, if the chosen one isn't among them).
  const tabStop = AVATAR_COLORS.includes(color) ? color : AVATAR_COLORS[0];
  /**
   * On the web, as a radio group does: the arrow keys, all four, move the choice and the focus with it, round at
   * the ends; Home and End go to the first and the last; Space chooses the one with focus.
   */
  const chooseByKey = (event: { key: string; currentTarget: unknown; preventDefault: () => void }) => {
    const radios = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="radio"]'));
    const at = radios.indexOf(document.activeElement as HTMLElement);
    const count = radios.length;
    const moves: Record<string, number> = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1 + count, ArrowUp: at - 1 + count, Home: 0, End: count - 1, " ": at };
    if (at < 0 || !(event.key in moves)) return;
    event.preventDefault();
    const next = moves[event.key] % count;
    setColor(AVATAR_COLORS[next]);
    radios[next].focus();
  };

  const submit = async () => {
    const next = { displayName: validateDisplayName(displayName), username: validateUsername(username) };
    setErrors(next);
    if (next.displayName || next.username) return;
    setSaving(true);
    try {
      await updateProfile({ displayName, username, bio, avatarColor: color });
      toast("Profile updated");
      onClose();
    } catch (e) {
      if (e instanceof UsernameTakenError) setErrors({ username: e.message });
      else if (e instanceof ProfileModerationError) setErrors(Object.fromEntries(e.fields.map((field) => [field, e.message])));
      else setErrors({ form: e instanceof Error && !("code" in e) ? e.message : friendlyError(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Edit profile"
      testID="edit-profile-sheet"
      footer={
        <>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title="Save" onPress={submit} loading={saving} testID="save-profile" />
        </>
      }
    >
      <TextField label="Display name" value={displayName} onChangeText={setDisplayName} maxLength={LIMITS.displayName} error={errors.displayName} testID="profile-display-name" />
      <TextField
        label="Username"
        value={username}
        onChangeText={(t) => setUsername(t.replace(/\s/g, ""))}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={LIMITS.username.max}
        error={errors.username ?? (availability === "taken" ? `@${username.trim()} is already taken.` : availability === "refused" ? MODERATION_MESSAGE : null)}
        helper={availability === "checking" ? "Checking availability…" : availability === "available" ? `@${username.trim()} is available` : "Letters, numbers and underscores."}
        testID="profile-username-input"
      />
      <TextField label="Bio" value={bio} onChangeText={setBio} multiline maxLength={LIMITS.bio} error={errors.bio} helper={`${bio.length}/${LIMITS.bio}`} testID="profile-bio" />
      <AppText variant="label">Avatar color</AppText>
      <View
        style={styles.colors}
        accessibilityRole="radiogroup"
        accessibilityLabel="Avatar color"
        {...(Platform.OS === "web" ? ({ onKeyDown: chooseByKey } as object) : null)}
      >
        {AVATAR_COLORS.map((c, i) => (
          <Pressable
            key={c}
            accessibilityRole="radio"
            aria-checked={c === color}
            accessibilityLabel={COLOR_NAMES[i]}
            onPress={() => setColor(c)}
            // On the web one stop in the tab order, the chosen colour: the arrow keys move between them.
            {...(Platform.OS === "web" ? ({ tabIndex: c === tabStop ? 0 : -1 } as object) : null)}
            testID={`avatar-color-${c.slice(1)}`}
            style={styles.swatchTarget}
          >
            <View style={[styles.swatch, { backgroundColor: c, borderColor: c === color ? colors.textStrong : "transparent" }]} />
          </Pressable>
        ))}
      </View>
      {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
    </Sheet>
  );
}

export function ChangePasswordSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return visible ? <ChangePasswordForm onClose={onClose} /> : null;
}

function ChangePasswordForm({ onClose }: { onClose: () => void }) {
  const { changePassword } = useAuth();
  const { toast } = useFeedback();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ current?: string | null; next?: string | null; confirm?: string | null; form?: string | null }>({});
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const e = {
      current: current ? null : "Enter your current password.",
      next: validatePassword(next),
      confirm: next === confirm ? null : "Passwords don't match.",
    };
    setErrors(e);
    if (e.current || e.next || e.confirm) return;
    setSaving(true);
    try {
      await changePassword(current, next);
      toast("Password changed");
      onClose();
    } catch (err) {
      setErrors({ form: friendlyError(err) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Change password"
      footer={
        <>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button title="Change password" onPress={submit} loading={saving} testID="submit-password-change" />
        </>
      }
    >
      <TextField label="Current password" value={current} onChangeText={setCurrent} password autoComplete="current-password" error={errors.current} testID="current-password" />
      <TextField label="New password" value={next} onChangeText={setNext} password autoComplete="new-password" error={errors.next} helper="At least 8 characters with a letter and a number." testID="new-password" />
      <TextField label="Confirm new password" value={confirm} onChangeText={setConfirm} password autoComplete="new-password" error={errors.confirm} testID="confirm-new-password" />
      {errors.form ? <Notice tone="danger">{errors.form}</Notice> : null}
    </Sheet>
  );
}

interface DeleteAccountProps {
  usesPassword: boolean;
  /** For accounts without a password: the provider that confirms the deletion in a popup. */
  confirmWith: string | null;
  onClose: () => void;
}

export function DeleteAccountSheet({ visible, ...props }: DeleteAccountProps & { visible: boolean }) {
  return visible ? <DeleteAccountForm {...props} /> : null;
}

function DeleteAccountForm({ usesPassword, confirmWith, onClose }: DeleteAccountProps) {
  const { deleteAccount } = useAuth();
  const { toast } = useFeedback();
  const { showTab } = useTabNavigation();
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Delete account"
      testID="delete-account-sheet"
      footer={
        <>
          <Button title="Cancel" variant="secondary" onPress={onClose} />
          <Button
            title="Delete forever"
            variant="main"
            tone="danger"
            loading={busy}
            disabled={confirmText.trim().toUpperCase() !== "DELETE" || (usesPassword && !password)}
            testID="confirm-delete-account"
            onPress={async () => {
              setBusy(true);
              setError(null);
              try {
                await deleteAccount(usesPassword ? password : null);
                onClose();
                toast("Your account was deleted");
                showTab("/");
              } catch (e) {
                setError(friendlyError(e));
              } finally {
                setBusy(false);
              }
            }}
          />
        </>
      }
    >
      <Notice tone="danger">This permanently deletes your profile, watchlists, ratings, friendships and activity. It can&apos;t be undone.</Notice>
      {usesPassword ? <TextField label="Password" value={password} onChangeText={setPassword} password testID="delete-password" /> : null}
      {confirmWith ? <AppText variant="muted">You’ll confirm with {confirmWith} in a pop-up window.</AppText> : null}
      <TextField label='Type "DELETE" to confirm' value={confirmText} onChangeText={setConfirmText} autoCapitalize="characters" testID="delete-confirm-text" />
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  colors: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  // The picked circle is 34; the target round it is 44 (the web ignores hitSlop).
  swatchTarget: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  swatch: { width: 34, height: 34, borderRadius: radius.pill, borderWidth: 3 },
});
