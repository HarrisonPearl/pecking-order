"""Build public/movies.json from IMDb's public datasets (https://datasets.imdbws.com/).

Usage: python3 -I scripts/build_movies.py <dir-with-tsv.gz-files> <output.json> [count]
Needs: title.ratings, title.basics, title.crew, name.basics (.tsv.gz).
IMDb data is for personal and non-commercial use only.
"""
import csv, gzip, json, sys

src, out = sys.argv[1], sys.argv[2]
count = int(sys.argv[3]) if len(sys.argv) > 3 else 15000
csv.field_size_limit(10**9)

def rows(name):
    with gzip.open(f"{src}/{name}.tsv.gz", "rt", encoding="utf-8", newline="") as f:
        r = csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
        next(r)
        yield from r

ratings = {t: (float(a), int(v)) for t, a, v in rows("title.ratings")}
movies = {}
for t, typ, title, _orig, adult, year, _end, runtime, genres in rows("title.basics"):
    if typ != "movie" or adult == "1" or t not in ratings or year == r"\N":
        continue
    movies[t] = [title, int(year), None if runtime == r"\N" else int(runtime),
                 [] if genres == r"\N" else genres.split(",")]
top = sorted(movies, key=lambda t: -ratings[t][1])[:count]
keep = set(top)

directors = {}
for t, d, _w in rows("title.crew"):
    if t in keep and d != r"\N":
        directors[t] = d.split(",")[:2]
need = {n for ds in directors.values() for n in ds}
names = {}
for n, name, *_ in rows("name.basics"):
    if n in need:
        names[n] = name

data = []
for t in top:
    title, year, runtime, genres = movies[t]
    rating, votes = ratings[t]
    data.append({"id": t, "t": title, "y": year, "r": runtime, "g": genres,
                 "d": [names[n] for n in directors.get(t, []) if n in names],
                 "ir": rating, "v": votes})
with open(out, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
print(f"wrote {len(data)} movies; least-voted has {data[-1]['v']} votes")
