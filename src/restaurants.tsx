// Restaurants: unlike movies/artists there's no fixed list. The user picks areas, and we fetch
// restaurants from Google for those areas as the queue runs low, best-known first.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area, areaFromSuggestion, circleFor, grid, photoUrl, PlacesError, popularNearby, QuotaError, Restaurant,
  searchRestaurants, Suggestion, suggestAreas,
} from "./google";
import { chainTiers, deprioritizeChains } from "./chains";
import { cuisineOf, inGenre } from "./genres";
import type { Item, State } from "./store";

// Each step fetches the 20 most popular places of one kind in one part of an area. Steps run in this order:
// the whole area, then each ninth of it (local favorites), then each cuisine across the whole area.
const GRID = 3;
const CUISINES = [
  "pizza_restaurant", "sushi_restaurant", "mexican_restaurant", "italian_restaurant", "chinese_restaurant",
  "thai_restaurant", "indian_restaurant", "hamburger_restaurant", "brunch_restaurant", "ramen_restaurant",
  "korean_restaurant", "steak_house", "seafood_restaurant", "vietnamese_restaurant", "mediterranean_restaurant",
  "barbecue_restaurant", "japanese_restaurant", "french_restaurant", "middle_eastern_restaurant",
  "vegetarian_restaurant", "american_restaurant", "greek_restaurant", "spanish_restaurant",
  "breakfast_restaurant", "fine_dining_restaurant", "bar_and_grill",
];
const STEPS = 1 + GRID * GRID + CUISINES.length;

function stepQuery(area: Area, step: number) {
  const v = area.viewport;
  if (step === 0) return { type: "restaurant", circle: circleFor(v), bounds: v };
  if (step <= GRID * GRID) {
    const cell = grid(v, GRID)[step - 1];
    return { type: "restaurant", circle: circleFor(cell), bounds: cell };
  }
  return { type: CUISINES[step - 1 - GRID * GRID], circle: circleFor(v), bounds: v };
}

type Cursor = { areaId: string; step: number; done?: boolean };

/** Google place type for a cuisine label ("Pizza" -> pizza_restaurant, "Steak House" -> steak_house), if we know one. */
export function typeForCuisine(cuisine: string): string | undefined {
  const t = cuisine.toLowerCase().replace(/&/g, "and").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
  return [`${t}_restaurant`, t].find((c) => CUISINES.includes(c));
}
/** pool: queue order. extra: found by searching, rankable but never queued. */
export type RestaurantData = {
  areas: Area[]; pool: Restaurant[]; extra: Restaurant[]; cursors: Cursor[];
  focusFetched?: string[]; // "areaId|type" already fetched for genre focus
};

const DATA_KEY = "reelrank:restaurants:data:v2";
const emptyData: RestaurantData = { areas: [], pool: [], extra: [], cursors: [] };

function loadData(): RestaurantData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) return { ...emptyData, ...JSON.parse(raw) };
  } catch {
    // start fresh
  }
  return emptyData;
}

export const restaurantItem = (r: Restaurant): Item => ({
  id: r.id,
  title: r.name,
  img: r.photo ? photoUrl(r.photo) : undefined,
  paidImg: true,
  lines: [r.kind, r.address].filter(Boolean),
  short: [r.kind, r.address].filter(Boolean).join(" · "),
  genres: cuisineOf(r.kind),
  link: r.maps ? { label: "Google Maps", url: r.maps } : undefined,
});

/** Add `fetched` to `pool`, skipping anything already known. */
function merge(data: RestaurantData, fetched: Restaurant[]) {
  const known = new Set([...data.pool, ...data.extra].map((r) => r.id));
  return [...data.pool, ...fetched.filter((r) => !known.has(r.id))];
}

/** Pick the area with the fewest restaurants so far that still has searches left. */
function nextCursor(data: RestaurantData): Cursor | undefined {
  const counts = new Map<string, number>();
  for (const r of data.pool) if (r.areaId) counts.set(r.areaId, (counts.get(r.areaId) ?? 0) + 1);
  return data.cursors
    .filter((c) => !c.done && data.areas.some((a) => a.id === c.areaId))
    .sort((a, b) => (counts.get(a.areaId) ?? 0) - (counts.get(b.areaId) ?? 0))[0];
}

