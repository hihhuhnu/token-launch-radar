// lib/model.ts — the token launch radar's value model.
//
// Everything here is derived from the sealed snapshot at run time. No
// protocol name is hardcoded anywhere: the multiples come from the live-token
// protocols in the snapshot itself, and the board is whatever the snapshot's
// own figures rank highest.
//
// Model ("radar-2", comparables-calibrated):
//   implied = TVL x category multiple x growth x maturity x breadth
//   - category multiple: the median mcap/TVL of live-token protocols in the
//     same category, shrunk toward the overall median by weight n/(n+3),
//     clamped to [0.02, 2.0]. A category with no live comps uses the overall.
//   - growth: 1 + clamp(change_7d, -60, 120) / 100 x 0.5 (no report -> 0).
//   - maturity: 0.6 + min(age_days, 1095) / 1095 x 0.4 (unknown age -> 365d).
//   - breadth: 1 + min(chains - 1, 4) x 0.02.
// A protocol "records no token" when its DefiLlama record carries no
// gecko_id and no symbol. That is the record, never proof it has no token.

export type Protocol = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[] | number;
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export type Snapshot = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
};

export type Row = {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  chains: string[];
  age_days: number;
  multiple: number;
  growth_mult: number;
  maturity_mult: number;
  breadth_mult: number;
  is_watchlist: boolean;
};

export type LiveComp = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
};

export type Multiples = {
  overall: number;
  byCategory: Record<string, number>;
  counts: Record<string, number>;
  medians: Record<string, number>;
};

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Days between the snapshot date and the day DefiLlama began tracking. */
export function ageDays(listedAt: string | null, asOf: string): number {
  if (!listedAt) return 365;
  const a = Date.parse(asOf + "T00:00:00Z");
  const b = Date.parse(listedAt + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 365;
  return Math.max(0, Math.round((a - b) / 86400000));
}

export function chainList(p: Protocol): string[] {
  if (Array.isArray(p.chains)) return p.chains.length > 0 ? p.chains : ["Ethereum"];
  return ["Ethereum"];
}

/** Per-category mcap/TVL multiples, shrunk toward the overall median. */
export function categoryMultiples(protocols: Protocol[]): Multiples {
  const live = protocols.filter(
    (p) => p.mcap_usd != null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const overall = clamp(median(live.map((p) => p.mcap_usd! / p.tvl_usd)), 0.02, 2.0);
  const byCat = new Map<string, number[]>();
  for (const p of live) {
    const c = p.category ?? "Unknown";
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c)!.push(p.mcap_usd! / p.tvl_usd);
  }
  const byCategory: Record<string, number> = {};
  const counts: Record<string, number> = {};
  const medians: Record<string, number> = {};
  for (const [c, rs] of byCat) {
    const n = rs.length;
    const med = median(rs);
    medians[c] = med;
    byCategory[c] = clamp((n / (n + 3)) * med + (3 / (n + 3)) * overall, 0.02, 2.0);
    counts[c] = n;
  }
  return { overall, byCategory, counts, medians };
}

export function multipleFor(p: Protocol, m: Multiples): number {
  const c = p.category ?? "Unknown";
  return m.byCategory[c] ?? m.overall;
}

export function impliedValue(p: Protocol, m: Multiples, asOf: string): {
  value: number;
  multiple: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number;
} {
  const multiple = multipleFor(p, m);
  const growth = p.change_7d ?? 0;
  const growthMult = 1 + (clamp(growth, -60, 120) / 100) * 0.5;
  const age = ageDays(p.listed_at, asOf);
  const maturityMult = 0.6 + (Math.min(age, 1095) / 1095) * 0.4;
  const nChains = chainList(p).length;
  const breadthMult = 1 + Math.min(Math.max(nChains - 1, 0), 4) * 0.02;
  const value = Math.max(
    1,
    Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult),
  );
  return { value, multiple, growthMult, maturityMult, breadthMult, age };
}

/** True when the record carries no token (gecko_id and symbol both null). */
export function isPreToken(p: Protocol): boolean {
  return p.gecko_id == null && p.symbol == null;
}

const BAD_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);
const EXCHANGES = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];
const VERSION_RE = /\s(v\d+|V\d+|\d+\.\d+(\.\d+)?)$/;
const WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;

/**
 * True when the protocol looks like a wrapped, staked or bridged product of
 * a token that already trades, a versioned copy, or an exchange product —
 * the same exclusion the snapshot's own watchlist rule applies.
 */
export function isWrappedOrStakedProduct(p: Protocol): boolean {
  if (p.category != null && BAD_CATEGORIES.has(p.category)) return true;
  const name = p.name || "";
  if (VERSION_RE.test(name) || WRAPPED_RE.test(name)) return true;
  return EXCHANGES.some((e) => name.startsWith(e));
}

function gasFor(chain: string): string {
  if (chain === "Ethereum") return "$4–$15 per transaction";
  if (chain === "Solana") return "about $0.01 per transaction";
  if (chain === "BSC" || chain === "BNB Chain") return "$0.10–$0.30 per transaction";
  if (
    [
      "Arbitrum",
      "Optimism",
      "Base",
      "Blast",
      "Unichain",
      "zkSync Era",
      "Linea",
      "Scroll",
      "Polygon",
      "Avalanche",
      "Gnosis",
      "Fantom",
    ].includes(chain)
  ) {
    return "$0.05–$0.50 per transaction";
  }
  return "a few cents to a few dollars per transaction";
}

