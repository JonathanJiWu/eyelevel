/**
 * Live Editor's Choice data: the published shelf (public), one published
 * list, and for editors their status, the drafts and a single draft.
 */
import { useEffect, useState } from "react";
import { useAuth } from "@/src/context/AuthContext";
import {
  subscribeDraft,
  subscribeDrafts,
  subscribeEditorStatus,
  subscribePublished,
  subscribePublishedList,
} from "@/src/data/editorial";
import type { EditorialList } from "@/src/data/types";
import { errorCode, friendlyError } from "@/src/lib/errors";
import { canUseFirebase, getFirebase } from "@/src/lib/firebase";
import { rememberShelf } from "@/src/lib/shelfHint";

interface Shelf {
  ready: boolean;
  lists: EditorialList[];
  error: string | null;
}

// The last shelf seen, so screens mounted later render it at once. It is only
// filled in after hydration, so the first render still matches the static HTML.
let lastShelf: EditorialList[] | null = null;

/** Published Editor's Choice lists, in shelf order. */
export function usePublishedLists(): Shelf {
  const [state, setState] = useState<Shelf>(() => (lastShelf ? { ready: true, lists: lastShelf, error: null } : { ready: false, lists: [], error: null }));
  useEffect(() => {
    if (!canUseFirebase()) {
      setState({ ready: true, lists: [], error: null });
      return;
    }
    return subscribePublished(
      getFirebase().db,
      (lists) => {
        lastShelf = lists;
        rememberShelf(lists.length > 0);
        setState({ ready: true, lists, error: null });
      },
      (e) => {
        // Until the database rules that include Editor's Choice are published,
        // reading the shelf is refused: show it as empty, not as broken.
        const refused = errorCode(e) === "permission-denied";
        if (refused) rememberShelf(false);
        setState(
          refused
            ? { ready: true, lists: [], error: null }
            : { ready: true, lists: lastShelf ?? [], error: friendlyError(e, "Couldn't load Editor's Choice.") },
        );
      },
    );
  }, []);
  return state;
}

interface One {
  ready: boolean;
  list: EditorialList | null;
  error: string | null;
}

/** One published list (null once loaded if it doesn't exist or was unpublished). */
export function usePublishedList(slug: string | undefined): One {
  const cached = lastShelf?.find((l) => l.slug === slug) ?? null;
  const [state, setState] = useState<One>(() => (cached ? { ready: true, list: cached, error: null } : { ready: false, list: null, error: null }));
  useEffect(() => {
    if (!slug || !canUseFirebase()) {
      setState({ ready: true, list: null, error: null });
      return;
    }
    return subscribePublishedList(
      getFirebase().db,
      slug,
      (list) => setState({ ready: true, list, error: null }),
      (e) => setState({ ready: true, list: null, error: errorCode(e) === "permission-denied" ? null : friendlyError(e, "Couldn't load this list.") }),
    );
  }, [slug]);
  return state;
}

export type EditorStatus = "loading" | "signed-out" | "editor" | "not-editor";

/**
 * Whether the signed-in account may curate. `error` is set when the check
 * itself failed (for example, rules without the editors collection).
 */
export function useEditorStatus(): { status: EditorStatus; uid: string | null; error: string | null } {
  const { user, initializing } = useAuth();
  const uid = user?.uid ?? null;
  const [state, setState] = useState<{ uid: string | null; isEditor: boolean | null; error: string | null }>({ uid: null, isEditor: null, error: null });
  useEffect(() => {
    if (!uid || !canUseFirebase()) return;
    return subscribeEditorStatus(
      getFirebase().db,
      uid,
      (isEditor) => setState({ uid, isEditor, error: null }),
      (e) =>
        setState({
          uid,
          isEditor: false,
          error: errorCode(e) === "permission-denied" ? "The database rules don't include editor access yet." : friendlyError(e, "Couldn't check editor access."),
        }),
    );
  }, [uid]);
  if (initializing) return { status: "loading", uid: null, error: null };
  if (!uid) return { status: "signed-out", uid: null, error: null };
  if (state.uid !== uid || state.isEditor === null) return { status: "loading", uid, error: null };
  return { status: state.isEditor ? "editor" : "not-editor", uid, error: state.error };
}

/** All drafts (only call for editors). */
export function useDrafts(enabled: boolean): Shelf {
  const [state, setState] = useState<Shelf>({ ready: false, lists: [], error: null });
  useEffect(() => {
    if (!enabled || !canUseFirebase()) return;
    return subscribeDrafts(
      getFirebase().db,
      (lists) => setState({ ready: true, lists, error: null }),
      (e) => setState({ ready: true, lists: [], error: friendlyError(e, "Couldn't load the drafts.") }),
    );
  }, [enabled]);
  return state;
}

/** One draft (only call for editors). */
export function useDraft(slug: string | undefined, enabled: boolean): One {
  const [state, setState] = useState<One>({ ready: false, list: null, error: null });
  useEffect(() => {
    if (!enabled || !slug || !canUseFirebase()) return;
    return subscribeDraft(
      getFirebase().db,
      slug,
      (list) => setState({ ready: true, list, error: null }),
      (e) => setState({ ready: true, list: null, error: friendlyError(e, "Couldn't load this draft.") }),
    );
  }, [slug, enabled]);
  return state;
}
