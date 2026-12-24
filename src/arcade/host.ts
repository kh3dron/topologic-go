// One canvas that fills the board area and runs a frame loop while its game is
// on the page. Pointer input arrives as taps, holds, drags and flicks.

import { currentGame } from '../state';
import { sheetOpen } from '../views/kit';
import type { Extent, RenderDeps } from '../views/kit';

export interface Hold { x: number; y: number; x0: number; y0: number; touch: boolean }
export interface HostSpec {
  id: string;
  cellBase: number;
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, zoom: number, dt: number): void;
  onKey?(key: string, down: boolean): boolean;      // true = used
  onTap?(x: number, y: number, second: boolean): void;   // second: right button, shift, or a long press
  onDrag?(dx: number, dy: number): void;
  onFlick?(heading: number, x: number, y: number, w: number, h: number): void;   // 0 up, 1 right, 2 down, 3 left; where it began
  onHover?(x: number, y: number | null): void;
  onHold?(at: Hold | null): void;    // pointer pressed, wherever it moves
  cursor?: string;
}
export interface Host {
  renderCustom(boardEl: HTMLElement, cellPx: number, deps: RenderDeps): Extent;
  deps(): RenderDeps | null;
}

const CONTROL = ['INPUT', 'SELECT', 'TEXTAREA'];
const LONG_PRESS = 380, SLOP = 6, FLICK = 26;

export function createHost(spec: HostSpec): Host {
  let deps: RenderDeps | null = null, canvas: HTMLCanvasElement | null = null, zoom = 1, last = 0, w = 0, h = 0;

  function frame(now: number): void {
    if (!canvas?.isConnected) { last = 0; return; }
    requestAnimationFrame(frame);
    const dt = last && !sheetOpen() ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    spec.draw(ctx, w, h, zoom, dt);
  }

  function make(): HTMLCanvasElement {
    const el = document.createElement('canvas');
    el.className = 'arcade-canvas';
    el.style.cursor = spec.cursor ?? 'default';
    interface Press { x: number; y: number; lx: number; ly: number; moved: boolean; done: boolean; timer: number }
    const presses = new Map<number, Press>();
    const local = (e: PointerEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      if (presses.size && !spec.onFlick) {      // a second finger: pinch
        for (const p of presses.values()) { window.clearTimeout(p.timer); p.done = true; }
        return;
      }
      const [x, y] = local(e);
      el.setPointerCapture(e.pointerId);
      const d = { x, y, lx: x, ly: y, moved: false, done: false, timer: 0 };
      if (e.pointerType === 'touch') d.timer = window.setTimeout(() => { if (!d.moved && !d.done) { d.done = true; navigator.vibrate?.(12); spec.onTap?.(x, y, true); } }, LONG_PRESS);
      presses.set(e.pointerId, d);
      spec.onHold?.({ x, y, x0: x, y0: y, touch: e.pointerType === 'touch' });
    });
    el.addEventListener('pointermove', e => {
      const [x, y] = local(e), down = presses.get(e.pointerId);
      if (!down) { if (!presses.size) spec.onHover?.(x, y); return; }
      spec.onHold?.({ x, y, x0: down.x, y0: down.y, touch: e.pointerType === 'touch' });
      const dx = x - down.x, dy = y - down.y;
      if (!down.moved && Math.hypot(dx, dy) > SLOP) { down.moved = true; window.clearTimeout(down.timer); spec.onHover?.(0, null); }
      if (down.done || !down.moved) return;
      if (spec.onFlick) {
        if (Math.hypot(dx, dy) < FLICK) return;
        spec.onFlick(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0, down.x, down.y, w, h);
        down.x = x; down.y = y;                       // one stroke can turn several corners
      } else spec.onDrag?.(x - down.lx, y - down.ly);
      down.lx = x; down.ly = y;
    });
    const up = (e: PointerEvent) => {
      const d = presses.get(e.pointerId);
      if (!d) return;
      window.clearTimeout(d.timer);
      presses.delete(e.pointerId);
      spec.onHold?.(null);
      if (!d.moved && !d.done && e.type === 'pointerup') spec.onTap?.(d.x, d.y, e.button === 2 || e.shiftKey);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { if (!presses.size) spec.onHover?.(0, null); });
    if (spec.onKey) {
      const key = (e: KeyboardEvent) => {
        if (currentGame !== spec.id || !el.isConnected || e.metaKey || e.ctrlKey || e.altKey) return;
        const on = document.activeElement;
        if (on instanceof HTMLElement && CONTROL.includes(on.tagName)) return;
        // Enter and Space still press a button that has the focus
        if (on instanceof HTMLElement && ['BUTTON', 'A', 'SUMMARY'].includes(on.tagName) && (e.key === 'Enter' || e.key === ' ')) return;
        if (spec.onKey!(e.key.length === 1 ? e.key.toLowerCase() : e.key, e.type === 'keydown')) e.preventDefault();
      };
      window.addEventListener('keydown', key);
      window.addEventListener('keyup', key);
    }
    return el;
  }

  return {
    deps: () => deps,
    renderCustom(boardEl, cellPx, d) {
      deps = d;
      const box = boardEl.parentElement;
      w = box?.clientWidth || 800; h = box?.clientHeight || 600;
      zoom = cellPx / spec.cellBase;
      canvas ??= make();
      boardEl.style.display = 'block';
      boardEl.style.width = `${w}px`;
      boardEl.style.height = `${h}px`;
      boardEl.appendChild(canvas);
      if (!last) { last = performance.now(); requestAnimationFrame(frame); }
      return { w, h };
    },
  };
}

export const KEY_HEADING: Record<string, number> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
export const WASD_HEADING: Record<string, number> = { w: 0, d: 1, s: 2, a: 3 };
