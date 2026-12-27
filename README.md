# Pecking Order

Rank your favorites (movies, books, music artists, restaurants) with quick head-to-head choices. Each one you know is placed into
your list by binary search, so a list of 100 needs about 7 questions per new entry.
Each category has its own list, saved separately in the browser. Plan: `docs/plan.md`.

## Run
```
npm install
npm run dev      # development server
npm test         # unit tests for the ranking logic
npm run build    # static site in dist/
```

## Data
### Movies
`public/movies.json` holds the 15,000 most-voted IMDb feature films, built from IMDb's public datasets
(https://datasets.imdbws.com/, personal and non-commercial use only). Vote count is the "most likely seen" order.
To rebuild it, download `title.ratings`, `title.basics`, `title.crew` and `name.basics` (`.tsv.gz`) into a folder, then:
```
python3 -I scripts/build_movies.py <that-folder> public/movies.json 15000
```

### Books
`public/books.json` holds about 5,000 books, most-read first: "Already Read" counts from Open Library's reading-log
dump, with titles, authors, covers and subjects (mapped to ~16 genres) from the works and authors dumps.
All CC0. Covers load from covers.openlibrary.org by cover id. Rebuild (streams ~5 GB, nothing big is stored):
```
mkdir -p /tmp/books && cd /tmp/books && for f in reading-log ratings authors; do
  curl -sL -C - --retry 5 -O https://openlibrary.org/data/ol_dump_${f}_latest.txt.gz; done  # their server is slow; -C - resumes
python3 -I scripts/build_books.py /tmp/books public/books.json 5000
```

### Music artists
`public/artists.json` holds about 4,000 artists, most-followed on Deezer first. Candidates come from ListenBrainz's
top-artist stats, Deezer's genre charts and Deezer's related artists; photos and top songs come from Deezer.
Both APIs are public with no key. Rebuild (about 20 minutes, rate-limited):
```
python3 -I scripts/build_artists.py public/artists.json 4000
```

### Restaurants
Fetched live from Google Places API (New) for the areas the user picks: no fixed list, since Google's terms
don't allow storing its data. Needs `VITE_GOOGLE_MAPS_KEY` at build time (GitHub repo variable `GOOGLE_MAPS_KEY`
for the deployed site). The queue uses Nearby Search ranked by popularity (whole area, then a 3×3 grid, then per cuisine); search
by name uses Text Search. Only "Pro" fields are requested (no ratings or review counts) to stay in the cheaper
tier, and each browser has a daily cap on Google requests (`src/google.ts`).
For local dev: `VITE_GOOGLE_MAPS_KEY=... npm run dev` (the key must allow `localhost`).

## Adding a category
Add an entry to `src/categories.ts` (data file, wording, storage key, and how to turn the raw data into items)
and a script that builds the data file, most-known first.

## Layout
- `src/categories.ts`: per-category data and wording.
- `src/google.ts`, `src/restaurants.tsx`: Google Places client, area picker and live restaurant queue.
- `src/store.ts`: all state and the pure reducer (binary insertion, re-rank, notes, undo, localStorage).
- `src/App.tsx`: the screens (welcome, have-you-seen queue, comparison, top-10 milestone, search, list).

## Not built yet
Accounts and sharing lists publicly or with friends (needs a backend). Movie posters (IMDb's datasets don't include images).
