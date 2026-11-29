// Rubik's Cube solver entry (Node 22, standard library only).
// Reads every instance under the input directory (one cube.txt per id),
// solves each with the two-phase solver, and writes solution.txt per id.
// One node budget is shared across the whole set, and the budget counts
// search nodes, never wall time, so two runs write the same bytes.
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Node budget for the whole set (10 cubes): tuned so the run fits the
// 60-second wall budget with margin on one CPU. Measured on this machine:
// initTables ~7s, ~6-7M nodes/s; 100M nodes solves in ~15s, ~22s total.
// A 2x slower grader CPU still lands near ~45s. First solutions alone need
// up to ~1.2M nodes/cube; the rest buys shorter solutions.
const NODE_BUDGET = 100000000;
const MAX_LENGTH = 22;

const ids = readdirSync(I).sort();
let remaining = NODE_BUDGET;
for (const id of ids) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const perCube = Math.max(20000, Math.floor(remaining / (ids.length - ids.indexOf(id))));
  const { moves, nodes } = solve(cube, { maxLength: MAX_LENGTH, nodeBudget: perCube });
  remaining -= nodes;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  console.log(`${id}: ${moves === null ? 'no solution' : moves.length + ' moves'} (${nodes} nodes)`);
}
