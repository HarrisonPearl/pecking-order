import { useEffect, useMemo, useReducer, useState } from "react";
import {
  Action, comparisonsLeft, historyReducer, load, Movie, nextInQueue, ONBOARDING_GOAL, pivotIndex, save, State,
} from "./store";

type Tab = "rank" | "search" | "list";
type Dispatch = (a: Action | { type: "undo" }) => void;

export default function App() {
  const [movies, setMovies] = useState<Movie[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [h, dispatch] = useReducer(historyReducer, undefined, () => ({ past: [], present: load() }));
  const [tab, setTab] = useState<Tab>("rank");
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const state = h.present;

  useEffect(() => {
    fetch("movies.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setMovies)
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => save(state), [state]);

  const byId = useMemo(() => new Map((movies ?? []).map((m) => [m.id, m])), [movies]);

  if (error) return <div className="center">Couldn't load the movie list ({error}).</div>;
  if (!movies) return <div className="center muted">Loading movies…</div>;

  if (state.phase === "welcome") return <Welcome onStart={() => dispatch({ type: "start" })} />;

  const onboarding = state.phase === "onboarding";
  let body;
  if (state.placing) {
    body = <Compare state={state} byId={byId} dispatch={dispatch} />;
  } else if (state.justFinishedOnboarding) {
    body = (
      <Milestone
        state={state}
        byId={byId}
        onContinue={() => { dispatch({ type: "dismissMilestone" }); setTab("rank"); }}
        onSearch={() => { dispatch({ type: "dismissMilestone" }); setTab("search"); }}
      />
    );
  } else if (onboarding || tab === "rank") {
    body = <Queue state={state} movies={movies} dispatch={dispatch} />;
  } else if (tab === "search") {
    body = <Search state={state} movies={movies} dispatch={dispatch} />;
  } else {
    body = <RankedList state={state} byId={byId} dispatch={dispatch} onNote={setNoteFor} />;
  }

  return (
    <div className="app">
      <header>
        <div className="logo">🎬 ReelRank</div>
        {onboarding ? (
          <div className="progress">
            <div className="bar"><div style={{ width: `${(100 * state.ranked.length) / ONBOARDING_GOAL}%` }} /></div>
            <span>{state.ranked.length} / {ONBOARDING_GOAL} ranked</span>
          </div>
        ) : (
          <nav>
            {(["rank", "search", "list"] as Tab[]).map((t) => (
              <button key={t} className={tab === t && !state.placing ? "active" : ""} onClick={() => setTab(t)} disabled={!!state.placing}>
                {t === "rank" ? "Rank more" : t === "search" ? "Find a movie" : `My list (${state.ranked.length})`}
              </button>
            ))}
          </nav>
        )}
      </header>
      <main>{body}</main>
      {state.lastPlaced && !state.placing && (
        <Toast
          movie={byId.get(state.lastPlaced.id)!}
          index={state.lastPlaced.index}
          onNote={() => setNoteFor(state.lastPlaced!.id)}
          onUndo={() => dispatch({ type: "undo" })}
          onClose={() => dispatch({ type: "clearLastPlaced" })}
        />
      )}
      {noteFor && (
        <NoteEditor
          movie={byId.get(noteFor)!}
          initial={state.notes[noteFor] ?? ""}
          onSave={(text) => { dispatch({ type: "setNote", id: noteFor, text }); setNoteFor(null); }}
          onClose={() => setNoteFor(null)}
        />
      )}
      <footer>Movie data from IMDb's public datasets (non-commercial use). Your rankings are saved in this browser.</footer>
    </div>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <div className="welcome">
      <h1>🎬 ReelRank</h1>
      <p className="lead">Build your all-time favorite movies list, one quick choice at a time.</p>
      <ol>
        <li>We'll show you movies, starting with the ones most people have seen.</li>
        <li>Tell us if you've seen it. If you have, pick which of two movies you like more until it finds its spot.</li>
        <li>Rank 10 to get your starting top 10. Then keep going, or look up any movie you want to add.</li>
      </ol>
      <button className="primary big" onClick={onStart}>Dive in</button>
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

function Queue({ state, movies, dispatch }: { state: State; movies: Movie[]; dispatch: Dispatch }) {
  const movie = nextInQueue(movies, state);
  const seen = () => movie && dispatch({ type: "seen", id: movie.id, source: "queue" });
  const notSeen = () => movie && dispatch({ type: "notSeen", id: movie.id });
  const skip = () => movie && dispatch({ type: "skip", id: movie.id });
  useKeys({ y: seen, n: notSeen, s: skip, z: () => dispatch({ type: "undo" }) });

  if (!movie) return <div className="center">You've been through every movie we have. Impressive.</div>;
  return (
    <div className="queue">
      <h2>Have you seen this?</h2>
      <MovieCard movie={movie} big />
      <div className="actions">
        <button className="primary" onClick={seen}>Seen it <kbd>Y</kbd></button>
        <button onClick={notSeen}>Not seen <kbd>N</kbd></button>
        <button className="ghost" onClick={skip} title="Not sure / don't remember it well enough">Skip <kbd>S</kbd></button>
      </div>
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

function Compare({ state, byId, dispatch }: { state: State; byId: Map<string, Movie>; dispatch: Dispatch }) {
  const p = state.placing!;
  const movie = byId.get(p.id)!;
  const pivotIdx = pivotIndex(p);
  const pivot = byId.get(state.ranked[pivotIdx])!;
  const choose = (preferNew: boolean) => dispatch({ type: "choose", preferNew });
  useKeys({
    ArrowLeft: () => choose(true),
    ArrowRight: () => choose(false),
    "=": () => dispatch({ type: "tooClose" }),
    Escape: () => dispatch({ type: "cancelPlacing" }),
    z: () => dispatch({ type: "undo" }),
  });
  const left = comparisonsLeft(p);

  return (
    <div className="compare">
      <h2>Which do you like more?</h2>
      <div className="pair">
        <button className="pick" onClick={() => choose(true)}>
          <MovieCard movie={movie} />
          <span className="tag">{p.source === "rerank" ? "Re-ranking" : "New"} <kbd>←</kbd></span>
        </button>
        <div className="vs">vs</div>
        <button className="pick" onClick={() => choose(false)}>
          <MovieCard movie={pivot} />
          <span className="tag">Your #{pivotIdx + 1} <kbd>→</kbd></span>
        </button>
      </div>
      <div className="actions">
        <button onClick={() => dispatch({ type: "tooClose" })}>Too close to call <kbd>=</kbd></button>
        <button className="ghost" onClick={() => dispatch({ type: "cancelPlacing" })}>Cancel <kbd>Esc</kbd></button>
      </div>
      <p className="muted small">At most {left} more {left === 1 ? "question" : "questions"} for this movie.</p>
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

function UndoLink({ dispatch }: { dispatch: Dispatch }) {
  return <button className="link small" onClick={() => dispatch({ type: "undo" })}>↶ Undo last answer <kbd>Z</kbd></button>;
}

function Milestone({ state, byId, onContinue, onSearch }: {
  state: State; byId: Map<string, Movie>; onContinue: () => void; onSearch: () => void;
}) {
  return (
    <div className="milestone">
      <h2>🎉 Your top {ONBOARDING_GOAL}</h2>
      <ol className="mini">
        {state.ranked.slice(0, ONBOARDING_GOAL).map((id) => {
          const m = byId.get(id)!;
          return <li key={id}><b>{m.t}</b> <span className="muted">({m.y})</span></li>;
        })}
      </ol>
      <p>Keep going to grow your list, or look up specific movies you love.</p>
      <div className="actions">
        <button className="primary" onClick={onContinue}>Keep ranking</button>
        <button onClick={onSearch}>Find a specific movie</button>
      </div>
    </div>
  );
}

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, "");

function Search({ state, movies, dispatch }: { state: State; movies: Movie[]; dispatch: Dispatch }) {
  const [q, setQ] = useState("");
  const index = useMemo(() => movies.map((m) => normalize(m.t)), [movies]);
  const results = useMemo(() => {
    const nq = normalize(q).trim();
    if (!nq) return [];
    const out: Movie[] = [];
    for (let i = 0; i < movies.length && out.length < 40; i++) if (index[i].includes(nq)) out.push(movies[i]);
    // Exact and prefix matches first (ignoring a leading "The/A/An"); ties keep vote order.
    const bare = (s: string) => s.replace(/^(the|a|an) /, "");
    const bq = bare(nq);
    const score = (m: Movie) => { const t = bare(normalize(m.t)); return t === bq ? 0 : t.startsWith(bq) ? 1 : 2; };
    return out.sort((a, b) => score(a) - score(b));
  }, [q, movies, index]);

  return (
    <div className="search">
      <input autoFocus placeholder="Search for a movie title…" value={q} onChange={(e) => setQ(e.target.value)} />
      {q && !results.length && <p className="muted">No matches among our {movies.length.toLocaleString()} movies.</p>}
      <ul className="results">
        {results.map((m) => {
          const rank = state.ranked.indexOf(m.id);
          return (
            <li key={m.id}>
              <MovieLine movie={m} />
              <span className="status">
                {rank >= 0 ? `#${rank + 1}` : state.notSeen.includes(m.id) ? "Not seen" : ""}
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
    </div>
  );
}

function RankedList({ state, byId, dispatch, onNote }: {
  state: State; byId: Map<string, Movie>; dispatch: Dispatch; onNote: (id: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!state.ranked.length) return <div className="center muted">Nothing ranked yet.</div>;
  return (
    <div className="list">
      <ol>
        {state.ranked.map((id, i) => {
          const m = byId.get(id);
          if (!m) return null;
          const note = state.notes[id];
          return (
            <li key={id} className={open === id ? "open" : ""}>
              <div className="row" onClick={() => setOpen(open === id ? null : id)}>
                <span className="rank">{i + 1}</span>
                <div className="grow">
                  <MovieLine movie={m} />
                  {note && <p className="note">“{note}”</p>}
                </div>
                <span className="chev">{open === id ? "▴" : "▾"}</span>
              </div>
              {open === id && (
                <div className="rowActions">
                  <button onClick={() => onNote(id)}>{note ? "Edit note" : "Add note"}</button>
                  <button onClick={() => dispatch({ type: "rerank", id })}>Re-rank</button>
                  <button onClick={() => dispatch({ type: "move", id, delta: -1 })} disabled={i === 0}>↑</button>
                  <button onClick={() => dispatch({ type: "move", id, delta: 1 })} disabled={i === state.ranked.length - 1}>↓</button>
                  <a href={`https://www.imdb.com/title/${id}/`} target="_blank" rel="noreferrer">IMDb ↗</a>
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

function MovieCard({ movie, big }: { movie: Movie; big?: boolean }) {
  const h = hue(movie.id);
  return (
    <div className={`card ${big ? "big" : ""}`} style={{ background: `linear-gradient(150deg, hsl(${h} 45% 30%), hsl(${(h + 50) % 360} 50% 16%))` }}>
      <div className="title">{movie.t}</div>
      <div className="year">{movie.y}</div>
      {movie.d.length > 0 && <div className="meta">Directed by {movie.d.join(" & ")}</div>}
      <div className="meta">{[movie.g.join(" · "), movie.r && `${movie.r} min`].filter(Boolean).join("  —  ")}</div>
      <div className="meta">★ {movie.ir.toFixed(1)} IMDb</div>
    </div>
  );
}

function MovieLine({ movie }: { movie: Movie }) {
  return (
    <div className="line">
      <b>{movie.t}</b> <span className="muted">({movie.y})</span>
      <div className="muted small">{[movie.d.join(" & "), movie.g.join(", ")].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

function Toast({ movie, index, onNote, onUndo, onClose }: {
  movie: Movie; index: number; onNote: () => void; onUndo: () => void; onClose: () => void;
}) {
  return (
    <div className="toast" role="status">
      <span>Placed <b>{movie.t}</b> at #{index + 1}</span>
      <button onClick={onNote}>Add note</button>
      <button onClick={onUndo}>Undo</button>
      <button className="ghost" onClick={onClose} aria-label="Dismiss">✕</button>
    </div>
  );
}

function NoteEditor({ movie, initial, onSave, onClose }: {
  movie: Movie; initial: string; onSave: (t: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <div className="modalBg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Note on {movie.t}</h3>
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
