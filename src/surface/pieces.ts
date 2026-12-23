// Procedural 3D chess pieces for the stage. Each geometry sits on y = 0 with
// +y up and +x forward, sized in cell units (base diameter ~0.72 cell), so a
// uniform scale by the local cell size stands it on any embedded surface.
// createPieceSet() draws them: instanced per (type, ink), each bank paired with
// an outline hull that shares its matrices.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PieceType } from '../engine/games/chess';
import { Ink, outlineMaterial, pieceMaterial } from './chalk';

export const PIECE_TYPES: PieceType[] = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king'];
export type StandType = PieceType | 'stone' | 'segment' | 'head' | 'apple';

type P = [number, number];   // lathe profile point: [radius, height]

const SEGS = 28;
const FOOT: P[] = [[0, 0], [0.33, 0], [0.36, 0.03], [0.36, 0.07], [0.3, 0.11], [0.25, 0.14]];

function arc(cy: number, r: number, from: number, to: number, steps: number, ry = r): P[] {
  const out: P[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + (to - from) * (i / steps);
    out.push([Math.max(0, r * Math.cos(a)), cy + ry * Math.sin(a)]);
  }
  return out;
}

function lathe(profile: P[], segs = SEGS): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

function box(w: number, h: number, d: number, y: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, y, 0);
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

const H = Math.PI / 2;

function pawn(): THREE.BufferGeometry {
  return lathe([
    ...FOOT, [0.17, 0.2], [0.11, 0.42], [0.19, 0.45], [0.19, 0.48], [0.11, 0.5],
    ...arc(0.63, 0.155, -1.0, H, 10),
  ]);
}

function rook(): THREE.BufferGeometry {
  return lathe([
    ...FOOT, [0.21, 0.2], [0.18, 0.56], [0.26, 0.61], [0.26, 0.82], [0.19, 0.82], [0.19, 0.74], [0, 0.74],
  ]);
}

function bishop(): THREE.BufferGeometry {
  return lathe([
    ...FOOT, [0.17, 0.2], [0.1, 0.6], [0.2, 0.63], [0.2, 0.66], [0.11, 0.69],
    ...arc(0.86, 0.15, -0.9, 1.25, 10, 0.2),
    ...arc(1.09, 0.045, -0.6, H, 5),
  ]);
}

function queen(): THREE.BufferGeometry {
  return lathe([
    ...FOOT, [0.19, 0.2], [0.11, 0.78], [0.22, 0.82], [0.22, 0.85], [0.13, 0.88],
    [0.21, 1.08], [0.16, 1.06], [0.07, 1.1],
    ...arc(1.16, 0.065, -0.5, H, 6),
  ]);
}

function king(): THREE.BufferGeometry {
  const bodyGeom = lathe([
    ...FOOT, [0.2, 0.2], [0.12, 0.84], [0.23, 0.88], [0.23, 0.91], [0.14, 0.94],
    [0.2, 1.12], [0.12, 1.16], [0, 1.17],
  ]);
  return merged([bodyGeom, box(0.07, 0.24, 0.07, 1.28), box(0.2, 0.07, 0.07, 1.3)]);
}

function knight(): THREE.BufferGeometry {
  const foot = lathe([...FOOT, [0.22, 0.19], [0.2, 0.23], [0, 0.23]]);
  // side profile, nose toward +x
  const pts: P[] = [
    [-0.17, 0.2], [0.19, 0.2], [0.17, 0.36], [0.08, 0.5], [0.07, 0.58], [0.16, 0.6],
    [0.28, 0.55], [0.32, 0.63], [0.27, 0.74], [0.14, 0.9], [0.09, 1.0], [0.03, 0.93],
    [-0.08, 0.86], [-0.17, 0.7], [-0.2, 0.48],
  ];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = 0.15;
  const head = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 4,
  });
  head.translate(0, 0, -depth / 2);
  const flat = head.index ? head.toNonIndexed() : head;
  if (flat !== head) head.dispose();
  return merged([foot, flat]);
}

// Go stone: a lens, diameter 1 (the stage scales it to 0.92 cell). Low
// segment count: a 19x19 tiling view instances it up to 361 x 25 times.
function stone(): THREE.BufferGeometry {
  return lathe(arc(0.12, 0.5, -H, H, 6, 0.12), 18);
}

// Snake parts: a low pillow per cell, a taller one for the head.
function segment(h: number, r: number): THREE.BufferGeometry {
  return lathe([[0, 0], [r * 0.9, 0], [r, h * 0.35], [r * 0.92, h * 0.75], [r * 0.6, h], [0, h * 1.04]], 14);
}
const head = () => merged([segment(0.62, 0.5), box(0.12, 0.12, 0.62, 0.56)]);
const apple = () => lathe([...arc(0.34, 0.32, -H, H, 10), [0.03, 0.66], [0.03, 0.84], [0, 0.84]], 18);

const BUILD: Record<StandType, () => THREE.BufferGeometry> = {
  pawn, rook, knight, bishop, queen, king, stone, segment: () => segment(0.42, 0.52), head, apple,
};
const cache = new Map<StandType, THREE.BufferGeometry>();

