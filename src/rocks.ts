// The live space-rocks run.

import { initialRocks, stepRocks } from './engine/games/rocks';
import type { RocksEvent, RocksInput, RocksState } from './engine/games/rocks';
import { currentTopology } from './state';

export let rocksState: RocksState = initialRocks(currentTopology, 1);
export let rocksVersion = 0;
export let rocksRecord = false;

const bestKey = () => `topologic.best.rocks.${rocksState.topo.id}`;
export function rocksBest(): number {
  try { return Number(localStorage.getItem(bestKey()) ?? 0); } catch { return 0; }
}

export function resetRocks(): void {
  rocksState = initialRocks(currentTopology, Math.floor(Math.random() * 2 ** 32));
  rocksRecord = false;
  rocksVersion++;
}

export function startRocks(): void {
  if (rocksState.status === 'over') resetRocks();
  rocksState = { ...rocksState, status: 'playing' };
}

export function runRocks(input: RocksInput, dt: number, on: (e: RocksEvent) => void): void {
  rocksState = stepRocks(rocksState, input, dt, on);
  rocksVersion++;
  if (rocksState.status === 'over' && rocksState.score > rocksBest()) {
    rocksRecord = true;
    try { localStorage.setItem(bestKey(), String(rocksState.score)); } catch { /* storage blocked */ }
  }
}
