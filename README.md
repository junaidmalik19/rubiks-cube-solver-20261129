[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/junaidmalik19/rubiks-cube-solver-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/junaidmalik19/rubiks-cube-solver-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
# Rubik's Cube solver — make.fun entry, 29 November 2026

A two-phase (Kociemba) Rubik's Cube solver in Node 22, standard library only.
It answers all 10 cubes of a set in one run, as short as it can within a
fixed, deterministic node budget.

## How it works

- `cube.mjs` — the cube model: 18 moves, facelet parsing (Kociemba order
  U/R/F/D/L/B), move application.
- `twophase.mjs` — the solver. Phase 1 drives the cube into the subgroup
  `<U, D, R2, F2, L2, B2>` (twist, flip and slice coordinates, with pruning
  tables built by BFS), phase 2 finishes it inside the subgroup
  (URFtoDLF, URtoDF and slice-permutation coordinates, with pruning tables).
  Unlike the house baseline, which stops at its first solution of at most 22
  moves, this solver keeps searching after its first solution for shorter
  ones until the node budget is spent.
- `main.ts` — the entry point. Reads every instance under
  `$MAKEFUN_INPUT_DIR/<id>/cube.txt`, solves each, and writes
  `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (moves separated by spaces, e.g.
  `U R' F2`), creating the output directories itself.

## Budget and determinism

One node budget is shared across the whole set (100,000,000 nodes). The
budget counts search nodes, never wall time, so two runs write the same
bytes. Measured on the build machine: about 30 s wall for a full set
(initTables ~7 s + solving), inside the 60 s wall budget with margin.

## Practice-set score (kit's practice set, 29 Nov 2026)

All 10 cubes solved. Lengths: 16, 21, 20, 21, 19, 20, 20, 19, 20, 21
(par 14–16). Score **6,538 / 10,000** by the kit's formula
(200 + 800 × min(1, par/moves)² per cube), against the house baseline
(two-phase 1.0.0, first solution) at **5,702 / 10,000**.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

No network access, no dependencies beyond Node 22.
