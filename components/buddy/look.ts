import { clamp } from "./shape";

/** Pointer offset from the buddy, not from the middle of the window. */
export function lookAtPointer(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  const box = canvas.getBoundingClientRect();
  const originX = box.left + box.width / 2;
  const originY = box.top + box.height * 0.42;
  const reachX = Math.max(window.innerWidth * 0.16, 170);
  const reachY = Math.max(window.innerHeight * 0.42, 220);
  const nx = (clientX - originX) / reachX;
  const ny = -((clientY - originY) / reachY);
  return { x: clamp(nx, -1.15, 1.15), y: clamp(ny, -1.15, 1.15) };
}
