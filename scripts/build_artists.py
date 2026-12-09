"""Build public/artists.json: the best-known music artists, most-followed first.

Candidate pool (no API keys needed):
  1. ListenBrainz's top 1000 artists for several time ranges, matched by name on Deezer.
  2. Deezer's top-100 chart for every genre (covers mainstream, Latin, African, Asian, ...).
  3. Deezer "related artists" of the 1500 most-followed so far.
Then keep the `keep` most-followed on Deezer and fetch each one's top songs.

Usage: python3 -I scripts/build_artists.py <output.json> [keep=4000]
"""
import json, sys, threading, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

out = sys.argv[1]
keep = int(sys.argv[2]) if len(sys.argv) > 2 else 4000
UA = {"User-Agent": "reelrank-data-builder/0.1"}
SKIP_IDS = {5080}  # "Various Artists"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


_lock, _next = threading.Lock(), [0.0]


def throttle(rate=8.0):
    """Space requests across all threads: Deezer allows 50 requests / 5 s."""
    with _lock:
        now = time.monotonic()
        wait = max(0.0, _next[0] - now)
        _next[0] = max(now, _next[0]) + 1 / rate
    time.sleep(wait)


def pmap(fn, xs):
    with ThreadPoolExecutor(8) as ex:
        return list(ex.map(fn, xs))


def get(url, tries=5):
    for i in range(tries):
        try:
            throttle()
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                data = json.load(r)
            if isinstance(data, dict) and isinstance(data.get("error"), dict):
                if data["error"].get("code") == 4:  # quota: back off
                    time.sleep(5)
                    continue
                return None
            return data
        except Exception as e:
            if i == tries - 1:
                log("failed", url, e)
                return None
            time.sleep(2 * (i + 1))


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("&", "and")
    return "".join(c for c in s if c.isalnum())


pool = {}  # deezer id -> artist object with nb_fan


def add(a):
    if a and a.get("id") not in SKIP_IDS and a.get("nb_fan") is not None and "/artist//" not in a.get("picture_big", "/artist//"):
        pool[a["id"]] = a


# 1. ListenBrainz seeds
names = {}
for rng in ["all_time", "this_year", "year", "quarter", "month"]:
    d = get(f"https://api.listenbrainz.org/1/stats/sitewide/artists?range={rng}&count=1000")
    for a in (d or {}).get("payload", {}).get("artists", []):
        names.setdefault(norm(a["artist_name"]), a["artist_name"])
log(len(names), "ListenBrainz names")


def search(name):
    res = get("https://api.deezer.com/search/artist?limit=5&q=" + urllib.parse.quote(name))
    return next((x for x in (res or {}).get("data", []) if norm(x["name"]) == norm(name)), None)


for a in pmap(search, list(names.values())):
    add(a)
log(len(pool), "after ListenBrainz")

# 2. Genre charts (chart entries lack fan counts, so look each new one up)
genres = [g["id"] for g in (get("https://api.deezer.com/genre") or {}).get("data", [])]
charts = pmap(lambda g: (get(f"https://api.deezer.com/chart/{g}/artists?limit=100") or {}).get("data", []), genres)
new_ids = {a["id"] for c in charts for a in c} - set(pool)
for a in pmap(lambda i: get(f"https://api.deezer.com/artist/{i}"), sorted(new_ids)):
    add(a)
log(len(pool), "after charts")

# 3. Related artists of the most-followed
seeds = sorted(pool.values(), key=lambda x: -x["nb_fan"])[:1500]
for rel in pmap(lambda a: (get(f"https://api.deezer.com/artist/{a['id']}/related?limit=20") or {}).get("data", []), seeds):
    for r in rel:
        add(r)
log(len(pool), "after related")

top = sorted(pool.values(), key=lambda x: -x["nb_fan"])[:keep]
tops = pmap(lambda a: (get(f"https://api.deezer.com/artist/{a['id']}/top?limit=3") or {}).get("data", []), top)
artists = [{"id": f"dz{a['id']}", "name": a["name"], "img": a["picture_big"], "fans": a["nb_fan"],
            "albums": a.get("nb_album", 0), "songs": [t["title_short"] for t in songs][:2]}
           for a, songs in zip(top, tops)]

with open(out, "w", encoding="utf-8") as f:
    json.dump(artists, f, ensure_ascii=False, separators=(",", ":"))
log(f"wrote {len(artists)} artists from a pool of {len(pool)}; least-followed has {artists[-1]['fans']} fans")
