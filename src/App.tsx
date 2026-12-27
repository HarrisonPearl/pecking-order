import { ReactNode, useEffect, useMemo, useReducer, useState } from "react";
import { APP_NAME, Category, CATEGORIES, categoryByKey } from "./categories";
import { hasGoogleKey } from "./google";
import { CategoryIcon } from "./icons";
import { buildGenreItems, genreCategory, inGenre, loadGenreState, orderedGenres } from "./genres";
import { AreaPicker, useRestaurantSource } from "./restaurants";
import {
  Action, comparisonsLeft, historyReducer, Item, load, nextInQueue, ONBOARDING_GOAL, pivotIndex, save, State,
} from "./store";

type Tab = "rank" | "search" | "list" | "genres" | "areas";
type Dispatch = (a: Action | { type: "undo" }) => void;

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => { setHash(location.hash); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash.replace(/^#\/?/, "");
}

export default function App() {
  const cat = categoryByKey(useHash());
  return cat ? <CategoryApp key={cat.key} cat={cat} /> : <Home />;
}

function Home() {
  return (
    <div className="app">
      <div className="welcome">
        <h1 className="brandBig"><Brand /></h1>
        <p className="lead">Rank your favorites. Two at a time. Winner moves up.</p>
        <div className="categories">
          {CATEGORIES.map((c) => {
            const n = load(c.storageKey).ranked.length;
            if (c.kind === "restaurants" && !hasGoogleKey) {
              return (
                <div key={c.key} className="category disabled">
                  <CategoryIcon category={c.key} className="tileIcon" />
                  <b>{c.name}</b>
                  <span className="mono">Coming soon</span>
                </div>
              );
            }
            return (
              <a key={c.key} className="category" href={`#/${c.key}`}>
                <CategoryIcon category={c.key} className="tileIcon" />
                <b>{c.name}</b>
                <span className="mono">{n ? `${n} ranked` : "Start ranking"}</span>
              </a>
            );
          })}
        </div>
      </div>
      <footer>Your rankings are saved in this browser.</footer>
    </div>
  );
}

function Brand() {
  const [first, ...rest] = APP_NAME.split(" ");
  return <>{first} <span className="hot">{rest.join(" ")}</span></>;
}

/** Headline with its last word in the accent color: "Who takes <it?>" */
function Headline({ text }: { text: string }) {
  const i = text.lastIndexOf(" ");
  return <>{text.slice(0, i + 1)}<span className="hot">{text.slice(i + 1)}</span></>;
}

/** Fixed lists (movies, artists) shipped as a JSON file. Pass null to skip loading. */
function useStaticSource(cat: Category | null) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!cat?.dataUrl || !cat.toItems) return;
    fetch(cat.dataUrl)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((raw) => setItems(cat.toItems!(raw)))
      .catch((e) => setError(String(e)));
  }, [cat]);
  const byId = useMemo(() => new Map((items ?? []).map((m) => [m.id, m])), [items]);
  return { items, byId, error };
}

