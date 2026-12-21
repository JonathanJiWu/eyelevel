import { useCallback, useRef } from "react";
import { useFeedback } from "@/src/context/FeedbackContext";
import { useSocial } from "@/src/context/SocialContext";
import { friendlyError } from "@/src/lib/errors";

/** What blocking someone does: the block confirmation says it, and so does the report sheet's "Block them too". */
export const BLOCK_EXPLAINED =
  "You'll stop being friends, and they won't be able to send you a request, comment on your logs or like them. You won't see their comments or likes anywhere. They aren't told.";

/**
 * Blocking someone after a confirmation that says what happens. The returned
 * function resolves true once they're blocked, and false when the person
 * cancels or it fails (the error is shown). While one block is under way,
 * another call is ignored: two at once would make the second write fail.
 */
export function useBlockPerson(): (uid: string, name: string) => Promise<boolean> {
  const { block } = useSocial();
  const { confirm, toast } = useFeedback();
  const busy = useRef(false);
  return useCallback(
    async (uid: string, name: string) => {
      if (busy.current) return false;
      busy.current = true;
      try {
        const ok = await confirm({ title: `Block ${name}?`, message: BLOCK_EXPLAINED, confirmLabel: "Block", destructive: true });
        if (!ok) return false;
        await block(uid);
        toast(`Blocked ${name}`);
        return true;
      } catch (error) {
        toast(friendlyError(error, `We couldn't block ${name}. Please try again.`), { type: "error" });
        return false;
      } finally {
        busy.current = false;
      }
    },
    [block, confirm, toast],
  );
}
