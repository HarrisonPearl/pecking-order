# ReelRank

Rank your favorite movies with quick head-to-head choices. Each movie you've seen is placed into your list by binary search, so a list of 100 needs about 7 questions per new movie.

## Run
```
npm install
npm run dev      # development server
npm test         # unit tests for the ranking logic
npm run build    # static site in dist/
```

## Movie data
`public/movies.json` holds the 15,000 most-voted IMDb feature films, built from IMDb's public datasets
(https://datasets.imdbws.com/, personal and non-commercial use only). Vote count is the "most likely seen" order.
To rebuild it, download `title.ratings`, `title.basics`, `title.crew` and `name.basics` (`.tsv.gz`) into a folder, then:
```
python3 -I scripts/build_movies.py <that-folder> public/movies.json 15000
```

## Layout
- `src/store.ts`: all state and the pure reducer (binary insertion, re-rank, notes, undo, localStorage).
- `src/App.tsx`: the screens (welcome, have-you-seen queue, comparison, top-10 milestone, search, list).

## Not built yet
Accounts and sharing lists publicly or with friends (needs a backend). Posters (IMDb's datasets don't include images).