function capitalFor(tvl: number): string {
  if (tvl >= 100_000_000) return "$500–$2,000";
  if (tvl >= 10_000_000) return "$100–$500";
  return "$50–$200";
}

function holdFor(age: number): string {
  if (age >= 730) return "at least 90 days";
  if (age >= 365) return "at least 60 days";
  return "at least 30 days";
}

function coreAction(p: Protocol, cap: string, chain: string): string {
  const cat = p.category ?? "";
  switch (cat) {
    case "Lending":
      return `Supply ${cap} of collateral (ETH or a stablecoin) on ${chain} and borrow up to half its value against it, so the position stays active and counts as real usage.`;
    case "Dexs":
      return `Add ${cap} as liquidity to the highest-volume pool on ${chain} and leave it earning trading fees instead of swapping in and out.`;
    case "Yield":
      return `Deposit ${cap} into the highest-TVL vault or strategy on ${chain} and let it compound; withdrawing and re-depositing only adds gas without adding usage.`;
    case "RWA":
      return `Buy ${cap} of the protocol's tokenized real-world asset on ${chain} and hold it; the holding itself is the usage a launch would reward.`;
    case "Perpetual":
    case "Derivatives":
    case "Options":
      return `Open a small ${cap} perpetual position on ${chain} with no more than 2–3x leverage and keep it open for a week before closing it.`;
    case "Bridge":
    case "Cross Chain":
    case "Cross Chain Bridge":
      return `Bridge ${cap} across ${chain} and back once a week; each crossing is a counted interaction, so space them out instead of batching them.`;
    case "Liquid Staking":
    case "Liquid Restaking":
    case "Restaked BTC":
      return `Stake ${cap} through the protocol on ${chain} and hold the receipt token; the stake is the position a launch would reward.`;
    case "Farm":
    case "Yield Aggregator":
      return `Deposit ${cap} into the top farm or aggregator vault on ${chain} and harvest the rewards weekly rather than daily to save on gas.`;
    default:
      return `Use the protocol's main feature with ${cap} on ${chain} — deposit, swap or stake through its own app — and keep the position open instead of closing it the same day.`;
  }
}

/** Seven concrete farm steps: what to do, what it costs, how long it takes. */
export function farmSteps(p: Protocol, asOf: string): string[] {
  const chains = chainList(p);
  const chain = chains[0];
  const gas = gasFor(chain);
  const cap = capitalFor(p.tvl_usd);
  const hold = holdFor(ageDays(p.listed_at, asOf));
  return [
    `Set up a fresh wallet used only for farming, fund it with ${cap} plus gas money on ${chain}, and keep it separate from your main holdings so a bad approval cannot drain them.`,
    `If your funds are not on ${chain} yet, bridge them over first: bridging takes 5–20 minutes and costs gas of ${gas}, so move once in a single transfer instead of many small ones.`,
    coreAction(p, cap, chain),
    `Keep the position open for ${hold} and repeat the core action once a week; a single deposit on day one followed by silence is the weakest possible record.`,
    `Check whether the protocol runs a points program and confirm your activity is tracked (look for a points dashboard within 24 hours); if there is none, the on-chain position is the record.`,
    `Stay safe: never sign a blind approval, never paste a seed phrase anywhere, and revoke approvals you no longer use — a farming wallet with open approvals is the most common way people lose funds.`,
    `Track the launch: watch the protocol's official announcements for a token or airdrop, check eligibility the day it is announced, and claim inside the window — unclaimed allocations usually expire.`,
  ];
}

export type Board = {
  rows: Row[];
  multiples: Multiples;
  live: LiveComp[];
  meta: {
    as_of: string;
    floor_usd: number;
    watchlist_count: number;
    board_count: number;
    overall_multiple: number;
  };
};

/**
 * Build the board: every watchlist protocol, plus every other pre-token
 * protocol below the floor that is not a wrapped/staked product of a token
 * that trades. Ranked by implied value, ties broken by slug so the order is
 * deterministic.
 */
export function buildBoard(snap: Snapshot): Board {
  const asOf = snap.as_of;
  const floor = snap.floor_usd;
  const watch = new Set(snap.watchlist);
  const multiples = categoryMultiples(snap.protocols);
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const p of snap.protocols) {
    const inWatch = watch.has(p.slug);
    const isExtra =
      !inWatch &&
      isPreToken(p) &&
      p.tvl_usd < floor &&
      !isWrappedOrStakedProduct(p);
    if (!inWatch && !isExtra) continue;
    if (seen.has(p.slug)) continue;
    seen.add(p.slug);
    const iv = impliedValue(p, multiples, asOf);
    rows.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: iv.value,
      farm_steps: farmSteps(p, asOf),
      category: p.category,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      chains: chainList(p),
      age_days: iv.age,
      multiple: iv.multiple,
      growth_mult: iv.growthMult,
      maturity_mult: iv.maturityMult,
      breadth_mult: iv.breadthMult,
      is_watchlist: inWatch,
    });
  }
  rows.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd ||
      (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });
  const live: LiveComp[] = snap.protocols
    .filter((p) => p.mcap_usd != null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: chainList(p),
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      multiple: (p.mcap_usd as number) / p.tvl_usd,
    }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 60);
  return {
    rows,
    multiples,
    live,
    meta: {
      as_of: snap.as_of,
      floor_usd: floor,
      watchlist_count: watch.size,
      board_count: rows.length,
      overall_multiple: multiples.overall,
    },
  };
}
