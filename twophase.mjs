// Two-phase solver (Herbert Kociemba's algorithm), written for this entry.
// Phase 1 drives the cube into the subgroup <U, D, R2, F2, L2, B2> (all
// corners and edges oriented, slice edges in the slice); phase 2 solves
// inside that subgroup. Coordinates, move tables and pruning tables are all
// built here from the cube model by probing, and the search is iterative
// deepening with a node budget (deterministic: it counts nodes, never time).
// Unlike a first-solution solver, this keeps searching after its first
// solution for shorter ones until the node budget is spent.
import { Cube } from './cube.mjs';

// ---- small combinatorics ----
const fact = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) { s *= n - i; s /= i + 1; }
  return s;
}
// Rank of a k-subset (positions, ascending) in colex order: sum C(p_i, i+1).
function combRank(positions) {
  let r = 0;
  for (let i = 0; i < positions.length; i++) r += cnk(positions[i], i + 1);
  return r;
}
// Inverse: positions of the k-subset with colex rank r (n positions total).
function combUnrank(r, k, n) {
  const out = [];
  let x = k;
  for (let p = n - 1; p >= 0 && x > 0; p--) {
    const c = cnk(p, x);
    if (r >= c) { r -= c; out.push(p); x--; }
  }
  return out.reverse();
}
// Lehmer rank of `order` (a permutation of 0..k-1).
function lehmerRank(order) {
  const k = order.length;
  let r = 0;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let j = i + 1; j < k; j++) if (order[j] < order[i]) smaller++;
    r += smaller * fact[k - 1 - i];
  }
  return r;
}
function lehmerUnrank(r, k) {
  const avail = Array.from({ length: k }, (_, i) => i);
  const out = [];
  for (let i = 0; i < k; i++) {
    const f = fact[k - 1 - i];
    const d = (r / f) | 0;
    r %= f;
    out.push(avail.splice(d, 1)[0]);
  }
  return out;
}

// ---- coordinates (each a bijection cube -> int) ----
// twist: corner orientation as a base-3 number of co[0..6].
const twistOf = (c) => { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; };
// flip: edge orientation as a base-2 number of eo[0..10].
const flipOf = (c) => { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i]; return v; };
// Generic permutation coordinate: the positions of `items` (cubie ids) among
// all positions, encoded as combRank * fact(k) + lehmerRank(order).
function permCoord(pos, items) {
  const n = pos.length, k = items.length;
  const positions = [];
  const order = [];
  for (let p = 0; p < n; p++) {
    const idx = items.indexOf(pos[p]);
    if (idx >= 0) { positions.push(p); order.push(idx); }
  }
  return combRank(positions) * fact[k] + lehmerRank(order);
}
function permCoordSet(n, items, value) {
  const k = items.length;
  const comb = (value / fact[k]) | 0;
  const positions = combUnrank(comb, k, n);
  const order = lehmerUnrank(value % fact[k], k);
  const pos = new Array(n).fill(-1);
  for (let i = 0; i < k; i++) pos[positions[i]] = items[order[i]];
  return pos;
}
// FRtoBR: the 4 slice edges (8..11) among the 12 edge positions: 11880 values.
const frToBrOf = (c) => permCoord(c.ep, [8, 9, 10, 11]);
// URFtoDLF: corners 0..5 among the 8 corner positions: 20160 values.
const urfToDlfOf = (c) => permCoord(c.cp, [0, 1, 2, 3, 4, 5]);
// URtoDF: edges 0..5 among the 8 non-slice positions (0..7): 20160 values.
const urToDfOf = (c) => permCoord(c.ep.slice(0, 8), [0, 1, 2, 3, 4, 5]);
// Slice choice: which 4 of the 12 edge positions hold slice edges: 0..494.
const sliceOf = (c) => (frToBrOf(c) / 24) | 0;

