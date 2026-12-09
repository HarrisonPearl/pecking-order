import { describe, expect, it } from "vitest";
import { chainTiers, deprioritizeChains } from "./chains";

describe("chains", () => {
  it("recognizes known chains despite punctuation and location suffixes", () => {
    const tier = chainTiers([]);
    expect(tier("McDonald's")).toBe("national");
    expect(tier("Olive Garden Italian Restaurant")).toBe("national");
    expect(tier("Chick-fil-A")).toBe("national");
    expect(tier("Peter Luger Steak House")).toBe(null);
    expect(tier("Subwaytopia")).toBe(null);
  });

  it("treats a name at 3+ locations as a local chain", () => {
    const tier = chainTiers(["Joe's Pizza", "Joe's Pizza", "Joes Pizza", "Lucali"]);
    expect(tier("Joe's Pizza")).toBe("local");
    expect(tier("Lucali")).toBe(null);
  });

  it("puts local chains well ahead of national ones", () => {
    const names = [
      "McDonald's", "Roll N Roaster", "Roll N Roaster", "Roll N Roaster",
      ...Array.from({ length: 60 }, (_, i) => `Local ${i}`),
    ];
    const out = deprioritizeChains(names, (n) => n);
    const firstLocalChain = out.indexOf("Roll N Roaster");
    expect(firstLocalChain).toBeGreaterThan(5);
    expect(firstLocalChain).toBeLessThan(15);
    expect(out.indexOf("McDonald's")).toBeGreaterThan(firstLocalChain + 20);
  });

  it("pushes chains far down but keeps everyone else in order", () => {
    const names = ["L'industrie", "McDonald's", "Peter Luger", ...Array.from({ length: 60 }, (_, i) => `Local ${i}`)];
    const out = deprioritizeChains(names, (n) => n);
    expect(out.slice(0, 3)).toEqual(["L'industrie", "Peter Luger", "Local 0"]);
    expect(out.indexOf("McDonald's")).toBeGreaterThan(40);
    expect(out).toHaveLength(names.length);
  });
});
