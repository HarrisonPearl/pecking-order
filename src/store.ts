// All app state and the pure reducer that changes it. Rank 0 = favorite.

export type Movie = {
  id: string; // IMDb id, e.g. tt0111161
  t: string; // title
  y: number; // year
  r: number | null; // runtime (min)
  g: string[]; // genres
  d: string[]; // directors
  ir: number; // IMDb rating
  v: number; // IMDb vote count (our "how likely seen" signal)
};

/** A movie being placed into the list by binary search over ranked[lo..hi). */
export type Placement = {
  id: string;
  lo: number;
  hi: number;
  source: "queue" | "search" | "rerank";
  prevIndex?: number; // for rerank: where it was, so Cancel can put it back
};

export const ONBOARDING_GOAL = 10;

export type State = {
  phase: "welcome" | "onboarding" | "main";
  ranked: string[];
  notSeen: string[];
  skipped: string[];
  notes: Record<string, string>;
  placing: Placement | null;
  justFinishedOnboarding: boolean;
  lastPlaced: { id: string; index: number } | null;
};

export const initialState: State = {
  phase: "welcome",
  ranked: [],
  notSeen: [],
  skipped: [],
  notes: {},
  placing: null,
  justFinishedOnboarding: false,
  lastPlaced: null,
};

export type Action =
  | { type: "start" }
  | { type: "seen"; id: string; source: "queue" | "search" }
  | { type: "notSeen"; id: string }
  | { type: "skip"; id: string }
  | { type: "choose"; preferNew: boolean }
  | { type: "tooClose" }
  | { type: "cancelPlacing" }
  | { type: "rerank"; id: string }
  | { type: "remove"; id: string }
  | { type: "move"; id: string; delta: number }
  | { type: "setNote"; id: string; text: string }
  | { type: "dismissMilestone" }
  | { type: "clearLastPlaced" }
  | { type: "reset" };

/** Index in `ranked` the new movie is being compared against. */
export const pivotIndex = (p: Placement) => Math.floor((p.lo + p.hi) / 2);

/** Worst-case comparisons still needed for the current placement. */
export const comparisonsLeft = (p: Placement) => Math.ceil(Math.log2(p.hi - p.lo + 1));

const without = (list: string[], id: string) => list.filter((x) => x !== id);

function insert(state: State, id: string, index: number): State {
  const ranked = [...state.ranked];
  ranked.splice(index, 0, id);
  const finishedOnboarding = state.phase === "onboarding" && ranked.length >= ONBOARDING_GOAL;
  return {
    ...state,
    ranked,
    placing: null,
    phase: finishedOnboarding ? "main" : state.phase,
    justFinishedOnboarding: state.justFinishedOnboarding || finishedOnboarding,
    lastPlaced: { id, index },
  };
}

function beginPlacing(state: State, placing: Placement): State {
  const base = { ...state, notSeen: without(state.notSeen, placing.id), skipped: without(state.skipped, placing.id) };
  if (placing.hi === 0) return insert(base, placing.id, 0); // empty list: nothing to compare
  return { ...base, placing, lastPlaced: null };
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "start":
      return { ...state, phase: state.ranked.length >= ONBOARDING_GOAL ? "main" : "onboarding" };

    case "seen": {
      if (state.placing) return state;
      const ranked = without(state.ranked, action.id);
      return beginPlacing({ ...state, ranked }, { id: action.id, lo: 0, hi: ranked.length, source: action.source });
    }

    case "notSeen":
      if (state.notSeen.includes(action.id)) return state;
      return { ...state, notSeen: [...state.notSeen, action.id], skipped: without(state.skipped, action.id), lastPlaced: null };

    case "skip":
      if (state.skipped.includes(action.id)) return state;
      return { ...state, skipped: [...state.skipped, action.id], lastPlaced: null };

    case "choose": {
      const p = state.placing;
      if (!p) return state;
      const mid = pivotIndex(p);
      const next = action.preferNew ? { ...p, hi: mid } : { ...p, lo: mid + 1 };
      return next.lo >= next.hi ? insert(state, p.id, next.lo) : { ...state, placing: next };
    }

    case "tooClose": {
      // Place it right above the movie it's tied with.
      const p = state.placing;
      return p ? insert(state, p.id, pivotIndex(p)) : state;
    }

    case "cancelPlacing": {
      const p = state.placing;
      if (!p) return state;
      if (p.source === "rerank" && p.prevIndex !== undefined) {
        const ranked = [...state.ranked];
        ranked.splice(p.prevIndex, 0, p.id);
        return { ...state, ranked, placing: null };
      }
      return { ...state, placing: null };
    }

    case "rerank": {
      const prevIndex = state.ranked.indexOf(action.id);
      if (prevIndex < 0 || state.placing) return state;
      const ranked = without(state.ranked, action.id);
      return beginPlacing({ ...state, ranked }, { id: action.id, lo: 0, hi: ranked.length, source: "rerank", prevIndex });
    }

    case "remove":
      return { ...state, ranked: without(state.ranked, action.id), lastPlaced: null };

    case "move": {
      const i = state.ranked.indexOf(action.id);
      const j = i + action.delta;
      if (i < 0 || j < 0 || j >= state.ranked.length) return state;
      const ranked = [...state.ranked];
      [ranked[i], ranked[j]] = [ranked[j], ranked[i]];
      return { ...state, ranked };
    }

    case "setNote": {
      const notes = { ...state.notes };
      const text = action.text.trim();
      if (text) notes[action.id] = text;
      else delete notes[action.id];
      return { ...state, notes };
    }

    case "dismissMilestone":
      return { ...state, justFinishedOnboarding: false };

    case "clearLastPlaced":
      return { ...state, lastPlaced: null };

    case "reset":
      return initialState;
  }
}

/** Next movie to ask about: the most-voted one the user hasn't answered yet. */
export function nextInQueue(movies: Movie[], state: State): Movie | undefined {
  const done = new Set([...state.ranked, ...state.notSeen, ...state.skipped]);
  if (state.placing) done.add(state.placing.id);
  return movies.find((m) => !done.has(m.id));
}

// ---- Undo: a bounded history of past states, kept in memory only. ----

export type History = { past: State[]; present: State };

const UNDOABLE = new Set<Action["type"]>([
  "seen", "notSeen", "skip", "choose", "tooClose", "cancelPlacing", "rerank", "remove", "move",
]);

export function historyReducer(h: History, action: Action | { type: "undo" }): History {
  if (action.type === "undo") {
    if (!h.past.length) return h;
    return { past: h.past.slice(0, -1), present: { ...h.past[h.past.length - 1], lastPlaced: null } };
  }
  const present = reducer(h.present, action);
  if (present === h.present) return h;
  const past = UNDOABLE.has(action.type) ? [...h.past, h.present].slice(-50) : h.past;
  return { past, present };
}

// ---- Persistence ----

const KEY = "reelrank:v1";

export function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initialState, ...JSON.parse(raw), lastPlaced: null };
  } catch {
    // corrupted storage: start fresh
  }
  return initialState;
}

export function save(state: State) {
  localStorage.setItem(KEY, JSON.stringify(state));
}
