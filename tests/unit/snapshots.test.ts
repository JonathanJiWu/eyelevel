import type { QueryDocumentSnapshot } from "firebase/firestore";
import { readDocs, withFlag } from "@/src/lib/snapshots";

type Film = { id: string; title: string };

/** A query snapshot with these documents, of which `changed` changed. */
function snapshot(docs: Film[], changed: string[]) {
  const doc = (film: Film) => ({ id: film.id, data: () => film }) as unknown as QueryDocumentSnapshot;
  return {
    docs: docs.map(doc),
    docChanges: () => docs.filter((film) => changed.includes(film.id)).map((film) => ({ doc: doc(film) })),
  } as unknown as Parameters<typeof readDocs>[0];
}

const read = (doc: QueryDocumentSnapshot) => ({ ...(doc.data() as Film) });

describe("readDocs", () => {
  it("reads every document of the first snapshot", () => {
    const films = readDocs(snapshot([{ id: "a", title: "A" }, { id: "b", title: "B" }], ["a", "b"]), new Map(), read);
    expect([...films.values()]).toEqual([{ id: "a", title: "A" }, { id: "b", title: "B" }]);
  });

  it("keeps the objects of documents that didn't change, and reads the ones that did", () => {
    const first = readDocs(snapshot([{ id: "a", title: "A" }, { id: "b", title: "B" }], ["a", "b"]), new Map(), read);
    const next = readDocs(snapshot([{ id: "a", title: "A" }, { id: "b", title: "B2" }, { id: "c", title: "C" }], ["b", "c"]), first, read);
    expect(next.get("a")).toBe(first.get("a"));
    expect(next.get("b")).not.toBe(first.get("b"));
    expect(next.get("b")).toEqual({ id: "b", title: "B2" });
    expect([...next.keys()]).toEqual(["a", "b", "c"]);
  });

  it("drops removed documents and ones that can't be read", () => {
    const first = readDocs(snapshot([{ id: "a", title: "A" }, { id: "b", title: "B" }], ["a", "b"]), new Map(), read);
    const next = readDocs(snapshot([{ id: "b", title: "B" }, { id: "x", title: "" }], ["x"]), first, (doc) => ((doc.data() as Film).title ? read(doc) : null));
    expect([...next.keys()]).toEqual(["b"]);
  });
});

describe("withFlag", () => {
  it("keeps the same object when the flag doesn't change", () => {
    const state = { lists: true, library: false };
    expect(withFlag<typeof state>("lists", true)(state)).toBe(state);
    expect(withFlag<typeof state>("library", true)(state)).toEqual({ lists: true, library: true });
  });
});
