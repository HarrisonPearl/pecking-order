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
  if (!res.ok) throw new Error(`Google Places error ${res.status}`);
  return res.json();
}

type LatLng = { latitude: number; longitude: number };
export type Area = { id: string; name: string; viewport: { low: LatLng; high: LatLng } };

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
  const r = await call<{ id: string; viewport: Area["viewport"] }>(`places/${s.placeId}`, {
    fieldMask: "id,viewport",
    params: { sessionToken },
    bucket: "suggest",
  });
  return { id: r.id, name: s.text, viewport: r.viewport };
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

type RawPlace = {
  id: string;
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
  const places = (r.places ?? []).map((p) => ({
    id: p.id,
    name: p.displayName?.text ?? "Unnamed",
    address: p.shortFormattedAddress ?? "",
    kind: p.primaryTypeDisplayName?.text ?? "Restaurant",
    photo: p.photos?.[0]?.name,
    maps: p.googleMapsUri,
    areaId: area?.id,
  }));
  return { places, next: r.nextPageToken };
}

export const photoUrl = (photo: string, width = 500) => `${BASE}/${photo}/media?maxWidthPx=${width}&key=${KEY}`;
