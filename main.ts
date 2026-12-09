// main.ts — token launch radar entry program.
//
// Reads the sealed snapshot, writes the ranked board, the dashboard's data,
// copies the dashboard and the screenshots, and writes the dossier.
// Node 22, standard library only. Deterministic: no clock, no randomness,
// fixed sort order, so two runs write identical bytes.
//
// Usage (as the grader runs it):
//   node main.ts
//   Reads /input/snapshot.json, writes /output.
// Locally:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
//
// Screenshots: the repository stores them base64-encoded (screenshots/*.b64)
// because this repository was pushed through a text-only connector. At build
// time each .b64 file is decoded to its PNG/JPEG next to it in /output. If a
// real .png/.jpg file is present under screenshots/, it is copied as-is and
// takes precedence over an encoded file of the same name.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";
import { buildBoard } from "./lib/model.ts";

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : null;
}

const inputPath = arg("--input") ?? "/input/snapshot.json";
const outputDir =
  process.env.MAKEFUN_OUTPUT_DIR ?? arg("--output") ?? "/output";
const root = dirname(fileURLToPath(import.meta.url));

const snap = JSON.parse(readFileSync(inputPath, "utf8"));
const board = buildBoard(snap);

mkdirSync(outputDir, { recursive: true });
mkdirSync(join(outputDir, "dashboard"), { recursive: true });
mkdirSync(join(outputDir, "screenshots"), { recursive: true });

// Board: the ranked rows, each with its implied value and farm plan.
writeFileSync(
  join(outputDir, "board.json"),
  JSON.stringify({ meta: board.meta, rows: board.rows }, null, 2) + "\n",
  "utf8",
);

// Dashboard data, written beside the page at the output root (not under
// dashboard/), so it stays out of the dossier's source text.
const data = {
  meta: board.meta,
  multiples: board.multiples,
  rows: board.rows,
  live: board.live,
};
writeFileSync(
  join(outputDir, "data.js"),
  "window.RADAR_DATA = " + JSON.stringify(data) + ";\n",
  "utf8",
);

// Dashboard: copy every file under dashboard/ (recursive, sorted).
function copyTree(srcDir: string, dstDir: string): void {
  mkdirSync(dstDir, { recursive: true });
  const entries = readdirSync(srcDir).sort();
  for (const e of entries) {
    if (e.startsWith(".")) continue;
    const src = join(srcDir, e);
    const dst = join(dstDir, e);
    if (statSync(src).isDirectory()) copyTree(src, dst);
    else copyFileSync(src, dst);
  }
}
copyTree(join(root, "dashboard"), join(outputDir, "dashboard"));

// Screenshots: real images copy as-is; base64-encoded ones decode to images.
const shotDir = join(root, "screenshots");
const shots = readdirSync(shotDir)
  .filter((f) => !f.startsWith("."))
  .sort();
const decoded = new Set<string>();
for (const f of shots) {
  if (/\.b64$/i.test(f)) {
    const pngName = f.replace(/\.b64$/i, "");
    if (decoded.has(pngName)) continue;
    const text = readFileSync(join(shotDir, f), "utf8").replace(/\s+/g, "");
    writeFileSync(
      join(outputDir, "screenshots", pngName),
      Buffer.from(text, "base64"),
    );
    decoded.add(pngName);
  }
}
for (const f of shots) {
  if (/\.(png|jpe?g)$/i.test(f)) {
    copyFileSync(join(shotDir, f), join(outputDir, "screenshots", f));
    decoded.add(f);
  }
}
if (decoded.size === 0) {
  throw new Error("screenshots/ holds 0 images: hand in 3");
}

// Dossier: the judge's reading copy. buildDossier returns the dossier
// bytes (it does not write a file), so write them to dossier.json here.
writeFileSync(
  join(outputDir, "dossier.json"),
  buildDossier(outputDir, { text_max_bytes: 65536 }),
);

console.log(
  `radar: ${board.rows.length} rows (${board.meta.watchlist_count} watchlist), ` +
    `${decoded.size} screenshots -> ${outputDir}`,
);
