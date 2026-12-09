// Restaurants: unlike movies/artists there's no fixed list. The user picks areas, and we fetch
// restaurants from Google for those areas as the queue runs low, best-known first.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Area, areaFromSuggestion, photoUrl, QuotaError, Restaurant, searchRestaurants, Suggestion, suggestAreas } from "./google";
import type { Item, State } from "./store";

// Searches run per area in this order; each gives up to 60 results over 3 pages.
const QUERIES = [
  "restaurants", "popular restaurants", "pizza", "sushi", "mexican restaurant", "italian restaurant",
  "chinese restaurant", "thai restaurant", "indian restaurant", "burgers", "brunch", "ramen",
  "korean restaurant", "steakhouse", "seafood restaurant", "vietnamese restaurant", "mediterranean restaurant",
  "bbq", "tacos", "japanese restaurant", "french restaurant", "middle eastern restaurant", "vegetarian restaurant",
  "fine dining",
];

type Cursor = { areaId: string; q: number; page?: string; done?: boolean };
/** pool: queue order. extra: found by searching, rankable but never queued. */
export type RestaurantData = { areas: Area[]; pool: Restaurant[]; extra: Restaurant[]; cursors: Cursor[] };

const DATA_KEY = "reelrank:restaurants:data:v1";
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
  lines: [r.kind, r.address].filter(Boolean),
  short: [r.kind, r.address].filter(Boolean).join(" · "),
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

export function useRestaurantSource(state: State, enabled: boolean) {
  const [data, setData] = useState<RestaurantData>(loadData);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => localStorage.setItem(DATA_KEY, JSON.stringify(data)), [data]);

  const areaIds = useMemo(() => new Set(data.areas.map((a) => a.id)), [data.areas]);
  const items = useMemo(
    () => data.pool.filter((r) => !r.areaId || areaIds.has(r.areaId)).map(restaurantItem),
    [data.pool, areaIds],
  );
  const byId = useMemo(() => new Map([...data.pool, ...data.extra].map((r) => [r.id, restaurantItem(r)])), [data]);

  const answered = new Set([...state.ranked, ...state.notSeen, ...state.skipped, state.placing?.id]);
  const remaining = items.filter((i) => !answered.has(i.id)).length;
  const exhausted = !nextCursor(data);

  const loadMore = useCallback(async () => {
    const cursor = nextCursor(data);
    if (!cursor || busy.current) return;
    busy.current = true;
    setLoadingMore(true);
    try {
      const area = data.areas.find((a) => a.id === cursor.areaId)!;
      const { places, next } = await searchRestaurants(QUERIES[cursor.q], { area, pageToken: cursor.page });
      setData((d) => ({
        ...d,
        pool: merge(d, places),
        cursors: d.cursors.map((c) => {
          if (c.areaId !== cursor.areaId) return c;
          if (next) return { ...c, page: next };
          const q = c.q + 1;
          return { areaId: c.areaId, q, done: q >= QUERIES.length };
        }),
      }));
    } catch (e) {
      setError(e instanceof QuotaError ? e.message : `Couldn't load restaurants: ${(e as Error).message}`);
    } finally {
      busy.current = false;
      setLoadingMore(false);
    }
  }, [data]);

  // Keep a few unanswered restaurants ready.
  useEffect(() => {
    if (enabled && data.areas.length && remaining < 6 && !exhausted && !error) loadMore();
  }, [enabled, data.areas.length, remaining, exhausted, error, loadMore]);

  const addArea = (area: Area) =>
    setData((d) =>
      d.areas.some((a) => a.id === area.id)
        ? d
        : { ...d, areas: [...d.areas, area], cursors: [...d.cursors.filter((c) => c.areaId !== area.id), { areaId: area.id, q: 0 }] },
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
    loadingMore, error, exhausted, clearError: () => setError(null),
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