function CategoryApp({ cat }: { cat: Category }) {
  const [h, dispatch] = useReducer(historyReducer, undefined, () => ({ past: [], present: load(cat.storageKey) }));
  const [tab, setTab] = useState<Tab>("rank");
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const state = h.present;
  useEffect(() => save(cat.storageKey, state), [cat, state]);

  // Genres: a small separate ranking of the category's genres, plus "focus" (only ask about one genre)
  // and list filters. Items still go into the one main list.
  const gcat = useMemo(() => genreCategory(cat), [cat]);
  const [gh, genreDispatch] = useReducer(historyReducer, undefined, () => ({ past: [], present: loadGenreState(cat) }));
  const genreState = gh.present;
  useEffect(() => save(gcat.storageKey, genreState), [gcat, genreState]);
  const [focus, setFocusRaw] = useState<string | null>(null);
  const [listGenre, setListGenre] = useState<string | null>(null);

  const isRestaurants = cat.kind === "restaurants";
  const fixed = useStaticSource(isRestaurants ? null : cat);
  const rest = useRestaurantSource(state, isRestaurants, focus);
  const items = isRestaurants ? rest.items : fixed.items;
  const byId = isRestaurants ? rest.byId : fixed.byId;

  const genreItems = useMemo(() => buildGenreItems(items ?? [], state.ranked, byId), [items, state.ranked, byId]);
  const genreById = useMemo(() => new Map(genreItems.map((g) => [g.id, g])), [genreItems]);
  const genreOrder = useMemo(() => orderedGenres(genreItems, genreState), [genreItems, genreState]);
  const hasGenres = genreItems.length > 1;
  const focusItems = useMemo(() => (items ?? []).filter((i) => inGenre(i, focus)), [items, focus]);

  if (fixed.error) return <div className="center">Couldn't load the {cat.noun} list ({fixed.error}).</div>;
  if (!items) return <div className="center muted">Loading {cat.plural}…</div>;

  const areaPicker = <AreaPicker areas={rest.areas} onAdd={rest.addArea} onRemove={rest.removeArea} />;

  if (state.phase === "welcome") {
    return isRestaurants ? (
      <Welcome cat={cat} onStart={() => dispatch({ type: "start" })} canStart={rest.areas.length > 0}>
        <h3>Where do you eat?</h3>
        {areaPicker}
      </Welcome>
    ) : (
      <Welcome cat={cat} onStart={() => dispatch({ type: "start" })} />
    );
  }

  const onboarding = state.phase === "onboarding";
  const queuePlacing = state.placing?.source === "queue";
  const setFocus = (g: string | null) => {
    if (queuePlacing) dispatch({ type: "cancelPlacing" }); // the pending matchup may be outside the new focus
    setFocusRaw(g);
    setTab("rank");
  };
  const nextGenre = focus ? genreOrder[genreOrder.indexOf(focus) + 1] : undefined;
  const focusDone = focus && (
    <div className="center">
      That's every {focus.toLowerCase()} {cat.noun === "restaurant" ? "spot" : cat.noun} we have for you.
      <div className="actions" style={{ marginTop: 16 }}>
        {nextGenre && <button className="primary" onClick={() => setFocus(nextGenre)}>Next: {nextGenre}</button>}
        <button onClick={() => setFocus(null)}>All {cat.plural}</button>
      </div>
    </div>
  );

  const emptyQueue = focus && !(isRestaurants && rest.loadingMore) ? focusDone
    : !isRestaurants ? undefined
    : rest.error ? <div className="center">{rest.error} <button className="link" onClick={rest.clearError}>Try again</button></div>
    : !rest.areas.length ? <div className="center">Add an area to get restaurants. {areaPicker}</div>
    : !rest.exhausted || rest.loadingMore ? <div className="center muted">Finding restaurants…</div>
    : undefined;

  const showCompare = state.placing && (!queuePlacing || onboarding || tab === "rank");
  let body;
  if (showCompare) {
    body = <Compare cat={cat} state={state} byId={byId} dispatch={dispatch} />;
  } else if (state.justFinishedOnboarding) {
    body = (
      <Milestone
        cat={cat}
        state={state}
        byId={byId}
        onContinue={() => { dispatch({ type: "dismissMilestone" }); setTab("rank"); }}
        onSearch={() => { dispatch({ type: "dismissMilestone" }); setTab("search"); }}
        onGenres={hasGenres ? () => { dispatch({ type: "dismissMilestone" }); setTab("genres"); } : undefined}
      />
    );
  } else if (onboarding || tab === "rank") {
    body = <Queue cat={cat} state={state} items={focusItems} dispatch={dispatch} empty={emptyQueue} />;
  } else if (tab === "genres") {
    body = (
      <GenresTab
        gcat={gcat} genreState={genreState} genreDispatch={genreDispatch} genreItems={genreItems}
        genreById={genreById} order={genreOrder} onFocus={setFocus}
        onList={(g) => { setListGenre(g); setTab("list"); }}
      />
    );
  } else if (tab === "search") {
    body = isRestaurants
      ? <RemoteSearch cat={cat} state={state} search={rest.search} dispatch={dispatch} />
      : <Search cat={cat} state={state} items={items} dispatch={dispatch} />;
  } else if (tab === "areas") {
    body = (
      <div className="areasTab">
        <h2>Your areas</h2>
        <p className="muted">We'll find restaurants in these places. Your ranked list keeps everything either way.</p>
        {areaPicker}
      </div>
    );
  } else {
    body = (
      <RankedList
        state={state} byId={byId} dispatch={dispatch} onNote={setNoteFor}
        genres={hasGenres ? genreOrder : []} genre={listGenre} onGenre={setListGenre}
      />
    );
  }
  const showFocusBar = hasGenres && !onboarding && tab === "rank" && !state.justFinishedOnboarding
    && (!state.placing || queuePlacing);

  const tabs: Tab[] = ["rank", "search", "list", ...(hasGenres ? ["genres" as Tab] : []), ...(isRestaurants ? ["areas" as Tab] : [])];
  const tabLabel = (t: Tab) =>
    t === "rank" ? "Rank"
    : t === "search" ? "Find"
    : t === "areas" ? `Areas (${rest.areas.length})`
    : t === "genres" ? (isRestaurants ? "Cuisines" : "Genres")
    : `My list (${state.ranked.length})`;

  return (
    <div className="app">
      <header>
        <a className="logo" href="#/"><Brand /></a>
        <span className="badge"><CategoryIcon category={cat.key} /> {cat.name}</span>
        {onboarding ? (
          <div className="progress">
            <div className="bar"><div style={{ width: `${(100 * state.ranked.length) / ONBOARDING_GOAL}%` }} /></div>
            <span>{state.ranked.length} / {ONBOARDING_GOAL} ranked</span>
          </div>
        ) : (
          <nav>
            {tabs.map((t) => (
              <button
                key={t}
                className={tab === t ? "active" : ""}
                disabled={!!state.placing && !queuePlacing}
                onClick={() => {
                  if (t !== "rank" && queuePlacing) dispatch({ type: "cancelPlacing" });
                  setTab(t);
                }}
              >
                {tabLabel(t)}
              </button>
            ))}
          </nav>
        )}
      </header>
      <main>
        {showFocusBar && <FocusBar order={genreOrder} focus={focus} onFocus={setFocus} ranked={genreState.ranked.length > 0} />}
        {body}
      </main>
      {state.lastPlaced && (!state.placing || queuePlacing) && !state.justFinishedOnboarding && (onboarding || tab === "rank") && byId.get(state.lastPlaced.id) && (
        <Toast
          key={`${state.lastPlaced.id}:${state.lastPlaced.index}`}
          item={byId.get(state.lastPlaced.id)!}
          index={state.lastPlaced.index}
          onNote={() => setNoteFor(state.lastPlaced!.id)}
          onUndo={() => dispatch({ type: "undo" })}
          onClose={() => dispatch({ type: "clearLastPlaced" })}
        />
      )}
      {noteFor && byId.get(noteFor) && (
        <NoteEditor
          item={byId.get(noteFor)!}
          initial={state.notes[noteFor] ?? ""}
          onSave={(text) => { dispatch({ type: "setNote", id: noteFor, text }); setNoteFor(null); }}
          onClose={() => setNoteFor(null)}
        />
      )}
      <footer>{cat.credit} Your rankings are saved in this browser.</footer>
    </div>
  );
}

