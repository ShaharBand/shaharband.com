import * as THREE from "three";
import { createHands, sunglasses, type Hand } from "./accessories";
import { blushTexture, closedSmile, openMouthTexture } from "./face";
import {
  CAP_COLOR,
  EYE_X,
  EYE_Y,
  FOOT,
  INK,
  MOUTH_Y,
  RADIUS,
  LENGTH,
  capsuleCut,
  gradientMaterial,
  surfaceZ,
} from "./shape";
import type { Track } from "./track";

export type Eye = { root: THREE.Group; side: number };

export type Character = {
  rig: THREE.Group;
  face: THREE.Group;
  eyes: Eye[];
  mouth: THREE.Object3D;
  open: THREE.Mesh;
  blushMat: THREE.MeshBasicMaterial;
  bodyMat: THREE.ShaderMaterial;
  capMat: THREE.MeshBasicMaterial;
  glasses: THREE.Group;
  neo: THREE.Group;
  hands: Hand[];
};

/** The capsule, the face, and the accessories, parented and ready to animate. */
export function buildCharacter(track: Track): Character {
  const blushMap = blushTexture();
  const mouthMap = openMouthTexture();
  track.keep(blushMap);
  track.keep(mouthMap);
  const blushMat = track.mat(
    new THREE.MeshBasicMaterial({
      map: blushMap,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      color: 0xff3348,
    }),
  );
  const openMat = track.mat(
    new THREE.MeshBasicMaterial({ map: mouthMap, transparent: true, depthWrite: false }),
  );
  const inkMat = track.mat(new THREE.MeshBasicMaterial({ color: INK }));
  const bodyMat = track.mat(gradientMaterial());
  const capMat = track.mat(new THREE.MeshBasicMaterial({ color: CAP_COLOR, side: THREE.DoubleSide }));

  const rig = new THREE.Group();
  rig.add(new THREE.Mesh(track.geo(capsuleCut(RADIUS, LENGTH)), bodyMat));
  const cap = new THREE.Mesh(track.geo(new THREE.CircleGeometry(RADIUS - FOOT - 0.004, 40)), capMat);
  cap.rotation.x = -Math.PI / 2;
  cap.position.y = 0.004;
  rig.add(cap);

  const face = new THREE.Group();
  rig.add(face);

  const dotGeo = track.geo(new THREE.CircleGeometry(0.036, 24));
  const blushGeo = track.geo(new THREE.PlaneGeometry(0.13, 0.07));
  const eyes = [-1, 1].map((side) => makeEye(side, face, dotGeo, inkMat));

  const mouthZ = surfaceZ(0, MOUTH_Y) + 0.05;
  const mouth = closedSmile(inkMat, track.geo);
  mouth.position.set(0, MOUTH_Y, mouthZ);
  const open = new THREE.Mesh(track.geo(new THREE.PlaneGeometry(0.15, 0.07)), openMat);
  open.position.set(0, MOUTH_Y - 0.012, mouthZ);
  open.visible = false;
  open.renderOrder = 3;
  face.add(mouth, open);
  addCheek(-1, face, blushGeo, blushMat);
  addCheek(1, face, blushGeo, blushMat);

  const glasses = sunglasses(track, true);
  const neo = sunglasses(track, false);
  const hands = createHands(track);
  face.add(glasses, neo);
  for (const hand of hands) rig.add(hand.root);

  return { rig, face, eyes, mouth, open, blushMat, bodyMat, capMat, glasses, neo, hands };
}

function makeEye(side: number, face: THREE.Group, dotGeo: THREE.CircleGeometry, ink: THREE.Material): Eye {
  const x = side * EYE_X;
  const root = new THREE.Group();
  root.position.set(x, EYE_Y, surfaceZ(x, EYE_Y) + 0.035);
  const dot = new THREE.Mesh(dotGeo, ink);
  dot.scale.y = 1.25;
  dot.renderOrder = 4;
  root.add(dot);
  face.add(root);
  return { root, side };
}

function addCheek(
  side: number,
  face: THREE.Group,
  geo: THREE.PlaneGeometry,
  material: THREE.Material,
) {
  const cheek = new THREE.Mesh(geo, material);
  const x = side * EYE_X;
  const y = EYE_Y - 0.075;
  cheek.position.set(x, y, surfaceZ(x, y) + 0.025);
  cheek.renderOrder = 2;
  face.add(cheek);
}
