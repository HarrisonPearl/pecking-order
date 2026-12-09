// Chains stay rankable but come up much later in the queue: people have eaten at them, but they're rarely
// what someone wants to rank first.

const KNOWN_CHAINS = [
  "mcdonalds", "burger king", "wendys", "taco bell", "kfc", "popeyes", "chick fil a", "subway", "arbys", "sonic",
  "dairy queen", "jack in the box", "carls jr", "hardees", "white castle", "in n out", "whataburger", "five guys",
  "chipotle", "qdoba", "moes southwest grill", "panda express", "panera", "jersey mikes", "jimmy johns",
  "firehouse subs", "potbelly", "wingstop", "buffalo wild wings", "raising canes", "zaxbys", "bojangles",
  "dominos", "pizza hut", "papa johns", "little caesars", "papa murphys", "marcos pizza",
  "starbucks", "dunkin", "tim hortons", "krispy kreme",
  "olive garden", "red lobster", "outback steakhouse", "texas roadhouse", "longhorn steakhouse", "applebees",
  "chilis", "tgi fridays", "red robin", "ruby tuesday", "dennys", "ihop", "cracker barrel", "waffle house",
  "the cheesecake factory", "pf changs", "hooters", "bjs restaurant", "california pizza kitchen",
  "noodles and company", "cava", "sweetgreen", "shake shack", "dave and busters", "golden corral",
];

export const normName = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const known = KNOWN_CHAINS.map((c) => normName(c));

export type ChainTier = "national" | "local" | null;

/**
 * "national": a known national chain. "local": not on that list, but the same name shows up at 3+ locations
 * among the restaurants we've fetched (a neighborhood or regional mini-chain).
 */
export function chainTiers(names: string[]): (name: string) => ChainTier {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(normName(n), (counts.get(normName(n)) ?? 0) + 1);
  return (name) => {
    const n = normName(name);
    if (known.some((c) => n === c || n.startsWith(c + " "))) return "national";
    return (counts.get(n) ?? 0) >= 3 ? "local" : null;
  };
}

/** Reorder so national chains land far behind where popularity alone would put them; local ones only a bit. */
export function deprioritizeChains<T>(items: T[], name: (t: T) => string): T[] {
  const tier = chainTiers(items.map(name));
  const key = (t: ChainTier, i: number) => (t === "national" ? 40 + i * 4 : t === "local" ? 8 + i * 1.5 : i);
  return items
    .map((item, i) => ({ item, key: key(tier(name(item)), i) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.item);
}
