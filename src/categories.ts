import type { Item } from "./store";

export const APP_NAME = "Pecking Order";

/** Everything that differs between categories: data, wording, storage. */
export type Category = {
  key: string;
  name: string; // "Movies"
  emoji: string;
  noun: string; // "movie"
  plural: string; // "movies"
  kind?: "restaurants"; // fetched live per area, instead of a fixed list
  dataUrl?: string;
  storageKey: string;
  toItems?: (raw: unknown) => Item[];
  queueQuestion: string; // "Have you seen this?"
  versus: string; // headline over a comparison, e.g. "Which takes it?"
  knowLabel: string; // "Seen it"
  unknownLabel: string; // "Not seen"
  haventLabel: string; // "Haven't seen it", in instructions
  haventFor: string; // "Haven't seen", followed by the item's name on the button under a comparison
  unknownStatus: string; // shown in search results
  orderNote: string; // how the queue is ordered, for the welcome screen
  credit: string; // data attribution for the footer
};

type RawMovie = { id: string; t: string; y: number; r: number | null; g: string[]; d: string[]; ir: number; v: number };
type RawBook = { id: string; t: string; a: string[]; y: number | null; c: number | null; g: string[]; r: number | null; n: number };
type RawArtist = { id: string; name: string; img: string; fans: number; albums: number; songs: string[] };

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact" }).format(n);

export const CATEGORIES: Category[] = [
  {
    key: "movies",
    name: "Movies",
    emoji: "🎬",
    noun: "movie",
    plural: "movies",
    dataUrl: "movies.json",
    storageKey: "reelrank:v1", // the original key, so existing movie lists carry over
    toItems: (raw) =>
      (raw as RawMovie[]).map((m) => ({
        id: m.id,
        title: m.t,
        year: m.y,
        lines: [
          m.d.length ? `Directed by ${m.d.join(" & ")}` : "",
          [m.g.join(" · "), m.r && `${m.r} min`].filter(Boolean).join("  —  "),
          `★ ${m.ir.toFixed(1)} IMDb`,
        ].filter(Boolean),
        short: [m.d.join(" & "), m.g.join(", ")].filter(Boolean).join(" · "),
        genres: m.g,
        link: { label: "IMDb", url: `https://www.imdb.com/title/${m.id}/` },
      })),
    queueQuestion: "Have you seen this?",
    versus: "Which takes it?",
    knowLabel: "Seen it",
    unknownLabel: "Not seen",
    haventLabel: "Haven't seen it",
    haventFor: "Haven't seen",
    unknownStatus: "Not seen",
    orderNote: "starting with the ones most people have seen",
    credit: "Movie data from IMDb's public datasets (non-commercial use).",
  },
  {
    key: "books",
    name: "Books",
    emoji: "📚",
    noun: "book",
    plural: "books",
    dataUrl: "books.json",
    storageKey: "reelrank:books:v1",
    toItems: (raw) =>
      (raw as RawBook[]).map((b) => ({
        id: b.id,
        title: b.t,
        year: b.y ?? undefined,
        img: b.c ? `https://covers.openlibrary.org/b/id/${b.c}-L.jpg` : undefined,
        lines: [
          `by ${b.a.join(" & ")}`,
          b.g.join(" · "),
          b.r ? `★ ${b.r.toFixed(1)} on Open Library` : "",
        ].filter(Boolean),
        short: [b.a.join(" & "), b.g.join(", ")].filter(Boolean).join(" · "),
        genres: b.g,
        link: { label: "Open Library", url: `https://openlibrary.org/works/${b.id}` },
      })),
    queueQuestion: "Have you read this?",
    versus: "Which takes it?",
    knowLabel: "Read it",
    unknownLabel: "Not read",
    haventLabel: "Haven't read it",
    haventFor: "Haven't read",
    unknownStatus: "Not read",
    orderNote: "starting with the ones most people have read",
    credit: "Book data and covers from Open Library.",
  },
  {
    key: "artists",
    name: "Music artists",
    emoji: "🎤",
    noun: "artist",
    plural: "artists",
    dataUrl: "artists.json",
    storageKey: "reelrank:artists:v1",
    toItems: (raw) =>
      (raw as RawArtist[]).map((a) => ({
        id: a.id,
        title: a.name,
        img: a.img,
        lines: [
          a.songs.length ? `Known for “${a.songs.join("”, “")}”` : "",
          `${compact(a.fans)} fans on Deezer`,
        ].filter(Boolean),
        short: a.songs.length ? `“${a.songs[0]}”` : "",
        link: { label: "Deezer", url: `https://www.deezer.com/artist/${a.id.slice(2)}` },
      })),
    queueQuestion: "Do you know their music?",
    versus: "Who takes it?",
    knowLabel: "I know them",
    unknownLabel: "Don't know them",
    haventLabel: "Don't know them",
    haventFor: "Don't know",
    unknownStatus: "Don't know",
    orderNote: "starting with the ones most people know",
    credit: "Artist data from ListenBrainz and Deezer.",
  },
  {
    key: "restaurants",
    kind: "restaurants",
    name: "Restaurants",
    emoji: "🍽️",
    noun: "restaurant",
    plural: "restaurants",
    storageKey: "reelrank:restaurants:v1",
    queueQuestion: "Have you eaten here?",
    versus: "Which takes it?",
    knowLabel: "Been here",
    unknownLabel: "Haven't been",
    haventLabel: "Haven't been here",
    haventFor: "Haven't been to",
    unknownStatus: "Not been",
    orderNote: "starting with the best-known places in the areas you pick",
    credit: "Restaurant data from Google Maps.",
  },
];

export const categoryByKey = (key: string) => CATEGORIES.find((c) => c.key === key);
