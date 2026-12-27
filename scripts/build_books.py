"""Build public/books.json: the most-read books, from Open Library's open data dumps (CC0).

"Most likely read" = how many Open Library users shelved the work as "Already Read".
Titles/authors/covers/subjects come from the works and authors dumps, streamed (never stored: ~5 GB).

Usage: python3 -I scripts/build_books.py <dump-dir> <output.json> [keep=5000]
<dump-dir> must hold ol_dump_reading-log_latest.txt.gz and ol_dump_ratings_latest.txt.gz.
"""
import collections, gzip, json, os, re, subprocess, sys, unicodedata

src, out = sys.argv[1], sys.argv[2]
keep = int(sys.argv[3]) if len(sys.argv) > 3 else 5000
BASE = "https://openlibrary.org/data"
UA = "pecking-order-data-builder/0.1"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def stream(name):
    """Lines of a .gz dump: from <dump-dir> if downloaded there, else streamed without saving to disk.
    (Open Library's server sometimes stalls mid-stream; downloading with `curl -C - --retry` is more robust.)"""
    local = f"{src}/{name}"
    cmd = f"gzip -dc {local}" if os.path.exists(local) else f"curl -sL -A '{UA}' {BASE}/{name} | gzip -dc"
    p = subprocess.Popen(cmd, shell=True, stdout=subprocess.PIPE)
    for line in p.stdout:
        yield line.decode("utf-8", "replace")
    p.wait()


# 1. Popularity from the reading log: work \t edition \t shelf \t date
read, want = collections.Counter(), collections.Counter()
with gzip.open(f"{src}/ol_dump_reading-log_latest.txt.gz", "rt", encoding="utf-8", errors="replace") as f:
    for line in f:
        parts = line.rstrip("\n").split("\t")
        if len(parts) < 3:
            continue
        work, shelf = parts[0], parts[2]
        if shelf == "Already Read":
            read[work] += 1
        elif shelf == "Want to Read":
            want[work] += 1
ratings = collections.defaultdict(list)
with gzip.open(f"{src}/ol_dump_ratings_latest.txt.gz", "rt", encoding="utf-8", errors="replace") as f:
    for line in f:
        parts = line.rstrip("\n").split("\t")
        if len(parts) >= 3 and parts[2].isdigit():
            ratings[parts[0]].append(int(parts[2]))
candidates = {w for w, _ in read.most_common(keep * 3)}
log(len(read), "works read;", len(candidates), "candidates")

# 2. Work details (streamed): type \t key \t revision \t modified \t json.
# The matching subset is cached next to the dumps so re-runs (e.g. genre tuning) skip the ~4 GB stream.
import os
cache = f"{src}/works_subset_cache.json"
works = json.load(open(cache)) if os.path.exists(cache) else {}
if not works:  # delete the cache file to force a fresh stream
    works = {}
    for i, line in enumerate(stream("ol_dump_works_latest.txt.gz")):
        parts = line.split("\t", 4)
        if len(parts) == 5 and parts[1] in candidates:
            w = json.loads(parts[4])
            works[parts[1]] = {k: w.get(k) for k in ("title", "authors", "covers", "subjects")}
        if i % 5_000_000 == 0:
            log("works scanned", i, "found", len(works))
    json.dump(works, open(cache, "w"))
log(len(works), "works found")

author_keys = set()
for w in works.values():
    for a in w.get("authors") or [][:2]:
        k = (a.get("author") or {}).get("key") if isinstance(a, dict) else None
        if k:
            author_keys.add(k)
acache = f"{src}/authors_subset_cache.json"
authors = json.load(open(acache)) if os.path.exists(acache) else {}
if not authors:
    for i, line in enumerate(stream("ol_dump_authors_latest.txt.gz")):
        parts = line.split("\t", 4)
        if len(parts) == 5 and parts[1] in author_keys:
            authors[parts[1]] = json.loads(parts[4]).get("name")
    json.dump(authors, open(acache, "w"))
log(len(authors), "authors found")

