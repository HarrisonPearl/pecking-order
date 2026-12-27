import type { ReactNode } from "react";

// Category icons: thin neon-lime outlines (style "A · Neon line"). Drawn on a 24×24 grid, colored by `currentColor`.

const PATHS: Record<string, ReactNode> = {
  movies: (
    <>
      <path d="M3.5 10h17v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z" />
      <path d="M3.3 10.4 19.4 6l-.8-3-16.1 4.4z" />
      <path d="m7.2 6.5 2 2.4M11.4 5.4l2 2.4M15.6 4.3l2 2.4" />
    </>
  ),
  books: (
    <>
      <path d="M12 6.5C10 5 7.5 4.5 3.5 4.5v14c4 0 6.5.5 8.5 2 2-1.5 4.5-2 8.5-2v-14c-4 0-6.5.5-8.5 2z" />
      <path d="M12 6.5v14M6 8h3.5M6 11h3.5M14.5 8H18M14.5 11H18" />
    </>
  ),
  artists: (
    <>
      <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7M8.5 7h2.2M13.3 7h2.2M8.5 10h2.2M13.3 10h2.2" />
    </>
  ),
  restaurants: <path d="M6 2.5v6a2.5 2.5 0 0 0 5 0v-6M8.5 2.5v19M17.5 21.5v-19c-2.2 1.2-3.5 3.8-3.5 7v4.5h3.5" />,
};

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  return (
    <svg className={`icon ${className ?? ""}`} viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[category]}
    </svg>
  );
}
