import { describe, expect, it } from "vitest";
import { chainNames, deprioritizeChains } from "./chains";

describe("chains", () => {
  it("recognizes known chains despite punctuation and location suffixes", () => {
    const isChain = chainNames([]);
    expect(isChain("McDonald's")).toBe(true);
    expect(isChain("Olive Garden Italian Restaurant")).toBe(true);
    expect(isChain("Chick-fil-A")).toBe(true);
    expect(isChain("Peter Luger Steak House")).toBe(false);
    expect(isChain("Subwaytopia")).toBe(false);
  });

  it("treats a name at 3+ locations as a chain", () => {
    const isChain = chainNames(["Joe's Pizza", "Joe's Pizza", "Joes Pizza", "Lucali"]);
    expect(isChain("Joe's Pizza")).toBe(true);
    expect(isChain("Lucali")).toBe(false);
  });

  it("pushes chains far down but keeps everyone else in order", () => {
    const names = ["L'industrie", "McDonald's", "Peter Luger", ...Array.from({ length: 60 }, (_, i) => `Local ${i}`)];
    const out = deprioritizeChains(names, (n) => n);
    expect(out.slice(0, 3)).toEqual(["L'industrie", "Peter Luger", "Local 0"]);
    expect(out.indexOf("McDonald's")).toBeGreaterThan(40);
    expect(out).toHaveLength(names.length);
  });
});
