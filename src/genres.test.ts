import { describe, expect, it } from "vitest";
import { buildGenreItems, cuisineOf, genreId, inGenre, orderedGenres } from "./genres";
import { initialState, Item } from "./store";

const item = (id: string, genres: string[], img?: string): Item => ({ id, title: id, genres, img, lines: [], short: "" });

describe("genres", () => {
  const items = [
    item("a", ["Sci-Fi", "Drama"], "a.jpg"), item("b", ["Horror"]), item("c", ["Drama"]),
    item("d", ["Drama", "Romance"]), item("e", ["Sci-Fi"]),
  ];
  const byId = new Map(items.map((i) => [i.id, i]));

  it("orders genre cards by the user's list, then by catalog frequency", () => {
    const g = buildGenreItems(items, ["e", "a"], byId);
    expect(g.map((x) => x.title)).toEqual(["Sci-Fi", "Drama", "Horror", "Romance"]);
    expect(g[0].img).toBe("a.jpg"); // borrows a photo from the user's ranked items
    expect(g[0].lines[0]).toBe("2 in your list");
    expect(g[0].lines[1]).toBe("Your top: e");
  });

  it("puts ranked genres first and 'not for me' last", () => {
    const g = buildGenreItems(items, [], byId);
    const state = { ...initialState, phase: "main" as const, ranked: [genreId("Horror")], notSeen: [genreId("Drama")] };
    expect(orderedGenres(g, state)).toEqual(["Horror", "Sci-Fi", "Romance", "Drama"]);
  });

  it("filters by genre, with null meaning all", () => {
    expect(inGenre(items[0], "Sci-Fi")).toBe(true);
    expect(inGenre(items[1], "Sci-Fi")).toBe(false);
    expect(inGenre(items[1], null)).toBe(true);
  });

  it("turns Google's restaurant types into cuisines", () => {
    expect(cuisineOf("Pizza Restaurant")).toEqual(["Pizza"]);
    expect(cuisineOf("Restaurant")).toEqual([]);
    expect(cuisineOf("Bar & Grill")).toEqual(["Bar & Grill"]);
  });
});
