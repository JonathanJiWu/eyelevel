/**
 * Agreeing to the community rules (app/rules.tsx): the line under every way to
 * create an account, and, for accounts from before the rules, a sheet that asks
 * once, before their first review or comment (src/lib/rulesGate.ts).
 */
import { Link } from "expo-router";
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { View } from "react-native";
import { AppText } from "@/src/components/ui/AppText";
import { Button } from "@/src/components/ui/Button";
import { Sheet } from "@/src/components/ui/Sheet";
import { useAuth } from "@/src/context/AuthContext";
import { useTheme } from "@/src/context/ThemeContext";
import { acceptCommunityRules } from "@/src/data/profile";
import { getFirebase } from "@/src/lib/firebase";
import { createRulesGate } from "@/src/lib/rulesGate";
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
   * otherwise once they agree in the sheet (false if they close it, or if
   * nobody is signed in). Rejects if their agreement can't be recorded; show
   * the error as for the post.
   */
  ensureAgreed: () => Promise<boolean>;
}

const RulesAgreementContext = createContext<RulesAgreementValue | null>(null);

export function RulesAgreementProvider({ children }: { children: React.ReactNode }) {
  const { user, userDoc } = useAuth();
  // While the rules are shown: how to answer the post that waits for them.
  const [answer, setAnswer] = useState<((agreed: boolean) => void) | null>(null);
  const [gate] = useState(() =>
    createRulesGate({
      ask: () => new Promise<boolean>((resolve) => setAnswer(() => resolve)),
      record: (uid) => acceptCommunityRules(getFirebase().db, uid),
    }),
  );
  const uid = user?.uid;
  const rulesAccepted = userDoc?.rulesAccepted;
  const ensureAgreed = useCallback(() => (uid ? gate(uid, rulesAccepted) : Promise.resolve(false)), [gate, uid, rulesAccepted]);
  const value = useMemo(() => ({ ensureAgreed }), [ensureAgreed]);
  const respond = (agreed: boolean) => {
    answer?.(agreed);
    setAnswer(null);
  };
  return (
    <RulesAgreementContext.Provider value={value}>
      {children}
      {/* Mounted only while asking, so it opens over a sheet that's already open (Log a film). */}
      {answer ? <AgreementSheet onAnswer={respond} /> : null}
    </RulesAgreementContext.Provider>
  );
}

export function useRulesAgreement(): RulesAgreementValue {
  const value = useContext(RulesAgreementContext);
  if (!value) throw new Error("useRulesAgreement must be used inside RulesAgreementProvider");
  return value;
}

function AgreementSheet({ onAnswer }: { onAnswer: (agreed: boolean) => void }) {
  return (
    <Sheet
      visible
      onClose={() => onAnswer(false)}
      title="Community rules"
      maxWidth={480}
      testID="rules-agreement"
      footer={
        <>
          <Button title="Cancel" variant="outline" onPress={() => onAnswer(false)} />
          <Button title="Agree and post" onPress={() => onAnswer(true)} testID="rules-agree" />
        </>
      }
    >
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
    </Sheet>
  );
}
