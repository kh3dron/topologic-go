// Stage model for square boards with glued edges. Position 0 is the board,
// 0..1 the tiling spreading out from it, 1..2 the whole tiling wrapping down
// onto the folded surface (cover.ts). One mover walks the plane in a straight
// line; it, its chalk trail and every piece are drawn in all copies, so the
// same line can be followed from the tiling onto the surface.

import * as THREE from 'three';
import { boardPoint, buildTile, coverPoint, planeToBoard, Tile, tileMapAt, tileSolidity } from './cover';
import { CHALK, lineMaterial, sheetMaterial } from './chalk';
import { shearFlat, V3 } from './embed';
import type { Model, MoverSpec, PieceSpec, QuotientBoard, Stop } from './model';
import { createPieceSet, standMatrix } from './pieces';
import { EDGES, EdgeName } from './plan';
import { edgeLabels, PAIR_COLORS } from './polygon';
import { paintEdges } from './texture';

const GRID = 84;            // board mesh resolution per side
const SEGS = 16;            // copy mesh resolution per side
const EDGE_SEGS = 72;
const TEX = 2048;
const TRAIL_TEX = 512;
const TRAIL_STEPS = 26;
const PIECE = 0.92;

interface Walker {
  hist: [number, number][];     // plane cells, newest first; hist[0] is the step target
  stepT: number; runLeft: number; pauseLeft: number;
  dir: [number, number];
}

const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
const onEdge = (e: EdgeName, s: number): [number, number] =>
  e === 'left' ? [0, s] : e === 'right' ? [1, s] : e === 'top' ? [s, 0] : [s, 1];

function gridIndex(segs: number, base = 0, out: number[] = []): number[] {
  for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
    const a = base + j * (segs + 1) + i, b = a + 1, c = a + segs + 1;
    out.push(a, c, b, b, c, c + 1);
  }
  return out;
}

