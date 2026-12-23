import type { FeedEvent } from "@/src/data/types";
import { groupListedRuns, listedEvent, logEvent, type FeedItem } from "@/src/lib/feed";

const NOW = new Date(2026, 11, 23, 20, 0).getTime();
const at = (hoursAgo: number) => NOW - hoursAgo * 3_600_000;
const film = (id: number) => ({ movieId: id, title: `Film ${id}`, posterPath: null, year: 2000 });
const listed = (uid: string, movieId: number, list: { id: string; name: string }, hoursAgo: number): FeedItem => ({ uid, event: listedEvent(film(movieId), list, at(hoursAgo)) });
const favourites = { id: "fav", name: "Favourites" };
const watchlist = { id: "wl", name: "Watchlist" };

describe("groupListedRuns", () => {
  it("makes a run of three adds by one person to one list a single row of three events", () => {
    const rows = groupListedRuns([listed("sam", 1, favourites, 1), listed("sam", 2, favourites, 2), listed("sam", 3, favourites, 3)], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "listed", uid: "sam", listId: "fav", listName: "Favourites" });
    expect((rows[0] as { events: FeedEvent[] }).events.map((e) => e.movieId)).toEqual([1, 2, 3]);
  });

  it("is broken by another person's event between them", () => {
    const rows = groupListedRuns([listed("sam", 1, favourites, 1), listed("kim", 2, favourites, 2), listed("sam", 3, favourites, 3)], NOW);
    expect(rows.map((r) => r.kind)).toEqual(["event", "event", "event"]);
  });

  it("keeps different lists apart", () => {
    const rows = groupListedRuns([listed("sam", 1, favourites, 1), listed("sam", 2, favourites, 2), listed("sam", 3, watchlist, 3), listed("sam", 4, watchlist, 4)], NOW);
    expect(rows.map((r) => r.kind)).toEqual(["listed", "listed"]);
    expect(rows.map((r) => (r.kind === "listed" ? r.events.length : 0))).toEqual([2, 2]);
  });

  it("leaves a single add as an event row", () => {
    const item = listed("sam", 1, favourites, 1);
    expect(groupListedRuns([item], NOW)).toEqual([{ kind: "event", item }]);
  });

  it("does not run across a day", () => {
    // 21 hours before 20:00 is yesterday at 23:00; 2 hours before is today.
    const rows = groupListedRuns([listed("sam", 1, favourites, 2), listed("sam", 2, favourites, 3), listed("sam", 3, favourites, 21), listed("sam", 4, favourites, 22)], NOW);
    expect(rows.map((r) => (r.kind === "listed" ? r.events.length : 1))).toEqual([2, 2]);
  });

  it("leaves other events as they are, between runs", () => {
    const log: FeedItem = { uid: "sam", event: logEvent({ id: "e1", ...film(9), rating: null, liked: false, rewatch: false, watchedOn: "2026-12-23", review: "", spoilers: false }, at(2.5)) };
    const rows = groupListedRuns([listed("sam", 1, favourites, 1), listed("sam", 2, favourites, 2), log, listed("sam", 3, favourites, 3)], NOW);
    expect(rows.map((r) => r.kind)).toEqual(["listed", "event", "event"]);
  });
});
