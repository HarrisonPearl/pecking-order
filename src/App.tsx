import { useEffect, useMemo, useReducer, useState } from "react";
import { APP_NAME, Category, CATEGORIES, categoryByKey } from "./categories";
import {
  Action, comparisonsLeft, historyReducer, Item, load, nextInQueue, ONBOARDING_GOAL, pivotIndex, save, State,
} from "./store";

type Tab = "rank" | "search" | "list";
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
        <h1>🏆 {APP_NAME}</h1>
        <p className="lead">Rank your favorites, one quick choice at a time.</p>
        <div className="categories">
          {CATEGORIES.map((c) => {
            const n = load(c.storageKey).ranked.length;
            return (
              <a key={c.key} className="category" href={`#/${c.key}`}>
                <span className="emoji">{c.emoji}</span>
                <b>{c.name}</b>
                <span className="muted small">{n ? `${n} ranked` : "Start ranking"}</span>
              </a>
            );
          })}
        </div>
      </div>
      <footer>Your rankings are saved in this browser.</footer>
    </div>
  );
}

const article = (noun: string) => (/^[aeiou]/.test(noun) ? "an" : "a");

function CategoryApp({ cat }: { cat: Category }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [h, dispatch] = useReducer(historyReducer, undefined, () => ({ past: [], present: load(cat.storageKey) }));
  const [tab, setTab] = useState<Tab>("rank");
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const state = h.present;

  useEffect(() => {
    fetch(cat.dataUrl)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((raw) => setItems(cat.toItems(raw)))
      .catch((e) => setError(String(e)));
  }, [cat]);
  useEffect(() => save(cat.storageKey, state), [cat, state]);

  const byId = useMemo(() => new Map((items ?? []).map((m) => [m.id, m])), [items]);

  if (error) return <div className="center">Couldn't load the {cat.noun} list ({error}).</div>;
  if (!items) return <div className="center muted">Loading {cat.plural}…</div>;

  if (state.phase === "welcome") return <Welcome cat={cat} onStart={() => dispatch({ type: "start" })} />;

  const onboarding = state.phase === "onboarding";
  const queuePlacing = state.placing?.source === "queue";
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
      />
    );
  } else if (onboarding || tab === "rank") {
    body = <Queue cat={cat} state={state} items={items} dispatch={dispatch} />;
  } else if (tab === "search") {
    body = <Search cat={cat} state={state} items={items} dispatch={dispatch} />;
  } else {
    body = <RankedList state={state} byId={byId} dispatch={dispatch} onNote={setNoteFor} />;
  }

  const tabLabel = (t: Tab) =>
    t === "rank" ? "Rank more" : t === "search" ? `Find ${article(cat.noun)} ${cat.noun}` : `My list (${state.ranked.length})`;

  return (
    <div className="app">
      <header>
        <a className="logo" href="#/">{cat.emoji} {APP_NAME} <span className="muted">· {cat.name}</span></a>
        {onboarding ? (
          <div className="progress">
            <div className="bar"><div style={{ width: `${(100 * state.ranked.length) / ONBOARDING_GOAL}%` }} /></div>
            <span>{state.ranked.length} / {ONBOARDING_GOAL} ranked</span>
          </div>
        ) : (
          <nav>
            {(["rank", "search", "list"] as Tab[]).map((t) => (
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
      <main>{body}</main>
      {state.lastPlaced && (!state.placing || queuePlacing) && byId.get(state.lastPlaced.id) && (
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

function Welcome({ cat, onStart }: { cat: Category; onStart: () => void }) {
  return (
    <div className="app">
      <div className="welcome">
        <h1>{cat.emoji} {cat.name}</h1>
        <p className="lead">Build your all-time favorite {cat.plural} list, one quick choice at a time.</p>
        <ol>
          <li>We'll show you {cat.plural}, {cat.orderNote}.</li>
          <li>Pick which of two you like more, a few times, until each one finds its spot. Don't know one? Tap “{cat.haventLabel}”.</li>
          <li>Rank 10 to get your starting top 10. Then keep going, or look up any {cat.noun} you want to add.</li>
        </ol>
        <button className="primary big" onClick={onStart}>Dive in</button>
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

function Queue({ cat, state, items, dispatch }: { cat: Category; state: State; items: Item[]; dispatch: Dispatch }) {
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

  if (!item) return <div className="center">You've been through every {cat.noun} we have. Impressive.</div>;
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
  const left = comparisonsLeft(p);

  return (
    <div className="compare">
      <h2>Which do you like more?</h2>
      <div className="pair">
        <button className="pick" onClick={() => choose(true)}>
          <ItemCard item={item} />
          <span className="tag">{p.source === "rerank" ? "Re-ranking" : "New"} <kbd>←</kbd></span>
        </button>
        <div className="vs">vs</div>
        <button className="pick" onClick={() => choose(false)}>
          <ItemCard item={pivot} />
          <span className="tag">Your #{pivotIdx + 1} <kbd>→</kbd></span>
        </button>
      </div>
      <div className="actions">
        <button onClick={() => dispatch({ type: "tooClose" })}>Too close to call <kbd>=</kbd></button>
        {!fromQueue && <button className="ghost" onClick={cancel}>Cancel <kbd>Esc</kbd></button>}
      </div>
      <p className="muted small">At most {left} more {left === 1 ? "question" : "questions"} for this one.</p>
      {fromQueue && (
        <div className="actions notSeenRow">
          <button onClick={notSeen}>{cat.haventLabel} <kbd>N</kbd></button>
          <button className="ghost" onClick={skip} title="Not sure / don't remember it well enough">Skip <kbd>S</kbd></button>
        </div>
      )}
      <UndoLink dispatch={dispatch} />
    </div>
  );
}

function UndoLink({ dispatch }: { dispatch: Dispatch }) {
  return <button className="link small" onClick={() => dispatch({ type: "undo" })}>↶ Undo last answer <kbd>Z</kbd></button>;
}

function Milestone({ cat, state, byId, onContinue, onSearch }: {
  cat: Category; state: State; byId: Map<string, Item>; onContinue: () => void; onSearch: () => void;
}) {
  return (
    <div className="milestone">
      <h2>🎉 Your top {ONBOARDING_GOAL}</h2>
      <ol className="mini">
        {state.ranked.slice(0, ONBOARDING_GOAL).map((id) => {
          const m = byId.get(id);
          return m && <li key={id}><b>{m.title}</b>{m.year && <span className="muted"> ({m.year})</span>}</li>;
        })}
      </ol>
      <p>Keep going to grow your list, or look up specific {cat.plural} you love.</p>
      <div className="actions">
        <button className="primary" onClick={onContinue}>Keep ranking</button>
        <button onClick={onSearch}>Find a specific {cat.noun}</button>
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
    </div>
  );
}

function RankedList({ state, byId, dispatch, onNote }: {
  state: State; byId: Map<string, Item>; dispatch: Dispatch; onNote: (id: string) => void;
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
                  <ItemLine item={m} />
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

function ItemCard({ item, big }: { item: Item; big?: boolean }) {
  const h = hue(item.id);
  const gradient = `linear-gradient(150deg, hsl(${h} 45% 30%), hsl(${(h + 50) % 360} 50% 16%))`;
  const background = item.img
    ? `linear-gradient(to bottom, transparent 35%, rgba(0,0,0,0.85) 80%), url("${item.img}") center / cover, ${gradient}`
    : gradient;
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
      {item.img && <img className="thumb" src={item.img} alt="" loading="lazy" />}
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
