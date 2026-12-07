// Derby Days — hand-in program for make.fun best-soccer-game-20261207-1600.
//
// What it does: copies game/ and screenshots/ from this repository into the
// output directory and writes /output/dossier.json with buildDossier from the
// kit's vendor/makefun-game.ts. Standard library only; no network, no installs.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The dossier's own caps, from the kit: 160 KiB of source text, at most
// 4 screenshots, and the gate's game limits (993 entries, 48 MiB).
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 4194304 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
} as const;

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function countEntries(dir: string): number {
  let n = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    n++;
    if (entry.isDirectory()) n += countEntries(join(dir, entry.name));
  }
  return n;
}

function totalBytes(dir: string): number {
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) bytes += totalBytes(p);
    else if (entry.isFile()) bytes += statSync(p).size;
  }
  return bytes;
}

function main(): void {
  for (const name of ['game', 'screenshots']) {
    const src = join(repoRoot, name);
    if (!existsSync(src)) throw new Error(`main.ts: ${name}/ is missing from the repository`);
  }
  mkdirSync(outDir, { recursive: true });
  // Copy the playable game and its screenshots verbatim into /output.
  for (const name of ['game', 'screenshots']) {
    cpSync(join(repoRoot, name), join(outDir, name), { recursive: true });
  }
  // Build the dossier from the repository's own files and write it out.
  const dossier = buildDossier(repoRoot, CAPS);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  const gameBytes = totalBytes(join(outDir, 'game'));
  const shotNames = readdirSync(join(outDir, 'screenshots')).sort();
  console.log(`Derby Days handed in: game/ ${countEntries(join(outDir, 'game'))} entries, ${gameBytes} bytes; ` +
    `${shotNames.length} screenshots (${shotNames.join(', ')}); ` +
    `dossier.json ${dossier.length} bytes; output ${outDir}`);
}

main();
