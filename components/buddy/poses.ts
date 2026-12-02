import { damp } from "./shape";

export const POSES = ["shades", "matrix", "disco"] as const;
export type PoseName = (typeof POSES)[number];

function hold(pose: PoseName): number {
  if (pose === "matrix") return 3.8;
  if (pose === "disco") return 5.2;
  return 4.2 + Math.random() * 1.4;
}

/** One accessory at a time, with a long idle gap between them. */
export function createPoses() {
  let pose: PoseName | "none" = "none";
  let shown = 0;
  let leaving = false;
  let nextPose = 14;
  let cursor = 0;

  return {
    step(time: number, dt: number, reduce: boolean) {
      if (!reduce && time > nextPose && !leaving) {
        if (pose === "none") {
          pose = POSES[cursor % POSES.length];
          cursor += 1;
          nextPose = time + hold(pose);
        } else {
          leaving = true;
        }
      }
      shown = damp(shown, leaving || pose === "none" ? 0 : 1, 5, dt);
      if (leaving && shown < 0.04) {
        leaving = false;
        pose = "none";
        shown = 0;
        nextPose = time + 22 + Math.random() * 16;
      }
      const amount = (name: PoseName) => (pose === name ? shown : 0);
      return { shades: amount("shades"), matrix: amount("matrix"), disco: amount("disco") };
    },
  };
}
