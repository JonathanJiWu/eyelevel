/**
 * The diary's pure parts: the CSV reader, half-star ratings, diary dates and
 * input, and the friends feed (events, privacy, merging).
 */
import { Timestamp } from "firebase/firestore";
import { DIARY_LIMITS, type FeedEvent } from "@/src/data/types";
import { columnKey, csvRecords, parseCsv } from "@/src/lib/csv";
import {
  addDays,
  cleanDiaryInput,
  cleanTags,
  compareEntries,
  dayLabel,
  diaryStats,
  groupByMonth,
  monthLabel,
  parseIsoDay,
  ratingSpread,
  reviewExcerpt,
  watchedOnProblem,
} from "@/src/lib/diary";
import {
  cleanFeedEvent,
  cleanFeedEvents,
  dropEvents,
  feedDay,
  importedEvent,
  likedEvent,
  listedEvent,
  logEvent,
  mergeFeeds,
  putEvent,
  ratedEvent,
  sameEvents,
  shareableEvents,
  timeAgo,
  watchedEvent,
} from "@/src/lib/feed";
import { cleanRating, fromTenPoint, isRating, RATING_STEPS, ratingNumber, ratingWords, starText } from "@/src/lib/ratings";

describe("CSV", () => {
  it("reads quotes, doubled quotes, commas and line breaks inside fields", () => {
    const text = '﻿Name,Review\r\n"Heat","Pacino, De Niro"\r\n"Jaws","He said ""smile"".\nThen\nleft."\n';
    expect(parseCsv(text)).toEqual([
      ["Name", "Review"],
      ["Heat", "Pacino, De Niro"],
      ["Jaws", 'He said "smile".\nThen\nleft.'],
    ]);
  });
  it("keeps the last row without a final line break, and empty fields", () => {
    expect(parseCsv("a,b\n1,\n,2")).toEqual([
      ["a", "b"],
      ["1", ""],
      ["", "2"],
    ]);
  });
  it("keys columns without case, spaces or punctuation, and skips empty rows", () => {
    expect(columnKey("Letterboxd URI")).toBe("letterboxduri");
    expect(columnKey("Runtime (mins)")).toBe("runtimemins");
    const { columns, records } = csvRecords(parseCsv("Your Rating,Title\n8, Heat \n,\n7,Up"));
    expect(columns).toEqual(["yourrating", "title"]);
    expect(records).toEqual([
      { yourrating: "8", title: "Heat" },
      { yourrating: "7", title: "Up" },
    ]);
  });
  it("reads records under a header further down the file", () => {
    const rows = parseCsv("Letterboxd list export v7\nDate,Name\n2024-01-01,Faves\n\nPosition,Name,Year\n1,Heat,1995");
    expect(csvRecords(rows, 4).records).toEqual([{ position: "1", name: "Heat", year: "1995" }]);
  });
});

describe("half-star ratings", () => {
  it("cleans ratings to the nearest half star, within ½–5", () => {
    expect(cleanRating(3.5)).toBe(3.5);
    expect(cleanRating("4")).toBe(4);
    expect(cleanRating(3.3)).toBe(3.5);
    expect(cleanRating(9)).toBe(5);
    expect(cleanRating(0.2)).toBe(0.5);
    expect(cleanRating(0)).toBeNull();
    expect(cleanRating("")).toBeNull();
    expect(cleanRating(null)).toBeNull();
    expect(cleanRating(Number.NaN)).toBeNull();
  });
  it("accepts exactly the ten ratings", () => {
    expect(RATING_STEPS).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
    for (const r of RATING_STEPS) expect(isRating(r)).toBe(true);
    for (const r of [0, 0.25, 3.3, 5.5, 6, "4", null]) expect(isRating(r)).toBe(false);
  });
  it("turns IMDb's 1–10 into half stars", () => {
    expect(fromTenPoint("10")).toBe(5);
    expect(fromTenPoint("7")).toBe(3.5);
    expect(fromTenPoint(1)).toBe(0.5);
    expect(fromTenPoint("0")).toBeNull();
    expect(fromTenPoint("")).toBeNull();
  });
  it("writes ratings as stars and words", () => {
    expect(starText(3.5)).toBe("★★★½");
    expect(starText(5)).toBe("★★★★★");
    expect(starText(0.5)).toBe("½");
    expect(starText(null)).toBe("");
    expect(ratingWords(3.5)).toBe("3½ stars");
    expect(ratingWords(1)).toBe("1 star");
    expect(ratingWords(0.5)).toBe("½ star");
    expect(ratingWords(null)).toBe("No rating");
    expect(ratingNumber(4)).toBe("4");
    expect(ratingNumber(2.5)).toBe("2.5");
  });
});

