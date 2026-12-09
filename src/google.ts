// Thin client for Google Places API (New), called straight from the browser.
// The key is public by nature; it must be restricted to this site's address and to the Places API in Google Cloud.

const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;
export const hasGoogleKey = !!KEY;
const BASE = "https://places.googleapis.com/v1";

/** Per-browser daily caps on Google requests, a backstop against runaway costs. */
const DAILY_LIMITS = { search: 100, suggest: 200 };
type Bucket = keyof typeof DAILY_LIMITS;

export class QuotaError extends Error {
  constructor() {
    super("Daily lookup limit reached. More restaurants tomorrow!");
  }
}

export class PlacesError extends Error {
  constructor(public status: number) {
    super(`Google Places error ${status}`);
  }
}

function spend(bucket: Bucket) {
  const key = `po:google:${bucket}:${new Date().toISOString().slice(0, 10)}`;
  const used = Number(localStorage.getItem(key) ?? 0);
  if (used >= DAILY_LIMITS[bucket]) throw new QuotaError();
  localStorage.setItem(key, String(used + 1));
}

async function call<T>(
  path: string,
  init: { body?: unknown; fieldMask?: string; params?: Record<string, string>; bucket?: Bucket },
): Promise<T> {
  if (!KEY) throw new Error("Restaurants aren't set up yet (no Google key).");
  spend(init.bucket ?? "search");
  const url = new URL(`${BASE}/${path}`);
  for (const [k, v] of Object.entries(init.params ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": KEY,
      ...(init.fieldMask ? { "X-Goog-FieldMask": init.fieldMask } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 429) throw new QuotaError();
  if (!res.ok) throw new PlacesError(res.status);
  return res.json();
}

type LatLng = { latitude: number; longitude: number };
/** `kind` (e.g. "sublocality") + `short` (e.g. "Brooklyn") let us check a place's address is really in the area. */
export type Area = { id: string; name: string; viewport: { low: LatLng; high: LatLng }; kind?: string; short?: string };

const AREA_KINDS = ["neighborhood", "sublocality_level_1", "sublocality", "postal_code", "locality", "administrative_area_level_3"];

export type Suggestion = { placeId: string; text: string };

/** City / neighborhood suggestions. Autocomplete is free when the session ends in a Place Details call. */
export async function suggestAreas(input: string, sessionToken: string): Promise<Suggestion[]> {
  const r = await call<{ suggestions?: { placePrediction?: { placeId: string; text: { text: string } } }[] }>(
    "places:autocomplete",
    {
      bucket: "suggest",
      body: {
        input,
        sessionToken,
        includedPrimaryTypes: ["locality", "sublocality", "neighborhood", "postal_code", "administrative_area_level_3"],
      },
    },
  );
  return (r.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => ({ placeId: p.placeId, text: p.text.text }));
}

export async function areaFromSuggestion(s: Suggestion, sessionToken: string): Promise<Area> {
  const r = await call<{ id: string; viewport: Area["viewport"]; types?: string[]; addressComponents?: Component[] }>(
    `places/${s.placeId}`,
    { fieldMask: "id,viewport,types,addressComponents", params: { sessionToken }, bucket: "suggest" },
  );
  const kind = AREA_KINDS.find((k) => r.types?.includes(k));
  const short = r.addressComponents?.find((c) => kind && c.types?.includes(kind))?.longText;
  return { id: r.id, name: s.text, viewport: r.viewport, kind, short };
}

export type Restaurant = {
  id: string;
  name: string;
  address: string;
  kind: string;
  photo?: string;
  maps?: string;
  areaId?: string;
};

type Component = { longText?: string; shortText?: string; types?: string[] };

type RawPlace = {
  id: string;
  location?: LatLng;
  addressComponents?: Component[];
  displayName?: { text: string };
  shortFormattedAddress?: string;
  primaryTypeDisplayName?: { text: string };
  photos?: { name: string }[];
  googleMapsUri?: string;
};

// Only "Pro" fields: rating and review counts would bump every search to the pricier tier.
const FIELDS = [
  "places.id", "places.displayName", "places.shortFormattedAddress", "places.primaryTypeDisplayName",
  "places.photos", "places.googleMapsUri", "nextPageToken",
].join(",");

/**
 * One page (up to 20) of restaurants, in Google's prominence order.
 * `area` restricts results to it; `near` only biases toward it (for searching by name).
 */
export async function searchRestaurants(
  textQuery: string,
  opts: { area?: Area; near?: Area; pageToken?: string } = {},
): Promise<{ places: Restaurant[]; next?: string }> {
  const { area, near, pageToken } = opts;
  const r = await call<{ places?: RawPlace[]; nextPageToken?: string }>("places:searchText", {
    fieldMask: FIELDS,
    body: {
      textQuery,
      includedType: "restaurant",
      pageSize: 20,
      ...(pageToken ? { pageToken } : {}),
      ...(area ? { locationRestriction: { rectangle: area.viewport } } : {}),
      ...(near && !area ? { locationBias: { rectangle: near.viewport } } : {}),
    },
  });
  const places = (r.places ?? []).map((p) => ({ ...toRestaurant(p), areaId: area?.id }));
  return { places, next: r.nextPageToken };
}

const toRestaurant = (p: RawPlace): Restaurant => ({
  id: p.id,
  name: p.displayName?.text ?? "Unnamed",
  address: p.shortFormattedAddress ?? "",
  kind: p.primaryTypeDisplayName?.text ?? "Restaurant",
  photo: p.photos?.[0]?.name,
  maps: p.googleMapsUri,
});

export type Circle = { center: LatLng; radius: number };

/** Distance in meters between two points. */
function meters(a: LatLng, b: LatLng) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** The circle around a viewport (Nearby Search only takes circles, max 50 km). */
export function circleFor(v: Area["viewport"]): Circle {
  const center = { latitude: (v.low.latitude + v.high.latitude) / 2, longitude: (v.low.longitude + v.high.longitude) / 2 };
  return { center, radius: Math.min(50000, Math.max(300, meters(v.low, v.high) / 2)) };
}

/** Split a viewport into n×n smaller viewports. */
export function grid(v: Area["viewport"], n: number): Area["viewport"][] {
  const dLat = (v.high.latitude - v.low.latitude) / n;
  const dLng = (v.high.longitude - v.low.longitude) / n;
  const cells = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      cells.push({
        low: { latitude: v.low.latitude + i * dLat, longitude: v.low.longitude + j * dLng },
        high: { latitude: v.low.latitude + (i + 1) * dLat, longitude: v.low.longitude + (j + 1) * dLng },
      });
  return cells;
}

// Places that contain restaurants but aren't one (malls, food halls, piers...).
const NOT_RESTAURANTS = [
  "shopping_mall", "food_court", "market", "casino", "tourist_attraction", "amusement_center", "hotel",
  "event_venue", "department_store", "supermarket", "grocery_store", "convention_center", "stadium", "movie_theater",
];

/** If the place's address names a different borough/neighborhood/city than the area, it's outside. */
function inArea(p: RawPlace, area: Area) {
  if (!area.kind || !area.short || !p.addressComponents) return true;
  const c = p.addressComponents.find((c) => c.types?.includes(area.kind!));
  if (!c) return true;
  const want = area.short.toLowerCase();
  return c.longText?.toLowerCase() === want || c.shortText?.toLowerCase() === want;
}

const inside = (p: LatLng | undefined, v: Area["viewport"]) =>
  !p || (p.latitude >= v.low.latitude && p.latitude <= v.high.latitude &&
         p.longitude >= v.low.longitude && p.longitude <= v.high.longitude);

/**
 * Up to 20 places of `type` in `circle`, most popular first, keeping only those inside `bounds`
 * (the circle around an area spills past its edges).
 */
export async function popularNearby(type: string, circle: Circle, bounds: Area["viewport"], area: Area): Promise<Restaurant[]> {
  const r = await call<{ places?: RawPlace[] }>("places:searchNearby", {
    fieldMask: `${FIELDS.replace(",nextPageToken", "")},places.location,places.addressComponents`,
    body: {
      includedTypes: [type], excludedPrimaryTypes: NOT_RESTAURANTS, maxResultCount: 20,
      rankPreference: "POPULARITY", locationRestriction: { circle },
    },
  });
  return (r.places ?? [])
    .filter((p) => inside(p.location, bounds) && inArea(p, area))
    .map((p) => ({ ...toRestaurant(p), areaId: area.id }));
}

export const photoUrl = (photo: string, width = 500) => `${BASE}/${photo}/media?maxWidthPx=${width}&key=${KEY}`;
