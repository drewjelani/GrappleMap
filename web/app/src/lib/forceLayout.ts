// A small deterministic force-directed layout for the explorer's graph (instead of d3-force):
// pairwise repulsion, springs along edges, a weak pull to the centre, and a cooling step limit.
// Pure: the same input gives the same output. Nodes that already have a position (`initial`)
// start from it, so the picture stays stable while the explored set grows.

export interface Point {
  x: number;
  y: number;
}

/** Node keys: position ids in the app, numbers in tests. */
export type NodeKey = string | number;

export interface LayoutOptions<K extends NodeKey = NodeKey> {
  /** Starting positions for some nodes (e.g. the previous layout). */
  initial?: ReadonlyMap<K, Point>;
  /** Nodes pinned at their `initial` position (or the centre if they have none). */
  fixed?: ReadonlySet<K>;
  iterations?: number;
  /** Preferred edge length. */
  linkDistance?: number;
}

/** Deterministic pseudo-random in [0, 1) from a key (a hash, not a sequence). */
function hash01(key: NodeKey): number {
  let n = 0;
  if (typeof key === "number") n = key;
  else for (let i = 0; i < key.length; i++) n = Math.imul(n ^ key.charCodeAt(i), 0x01000193);
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function forceLayout<K extends NodeKey>(
  nodes: readonly K[],
  edges: readonly { from: K; to: K }[],
  options: LayoutOptions<K> = {},
): Map<K, Point> {
  const { initial, fixed, iterations = 300, linkDistance = 120 } = options;
  const n = nodes.length;
  const index = new Map(nodes.map((id, i) => [id, i]));
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);

  // Start: known positions as given; new nodes near a placed neighbour, or on a spiral.
  const placed = new Array<boolean>(n).fill(false);
  nodes.forEach((id, i) => {
    const p = initial?.get(id);
    if (p) {
      xs[i] = p.x;
      ys[i] = p.y;
      placed[i] = true;
    }
  });
  nodes.forEach((id, i) => {
    if (placed[i]) return;
    const a = hash01(id) * 2 * Math.PI;
    let anchor: number | undefined;
    for (const e of edges) {
      const other = e.from === id ? e.to : e.to === id ? e.from : undefined;
      const j = other === undefined ? undefined : index.get(other);
      if (j !== undefined && placed[j]) {
        anchor = j;
        break;
      }
    }
    const r = anchor === undefined ? linkDistance * Math.sqrt(i + 1) * 0.6 : linkDistance * 0.8;
    xs[i] = (anchor === undefined ? 0 : (xs[anchor] as number)) + r * Math.cos(a);
    ys[i] = (anchor === undefined ? 0 : (ys[anchor] as number)) + r * Math.sin(a);
    placed[i] = true;
  });

  const isFixed = nodes.map((id) => fixed?.has(id) ?? false);
  const links = edges
    .map((e) => [index.get(e.from), index.get(e.to)] as const)
    .filter((l): l is readonly [number, number] => l[0] !== undefined && l[1] !== undefined && l[0] !== l[1]);
  const degree = new Float64Array(n);
  for (const [a, b] of links) {
    degree[a] = (degree[a] as number) + 1;
    degree[b] = (degree[b] as number) + 1;
  }

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const k2 = linkDistance * linkDistance;
  for (let it = 0; it < iterations; it++) {
    const maxStep = linkDistance * 0.3 * (1 - it / iterations) + 0.5;
    fx.fill(0);
    fy.fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let dx = (xs[i] as number) - (xs[j] as number);
        let dy = (ys[i] as number) - (ys[j] as number);
        let d2 = dx * dx + dy * dy;
        if (d2 < 1e-6) {
          // Coincident: separate deterministically.
          dx = hash01(i * 7919 + j) - 0.5;
          dy = hash01(j * 7919 + i) - 0.5;
          d2 = dx * dx + dy * dy;
        }
        // Fruchterman–Reingold repulsion k²/d (times the unit vector).
        const f = k2 / d2;
        fx[i] = (fx[i] as number) + dx * f;
        fy[i] = (fy[i] as number) + dy * f;
        fx[j] = (fx[j] as number) - dx * f;
        fy[j] = (fy[j] as number) - dy * f;
      }
    for (const [a, b] of links) {
      const dx = (xs[b] as number) - (xs[a] as number);
      const dy = (ys[b] as number) - (ys[a] as number);
      const d = Math.sqrt(dx * dx + dy * dy) || 1e-3;
      // Fruchterman–Reingold attraction d²/k, softened for hubs so they don't swallow their neighbours.
      const f = (d / linkDistance) * (1 / Math.sqrt(Math.min(degree[a] as number, degree[b] as number)));
      fx[a] = (fx[a] as number) + dx * f;
      fy[a] = (fy[a] as number) + dy * f;
      fx[b] = (fx[b] as number) - dx * f;
      fy[b] = (fy[b] as number) - dy * f;
    }
    for (let i = 0; i < n; i++) {
      if (isFixed[i]) continue;
      // Gravity toward the origin.
      const gx = (fx[i] as number) - (xs[i] as number) * 0.02;
      const gy = (fy[i] as number) - (ys[i] as number) * 0.02;
      const len = Math.sqrt(gx * gx + gy * gy);
      const s = len > maxStep ? maxStep / len : 1;
      xs[i] = (xs[i] as number) + gx * s;
      ys[i] = (ys[i] as number) + gy * s;
    }
  }

  const out = new Map<K, Point>();
  nodes.forEach((id, i) => {
    out.set(id, { x: xs[i] as number, y: ys[i] as number });
  });
  return out;
}

/**
 * Bounding box of points, padded and grown (around its centre) to at least `minWidth` ×
 * `minHeight`, so a small graph isn't blown up; for an SVG viewBox.
 */
export function bounds(
  points: Iterable<Point>,
  pad: number,
  minWidth = 0,
  minHeight = 0,
): { x: number; y: number; width: number; height: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (minX > maxX) minX = maxX = minY = maxY = 0;
  const width = Math.max(maxX - minX + 2 * pad, minWidth);
  const height = Math.max(maxY - minY + 2 * pad, minHeight);
  return { x: (minX + maxX) / 2 - width / 2, y: (minY + maxY) / 2 - height / 2, width, height };
}
