# Plan

Roughly in order. See `competitors.md` for why.

## 1. Movie posters (TMDB)
- Switch movie data from IMDb's non-commercial datasets to TMDB (free API key needed), keeping vote count as
  the "most likely seen" order. Gives posters, and data we're allowed to use publicly.
- Keep IMDb ids on each movie (TMDB provides them) so Letterboxd matching and export stay easy.

## 2. Tier tap before comparisons
- On a new item: one tap for Loved / Liked / Meh / Disliked, then binary-insert within that tier only.
- Saves ~2 comparisons per item and gives each a 0–10 score from its position in its tier.

## 3. Letterboxd integration
Letterboxd has no open API (access is by application only), so this works through their data export.
- **Import:** user downloads their export (Letterboxd → Settings → Data → Export, a ZIP of CSVs) and uploads it.
  Read it in the browser, nothing sent to a server.
  - `watched.csv` → mark as seen, so the queue never asks "have you seen this?" about them; queue them for ranking.
  - `ratings.csv` → use star ratings to set each film's tier (once tiers exist) and to order the import queue,
    highest-rated first, so the top of the list settles first. Before tiers exist, use stars to narrow the
    binary search's starting range.
  - `reviews.csv` / diary notes → offer to copy into our notes.
  - Matching: by title + year against our data (Letterboxd's export has no IMDb ids). Show unmatched titles
    so the user can search for them by hand.
- **Export back:** download the ranking as a CSV that Letterboxd's list importer accepts
  (Position, Title, Year, imdbID; confirm the exact columns when building), so users can publish it as a
  ranked Letterboxd list.
- Pitch: "the ranking tool for your Letterboxd". An add-on to Letterboxd, not a replacement.

## 4. Sharing
- Accounts (needs a backend) so lists sync across devices.
- Public link to a list; then friends-only visibility.
- Shareable top-10 image. Later: compare lists with a friend.

## Genres (done for movies, books, restaurants: 2026-12-27)
One main list per category. Users rank the genres themselves (Genres/Cuisines tab), "focus" the queue on a genre
(restaurant focus fetches that cuisine from Google), and filter My list by genre. Next: artist genres (needs Deezer
genre per artist in the data build), and tighter book genre mapping (some loose tags, e.g. Animal Farm → Poetry & drama).

## 5. Personalized queue order (slated, not started)
Order the queue by "likely seen *and* likely to rank high" instead of popularity alone. Assessment (2026-12-10):
- Movies: good fit (genres, directors, decade already in the data). Restaurants: cuisine/neighborhood only.
  Artists: needs Deezer related-artists added to the data first.
- Risks: more "haven't seen" taps (keep popularity dominant), noise with few ranked items (start after ~5),
  filter bubble (mix in a popular pick every few items).
- Stronger later: "people who liked X also liked Y", once accounts/sharing give us a server with many lists.

## 6. More categories
- Done: music artists, restaurants (Google Places, by area).
- Restaurants next: filter/group the ranked list by area; "places near me"; cut photo costs (smaller images,
  or photos only on request) if usage grows. Others to consider: TV shows, albums, books, video games.
- Use users' "seen / not seen" answers to improve the "most likely known" order for everyone.