export function useRestaurantSource(state: State, enabled: boolean, focus: string | null = null) {
  const [data, setData] = useState<RestaurantData>(loadData);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => localStorage.setItem(DATA_KEY, JSON.stringify(data)), [data]);

  const areaIds = useMemo(() => new Set(data.areas.map((a) => a.id)), [data.areas]);
  const items = useMemo(
    () => deprioritizeChains(data.pool.filter((r) => !r.areaId || areaIds.has(r.areaId)), (r) => r.name).map(restaurantItem),
    [data.pool, areaIds],
  );
  const byId = useMemo(() => new Map([...data.pool, ...data.extra].map((r) => [r.id, restaurantItem(r)])), [data]);

  const answered = new Set([...state.ranked, ...state.notSeen, ...state.skipped, state.placing?.id]);
  // National chains don't count, so we fetch more before the queue ever reaches them (they're deliberately late).
  const tier = useMemo(() => chainTiers(data.pool.map((r) => r.name)), [data.pool]);
  const remaining = items.filter((i) => !answered.has(i.id) && tier(i.title) !== "national").length;
  const exhausted = !nextCursor(data);

  const loadMore = useCallback(async () => {
    const cursor = nextCursor(data);
    if (!cursor || busy.current) return;
    busy.current = true;
    setLoadingMore(true);
    const advance = (places: Restaurant[]) =>
      setData((d) => ({
        ...d,
        pool: merge(d, places),
        cursors: d.cursors.map((c) =>
          c.areaId === cursor.areaId ? { ...c, step: c.step + 1, done: c.step + 1 >= STEPS } : c,
        ),
      }));
    try {
      const area = data.areas.find((a) => a.id === cursor.areaId)!;
      const { type, circle, bounds } = stepQuery(area, cursor.step);
      advance(await popularNearby(type, circle, bounds, area));
    } catch (e) {
      if (e instanceof PlacesError && e.status === 400) advance([]); // e.g. a cuisine type Google doesn't know: skip it
      else setError(e instanceof QuotaError ? e.message : `Couldn't load restaurants: ${(e as Error).message}`);
    } finally {
      busy.current = false;
      setLoadingMore(false);
    }
  }, [data]);

  // Genre focus: fetch the focused cuisine's most popular places in each area (one request per area).
  const focusType = focus ? typeForCuisine(focus) : undefined;
  const focusRemaining = items.filter((i) => !answered.has(i.id) && inGenre(i, focus)).length;
  const focusNext = focusType
    ? data.areas.find((a) => !(data.focusFetched ?? []).includes(`${a.id}|${focusType}`))
    : undefined;
  const focusExhausted = !!focus && !focusNext;
  useEffect(() => {
    if (!enabled || !focusType || !focusNext || focusRemaining >= 6 || error || busy.current) return;
    busy.current = true;
    setLoadingMore(true);
    const key = `${focusNext.id}|${focusType}`;
    const done = (places: Restaurant[]) =>
      setData((d) => ({ ...d, pool: merge(d, places), focusFetched: [...(d.focusFetched ?? []), key] }));
    popularNearby(focusType, circleFor(focusNext.viewport), focusNext.viewport, focusNext)
      .then(done, (e) => {
        if (e instanceof PlacesError && e.status === 400) done([]);
        else setError(e instanceof QuotaError ? e.message : `Couldn't load restaurants: ${(e as Error).message}`);
      })
      .finally(() => { busy.current = false; setLoadingMore(false); });
  }, [enabled, focusType, focusNext, focusRemaining, error]);

  // Keep a few unanswered restaurants ready.
  useEffect(() => {
    if (enabled && data.areas.length && remaining < 6 && !exhausted && !error) loadMore();
  }, [enabled, data.areas.length, remaining, exhausted, error, loadMore]);

  const addArea = (area: Area) =>
    setData((d) =>
      d.areas.some((a) => a.id === area.id)
        ? d
        : { ...d, areas: [...d.areas, area], cursors: [...d.cursors.filter((c) => c.areaId !== area.id), { areaId: area.id, step: 0 }] },
    );
  const removeArea = (id: string) => setData((d) => ({ ...d, areas: d.areas.filter((a) => a.id !== id) }));

  const search = async (q: string): Promise<Item[]> => {
    const { places } = await searchRestaurants(q, { near: data.areas[0] });
    setData((d) => {
      const known = new Set([...d.pool, ...d.extra].map((r) => r.id));
      return { ...d, extra: [...d.extra, ...places.filter((r) => !known.has(r.id))] };
    });
    return places.map(restaurantItem);
  };

  return {
    items, byId, areas: data.areas, addArea, removeArea, search,
    loadingMore, error, exhausted, focusExhausted, clearError: () => setError(null),
  };
}

export function AreaPicker({ areas, onAdd, onRemove }: {
  areas: Area[]; onAdd: (a: Area) => void; onRemove: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [token, setToken] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) return setSuggestions([]);
    const t = setTimeout(() => {
      suggestAreas(q.trim(), token).then(setSuggestions, (e) => setError((e as Error).message));
    }, 300);
    return () => clearTimeout(t);
  }, [q, token]);

  const pick = async (s: Suggestion) => {
    try {
      onAdd(await areaFromSuggestion(s, token));
      setQ("");
      setSuggestions([]);
      setToken(crypto.randomUUID()); // a new autocomplete session per pick
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="areaPicker">
      {areas.length > 0 && (
        <div className="chips">
          {areas.map((a) => (
            <span key={a.id} className="chip">
              📍 {a.name}
              <button className="ghost" aria-label={`Remove ${a.name}`} onClick={() => onRemove(a.id)}>✕</button>
            </span>
          ))}
        </div>
      )}
      <input placeholder="Add a city or neighborhood…" value={q} onChange={(e) => { setQ(e.target.value); setError(null); }} />
      {suggestions.length > 0 && (
        <ul className="suggestions">
          {suggestions.map((s) => (
            <li key={s.placeId}><button onClick={() => pick(s)}>{s.text}</button></li>
          ))}
        </ul>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
