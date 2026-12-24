// Stage model for the skin of a solid: one square per cell, painted from an
// atlas that holds every cell in rows.

import * as THREE from 'three';
import { faceSides } from '../engine/board';
import type { Model, SkinBoard, Stop } from './model';

export function createSkinModel(b: SkinBoard, grain: THREE.Texture): Model {
  const { faces } = b.solid, n = b.columns;
  const paper = document.createElement('canvas');
  paper.width = paper.height = 1024;
  const ctx = paper.getContext('2d')!;
  const tex = new THREE.CanvasTexture(paper);
  tex.anisotropy = 8;

  const pos: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const box = new THREE.Box3();
  const inset = 0.6 / (1024 / n);
  faces.forEach((f, cell) => {
    const [up, right] = faceSides(f), col = cell % n, row = Math.floor(cell / n), base = cell * 4;
    for (const [a, c] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) {
      const p = [0, 1, 2].map(i => f.center[i] + (up[i] * a + right[i] * c) / 2);
      pos.push(...p); normal.push(...f.normal);
      box.expandByPoint(new THREE.Vector3(...p));
      uv.push((col + 0.5 + c * (0.5 - inset)) / n, 1 - (row + 0.5 - a * (0.5 - inset)) / n);
    }
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(index);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, grain: { value: grain } },
    vertexShader: /* glsl */`
      varying vec2 vUv, vG; varying vec3 vN;
      void main() {
        vUv = uv; vN = normalMatrix * normal;
        vG = (position.xy + position.zx * 1.3) * 0.09;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map, grain; varying vec2 vUv, vG; varying vec3 vN;
      void main() {
        vec3 c = texture2D(map, vUv).rgb;
        c += 0.06 * (texture2D(grain, vG).g - 0.4);
        c *= mix(0.62, 1.18, smoothstep(-0.4, 0.95, dot(normalize(vN), normalize(vec3(-0.35, 0.75, 0.6)))));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geom, mat), group = new THREE.Group();
  group.add(mesh);
  const center = box.getCenter(new THREE.Vector3()), radius = box.getSize(new THREE.Vector3()).length() / 2 * 1.08;
  const stops: Stop[] = [{ id: 'surface', label: 'Solid', hold: 5, travel: 0 }];

  return {
    group, stops, insideStop: 0,
    repaint() { b.paint(ctx, paper.width); tex.needsUpdate = true; },
    update: () => ({ center, radius }),
    insidePose: () => ({ eye: new THREE.Vector3(0, 0, radius * 3), look: new THREE.Vector3(0, 0, -1) }),
    pick: () => null,
    dispose() { geom.dispose(); mat.dispose(); tex.dispose(); },
  };
}