// Coordinate setters (probe cubes for building move tables).
function cubeWithTwist(v) {
  const c = new Cube();
  let parity = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; parity += c.co[i]; v = (v / 3) | 0; }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
}
function cubeWithFlip(v) {
  const c = new Cube();
  let parity = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; parity += c.eo[i]; v = (v / 2) | 0; }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
}
// Fill the -1 slots of a partial permutation with `spares` (in order), then
// make the permutation even by swapping the two spare items if needed.
// Swapping spares never moves a tracked cubie, so the coordinate is kept.
function completePerm(partial, spares) {
  const arr = partial.slice();
  let s = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] === -1) arr[i] = spares[s++];
  let inv = 0;
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inv++;
  if (inv % 2 === 1) {
    const ia = arr.indexOf(spares[0]), ib = arr.indexOf(spares[1]);
    const t = arr[ia]; arr[ia] = arr[ib]; arr[ib] = t;
  }
  return arr;
}
function cubeWithEp(pos, spares) {
  const c = new Cube();
  c.ep = completePerm(pos, spares);
  return c;
}
function cubeWithCp(pos, spares) {
  const c = new Cube();
  c.cp = completePerm(pos, spares);
  return c;
}

// ---- tables ----
const N_TWIST = 2187, N_FLIP = 2048, N_FR = 11880, N_URF = 20160, N_URDF = 20160;
const N_SLICE = 495, N_PERM24 = 24, N_PARITY = 2;
const T = {};
let tablesReady = false;

function buildMoveTable(size, setter, getter) {
  const table = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    const probe = setter(i);
    for (let m = 0; m < 18; m++) {
      const moved = probe.clone().turn(m);
      table[i * 18 + m] = getter(moved);
    }
  }
  return table;
}
// The solved slice combination: slice edges FR, FL, BL, BR in positions
// 8, 9, 10, 11. Its colex rank is C(8,1)+C(9,2)+C(10,3)+C(11,4) = 494,
// so phase 1 drives the slice coordinate to 494, not 0.
const SOLVED_SLICE = 494;

function buildPruning(size, moves, next, goal = 0) {
  const table = new Uint8Array(size).fill(255);
  table[goal] = 0;
  let frontier = [goal];
  let depth = 0;
  while (frontier.length > 0) {
    const nxt = [];
    for (const i of frontier) {
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) { table[j] = depth + 1; nxt.push(j); }
      }
    }
    frontier = nxt;
    depth++;
  }
  return table;
}

export function initTables() {
  if (tablesReady) return;
  // Move tables, built by probing the cube model.
  T.twist = buildMoveTable(N_TWIST, cubeWithTwist, twistOf);
  T.flip = buildMoveTable(N_FLIP, cubeWithFlip, flipOf);
  T.fr = buildMoveTable(N_FR, (v) => cubeWithEp(permCoordSet(12, [8, 9, 10, 11], v), [0, 1]), frToBrOf);
  T.urf = buildMoveTable(N_URF, (v) => cubeWithCp(permCoordSet(8, [0, 1, 2, 3, 4, 5], v), [6, 7]), urfToDlfOf);
  T.urdf = buildMoveTable(N_URDF, (v) => {
    const pos8 = permCoordSet(8, [0, 1, 2, 3, 4, 5], v);
    const ep = completePerm(pos8, [6, 7]).concat([8, 9, 10, 11]);
    const c = new Cube();
    c.ep = ep;
    return c;
  }, urToDfOf);
  // Slice-only move table (slice choice after a move depends only on the old choice).
  T.slice = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    const probe = cubeWithEp(permCoordSet(12, [8, 9, 10, 11], s * 24), [0, 1]);
    for (let m = 0; m < 18; m++) T.slice[s * 18 + m] = sliceOf(probe.clone().turn(m));
  }
  const all18 = Array.from({ length: 18 }, (_, i) => i);
  // Phase-1 pruning: (flip, slice) and (twist, slice). The goal state is
  // flip/twist 0 with the slice solved (combination 494), so BFS starts there.
  T.pFlip = buildPruning(N_FLIP * N_SLICE, all18, (i, m) =>
    T.flip[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + T.slice[(i % N_SLICE) * 18 + m], SOLVED_SLICE);
  T.pTwist = buildPruning(N_TWIST * N_SLICE, all18, (i, m) =>
    T.twist[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + T.slice[(i % N_SLICE) * 18 + m], SOLVED_SLICE);
  // Phase-2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
  const M2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
  // Phase-2 pruning: (coord, slice-perm, parity). Slice perm after a phase-2
  // move: the slice stays in place (combination 494), only its permutation
  // (0..23) changes, so the move-table row is the full coordinate 494*24+perm.
  const permAfter = (perm, m) => T.fr[(SOLVED_SLICE * 24 + perm) * 18 + m] % 24;
  const parityAfter = (p, m) => (m % 3 === 1 ? p : p ^ 1);
  T.pUrdf = buildPruning(N_URDF * N_PERM24 * N_PARITY, M2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % N_PERM24;
    const coord = ((i / 2 / N_PERM24) | 0);
    return (T.urdf[coord * 18 + m] * N_PERM24 + permAfter(perm, m)) * 2 + parityAfter(parity, m);
  });
  T.pUrf = buildPruning(N_URF * N_PERM24 * N_PARITY, M2, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % N_PERM24;
    const coord = ((i / 2 / N_PERM24) | 0);
    return (T.urf[coord * 18 + m] * N_PERM24 + permAfter(perm, m)) * 2 + parityAfter(parity, m);
  });
  tablesReady = true;
}