export function createQuotientModel(b: QuotientBoard, grain: THREE.Texture, small: boolean): Model {
  const { plan, topo, size: n } = b;
  const group = new THREE.Group();
  const glued = Object.values(plan.edges).some(e => e.kind !== 'wall');
  const stops: Stop[] = [{ id: 'board', label: 'Board', hold: 1.4, travel: 0 }];
  if (glued) {
    stops.push({ id: 'tiling', label: 'Tiling', hold: 2.2, travel: 1.8 });
    stops.push({ id: 'surface', label: 'Surface', hold: 5, travel: 6 });
  }

  // ---- textures ----
  const paper = document.createElement('canvas');
  paper.width = paper.height = small || b.live ? TEX / 2 : TEX;
  const paperCtx = paper.getContext('2d')!;
  const paperTex = new THREE.CanvasTexture(paper);
  paperTex.anisotropy = 8;
  const trail = document.createElement('canvas');
  trail.width = trail.height = b.mover ? TRAIL_TEX : 1;
  const trailCtx = trail.getContext('2d')!;
  const trailTex = new THREE.CanvasTexture(trail);

  // ---- the board ----
  const verts = (GRID + 1) ** 2;
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  for (let j = 0, k = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++, k++) {
    uvs[k * 2] = i / GRID; uvs[k * 2 + 1] = 1 - j / GRID;
  }
  geom.setIndex(gridIndex(GRID));
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const mat = sheetMaterial(paperTex, trailTex, grain, false);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.frustumCulled = false;
  group.add(mesh);

  // ---- the copies ----
  // enough tiles to run past the fade distance; strips reach further along their one axis
  const reach = small ? 2 : 4;
  const span = (period: number | null, extent = 1) => period !== null ? reach : extent - 1;
  const strip = (topo.periodX === null) !== (topo.periodY === null);
  const nr = span(topo.periodY, topo.extentY) + (strip && topo.periodY ? 3 : 0);
  const nc = span(topo.periodX, topo.extentX) + (strip && topo.periodX ? 3 : 0);
  const tiles: Tile[] = [];
  for (let r = -nr; r <= nr; r++) for (let c = -nc; c <= nc; c++) {
    if (!r && !c) continue;
    const t = buildTile(topo, plan, r, c);
    if (t) tiles.push(t);
  }
  const per = (SEGS + 1) ** 2;
  const copyGeom = new THREE.BufferGeometry();
  const copyPos = new Float32Array(tiles.length * per * 3);
  const copyUv = new Float32Array(tiles.length * per * 2);
  const copyTile = new Float32Array(tiles.length * per * 2);   // x: solidity, y: distance from the board
  const copyIndex: number[] = [];
  tiles.forEach((t, ti) => {
    gridIndex(SEGS, ti * per, copyIndex);
    for (let j = 0, k = ti * per; j <= SEGS; j++) for (let i = 0; i <= SEGS; i++, k++) {
      const u = i / SEGS, v = j / SEGS;
      copyUv[k * 2] = u; copyUv[k * 2 + 1] = 1 - v;
      const p = coverPoint(plan, t, u, v, 0);
      copyTile[k * 2] = 1;
      copyTile[k * 2 + 1] = Math.hypot(Math.max(0, Math.abs(p[0]) - 1), Math.max(0, Math.abs(p[2]) - 1));
    }
  });
  copyGeom.setIndex(copyIndex);
  copyGeom.setAttribute('position', new THREE.BufferAttribute(copyPos, 3));
  copyGeom.setAttribute('uv', new THREE.BufferAttribute(copyUv, 2));
  copyGeom.setAttribute('aTile', new THREE.BufferAttribute(copyTile, 2));
  const copyMat = sheetMaterial(paperTex, trailTex, grain, true);
  const copyMesh = new THREE.Mesh(copyGeom, copyMat);
  copyMesh.frustumCulled = false;
  group.add(copyMesh);
  const FAR = 7;            // reveal distance that covers the whole fade range

  // ---- pieces ----
  const standing = createPieceSet<PieceSpec>(grain);
  const moving = createPieceSet<PieceSpec>(grain);
  group.add(standing.group, moving.group);
  let list: PieceSpec[] = [];
  const M = new THREE.Matrix4();
  const EPS = 0.004;

  function place(set: typeof standing, pc: PieceSpec, tile: Tile | null, t: number, grow: number): void {
    const u = pc.col / n, v = pc.row / n;
    const at = tile ? (a: number, c: number) => coverPoint(plan, tile, a, c, t) : (a: number, c: number) => boardPoint(plan, a, c, t);
    const p = at(u, v), pu = at(u + EPS, v), pv = at(u, v + EPS);
    const du = [pu[0] - p[0], pu[1] - p[1], pu[2] - p[2]], dv = [pv[0] - p[0], pv[1] - p[1], pv[2] - p[2]];
    // mirrored tiles are seen from behind; their pieces stand on that side
    const side = tile ? tile.det : 1;
    const up = [
      (dv[1] * du[2] - dv[2] * du[1]) * side, (dv[2] * du[0] - dv[0] * du[2]) * side, (dv[0] * du[1] - dv[1] * du[0]) * side,
    ];
    if (Math.hypot(up[0], up[1], up[2]) < 1e-12) return;
    const lu = Math.hypot(du[0], du[1], du[2]) / EPS / n, lv = Math.hypot(dv[0], dv[1], dv[2]) / EPS / n;
    const cell = Math.min(Math.sqrt(lu * lv), 1.5 * Math.min(lu, lv), (1.55 * radius) / n);
    const nose = pc.ink === 'white' ? -1 : 1;
    set.add(pc.type, pc.ink, standMatrix(M, p, up, [dv[0] * nose, dv[1] * nose, dv[2] * nose], cell * PIECE * grow), pc);
  }

  function placeAll(set: typeof standing, specs: PieceSpec[], t: number, front: number, near: number): void {
    set.begin();
    for (const pc of specs) place(set, pc, null, t, 1);
    if (front > 0) for (const tile of tiles) {
      if (tile.ring > near) continue;
      const solid = tileSolidity(tile, t);
      if (solid <= 0.02) continue;
      for (const pc of specs) {
        const q = coverPoint(plan, tile, pc.col / n, pc.row / n, 0);
        const d = Math.hypot(Math.max(0, Math.abs(q[0]) - 1), Math.max(0, Math.abs(q[2]) - 1));
        const grow = Math.min(solid, 1 - smooth((d - front + 0.8) / 0.8));
        if (grow > 0.03) place(set, pc, tile, t, grow);
      }
    }
    set.end();
  }

  // ---- edges ----
  const labels = edgeLabels(plan);
  const colorOf = (e: EdgeName): string => {
    const k = plan.edges[e].kind;
    if (k === 'wall') return CHALK.white;
    if (k === 'mirror') return CHALK.blue;
    const l = labels.find(x => x.edge === e);
    return l ? PAIR_COLORS[l.pair % PAIR_COLORS.length] : CHALK.white;
  };
  const tubes = EDGES.map(e => {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), lineMaterial(colorOf(e)));
    m.frustumCulled = false;
    group.add(m);
    return { e, m };
  });

  // a, b beside the edges of the flat board
  const signs = EDGES.filter(e => plan.edges[e].kind !== 'wall').map(e => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = colorOf(e);
    ctx.font = 'italic 92px "STIX Two Text", "Iowan Old Style", Palatino, Georgia, serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const l = labels.find(x => x.edge === e);
    ctx.fillText(l ? 'abcd'[l.pair] : 'm', 64, 60);
    const tex = new THREE.CanvasTexture(c);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.setScalar(0.3);
    group.add(s);
    return { e, s, tex };
  });

  // ---- mover ----
  let seed = (0x9e3779b9 ^ (topo.id.length * 7919 + topo.id.charCodeAt(0))) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const mover: MoverSpec | null = b.mover ?? null;
  const tail = mover?.tail?.length ?? 0;
  let walker: Walker | null = null;
  const trailPath: [number, number][] = [];
  if (mover) {
    const mid = Math.floor(n / 2);
    let start: [number, number] = [mid, mid];
    for (const [r, c] of [[mid, mid - 1], [mid - 1, mid], [mid, mid], [mid - 1, mid - 1], [mid - 2, mid - 2]]) {
      if (mover.free(r, c)) { start = [r, c]; break; }
    }
    walker = { hist: Array.from({ length: tail + 2 }, () => [...start] as [number, number]), stepT: 1, runLeft: 0, dir: mover.dirs[0], pauseLeft: 0.6 };
    trailPath.push(start);
  }

  function planRun(w: Walker, spec: MoverSpec): void {
    const dirs = spec.dirs.map(d => ({ d, k: rnd() - (tail ? 0 : Math.abs(d[1])) })).sort((a, c) => a.k - c.k).map(x => x.d);
    const [R, C] = w.hist[0];
    const want = tail ? 2 + Math.floor(rnd() * 6) : 5 + Math.floor(rnd() * 7);
    for (const d of dirs) {
      if (tail && d[0] === -w.dir[0] && d[1] === -w.dir[1]) continue;
      let k = 0;
      while (k < want) {
        const p = topo.project(R + d[0] * (k + 1), C + d[1] * (k + 1), n);
        if (!p || !spec.free(p[0], p[1])) break;
        k++;
      }
      if (k >= 2) { w.dir = d; w.runLeft = k; return; }
    }
  }

  function advance(dt: number): void {
    if (!walker || !mover) return;
    const w = walker;
    for (let left = dt, guard = 0; left > 0 && guard < 60; guard++) {
      if (w.stepT < 1) {
        const use = Math.min((1 - w.stepT) * mover.step, left);
        w.stepT += use / mover.step; left -= use;
        if (w.stepT > 0.9999) w.stepT = 1;
      } else if (w.pauseLeft > 0) {
        const use = Math.min(w.pauseLeft, left);
        w.pauseLeft -= use; left -= use;
      } else {
        if (w.runLeft <= 0) { planRun(w, mover); if (w.runLeft <= 0) { w.pauseLeft = 0.5; continue; } }
        const next: [number, number] = [w.hist[0][0] + w.dir[0], w.hist[0][1] + w.dir[1]];
        w.hist.unshift(next); w.hist.length = tail + 2;
        trailPath.unshift(next); trailPath.length = Math.min(trailPath.length, TRAIL_STEPS);
        w.stepT = 0;
        if (--w.runLeft === 0) w.pauseLeft = mover.pause;
      }
    }
  }

  // Plane position (cell units, centres at +0.5) -> board position.
  function fold(y: number, x: number): [number, number] | null {
    const m = tileMapAt(topo, Math.floor(y / n), Math.floor(x / n));
    if (!m) return null;
    const [r, c] = planeToBoard(m, y / n, x / n);
    return [r * n, c * n];
  }

  function moverSpecs(): PieceSpec[] {
    if (!walker || !mover) return [];
    const out: PieceSpec[] = [];
    for (let i = 0; i <= tail; i++) {
      const s = tail ? walker.stepT : smooth(walker.stepT);
      const a = walker.hist[i + 1], c = walker.hist[i];
      const p = fold(a[0] + (c[0] - a[0]) * s + 0.5, a[1] + (c[1] - a[1]) * s + 0.5);
      if (p) out.push({ row: p[0], col: p[1], type: i ? mover.tail!.type : mover.type, ink: mover.ink });
    }
    return out;
  }

  function drawTrail(): void {
    if (!walker || tail) return;
    const px = TRAIL_TEX, k = px / n, s = smooth(walker.stepT);
    trailCtx.clearRect(0, 0, px, px);
    trailCtx.strokeStyle = CHALK.orange;
    trailCtx.lineCap = 'round';
    trailCtx.lineWidth = k * 0.13;
    for (let i = trailPath.length - 1; i > 0; i--) {
      const a = trailPath[i], c = trailPath[i - 1];
      trailCtx.globalAlpha = 1 - i / TRAIL_STEPS;
      const end = i === 1 ? s : 1;
      // four pieces per step, each drawn inside the tile that holds its middle
      for (let q = 0; q < 4; q++) {
        const t0 = Math.min(end, q / 4), t1 = Math.min(end, (q + 1) / 4);
        if (t1 <= t0) break;
        const at = (t: number): [number, number] => [a[0] + (c[0] - a[0]) * t + 0.5, a[1] + (c[1] - a[1]) * t + 0.5];
        const mid = at((t0 + t1) / 2);
        const m = tileMapAt(topo, Math.floor(mid[0] / n), Math.floor(mid[1] / n));
        if (!m) continue;
        const [y0, x0] = at(t0), [y1, x1] = at(t1);
        const p0 = planeToBoard(m, y0 / n, x0 / n), p1 = planeToBoard(m, y1 / n, x1 / n);
        trailCtx.beginPath();
        trailCtx.moveTo(p0[1] * px, p0[0] * px); trailCtx.lineTo(p1[1] * px, p1[0] * px);
        trailCtx.stroke();
      }
    }
    trailTex.needsUpdate = true;
  }

  // ---- per-frame geometry, recomputed only when the fold moves ----
  let lastT = -1, lastFront = -1, dirty = true;
  const center = new THREE.Vector3();
  let radius = 1.4;

  function foldSheet(t: number): void {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let j = 0, k = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++, k += 3) {
      const p = boardPoint(plan, i / GRID, j / GRID, t);
      for (let a = 0; a < 3; a++) { pos[k + a] = p[a]; if (p[a] < lo[a]) lo[a] = p[a]; if (p[a] > hi[a]) hi[a] = p[a]; }
    }
    geom.attributes.position.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    center.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
    let r2 = 0;
    for (let k = 0; k < pos.length; k += 3) {
      r2 = Math.max(r2, (pos[k] - center.x) ** 2 + (pos[k + 1] - center.y) ** 2 + (pos[k + 2] - center.z) ** 2);
    }
    radius = Math.max(0.3, Math.sqrt(r2));

    for (const { e, m } of tubes) {
      const kind = plan.edges[e].kind;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= EDGE_SEGS; k++) {
        const p = boardPoint(plan, ...onEdge(e, k / EDGE_SEGS), t);
        pts.push(new THREE.Vector3(p[0], p[1], p[2]));
      }
      m.geometry.dispose();
      m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), EDGE_SEGS,
        (kind === 'wall' ? 0.02 : kind === 'mirror' ? 0.016 : 0.011) * radius / 1.4, 6, false);
    }
    for (const { e, s } of signs) {
      const mid = boardPoint(plan, ...onEdge(e, 0.5), t), inn = boardPoint(plan, ...onEdge(e, 0.5).map(x => x * 0.9 + 0.05) as [number, number], t);
      s.position.set(...(mid.map((x, i) => x + (x - inn[i]) * 2.1) as V3));
    }
  }

  function foldCopies(t: number): void {
    tiles.forEach((tile, ti) => {
      const solid = tileSolidity(tile, t);
      for (let j = 0, k = ti * per; j <= SEGS; j++) for (let i = 0; i <= SEGS; i++, k++) {
        copyTile[k * 2] = solid;
        const p = solid > 0 ? coverPoint(plan, tile, i / SEGS, j / SEGS, t) : [0, 0, 0];
        copyPos[k * 3] = p[0]; copyPos[k * 3 + 1] = p[1]; copyPos[k * 3 + 2] = p[2];
      }
    });
    copyGeom.attributes.position.needsUpdate = true;
    copyGeom.attributes.aTile.needsUpdate = true;
    copyGeom.computeVertexNormals();
    // wound layers sit on top of one another like a roll of paper, not in one another
    const nrm = copyGeom.attributes.normal.array;
    const ease = smooth(t / 0.15);
    if (ease > 0) tiles.forEach((tile, ti) => {
      const off = 0.005 * (tile.ring + (tile.tr + tile.tc < 0 ? 0.5 : 0)) * tile.det * ease;
      for (let k = ti * per * 3; k < (ti + 1) * per * 3; k++) copyPos[k] += nrm[k] * off;
    });
    copyGeom.computeBoundingSphere();
  }

  const origin = new THREE.Vector3();
  const eye = new THREE.Vector3();
  // boards the walk repeats after, so the eye can be wrapped back unseen
  const alongX = topo.periodY === null && topo.periodX !== null;
  const loop = 2 * ((alongX ? topo.periodX : topo.periodY) ?? 0);
  const cellW = 2 / n;

  return {
    group, stops, insideStop: glued ? 1 : 0,

    repaint() {
      b.paint(paperCtx, paper.width);
      paintEdges(paperCtx, paper.width, plan);
      paperTex.needsUpdate = true;
      list = b.pieces?.() ?? [];
      dirty = true;
    },

    update({ pos: p, inside, dt }) {
      const reveal = Math.min(1, Math.max(0, p)), t = Math.min(1, Math.max(0, p - 1));
      const front = reveal <= 0 ? 0 : reveal * FAR;
      const moved = Math.abs(t - lastT) > 1e-5, spread = Math.abs(front - lastFront) > 1e-3;
      advance(dt);
      drawTrail();
      const showCopies = front > 0 && t < 1 && tiles.length > 0;
      if (moved) foldSheet(t);
      if (showCopies && (moved || lastFront <= 0)) foldCopies(t);
      copyMesh.visible = showCopies;
      const near = list.length > 200 ? 1 : list.length > 80 ? 2 : 3;
      if (moved || spread || dirty) placeAll(standing, list, t, showCopies ? front : 0, near);
      if (mover) placeAll(moving, moverSpecs(), t, showCopies ? front : 0, 4);
      lastT = t; lastFront = front; dirty = false;

      copyMat.uniforms.uFront.value = front;
      copyMat.uniforms.uDim.value = 0.3 * (1 - inside) * (1 - t);
      // fade with distance from the board while orbiting, from the eye when inside
      const from = inside > 0.5 ? eye : origin;
      const near0 = inside > 0.5 ? 2.2 : 2.6, far0 = inside > 0.5 ? (small ? 3.4 : 5.6) : (small ? 4.6 : 7.4);
      for (const m of [mat, copyMat]) {
        m.uniforms.uFadeC.value.copy(from);
        m.uniforms.uFade.value.set(near0, m === mat && inside <= 0.5 ? 99 : far0);
      }
      for (const set of [standing, moving]) set.fade(from, near0, far0);
      const signAlpha = (1 - smooth(t / 0.3)) * (1 - 0.75 * reveal) * (1 - inside);
      for (const { s } of signs) { s.material.opacity = signAlpha; s.visible = signAlpha > 0.02; }
      for (const { m } of tubes) m.visible = inside < 0.9;
      return { center, radius: radius / (1 - 0.36 * reveal * (1 - smooth(t / 0.6))) };
    },

    insidePose(time, yaw, pitch) {
      const h = cellW * 1.35;
      let x = 0, z = 0, face = 0;
      if (loop > 0) {
        const s = ((time * 0.17 + loop / 2) % loop) - loop / 2;
        if (alongX) { x = s; face = Math.PI / 2; } else z = -s;
      } else {
        x = 0.35 * Math.sin(time * 0.21); z = 1.3; face = -0.25 * Math.sin(time * 0.21);
      }
      const a = face - yaw, tilt = -0.26 + pitch;
      const flatEye: V3 = [x, h, z];
      const e = plan.shear ? shearFlat(flatEye, 1) : flatEye;
      eye.set(e[0], e[1], e[2]);
      const dir: V3 = [Math.sin(a) * Math.cos(tilt), Math.sin(tilt), -Math.cos(a) * Math.cos(tilt)];
      return { eye, look: new THREE.Vector3(dir[0], dir[1], dir[2]) };
    },

    pick(ray) {
      const targets: THREE.Object3D[] = [mesh, ...standing.meshes()];
      if (copyMesh.visible) targets.push(copyMesh);
      const hit = ray.intersectObjects(targets, false)[0];
      if (!hit) return null;
      if (hit.instanceId !== undefined) {
        const pc = standing.ownerOf(hit.object, hit.instanceId);
        return pc ? { u: pc.col / n, v: pc.row / n } : null;
      }
      return hit.uv ? { u: hit.uv.x, v: 1 - hit.uv.y } : null;
    },

    dispose() {
      geom.dispose(); copyGeom.dispose(); mat.dispose(); copyMat.dispose();
      paperTex.dispose(); trailTex.dispose();
      standing.dispose(); moving.dispose();
      for (const { m } of tubes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      for (const { s, tex } of signs) { s.material.dispose(); tex.dispose(); }
    },
  };
}
