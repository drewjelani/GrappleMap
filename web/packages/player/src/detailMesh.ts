// three.js objects for the detail layer (doc/details-format.md "Rendering"): procedural finger
// and thumb capsules for labelled hands, a nose cue on each head (which way the face points), a
// ring on heads in a head-placement label, highlighted feet for hooks and inside/outside labels,
// and glowing contact markers. Geometry comes from @grapplemap/data (`detailOverlay`,
// `handCapsules`, `faceDirection`); this file only fills fixed-size instanced meshes, so a frame
// costs no allocations in three.js and the draw-call count is constant (7).

import {
  type DetailOverlay,
  faceDirection,
  HAND_CAPSULE_COUNT,
  handCapsules,
  Joint,
  PLAYER_COLORS,
  type Pose,
  type Vec3,
} from "@grapplemap/data";
import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";

/** Marker colour, and the colour of whatever belongs to the highlighted label. */
export const DETAIL_COLORS = Object.freeze({ marker: "#ffc400", highlight: "#00d26a", nose: "#202020" });

const MAX_HANDS = 4;
const MAX_CAPSULES = MAX_HANDS * HAND_CAPSULE_COUNT;
const MAX_FEET = 4;
const MAX_MARKERS = 24;

const cylinder = new CylinderGeometry(1, 1, 1, 8, 1, true); // unit height along +y, centred
const sphere = new SphereGeometry(1, 10, 8);
const cone = new ConeGeometry(1, 1, 10); // apex at +y
const ring = new TorusGeometry(1, 0.05, 8, 32); // in the xy plane

const UP = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

function instanced(
  geometry: CylinderGeometry | SphereGeometry | ConeGeometry | TorusGeometry,
  material: MeshLambertMaterial | MeshBasicMaterial,
  n: number,
): InstancedMesh {
  const m = new InstancedMesh(geometry, material, n);
  m.frustumCulled = false;
  m.count = 0;
  return m;
}

export class DetailMesh {
  readonly group = new Group();
  private readonly fingers: InstancedMesh;
  private readonly knuckles: InstancedMesh;
  private readonly noses: InstancedMesh;
  private readonly rings: InstancedMesh;
  private readonly feet: InstancedMesh;
  private readonly markers: InstancedMesh;
  private readonly halos: InstancedMesh;
  private readonly materials: (MeshLambertMaterial | MeshBasicMaterial)[];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly s = new Vector3();
  private readonly colors: { players: Color[]; marker: Color; highlight: Color };

