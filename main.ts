/*
 * Aurora Sheet — Midnight Curling
 * Entry point (Node 22.18+, TypeScript run as-is, standard library only).
 *
 * Hands the game in: copies game/ and screenshots/ beside this file into
 * the output directory (MAKEFUN_OUTPUT_DIR, else /output in the grader)
 * and writes dossier.json there with the vendored make.fun library, so
 * the judge reads the same summary the scorer rebuilds.
 *
 * Locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
 * Then open out/game/index.html in a desktop browser to play.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const root: string = dirname(fileURLToPath(import.meta.url));
const outDir: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The game must play offline from static files: refuse to hand in a
// bundle whose pages or scripts reach for the network.
const required: string[] = ['index.html', 'style.css', 'curling-core.js', 'game.js'];
for (const name of required) {
  const path = join(root, 'game', name);
  if (!existsSync(path)) {
    console.error(`[aurora-sheet] ERROR: missing game file: game/${name}`);
    process.exit(1);
  }
  const text = readFileSync(path, 'utf8');
  if (/https?:\/\//.test(text) || /\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(text)) {
    console.error(`[aurora-sheet] ERROR: game/${name} references the network; the game must be fully offline`);
    process.exit(1);
  }
}

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

// The bounty's dossier caps: text the judge reads, screenshot count and
// size, and the game tree's file/byte/path limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, caps));

console.log('[aurora-sheet] bundle complete and offline; dossier.json written.');
console.log(`[aurora-sheet] handed in game/ and screenshots/ to ${outDir}`);
