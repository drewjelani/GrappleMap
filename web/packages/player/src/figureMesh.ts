// three.js objects for the two stick figures of a pose. Geometry and colours come from
// @grapplemap/data (FIGURE_SEGMENTS, JOINT_RADII, PLAYER_COLORS); this file only builds and
// updates buffers. One `FigureMesh` = both players; `update(pose)` rewrites vertex data in
// place, so animating costs no allocations in three.js and no React renders.

import { FIGURE_SEGMENTS, JOINT_COUNT, JOINT_RADII, PLAYER_COLORS, type Pose, type Vec3 } from "@grapplemap/data";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  SRGBColorSpace,
} from "three";

/** Faces around each limb cylinder (the legacy renderer uses 16). */
const FACES = 16;
const RING = FACES + 1; // first and last vertex coincide (separate normals/uv seam)

const VISIBLE = FIGURE_SEGMENTS.filter((s) => s.visible);
/** Each visible segment is two tapered halves: from -> middle -> to. */
const HALVES = VISIBLE.length * 2;

function buildTubeIndex(): BufferAttribute {
  const idx: number[] = [];
  for (let h = 0; h < HALVES; h++) {
    const base = h * RING * 2;
    for (let i = 0; i < FACES; i++) {
      const a = base + i;
      const b = base + i + 1;
      const c = base + RING + i;
      const d = base + RING + i + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return new BufferAttribute(new Uint16Array(idx), 1);
}

const tubeIndex = buildTubeIndex();
const sphereGeometry = new SphereGeometry(1, 16, 12);

class PlayerMesh {
  readonly tubes: Mesh;
  readonly joints: InstancedMesh;
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly matrix = new Matrix4();

  constructor(material: MeshLambertMaterial) {
    const geometry = new BufferGeometry();
    this.positions = new Float32Array(HALVES * RING * 2 * 3);
    this.normals = new Float32Array(HALVES * RING * 2 * 3);
    geometry.setAttribute("position", new BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(this.normals, 3));
    geometry.setIndex(tubeIndex);
    this.tubes = new Mesh(geometry, material);
    this.tubes.frustumCulled = false;
    this.joints = new InstancedMesh(sphereGeometry, material, JOINT_COUNT);
    this.joints.frustumCulled = false;
  }

  /** Joints drawn with zero size, with the segments ending there (see `FigureMesh.hideJoints`). */
  hidden: ReadonlySet<number> = new Set();

  update(player: readonly Vec3[]): void {
    let h = 0;
    for (const s of VISIBLE) {
      const from = player[s.from] as Vec3;
      const to = player[s.to] as Vec3;
      const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
      const gone = this.hidden.has(s.from) || this.hidden.has(s.to);
      const rFrom = gone ? 0 : (JOINT_RADII[s.from] ?? 0);
      const rTo = gone ? 0 : (JOINT_RADII[s.to] ?? 0);
      const rMid = gone ? 0 : s.midRadius;
      this.writeHalf(h++, from, mid, rFrom, rMid);
      this.writeHalf(h++, mid, to, rMid, rTo);
    }
    const geo = this.tubes.geometry;
    (geo.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (geo.getAttribute("normal") as BufferAttribute).needsUpdate = true;

    for (let j = 0; j < JOINT_COUNT; j++) {
      const p = player[j] as Vec3;
      const r = this.hidden.has(j) ? 0 : (JOINT_RADII[j] ?? 0);
      this.matrix.makeScale(r, r, r).setPosition(p[0], p[1], p[2]);
      this.joints.setMatrixAt(j, this.matrix);
    }
    this.joints.instanceMatrix.needsUpdate = true;
  }

  private writeHalf(h: number, from: Vec3, to: Vec3, r0: number, r1: number): void {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dz = to[2] - from[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const uz = dz / len;
    // Any unit vector perpendicular to the axis, then the third via a cross product.
    let ax: number;
    let ay: number;
    let az: number;
    if (Math.abs(ux) < 0.9) {
      // cross(u, x̂)
      ax = 0;
      ay = uz;
      az = -uy;
    } else {
      // cross(u, ŷ)
      ax = -uz;
      ay = 0;
      az = ux;
    }
    const al = Math.hypot(ax, ay, az);
    ax /= al;
    ay /= al;
    az /= al;
    const bx = uy * az - uz * ay;
    const by = uz * ax - ux * az;
    const bz = ux * ay - uy * ax;
    // Tilt the normals for the taper: slope = (r0 - r1) / len along the axis.
    const slope = (r0 - r1) / len;
    const nScale = 1 / Math.sqrt(1 + slope * slope);
    const pos = this.positions;
    const nor = this.normals;
    const base = h * RING * 2 * 3;
    for (let i = 0; i < RING; i++) {
      const t = (i / FACES) * Math.PI * 2;
      const s = Math.sin(t);
      const c = Math.cos(t);
      const rx = ax * s + bx * c;
      const ry = ay * s + by * c;
      const rz = az * s + bz * c;
      const nx = (rx + ux * slope) * nScale;
      const ny = (ry + uy * slope) * nScale;
      const nz = (rz + uz * slope) * nScale;
      let o = base + i * 3;
      pos[o] = from[0] + rx * r0;
      pos[o + 1] = from[1] + ry * r0;
      pos[o + 2] = from[2] + rz * r0;
      nor[o] = nx;
      nor[o + 1] = ny;
      nor[o + 2] = nz;
      o = base + (RING + i) * 3;
      pos[o] = to[0] + rx * r1;
      pos[o + 1] = to[1] + ry * r1;
      pos[o + 2] = to[2] + rz * r1;
      nor[o] = nx;
      nor[o + 1] = ny;
      nor[o + 2] = nz;
    }
  }

  dispose(): void {
    this.tubes.geometry.dispose();
    this.joints.dispose();
  }
}

/** Both players of a pose as one three.js Group. Call `dispose()` when done. */
export class FigureMesh {
  readonly group = new Group();
  private readonly players: [PlayerMesh, PlayerMesh];
  private readonly materials: MeshLambertMaterial[];

  constructor(pose: Pose) {
    this.materials = PLAYER_COLORS.map(
      ([r, g, b]) => new MeshLambertMaterial({ color: new Color().setRGB(r, g, b, SRGBColorSpace) }),
    );
    this.players = [
      new PlayerMesh(this.materials[0] as MeshLambertMaterial),
      new PlayerMesh(this.materials[1] as MeshLambertMaterial),
    ];
    for (const p of this.players) this.group.add(p.tubes, p.joints);
    this.update(pose);
  }

  update(pose: Pose): void {
    this.players[0].update(pose[0]);
    this.players[1].update(pose[1]);
  }

  /**
   * Don't draw these joints of a player, nor the segments ending at them (until changed; takes
   * effect at the next `update`). The detail layer hides a hand's Fingers joint when it draws
   * real fingers there.
   */
  hideJoints(player: 0 | 1, joints: ReadonlySet<number>): void {
    this.players[player].hidden = joints;
  }

  dispose(): void {
    for (const p of this.players) p.dispose();
    for (const m of this.materials) m.dispose();
  }
}