  constructor() {
    this.colors = {
      players: PLAYER_COLORS.map(([r, g, b]) => new Color().setRGB(r, g, b, SRGBColorSpace)),
      marker: new Color(DETAIL_COLORS.marker),
      highlight: new Color(DETAIL_COLORS.highlight),
    };
    const skin = new MeshLambertMaterial();
    const nose = new MeshLambertMaterial({ color: new Color(DETAIL_COLORS.nose) });
    const flat = new MeshBasicMaterial({ transparent: true, opacity: 0.9, depthTest: true });
    const glow = new MeshBasicMaterial({
      transparent: true,
      opacity: 0.25,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const core = new MeshBasicMaterial();
    this.materials = [skin, nose, flat, glow, core];
    this.fingers = instanced(cylinder, skin, MAX_CAPSULES);
    this.knuckles = instanced(sphere, skin, MAX_CAPSULES * 2);
    this.noses = instanced(cone, nose, 2);
    this.rings = instanced(ring, flat, 2);
    this.feet = instanced(cylinder, flat, MAX_FEET);
    this.markers = instanced(sphere, core, MAX_MARKERS);
    this.halos = instanced(sphere, glow, MAX_MARKERS);
    this.halos.renderOrder = 1;
    this.group.add(this.fingers, this.knuckles, this.noses, this.rings, this.feet, this.markers, this.halos);
  }

  /** Place a cylinder instance from `a` to `b` with radius `r`. */
  private capsuleMatrix(a: Readonly<Vec3>, b: Readonly<Vec3>, r: number): Matrix4 {
    this.a.set(a[0], a[1], a[2]);
    this.b.set(b[0], b[1], b[2]);
    this.v.subVectors(this.b, this.a);
    const len = this.v.length();
    if (len < 1e-6) this.q.identity();
    else this.q.setFromUnitVectors(UP, this.v.multiplyScalar(1 / len));
    this.s.set(r, len, r);
    this.a.add(this.b).multiplyScalar(0.5);
    return this.m.compose(this.a, this.q, this.s);
  }

  private sphereMatrix(p: Readonly<Vec3>, r: number): Matrix4 {
    return this.m.makeScale(r, r, r).setPosition(p[0], p[1], p[2]);
  }

  /** Redraw for a shown pose. `markers`: draw the contact markers; `heads`: draw the nose cues. */
  update(pose: Readonly<Pose>, overlay: DetailOverlay, options: { markers: boolean; heads: boolean }): void {
    const { players, marker, highlight } = this.colors;

    // Hands: finger and thumb capsules, with spheres at the joints and tips.
    let c = 0;
    let k = 0;
    for (const h of overlay.hands.slice(0, MAX_HANDS)) {
      const color = h.highlighted ? highlight : (players[h.player] as Color);
      for (const cap of handCapsules(pose[h.player], h.side, h.shape, h.palmToward)) {
        this.fingers.setMatrixAt(c, this.capsuleMatrix(cap.a, cap.b, cap.r));
        this.fingers.setColorAt(c++, color);
        this.knuckles.setMatrixAt(k, this.sphereMatrix(cap.a, cap.r));
        this.knuckles.setColorAt(k++, color);
        this.knuckles.setMatrixAt(k, this.sphereMatrix(cap.b, cap.r));
        this.knuckles.setColorAt(k++, color);
      }
    }
    this.fingers.count = c;
    this.knuckles.count = k;

    // Heads: a nose cone where the face points; a ring around heads in a head-placement label.
    let n = 0;
    if (options.heads)
      for (const p of [0, 1] as const) {
        const head = pose[p][Joint.Head] as Vec3;
        const f = faceDirection(pose[p]);
        const tip: Vec3 = [head[0] + f[0] * 0.13, head[1] + f[1] * 0.13, head[2] + f[2] * 0.13];
        const base: Vec3 = [head[0] + f[0] * 0.08, head[1] + f[1] * 0.08, head[2] + f[2] * 0.08];
        this.capsuleMatrix(base, tip, 0.028);
        this.noses.setMatrixAt(n++, this.m);
      }
    this.noses.count = n;
    let r = 0;
    for (const h of overlay.heads.slice(0, 2)) {
      const head = pose[h.player][Joint.Head] as Vec3;
      const f = faceDirection(pose[h.player]);
      this.v.set(f[0], f[1], f[2]);
      this.q.setFromUnitVectors(Z, this.v);
      this.s.set(0.135, 0.135, 0.135);
      this.a.set(head[0], head[1], head[2]);
      this.rings.setMatrixAt(r, this.m.compose(this.a, this.q, this.s));
      this.rings.setColorAt(r++, h.highlighted ? highlight : marker);
    }
    this.rings.count = r;

    // Feet: a bright sleeve over heel → toe.
    let ft = 0;
    for (const f of overlay.feet.slice(0, MAX_FEET)) {
      const L = f.side === "left";
      const heel = pose[f.player][L ? Joint.LeftHeel : Joint.RightHeel] as Vec3;
      const toe = pose[f.player][L ? Joint.LeftToe : Joint.RightToe] as Vec3;
      this.feet.setMatrixAt(ft, this.capsuleMatrix(heel, toe, 0.038));
      this.feet.setColorAt(ft++, f.highlighted ? highlight : marker);
    }
    this.feet.count = ft;

    // Contact markers: a solid core and an additive halo.
    let mk = 0;
    if (options.markers)
      for (const mark of overlay.markers.slice(0, MAX_MARKERS)) {
        const color = mark.highlighted ? highlight : marker;
        const big = mark.highlighted ? 1.3 : 1;
        this.markers.setMatrixAt(mk, this.sphereMatrix(mark.point, 0.026 * big));
        this.markers.setColorAt(mk, color);
        this.halos.setMatrixAt(mk, this.sphereMatrix(mark.point, 0.05 * big));
        this.halos.setColorAt(mk++, color);
      }
    this.markers.count = mk;
    this.halos.count = mk;

    for (const im of [this.fingers, this.knuckles, this.noses, this.rings, this.feet, this.markers, this.halos]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /** Draw nothing (the layer stays allocated). */
  clear(): void {
    for (const im of [this.fingers, this.knuckles, this.noses, this.rings, this.feet, this.markers, this.halos])
      im.count = 0;
  }

  dispose(): void {
    for (const im of [this.fingers, this.knuckles, this.noses, this.rings, this.feet, this.markers, this.halos])
      im.dispose();
    for (const m of this.materials) m.dispose();
  }
}
