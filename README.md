# Pecking Order

Rank your favorites (movies, music artists) with quick head-to-head choices. Each one you know is placed into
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

### Music artists
`public/artists.json` holds about 4,000 artists, most-followed on Deezer first. Candidates come from ListenBrainz's
top-artist stats, Deezer's genre charts and Deezer's related artists; photos and top songs come from Deezer.
Both APIs are public with no key. Rebuild (about 20 minutes, rate-limited):
```
python3 -I scripts/build_artists.py public/artists.json 4000
```

## Adding a category
Add an entry to `src/categories.ts` (data file, wording, storage key, and how to turn the raw data into items)
and a script that builds the data file, most-known first.

## Layout
- `src/categories.ts`: per-category data and wording.
- `src/store.ts`: all state and the pure reducer (binary insertion, re-rank, notes, undo, localStorage).
- `src/App.tsx`: the screens (welcome, have-you-seen queue, comparison, top-10 milestone, search, list).

## Not built yet
Accounts and sharing lists publicly or with friends (needs a backend). Movie posters (IMDb's datasets don't include images).
