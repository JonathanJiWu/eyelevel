/**
 * Agreeing to the community rules (app/rules.tsx): the line under every way to
 * create an account, and, for accounts from before the rules, asking once,
 * before their first review or comment (src/lib/rulesGate.ts): in a sheet of
 * its own, or in place of the form of a sheet that's open already.
 */
import { Link } from "expo-router";
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Sheet } from "@/src/components/ui/Sheet";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import { acceptCommunityRules, readRulesAccepted } from "@/src/data/profile";
import { getFirebase } from "@/src/lib/firebase";
import { createRulesGate, type AskToAgree } from "@/src/lib/rulesGate";
import { spacing } from "@/src/theme/colors";
import { fonts } from "@/src/theme/fonts";

/** What the community rules don't allow: the rules page, and the sheet that asks to agree to them. */
export const NOT_ALLOWED: { rule: string; detail: string }[] = [
  { rule: "Harassment and threats", detail: "bullying, insulting or threatening anyone, or getting others to." },
  { rule: "Hate speech", detail: "attacking people for their race, ethnicity, nationality, religion, disability, sex, gender identity or sexual orientation." },
  { rule: "Sexual content involving minors", detail: "of any kind." },
  { rule: "Sexual or violent content meant to shock", detail: "talking about the sex or violence in a film is fine." },
  { rule: "Spam and scams", detail: "advertising, posting the same thing over and over, or tricking people out of money or passwords." },
  { rule: "Impersonation", detail: "pretending to be someone else." },
  { rule: "Illegal content", detail: "anything that breaks the law, or links to it, such as pirated films." },
  { rule: "Sharing someone’s private information", detail: "such as their address, phone number or private photos, without their permission." },
];

/**
 * "By creating an account, you agree to the Community rules and the Privacy
 * policy", both linked: on the sign-up page, and with the Google, GitHub and
 * Facebook buttons, which create an account on first use.
 */
export function SignUpAgreement() {
  const { colors } = useTheme();
  const link = { color: colors.primary, fontFamily: fonts.sansSemiBold };
  return (
    <AppText center variant="muted" testID="sign-up-agreement">
      By creating an account, you agree to the{" "}
      <Link href="/rules" style={link}>
        Community rules
      </Link>{" "}
      and the{" "}
      <Link href="/privacy" style={link}>
        Privacy policy
      </Link>
      .
    </AppText>
  );
}

interface RulesAgreementValue {
  /**
   * Call before posting a review or comment. Resolves true when the post can go
   * ahead: at once if the signed-in person agreed to the community rules,
   * otherwise once they agree when asked (false if they cancel, or if nobody
   * is signed in). Rejects if their agreement can't be recorded; show the
   * error as for the post.
   *
   * The rules open in a sheet of their own. From a sheet that's open already,
   * pass the `ask` of useRulesAgreementStep to show them in that sheet instead:
   * iOS can't show a second sheet over it.
   */
  ensureAgreed: (ask?: AskToAgree) => Promise<boolean>;
}

const RulesAgreementContext = createContext<RulesAgreementValue | null>(null);

export function RulesAgreementProvider({ children }: { children: React.ReactNode }) {
  const { user, userDoc } = useAuth();
  const { ask: askInOwnSheet, step } = useRulesAgreementStep();
  const [gate] = useState(() =>
    createRulesGate({ record: (uid) => acceptCommunityRules(getFirebase().db, uid), read: (uid) => readRulesAccepted(getFirebase().db, uid) }),
  );
  const uid = user?.uid;
  // Keep undefined while the account loads (don't default it to null): the gate
  // then reads it instead of asking someone who agreed.
  const rulesAccepted = userDoc?.rulesAccepted;
  const ensureAgreed = useCallback(
    (ask: AskToAgree = askInOwnSheet) => (uid ? gate(uid, rulesAccepted, ask) : Promise.resolve(false)),
    [gate, uid, rulesAccepted, askInOwnSheet],
  );
  const value = useMemo(() => ({ ensureAgreed }), [ensureAgreed]);
  return (
    <RulesAgreementContext.Provider value={value}>
      {children}
      {step ? (
        <Sheet visible onClose={step.onClose} title={step.title} maxWidth={480} testID="rules-agreement" footer={step.footer}>
          <RulesAgreementText />
        </Sheet>
      ) : null}
    </RulesAgreementContext.Provider>
  );
}

export function useRulesAgreement(): RulesAgreementValue {
  const value = useContext(RulesAgreementContext);
  if (!value) throw new Error("useRulesAgreement must be used inside RulesAgreementProvider");
  return value;
}

/**
 * Asking to agree to the community rules in a sheet. While `ask` waits for the
 * answer, `step` is what the sheet shows instead of its own: its title, its
 * footer (Cancel, "Agree and post") and what closing it does (cancel), with
 * RulesAgreementText as its body.
 */
export function useRulesAgreementStep() {
  // While the rules are shown: how to answer the post that waits for them.
  const [answer, setAnswer] = useState<((agreed: boolean) => void) | null>(null);
  const ask = useCallback<AskToAgree>(() => new Promise<boolean>((resolve) => setAnswer(() => resolve)), []);
  const respond = (agreed: boolean) => {
    answer?.(agreed);
    setAnswer(null);
  };
  const step = answer
    ? {
        title: "Community rules",
        onClose: () => respond(false),
        footer: (
          <>
            <Button title="Cancel" variant="secondary" onPress={() => respond(false)} />
            <Button title="Agree and post" onPress={() => respond(true)} testID="rules-agree" />
          </>
        ),
      }
    : null;
  return { ask, step };
}

/** The community rules in brief, as asked about before a first post. */
export function RulesAgreementText({ testID }: { testID?: string }) {
  return (
    <View style={{ gap: spacing.md }} testID={testID}>
      <AppText>Before you post, please agree to eyelevel’s community rules.</AppText>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="label">Not allowed</AppText>
        {NOT_ALLOWED.map(({ rule }) => (
          <AppText key={rule}>• {rule}</AppText>
        ))}
      </View>
      <AppText variant="muted">
        Posts that break the rules are removed, and accounts that break them are closed. If you see something that does, report it, or block the
        person.
      </AppText>
    </View>
  );
}