function Welcome({ cat, onStart, canStart = true, children }: {
  cat: Category; onStart: () => void; canStart?: boolean; children?: ReactNode;
}) {
  return (
    <div className="app">
      <div className="welcome">
        <h1><Headline text={`${cat.name} showdown`} /></h1>
        <p className="lead">Build your all-time favorite {cat.plural} list, one matchup at a time.</p>
        <ol>
          <li>We'll show you {cat.plural}, {cat.orderNote}.</li>
          <li>Pick which of two you like more, a few times, until each one finds its spot. Don't know one? Tap “{cat.haventLabel}”.</li>
          <li>Rank 10 to get your starting top 10. Then keep going, or look up any {cat.noun} you want to add.</li>
        </ol>
        {children}
        <button className="primary big" onClick={onStart} disabled={!canStart}>Dive in</button>
        <p><a href="#/" className="small">← All categories</a></p>
      </div>
    </div>
  );
}

function useKeys(handlers: Record<string, () => void>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const fn = handlers[e.key];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

function Queue({ cat, state, items, dispatch, empty }: {
  cat: Category; state: State; items: Item[]; dispatch: Dispatch; empty?: ReactNode;
}) {
  const item = nextInQueue(items, state);
  const seen = () => item && dispatch({ type: "seen", id: item.id, source: "queue" });
  // Once there's something to compare against, go straight to "which do you like more?".
  const autoStart = !!item && state.ranked.length > 0 && !state.placing;
  useEffect(() => {
    if (autoStart) seen();
  });
  const notSeen = () => item && dispatch({ type: "notSeen", id: item.id });
  const skip = () => item && dispatch({ type: "skip", id: item.id });
  useKeys({ y: seen, n: notSeen, s: skip, z: () => dispatch({ type: "undo" }) });

  if (!item) return empty ?? <div className="center">You've been through every {cat.noun} we have. Impressive.</div>;
  if (autoStart) return null;
  return (
    <div className="queue">
      <h2>{cat.queueQuestion}</h2>
      <ItemCard item={item} big />
      <div className="actions">
        <button className="primary" onClick={seen}>{cat.knowLabel} <kbd>Y</kbd></button>
        <button onClick={notSeen}>{cat.unknownLabel} <kbd>N</kbd></button>
        <button className="ghost" onClick={skip} title="Not sure / don't remember it well enough">Skip <kbd>S</kbd></button>
      </div>
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

function Compare({ cat, state, byId, dispatch }: { cat: Category; state: State; byId: Map<string, Item>; dispatch: Dispatch }) {
  const p = state.placing!;
  const item = byId.get(p.id)!;
  const pivotIdx = pivotIndex(p);
  const pivot = byId.get(state.ranked[pivotIdx])!;
  const fromQueue = p.source === "queue";
  const choose = (preferNew: boolean) => dispatch({ type: "choose", preferNew });
  const notSeen = () => dispatch({ type: "notSeen", id: p.id });
  const skip = () => dispatch({ type: "skip", id: p.id });
  const cancel = () => dispatch({ type: "cancelPlacing" });
  useKeys({
    ArrowLeft: () => choose(true),
    ArrowRight: () => choose(false),
    "=": () => dispatch({ type: "tooClose" }),
    z: () => dispatch({ type: "undo" }),
    ...(fromQueue ? { n: notSeen, s: skip } : { Escape: cancel }),
  });
  // "Round 2 of 3": each new item needs about log2(list size) matchups.
  const total = Math.max(1, Math.ceil(Math.log2(state.ranked.length + 1)));
  const round = Math.min(total, Math.max(1, total - comparisonsLeft(p) + 1));

  return (
    <div className="compare">
      <div className="compareHead">
        <h2><Headline text={cat.versus} /></h2>
        <span className="round">Round {round} of {total}</span>
      </div>
      <div className="versus">
        <button className="pick side a" onClick={() => choose(true)}>
          <Side item={item} seed={p.source === "rerank" ? "Re-rank" : "New"} keyHint="←" />
        </button>
        <div className="vsBadge">VS</div>
        <button className="pick side b" onClick={() => choose(false)}>
          <Side item={pivot} seed={`Your #${pivotIdx + 1}`} keyHint="→" />
        </button>
      </div>
      <div className="compareActions">
        <button className="hotBtn" onClick={() => dispatch({ type: "tooClose" })} title="Too close to call">Dead heat <kbd>=</kbd></button>
        {fromQueue ? (
          <>
            <button className="notSeenBtn" onClick={notSeen} title={`${cat.haventFor} ${item.title}`}>
              {cat.haventFor} <i>{shorten(item.title)}</i> <kbd>N</kbd>
            </button>
            <button onClick={skip} title="Not sure / don't remember it well enough">Skip <kbd>S</kbd></button>
          </>
        ) : (
          <button onClick={cancel}>Cancel <kbd>Esc</kbd></button>
        )}
      </div>
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

/** One half of the versus screen: photo (or a color wash), seed label, big name, a couple of details. */
function Side({ item, seed, keyHint }: { item: Item; seed: string; keyHint: string }) {
  return (
    <>
      <span className="sideBg" style={{ background: backdrop(item) }} />
      <span className="sideTxt">
        <span className="seed">{seed} <kbd>{keyHint}</kbd></span>
        <span className="sideTitle">{item.title}</span>
        <span className="sideMeta">{[item.year, ...item.lines.slice(0, 2)].filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
}

/** Keep long names (some restaurants have very long ones) to one line on a phone. */
const shorten = (s: string, max = 40) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

function UndoLink({ dispatch }: { dispatch: Dispatch }) {
  return <button className="link small" onClick={() => dispatch({ type: "undo" })}>↶ Undo last answer <kbd>Z</kbd></button>;
}

function Milestone({ cat, state, byId, onContinue, onSearch, onGenres }: {
  cat: Category; state: State; byId: Map<string, Item>; onContinue: () => void; onSearch: () => void; onGenres?: () => void;
}) {
  return (
    <div className="milestone">
      <h2><Headline text={`Your top ${ONBOARDING_GOAL}`} /></h2>
      <ol className="standings mini">
        {state.ranked.slice(0, ONBOARDING_GOAL).map((id, i) => {
          const m = byId.get(id);
          return m && (
            <li key={id}>
              <span className="rank">{String(i + 1).padStart(2, "0")}</span>
              <span><b>{m.title}</b>{m.year && <small> {m.year}</small>}</span>
            </li>
          );
        })}
      </ol>
      <p>Keep going to grow your list, or look up specific {cat.plural} you love.</p>
      <div className="actions">
        <button className="primary" onClick={onContinue}>Keep ranking</button>
        <button onClick={onSearch}>Find a specific {cat.noun}</button>
        {onGenres && <button className="hotBtn" onClick={onGenres}>Rank your {cat.kind === "restaurants" ? "cuisines" : "genres"}</button>}
      </div>
    </div>
  );
}

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9 ]/g, "");

function Search({ cat, state, items, dispatch }: { cat: Category; state: State; items: Item[]; dispatch: Dispatch }) {
  const [q, setQ] = useState("");
  const index = useMemo(() => items.map((m) => normalize(m.title)), [items]);
  const results = useMemo(() => {
    const nq = normalize(q).trim();
    if (!nq) return [];
    const out: Item[] = [];
    for (let i = 0; i < items.length && out.length < 40; i++) if (index[i].includes(nq)) out.push(items[i]);
    // Exact and prefix matches first (ignoring a leading "The/A/An"); ties keep popularity order.
    const bare = (s: string) => s.replace(/^(the|a|an) /, "");
    const bq = bare(nq);
    const score = (m: Item) => { const t = bare(normalize(m.title)); return t === bq ? 0 : t.startsWith(bq) ? 1 : 2; };
    return out.sort((a, b) => score(a) - score(b));
  }, [q, items, index]);

  return (
    <div className="search">
      <input autoFocus placeholder={`Search ${cat.plural}…`} value={q} onChange={(e) => setQ(e.target.value)} />
      {q && !results.length && <p className="muted">No matches among our {items.length.toLocaleString()} {cat.plural}.</p>}
      <ResultList cat={cat} state={state} results={results} dispatch={dispatch} />
    </div>
  );
}

/** "Focus" chips above the queue: only get asked about one genre. */
function FocusBar({ order, focus, onFocus, ranked }: {
  order: string[]; focus: string | null; onFocus: (g: string | null) => void; ranked: boolean;
}) {
  return (
    <div className="chipRow focusBar">
      <span className="mono">Focus</span>
      <button className={!focus ? "chipBtn on" : "chipBtn"} onClick={() => onFocus(null)}>All</button>
      {order.map((g, i) => (
        <button key={g} className={focus === g ? "chipBtn on" : "chipBtn"} onClick={() => onFocus(g)}>
          {ranked && i < 3 ? `★ ${g}` : g}
        </button>
      ))}
    </div>
  );
}

/** Rank the genres themselves (same queue + versus screens), and see your genre standings. */
function GenresTab({ gcat, genreState, genreDispatch, genreItems, genreById, order, onFocus, onList }: {
  gcat: Category; genreState: State; genreDispatch: Dispatch; genreItems: Item[]; genreById: Map<string, Item>;
  order: string[]; onFocus: (g: string) => void; onList: (g: string) => void;
}) {
  const word = gcat.kind === "restaurants" ? "cuisines" : "genres";
  const ranked = genreState.ranked.filter((id) => genreById.has(id));
  const nope = genreState.notSeen.filter((id) => genreById.has(id)).map((id) => genreById.get(id)!.title);
  const left = genreItems.filter((g) => ![...genreState.ranked, ...genreState.notSeen, ...genreState.skipped].includes(g.id)).length;
  // Ranking rolls from one matchup to the next, so it's an explicit mode you can stop at any time.
  const [ranking, setRanking] = useState(ranked.length === 0 && left > 0);
  const stop = () => {
    if (genreState.placing?.source === "queue") genreDispatch({ type: "cancelPlacing" });
    setRanking(false);
  };
  if (ranking && (genreState.placing || left > 0)) {
    return (
      <div className="genresTab">
        {genreState.placing
          ? <Compare cat={gcat} state={genreState} byId={genreById} dispatch={genreDispatch} />
          : <Queue cat={gcat} state={genreState} items={genreItems} dispatch={genreDispatch} />}
        <div className="actions" style={{ marginTop: 8 }}>
          <button className="hotBtn" onClick={stop}>Done for now · see your {word}</button>
        </div>
        <p className="mono center-text">{left} {word} left · rank as few as you like</p>
      </div>
    );
  }
  return (
    <div className="genresTab">
      {left > 0 && (
        <div className="actions" style={{ margin: "6px 0 14px" }}>
          <button className="primary" onClick={() => setRanking(true)}>
            {ranked.length ? `Rank more ${word} (${left} left)` : `Rank your ${word}`}
          </button>
        </div>
      )}
      {ranked.length > 0 && (
        <>
          <h2 className="listTitle">Your <span className="hot">{word}</span></h2>
          <ol className="list genreList">
            {ranked.map((id, i) => {
              const g = genreById.get(id)!;
              return (
                <li key={id}>
                  <div className="row">
                    <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                    <div className="grow line"><div><b>{g.title}</b><div className="muted">{g.short || "None in your list yet"}</div></div></div>
                    <button onClick={() => onFocus(g.title)}>Focus</button>
                    <button onClick={() => onList(g.title)} disabled={!g.short}>List</button>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {nope.length > 0 && <p className="mono">Not for me: {nope.join(", ")}</p>}
      {!left && !ranked.length && <div className="center muted">No {word} to rank.</div>}
      {order.length === 0 && null}
    </div>
  );
}

/** Search that asks a server (Google) on submit, instead of filtering a local list as you type. */
function RemoteSearch({ cat, state, search, dispatch }: {
  cat: Category; state: State; search: (q: string) => Promise<Item[]>; dispatch: Dispatch;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResults(await search(q.trim()));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="search">
      <form onSubmit={submit} className="searchForm">
        <input autoFocus placeholder={`Search ${cat.plural} by name…`} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" disabled={busy}>{busy ? "…" : "Search"}</button>
      </form>
      {error && <p className="error">{error}</p>}
      {results && !results.length && <p className="muted">No matches.</p>}
      <ResultList cat={cat} state={state} results={results ?? []} dispatch={dispatch} />
    </div>
  );
}

function ResultList({ cat, state, results, dispatch }: { cat: Category; state: State; results: Item[]; dispatch: Dispatch }) {
  return (
    <ul className="results">
      {results.map((m) => {
        const rank = state.ranked.indexOf(m.id);
        return (
          <li key={m.id}>
            <ItemLine item={m} />
            <span className="status">
              {rank >= 0 ? `#${rank + 1}` : state.notSeen.includes(m.id) ? cat.unknownStatus : ""}
            </span>
            {rank >= 0 ? (
              <button onClick={() => dispatch({ type: "rerank", id: m.id })}>Re-rank</button>
            ) : (
              <button className="primary" onClick={() => dispatch({ type: "seen", id: m.id, source: "search" })}>Rank it</button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RankedList({ state, byId, dispatch, onNote, genres, genre, onGenre }: {
  state: State; byId: Map<string, Item>; dispatch: Dispatch; onNote: (id: string) => void;
  genres: string[]; genre: string | null; onGenre: (g: string | null) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!state.ranked.length) return <div className="center muted">Nothing ranked yet.</div>;
  // Only offer genres that have something in the list.
  const used = genres.filter((g) => state.ranked.some((id) => inGenre(byId.get(id), g)));
  const shown = state.ranked.filter((id) => inGenre(byId.get(id), genre));
  return (
    <div className="list">
      <h2 className="listTitle">{genre ? <>{genre} <span className="hot">standings</span></> : <>The <span className="hot">standings</span></>}</h2>
      {used.length > 1 && (
        <div className="chipRow">
          <button className={!genre ? "chipBtn on" : "chipBtn"} onClick={() => onGenre(null)}>All</button>
          {used.map((g) => <button key={g} className={genre === g ? "chipBtn on" : "chipBtn"} onClick={() => onGenre(g)}>{g}</button>)}
        </div>
      )}
      <ol>
        {shown.map((id, j) => {
          const m = byId.get(id);
          if (!m) return null;
          const i = state.ranked.indexOf(id);
          const note = state.notes[id];
          return (
            <li key={id} className={open === id ? "open" : ""}>
              <div className="row" onClick={() => setOpen(open === id ? null : id)}>
                <span className="rank">{String(j + 1).padStart(2, "0")}</span>
                <div className="grow">
                  <ItemLine item={m} />
                  {genre && <span className="overall">#{i + 1} overall</span>}
                  {note && <p className="note">{note}</p>}
                </div>
                <span className="chev">{open === id ? "▴" : "▾"}</span>
              </div>
              {open === id && (
                <div className="rowActions">
                  <button onClick={() => onNote(id)}>{note ? "Edit note" : "Add note"}</button>
                  <button onClick={() => dispatch({ type: "rerank", id })}>Re-rank</button>
                  <button onClick={() => dispatch({ type: "move", id, delta: -1 })} disabled={i === 0}>↑</button>
                  <button onClick={() => dispatch({ type: "move", id, delta: 1 })} disabled={i === state.ranked.length - 1}>↓</button>
                  {m.link && <a href={m.link.url} target="_blank" rel="noreferrer">{m.link.label} ↗</a>}
                  <button className="danger" onClick={() => dispatch({ type: "remove", id })}>Remove</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

function hue(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** A photo if there is one, otherwise a bold two-tone wash picked from the item's id. */
function backdrop(item: Item) {
  const h = hue(item.id);
  const wash = `linear-gradient(135deg, hsl(${h} 70% 38%), hsl(${(h + 70) % 360} 75% 22%))`;
  return item.img ? `url("${item.img}") center 25% / cover, ${wash}` : wash;
}

function ItemCard({ item, big }: { item: Item; big?: boolean }) {
  const background = `linear-gradient(to bottom, transparent 30%, rgba(13,15,26,0.92) 85%), ${backdrop(item)}`;
  return (
    <div className={`card ${big ? "big" : ""}`} style={{ background }}>
      <div className="title">{item.title}</div>
      {item.year && <div className="year">{item.year}</div>}
      {item.lines.map((l) => <div key={l} className="meta">{l}</div>)}
    </div>
  );
}

function ItemLine({ item }: { item: Item }) {
  return (
    <div className="line">
      {item.img && !item.paidImg && <img className="thumb" src={item.img} alt="" loading="lazy" />}
      <div>
        <b>{item.title}</b>{item.year && <span className="muted"> ({item.year})</span>}
        {item.short && <div className="muted small">{item.short}</div>}
      </div>
    </div>
  );
}

function Toast({ item, index, onNote, onUndo, onClose }: {
  item: Item; index: number; onNote: () => void; onUndo: () => void; onClose: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (hovered) return;
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [hovered]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="toast" role="status" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <span>Placed <b>{item.title}</b> at #{index + 1}</span>
      <button onClick={onNote}>Add note</button>
      <button onClick={onUndo}>Undo</button>
      <button className="ghost" onClick={onClose} aria-label="Dismiss">✕</button>
    </div>
  );
}

function NoteEditor({ item, initial, onSave, onClose }: {
  item: Item; initial: string; onSave: (t: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <div className="modalBg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Note on {item.title}</h3>
        <textarea
          autoFocus rows={4} maxLength={1000} value={text}
          placeholder="Why does it rank where it does?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSave(text); if (e.key === "Escape") onClose(); }}
        />
        <div className="actions">
          <button className="primary" onClick={() => onSave(text)}>Save</button>
          <button className="ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
