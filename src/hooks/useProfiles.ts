import { useEffect, useState } from "react";
import { getProfileCached } from "@/src/data/profile";
import type { Profile } from "@/src/data/types";
import { withFirebase } from "@/src/lib/firebase";

/**
 * Public profiles for some people (commenters, people who liked something),
 * from the shared profile cache. Missing ones are null; not yet loaded,
 * absent.
 */
export function useProfiles(uids: readonly string[]): Record<string, Profile | null> {
  const key = Array.from(new Set(uids.filter(Boolean))).sort().join(",");
  const [profiles, setProfiles] = useState<Record<string, Profile | null>>({});
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const stop = withFirebase(({ db }) => {
      for (const uid of key.split(",")) {
        getProfileCached(db, uid)
          .then((profile) => {
            if (!cancelled) setProfiles((current) => (current[uid] === profile ? current : { ...current, [uid]: profile }));
          })
          .catch(() => {
            if (!cancelled) setProfiles((current) => ({ ...current, [uid]: null }));
          });
      }
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [key]);
  return profiles;
}