describe("diary dates and input", () => {
  const today = "2026-12-13";
  it("knows real days", () => {
    expect(parseIsoDay("2024-02-29")).not.toBeNull();
    expect(parseIsoDay("2023-02-29")).toBeNull();
    expect(parseIsoDay("2024-2-1")).toBeNull();
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("refuses watched dates that can't be", () => {
    expect(watchedOnProblem("2026-12-13", today)).toBeNull();
    // A day ahead is allowed, for time zones.
    expect(watchedOnProblem("2026-12-14", today)).toBeNull();
    expect(watchedOnProblem("2026-12-15", today)).toMatch(/hasn’t happened/);
    expect(watchedOnProblem("1869-12-31", today)).toMatch(/before films/);
    expect(watchedOnProblem("13/12/2026", today)).toMatch(/YYYY-MM-DD/);
  });
  it("cleans tags like Letterboxd", () => {
    expect(cleanTags("Cinema, cinema , with friends,, ")).toEqual(["cinema", "with friends"]);
    expect(cleanTags(["A", 3, "b"])).toEqual(["a", "b"]);
    expect(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(DIARY_LIMITS.tags);
    expect(cleanTags(null)).toEqual([]);
  });
  it("cleans a log: today by default, spoilers only with a review, a visibility", () => {
    const clean = cleanDiaryInput({ watchedOn: "2030-01-01", rating: 4.2, spoilers: true, review: "  ", tags: ["X", "x"] }, { today, visibility: "private" });
    expect(clean).toEqual({ watchedOn: today, rating: 4, liked: false, rewatch: false, review: "", spoilers: false, tags: ["x"], visibility: "private" });
    const withReview = cleanDiaryInput({ watchedOn: "2026-12-01", review: "Twist!\n\n\n\nEnd", spoilers: true, liked: true, visibility: "friends" }, { today });
    expect(withReview).toMatchObject({ watchedOn: "2026-12-01", review: "Twist!\n\nEnd", spoilers: true, liked: true, visibility: "friends" });
    expect(cleanDiaryInput({ review: "x".repeat(7000) }, { today }).review).toHaveLength(DIARY_LIMITS.review);
  });
  it("cuts reviews at a word", () => {
    expect(reviewExcerpt("Short and sweet.")).toBe("Short and sweet.");
    const long = "word ".repeat(100);
    const excerpt = reviewExcerpt(long, 50);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(51);
    expect(excerpt).not.toMatch(/ …$/);
  });
  it("labels months and days", () => {
    expect(monthLabel("2026-12-01")).toBe("December 2026");
    expect(dayLabel(today, today)).toBe("Today");
    expect(dayLabel("2026-12-12", today)).toBe("Yesterday");
    expect(dayLabel("2026-12-05", today)).toBe("Sat 5 Dec");
    expect(dayLabel("2019-03-02", today)).toBe("2 Mar 2019");
  });
  it("orders, groups and counts entries", () => {
    const at = (ms: number | null) => (ms === null ? null : Timestamp.fromMillis(ms));
    const e = (watchedOn: string, createdAt: number | null, extra: { movieId?: number; review?: string; rewatch?: boolean } = {}) => ({
      watchedOn,
      createdAt: at(createdAt),
      movieId: extra.movieId ?? 1,
      review: extra.review ?? "",
      rewatch: extra.rewatch ?? false,
    });
    const entries = [e("2026-11-02", 5), e("2026-12-01", 1), e("2026-12-01", 9, { movieId: 2, review: "Yes" }), e("2026-12-01", null, { rewatch: true })];
    const sorted = [...entries].sort(compareEntries);
    // Newest day first; on a day, the latest log first (one still saving first of all).
    expect(sorted.map((x) => x.createdAt?.toMillis() ?? null)).toEqual([null, 9, 1, 5]);
    const groups = groupByMonth(sorted);
    expect(groups.map((g) => [g.month, g.label, g.entries.length])).toEqual([
      ["2026-12", "December 2026", 3],
      ["2026-11", "November 2026", 1],
    ]);
    expect(diaryStats(entries, today)).toEqual({ entries: 4, films: 2, thisYear: 4, reviews: 1, rewatches: 1 });
  });
  it("counts ratings by half star", () => {
    expect(ratingSpread([0.5, 5, 5, 3.5, null, undefined, 3.4])).toEqual([1, 0, 0, 0, 0, 0, 2, 0, 0, 2]);
  });
});

describe("friends feed", () => {
  const film = { movieId: 603, title: "The Matrix", posterPath: "/p603.svg", year: 1999 };
  const entry = { id: "e1", ...film, rating: 4.5, liked: true, rewatch: false, watchedOn: "2026-12-12", review: "", spoilers: true };

  it("builds events with stable ids", () => {
    expect(watchedEvent(film, 1).id).toBe("watched:603");
    expect(ratedEvent(film, 4, 1)).toMatchObject({ id: "rated:603", rating: 4 });
    expect(likedEvent(film, 1)).toMatchObject({ id: "liked:603", liked: true });
    expect(listedEvent(film, { id: "L1", name: "Weekend" }, 1)).toMatchObject({ id: "listed:L1:603", listId: "L1", listName: "Weekend" });
    expect(importedEvent("letterboxd", 12, 7)).toMatchObject({ id: "imported:letterboxd:7", movieId: null, source: "letterboxd", count: 12 });
    // No review: no spoiler warning either.
    expect(logEvent(entry, 1)).toMatchObject({ id: "log:e1", entryId: "e1", review: null, spoilers: false, rating: 4.5 });
    const reviewed = logEvent({ ...entry, review: "word ".repeat(200) }, 1);
    expect(reviewed.spoilers).toBe(true);
    expect(reviewed.review!.length).toBeLessThanOrEqual(DIARY_LIMITS.reviewExcerpt + 1);
  });

  it("cleans stored events and drops malformed ones", () => {
    expect(cleanFeedEvent({ id: "x", type: "rated", at: 1 })).toBeNull(); // no film
    expect(cleanFeedEvent({ id: "x", type: "nope", at: 1, movieId: 1 })).toBeNull();
    expect(cleanFeedEvent(null)).toBeNull();
    expect(cleanFeedEvent({ id: "i", type: "imported", at: 1, source: "imdb", count: 3, rating: 7 })).toMatchObject({ movieId: null, source: "imdb", count: 3, rating: 5 });
    const events = cleanFeedEvents([watchedEvent(film, 1), watchedEvent(film, 2), { junk: true }, ratedEvent(film, 3, 5)]);
    expect(events.map((e) => [e.id, e.at])).toEqual([
      ["rated:603", 5],
      ["watched:603", 1],
    ]);
  });

  it("replaces by id, keeps newest first and caps the feed", () => {
    let events: FeedEvent[] = [];
    for (let i = 0; i < 60; i++) events = putEvent(events, watchedEvent({ ...film, movieId: i + 1 }, i));
    expect(events).toHaveLength(DIARY_LIMITS.feedEvents);
    expect(events[0].movieId).toBe(60);
    const again = putEvent(events, watchedEvent({ ...film, movieId: 60 }, 100));
    expect(again).toHaveLength(DIARY_LIMITS.feedEvents);
    expect(again.filter((e) => e.movieId === 60)).toHaveLength(1);
    expect(sameEvents(events, [...events])).toBe(true);
    expect(sameEvents(events, again)).toBe(false);
    expect(dropEvents(events, ["watched:60", "watched:59"])).toHaveLength(DIARY_LIMITS.feedEvents - 2);
  });

  it("shares only what the privacy settings and lists allow", () => {
    const events = [
      watchedEvent(film, 6),
      likedEvent(film, 5),
      ratedEvent(film, 4, 4),
      listedEvent(film, { id: "pub", name: "Old name" }, 3),
      listedEvent(film, { id: "priv", name: "Secret" }, 2),
      importedEvent("imdb", 3, 1),
      logEvent(entry, 0),
    ];
    const lists = [
      { id: "pub", visibility: "friends" as const, name: "New name" },
      { id: "priv", visibility: "private" as const, name: "Secret" },
    ];
    const everything = shareableEvents(events, { shareWatched: true, shareRatings: true }, lists);
    expect(everything.map((e) => e.id)).toEqual(["watched:603", "liked:603", "rated:603", "listed:pub:603", "imported:imdb:1", "log:e1"]);
    // A renamed list's events take the new name.
    expect(everything.find((e) => e.listId === "pub")?.listName).toBe("New name");
    const little = shareableEvents(events, { shareWatched: false, shareRatings: false }, lists);
    expect(little.map((e) => e.type)).toEqual(["listed", "log"]);
  });

  it("merges friends' feeds, leaving out a rating or like that repeats a log", () => {
    const minute = 60_000;
    const ana = [logEvent(entry, 100 * minute), ratedEvent(film, 4.5, 100 * minute + 1), likedEvent({ ...film, movieId: 2 }, 50 * minute)];
    const bo = [ratedEvent(film, 3, 90 * minute), watchedEvent(film, 10 * minute)];
    const items = mergeFeeds([
      { uid: "ana", events: ana },
      { uid: "bo", events: bo },
    ]);
    expect(items.map((i) => `${i.uid}:${i.event.id}`)).toEqual(["ana:log:e1", "bo:rated:603", "ana:liked:2", "bo:watched:603"]);
  });

  it("words times and days", () => {
    const now = new Date(2026, 11, 13, 15, 0).getTime();
    expect(timeAgo(now - 30_000, now)).toBe("now");
    expect(timeAgo(now - 5 * 60_000, now)).toBe("5m");
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe("3h");
    expect(timeAgo(now - 2 * 86_400_000, now)).toBe("2d");
    expect(timeAgo(now - 14 * 86_400_000, now)).toBe("2w");
    expect(feedDay(now - 3_600_000, now)).toBe("Today");
    expect(feedDay(new Date(2026, 11, 12, 23, 0).getTime(), now)).toBe("Yesterday");
  });
});
