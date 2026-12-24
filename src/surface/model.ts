// What the stage draws. Two kinds of board share one shell (stage.ts):
//   quotient  a square sheet glued along its edges (quotient.ts)
//   cells     a mesh of polygon cells: flat hexagons, or a patch of the
//             hyperbolic plane (cells.ts)
//   skin      the surface of a solid made of unit cubes (solid.ts)
// Each model owns a sequence of stops; the shell moves one continuous position
// along it, so scrubbing, buttons, and the tour are the same motion.

import * as THREE from 'three';
import type { Ink } from './chalk';
import type { StandType } from './pieces';
import type { SurfacePlan } from './plan';
import type { Topology } from '../topology';
import type { Solid } from '../engine/board';

export type View = 'board' | 'tiling' | 'surface' | 'poincare' | 'klein' | 'hyperboloid';
export interface Stop { id: View; label: string; hold: number; travel: number; }  // travel: seconds from the previous stop

// row / col are continuous, in cells of a size x size board.
export interface PieceSpec { row: number; col: number; type: StandType; ink: Ink; }

export interface MoverSpec {
  type: StandType; ink: Ink;
  tail?: { type: StandType; length: number };   // a snake
  step: number;                                 // seconds per cell
  pause: number;                                // seconds between straight runs
  dirs: [number, number][];                     // plane steps it may take
  free(row: number, col: number): boolean;
}

export interface QuotientBoard {
  kind: 'quotient';
  name: string;
  plan: SurfacePlan;
  topo: Topology;
  size: number;
  paint(ctx: CanvasRenderingContext2D, px: number): void;
  pieces?(): PieceSpec[];
  mover?: MoverSpec;
  live?: boolean;                               // repainted many times a second: keep the texture small
  tick?(dt: number): boolean;                   // true = repaint
}

export interface CellShape { center: [number, number]; reach?: number;   // reach: centre to nearest edge, for cells that are not regular
  ring: [number, number][]; tone: 0 | 1 | 2; }
export interface CellGeometry {
  hyperbolic: boolean;      // points are in the Poincare disk; else flat (x right, y toward white)
  shapes: CellShape[];
  cell: number;             // distance between neighbouring centres
}
export type Mark = 'selected' | 'dest' | 'capture' | 'check' | 'last'
  | 'rider1' | 'rider2' | 'rider3' | 'open' | 'near' | 'flag' | 'shut';
export interface CellPiece { cell: number; type: StandType; ink: Ink; }
export interface CellBoard {
  kind: 'cells';
  name: string;
  title?: string;
  about?: string;                               // caption for the flat view
  geometry: CellGeometry;
  pieces(): CellPiece[];
  marks?(): Map<number, Mark>;
  tick?(dt: number): boolean;
  focus?(): number | null;                      // cell to keep centred
  demo?: { types: StandType[]; start: number; dests(type: StandType, from: number): number[] };
}

export interface SkinBoard {
  kind: 'skin';
  name: string;
  about: string;
  solid: Solid;
  columns: number;                              // cells per row of the texture
  paint(ctx: CanvasRenderingContext2D, px: number): void;
  tick?(dt: number): boolean;
}

export type StageBoard = QuotientBoard | CellBoard | SkinBoard;
export type Pick = { u: number; v: number } | { cell: number };

export interface Tick {
  pos: number;            // position along the stops
  inside: number;         // 0 = orbiting, 1 = standing on the board
  dt: number;
  time: number;
}

export interface Pose { eye: THREE.Vector3; look: THREE.Vector3; }   // model space; look = direction

export interface Model {
  group: THREE.Group;
  stops: Stop[];
  insideStop: number;                           // the stop that standing on the board needs
  repaint(): void;
  update(t: Tick): { center: THREE.Vector3; radius: number };
  insidePose(time: number, yaw: number, pitch: number): Pose;
  pick(ray: THREE.Raycaster, ndc: THREE.Vector2, camera: THREE.Camera): Pick | null;
  dispose(): void;
}