# 3. Genres: map Open Library's free-text subjects onto a small fixed set.
GENRES = [
    ("Fantasy", r"\bfantasy|wizards|magic|dragons|elves"),
    ("Science fiction", r"science fiction|dystopi|space opera|time travel|extraterrestrial|robots"),
    ("Mystery & thriller", r"\bmystery|detective|thriller|suspense|crime fiction|murder"),
    ("Horror", r"\bhorror|ghost stories|vampires|supernatural"),
    ("Romance", r"\bromance|love stories"),
    ("Historical fiction", r"historical fiction"),
    ("Young adult", r"young adult|juvenile fiction|teenage|coming of age"),
    ("Children's", r"children'?s (stories|fiction|literature|books)|picture books|juvenile literature"),
    ("Classics", r"\bclassic"),
    ("Literary fiction", r"psychological fiction|domestic fiction|literary fiction|bildungsroman"),
    ("Poetry & drama", r"\bpoetry|\bpoems|\bdrama|plays|tragedies|comedies"),
    ("Biography & memoir", r"biography|autobiograph|memoir"),
    ("History", r"^history|history$|\bhistory, |world war|civil war"),
    ("Science & nature", r"^science(?! fiction)|popular works|physics|biology|evolution|\bnature\b|astronomy"),
    ("Self-help & business", r"self-help|success|business|management|personal finance|leadership|psychology, applied"),
    ("Philosophy & religion", r"philosophy|religion|christianity|spiritual|bible"),
]
GENRE_RES = [(g, re.compile(p, re.I)) for g, p in GENRES]


def genres_for(subjects):
    """Score each genre by how many subjects match; keep the strongest one or two.
    Subject lists are long and loose (Harry Potter has 'science fiction' in a combined tag), so one stray match
    shouldn't count when a genre with several matches exists."""
    scores = {g: sum(1 for s in subjects if rx.search(s)) for g, rx in GENRE_RES}
    ranked = sorted((n, -i, g) for i, (g, n) in enumerate(scores.items()) if n)
    ranked.reverse()
    if not ranked:
        return []
    top = ranked[0][0]
    return [g for n, _, g in ranked if n >= max(2, top * 0.5)][:2] or [ranked[0][2]]


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


SKIP = re.compile(r"box(ed)? ?set|collection|complete (works|novels|series)|omnibus|trilogy|books? \d+ ?[-–&]|series \d|\bstudy guide|sparknotes|cliffs ?notes", re.I)

books, seen = [], set()
for key, n in read.most_common(keep * 3):
    w = works.get(key)
    if not w or not w.get("title"):
        continue
    title = w["title"].strip()
    names = []
    for a in w.get("authors") or [][:2]:
        k = (a.get("author") or {}).get("key") if isinstance(a, dict) else None
        if k and authors.get(k):
            names.append(authors[k])
    if not names or SKIP.search(title):
        continue
    if sum(ord(c) < 0x250 for c in title) < 0.8 * len(title):  # mostly non-Latin script: likely not in English
        continue
    dedupe = (norm(title), norm(names[0]).split(" ")[-1])  # surname: "J.R.R. Tolkien" == "J. R. R. Tolkien"
    if dedupe in seen:
        continue
    seen.add(dedupe)
    rs = ratings.get(key, [])
    subjects = [s for s in w.get("subjects") or [] if isinstance(s, str)]
    covers = [c for c in w.get("covers") or [] if isinstance(c, int) and c > 0]
    books.append({
        "id": key.split("/")[-1],
        "t": title,
        "a": names,
        "c": covers[0] if covers else None,
        "g": genres_for(subjects),
        "r": round(sum(rs) / len(rs), 2) if len(rs) >= 5 else None,
        "n": n,
    })
    if len(books) >= keep:
        break

with open(out, "w", encoding="utf-8") as f:
    json.dump(books, f, ensure_ascii=False, separators=(",", ":"))
log(f"wrote {len(books)} books; least-read has {books[-1]['n']} readers;",
    sum(1 for b in books if b["c"]), "with covers;", sum(1 for b in books if b["g"]), "with genres")