// Outward winding whatever the profile's direction, plus a normal per position
// averaged over coincident vertices, so the outline hull has no gaps at creases.
function finish(g: THREE.BufferGeometry): void {
  const p = g.attributes.position as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let vol = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    vol += a.dot(b.cross(c));
  }
  if (vol < 0) {
    for (const name of ['position', 'normal'] as const) {
      const at = g.attributes[name] as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i += 3) {
        b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2);
        at.setXYZ(i + 1, c.x, c.y, c.z); at.setXYZ(i + 2, b.x, b.y, b.z);
      }
    }
  }
  const bare = new THREE.BufferGeometry();
  bare.setAttribute('position', p.clone());
  const welded = mergeVertices(bare, 1e-3);
  welded.computeVertexNormals();
  const idx = welded.index!, wn = welded.attributes.normal as THREE.BufferAttribute;
  const smooth = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = idx.getX(i);
    smooth[i * 3] = wn.getX(k); smooth[i * 3 + 1] = wn.getY(k); smooth[i * 3 + 2] = wn.getZ(k);
  }
  g.setAttribute('aSmooth', new THREE.BufferAttribute(smooth, 3));
  bare.dispose(); welded.dispose();
  g.computeBoundingSphere();
}

// Shared across stages; never disposed (one small geometry per type).
export function pieceGeometry(type: StandType): THREE.BufferGeometry {
  let g = cache.get(type);
  if (!g) {
    g = BUILD[type]();
    finish(g);
    cache.set(type, g);
  }
  return g;
}

interface Bank<P> { body: THREE.InstancedMesh; line: THREE.InstancedMesh; cap: number; owners: P[]; }

export interface PieceSet<P> {
  group: THREE.Group;
  begin(): void;
  add(type: StandType, ink: Ink, m: THREE.Matrix4, owner: P): void;
  end(): void;
  fade(center: THREE.Vector3, near: number, far: number): void;
  meshes(): THREE.InstancedMesh[];
  ownerOf(mesh: THREE.Object3D, instance: number): P | undefined;
  dispose(): void;
}

export function createPieceSet<P>(grain: THREE.Texture): PieceSet<P> {
  const group = new THREE.Group();
  const banks = new Map<string, Bank<P>>();
  const mats = new Map<Ink, [THREE.ShaderMaterial, THREE.ShaderMaterial]>();
  const matsFor = (ink: Ink) => {
    let m = mats.get(ink);
    if (!m) { m = [pieceMaterial(ink, grain), outlineMaterial(ink)]; mats.set(ink, m); }
    return m;
  };

  function bankFor(key: string, type: StandType, ink: Ink, need: number): Bank<P> {
    const old = banks.get(key);
    if (old && need <= old.cap) return old;
    const cap = Math.max(24, need, old ? old.cap * 2 : 0);
    const [bodyMat, lineMat] = matsFor(ink);
    const body = new THREE.InstancedMesh(pieceGeometry(type), bodyMat, cap);
    const line = new THREE.InstancedMesh(pieceGeometry(type), lineMat, 0);
    if (old) {
      (body.instanceMatrix.array as Float32Array).set(old.body.instanceMatrix.array as Float32Array);
      group.remove(old.body, old.line);
      old.body.dispose(); old.line.dispose();
    }
    line.instanceMatrix = body.instanceMatrix;
    body.frustumCulled = line.frustumCulled = false;
    const next: Bank<P> = { body, line, cap, owners: old?.owners ?? [] };
    banks.set(key, next);
    group.add(body, line);
    return next;
  }

  return {
    group,
    begin() { for (const b of banks.values()) b.owners.length = 0; },
    add(type, ink, m, owner) {
      const key = `${type}:${ink}`;
      const n = banks.get(key)?.owners.length ?? 0;
      const b = bankFor(key, type, ink, n + 1);
      b.body.setMatrixAt(n, m);
      b.owners.push(owner);
    },
    end() {
      for (const b of banks.values()) {
        b.body.count = b.line.count = b.owners.length;
        b.body.visible = b.line.visible = b.owners.length > 0;
        b.body.instanceMatrix.needsUpdate = true;
        b.body.boundingSphere = null;
      }
    },
    fade(center, near, far) {
      for (const pair of mats.values()) for (const m of pair) {
        m.uniforms.uFadeC.value.copy(center);
        m.uniforms.uFade.value.set(near, far);
      }
    },
    meshes: () => [...banks.values()].filter(b => b.owners.length > 0).map(b => b.body),
    ownerOf(mesh, instance) {
      for (const b of banks.values()) if (b.body === mesh) return b.owners[instance];
      return undefined;
    },
    dispose() {
      for (const b of banks.values()) { b.body.dispose(); b.line.dispose(); }
      for (const pair of mats.values()) for (const m of pair) m.dispose();
    },
  };
}

// Matrix standing a piece at o with up = n and its nose toward f. Pieces are
// symmetric across their own nose plane, so mirrored copies need no reflection.
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
export function standMatrix(out: THREE.Matrix4, o: number[], n: number[], f: number[], s: number): THREE.Matrix4 {
  _y.set(n[0], n[1], n[2]).normalize();
  _x.set(f[0], f[1], f[2]);
  _x.addScaledVector(_y, -_x.dot(_y));
  if (_x.lengthSq() < 1e-14) _x.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _x.normalize();
  _z.crossVectors(_x, _y);
  out.makeBasis(_x.multiplyScalar(s), _y.multiplyScalar(s), _z.multiplyScalar(s));
  return out.setPosition(o[0], o[1], o[2]);
}
