// Genres: each category keeps ONE ranked list; a genre ranking is that list filtered to the genre.
// Users also rank the genres themselves (a small separate list), which orders genre chips and focus.
import type { Category } from "./categories";
import { initialState, Item, load, State } from "./store";

export const GENRE_PREFIX = "g:";
export const genreId = (name: string) => GENRE_PREFIX + name;
export const genreName = (id: string) => id.slice(GENRE_PREFIX.length);

export const inGenre = (item: Item | undefined, genre: string | null) => !genre || !!item?.genres?.includes(genre);

/** Restaurant cuisine from Google's type label: "Pizza Restaurant" -> "Pizza"; plain "Restaurant" -> none. */
export function cuisineOf(kind: string): string[] {
  const k = kind.replace(/\s*Restaurant$/i, "").trim();
  return k && !/^restaurant$/i.test(kind.trim()) ? [k] : [];
}

/** The labels used when the "items" being ranked are a category's genres. */
export function genreCategory(cat: Category): Category {
  return {
    ...cat,
    key: `${cat.key}-genres`,
    name: `${cat.name} genres`,
    noun: "genre",
    plural: "genres",
    storageKey: `${cat.storageKey}:genres`,
    queueQuestion: `Into ${cat.plural} like this?`,
    versus: "Which genre wins?",
    knowLabel: "Into it",
    unknownLabel: "Not for me",
    haventLabel: "Not for me",
    haventFor: "Not into",
    unknownStatus: "Not for me",
    orderNote: "most common first",
  };
}

/** Genre ranking state: no welcome/onboarding, it starts straight in "main". */
export function loadGenreState(cat: Category): State {
  const s = load(genreCategory(cat).storageKey);
  return s.phase === "main" ? s : { ...initialState, ...s, phase: "main" };
}

/**
 * One Item per genre found in the catalog, as cards for ranking genres.
 * Order (= the "which genre next?" queue): genres most represented in the user's list first, then most common overall.
 * Each card borrows the photo of the user's highest-ranked item in that genre, if any.
 */
export function buildGenreItems(items: Item[], ranked: string[], byId: Map<string, Item>): Item[] {
  const catalog = new Map<string, number>();
  for (const it of items) for (const g of it.genres ?? []) catalog.set(g, (catalog.get(g) ?? 0) + 1);
  const mine = new Map<string, string[]>(); // genre -> ranked ids, best first
  for (const id of ranked) for (const g of byId.get(id)?.genres ?? []) mine.set(g, [...(mine.get(g) ?? []), id]);
  for (const g of mine.keys()) if (!catalog.has(g)) catalog.set(g, 0);
  return [...catalog.keys()]
    .sort((a, b) => (mine.get(b)?.length ?? 0) - (mine.get(a)?.length ?? 0) || catalog.get(b)! - catalog.get(a)!)
    .map((g) => {
      const top = (mine.get(g) ?? []).map((id) => byId.get(id)!).filter(Boolean);
      const withImg = top.find((t) => t.img && !t.paidImg) ?? top.find((t) => t.img);
      const n = top.length;
      return {
        id: genreId(g),
        title: g,
        img: withImg?.img,
        lines: [n ? `${n} in your list` : "None in your list yet", top[0] ? `Your top: ${top[0].title}` : ""].filter(Boolean),
        short: n ? `${n} in your list` : "",
      };
    });
}

/** Genres in the user's order: ranked ones first, then the rest by frequency; "not for me" last. */
export function orderedGenres(genreItems: Item[], genreState: State): string[] {
  const all = genreItems.map((g) => g.id);
  const ranked = genreState.ranked.filter((id) => all.includes(id));
  const rest = all.filter((id) => !ranked.includes(id) && !genreState.notSeen.includes(id));
  const nope = all.filter((id) => genreState.notSeen.includes(id) && !ranked.includes(id));
  return [...ranked, ...rest, ...nope].map(genreName);
}