const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// Moves allowed after a move of face `last` (6 = none): no same face twice,
// opposite faces only in the order U-then-D, R-then-L, F-then-B.
function nextMoves(last, moves2) {
  const out = [];
  const faces = moves2 ? [0, 1, 2, 4, 7, 9, 10, 11, 13, 16].map((m) => (m / 3) | 0) : [0, 1, 2, 3, 4, 5];
  const seen = new Set();
  for (const f of faces) {
    if (seen.has(f)) continue;
    seen.add(f);
    if (last !== 6 && (f === last || f === last - 3)) continue;
    if (moves2) {
      for (const m of [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]) if (((m / 3) | 0) === f) out.push(m);
    } else {
      out.push(f * 3, f * 3 + 1, f * 3 + 2);
    }
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(last, false));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(last, true));
const IN_M2 = new Uint8Array(18);
for (const m of [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]) IN_M2[m] = 1;

/**
 * Solve one cube. Keeps searching after its first solution for shorter ones
 * until `nodeBudget` search nodes are spent. Returns {moves, nodes} with
 * moves the shortest move list found (null when none fits maxLength).
 * Deterministic: the budget counts nodes, never wall time.
 */
export function solve(cube, { maxLength = 22, nodeBudget = 200000, first = false } = {}) {
  initTables();
  const flip0 = flipOf(cube), twist0 = twistOf(cube);
  const slice0 = sliceOf(cube);
  const parity0 = cornerParity(cube);
  const urf0 = urfToDlfOf(cube);
  const urdf0 = urToDfOf(cube);
  const fr0 = frToBrOf(cube);
  const perm0 = fr0 % 24;

  const path = new Int8Array(64);
  let best = null, bestLen = maxLength + 1, spent = 0, stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.pFlip[flip * N_SLICE + slice], T.pTwist[twist * N_SLICE + slice]);
  const dist2 = (urdf, urf, perm, parity) =>
    Math.max(T.pUrdf[(urdf * N_PERM24 + perm) * 2 + parity], T.pUrf[(urf * N_PERM24 + perm) * 2 + parity]);

  function phase2(depth, togo, urdf, urf, perm, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urdf, urf, perm, parity) === 0;
    if (dist2(urdf, urf, perm, parity) > togo) return false;
    for (const m of NEXT2[last]) {
      path[depth] = m;
      const np = T.fr[(SOLVED_SLICE * 24 + perm) * 18 + m] % 24;
      if (phase2(depth + 1, togo - 1, T.urdf[urdf * 18 + m], T.urf[urf * 18 + m], np,
                 m % 3 === 1 ? parity : parity ^ 1, (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urf = urf0, fr = fr0, parity = parity0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urf = T.urf[urf * 18 + m];
      fr = T.fr[fr * 18 + m];
      parity = m % 3 === 1 ? parity : parity ^ 1;
    }
    // URtoDF after phase 1: recompute from the phase-1 moves on a probe cube.
    const probe = cube.clone();
    for (let i = 0; i < d1; i++) probe.turn(path[i]);
    const urdf = urToDfOf(probe);
    const perm = fr % 24;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urdf, urf, perm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urdf, urf, perm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_M2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    for (const m of NEXT1[last]) {
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m],
             T.slice[slice * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}
