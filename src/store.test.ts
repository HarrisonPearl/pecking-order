import { describe, expect, it } from "vitest";
import { initialState, nextInQueue, ONBOARDING_GOAL, pivotIndex, reducer, State, historyReducer, History, Item } from "./store";

/** Place `id` by answering every comparison according to `taste` (lower = better). */
function place(state: State, id: string, taste: Record<string, number>, source: "queue" | "search" = "queue") {
  let s = reducer(state, { type: "seen", id, source });
  let guard = 0;
  while (s.placing) {
    const pivot = s.ranked[pivotIndex(s.placing)];
    s = reducer(s, { type: "choose", preferNew: taste[id] < taste[pivot] });
    if (++guard > 50) throw new Error("placement did not terminate");
  }
  return s;
}

describe("binary insertion", () => {
  it("produces the user's true order for any insertion order", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `m${i}`);
    const taste = Object.fromEntries(ids.map((id) => [id, Math.random()]));
    let s: State = { ...initialState, phase: "main" };
    for (const id of [...ids].sort(() => Math.random() - 0.5)) s = place(s, id, taste);
    expect(s.ranked).toEqual([...ids].sort((a, b) => taste[a] - taste[b]));
  });

  it("uses at most ceil(log2(n+1)) comparisons", () => {
    let s: State = { ...initialState, phase: "main", ranked: Array.from({ length: 100 }, (_, i) => `r${i}`) };
    s = reducer(s, { type: "seen", id: "new", source: "queue" });
    let n = 0;
    while (s.placing) { s = reducer(s, { type: "choose", preferNew: n % 2 === 0 }); n++; }
    expect(n).toBeLessThanOrEqual(7);
  });

  it("finishes onboarding at the goal", () => {
    let s: State = reducer(initialState, { type: "start" });
    const taste: Record<string, number> = {};
    for (let i = 0; i < ONBOARDING_GOAL; i++) {
      taste[`m${i}`] = i;
      expect(s.phase).toBe("onboarding");
      s = place(s, `m${i}`, taste);
    }
    expect(s.phase).toBe("main");
    expect(s.justFinishedOnboarding).toBe(true);
  });

  it("rerank cancel puts the movie back where it was", () => {
    let s: State = { ...initialState, phase: "main", ranked: ["a", "b", "c", "d"] };
    s = reducer(s, { type: "rerank", id: "c" });
    expect(s.ranked).toEqual(["a", "b", "d"]);
    s = reducer(s, { type: "cancelPlacing" });
    expect(s.ranked).toEqual(["a", "b", "c", "d"]);
  });

  it("ranking a not-seen movie from search clears not-seen", () => {
    let s: State = { ...initialState, phase: "main", notSeen: ["x"] };
    s = reducer(s, { type: "seen", id: "x", source: "search" });
    expect(s.notSeen).toEqual([]);
    expect(s.ranked).toEqual(["x"]);
  });

  it("undo reverts a comparison step", () => {
    let h: History = { past: [], present: { ...initialState, phase: "main", ranked: ["a", "b", "c"] } };
    h = historyReducer(h, { type: "seen", id: "n", source: "queue" });
    const before = h.present.placing;
    h = historyReducer(h, { type: "choose", preferNew: true });
    h = historyReducer(h, { type: "undo" });
    expect(h.present.placing).toEqual(before);
  });
});

describe("queue goes straight to comparing", () => {
  const start: State = { ...initialState, phase: "main", ranked: ["a", "b", "c"] };

  it("haven't-seen during a comparison drops it and marks not seen", () => {
    let s = reducer(start, { type: "seen", id: "n", source: "queue" });
    s = reducer(s, { type: "choose", preferNew: true });
    s = reducer(s, { type: "notSeen", id: "n" });
    expect(s.placing).toBeNull();
    expect(s.notSeen).toEqual(["n"]);
    expect(s.ranked).toEqual(["a", "b", "c"]);
  });

  it("undo skips the automatic start and returns to the previous answer", () => {
    let h: History = { past: [], present: start };
    h = historyReducer(h, { type: "seen", id: "n", source: "queue" }); // automatic
    expect(h.past.length).toBe(0);
    while (h.present.placing) h = historyReducer(h, { type: "choose", preferNew: false });
    const placedAt = h.present.ranked.indexOf("n");
    h = historyReducer(h, { type: "seen", id: "m", source: "queue" }); // automatic, next item
    h = historyReducer(h, { type: "undo" });
    expect(h.present.placing?.id).toBe("n"); // back on n's last comparison
    expect(placedAt).toBe(3);
  });

  it("searching for something replaces a pending queue comparison", () => {
    let s = reducer(start, { type: "seen", id: "n", source: "queue" });
    s = reducer(s, { type: "seen", id: "x", source: "search" });
    expect(s.placing?.id).toBe("x");
  });
});

describe("queue", () => {
  it("skips answered movies in vote order", () => {
    const m = (id: string): Item => ({ id, title: id, lines: [], short: "" });
    const movies = ["a", "b", "c", "d"].map(m);
    const s = { ...initialState, ranked: ["a"], notSeen: ["b"], skipped: ["c"] };
    expect(nextInQueue(movies, s)?.id).toBe("d");
  });
});
