import * as THREE from "three";
import type { Hand } from "./accessories";
import { CAP_COLOR } from "./shape";

const restCap = new THREE.Color(CAP_COLOR);
const restHand = new THREE.Color(0xff9a70);
const dyed = new THREE.Color();
const handTint = new THREE.Color();
const discoColor = new THREE.Color();

/** Paints the body, the cap, the hands, and the ground shadow. Disco cycles hue unless a link is held. */
export function applyDye(
  body: THREE.ShaderMaterial,
  cap: THREE.MeshBasicMaterial,
  hands: Hand[],
  shadow: HTMLElement,
  tint: THREE.Color,
  tintAmt: number,
  disco: number,
  linkHeld: boolean,
  time: number,
) {
  let color = tint;
  let amount = tintAmt;
  if (disco > 0.02 && !linkHeld) {
    discoColor.setHSL((time * 0.55) % 1, 0.72, 0.62);
    color = discoColor;
    amount = Math.max(tintAmt, disco);
  }
  body.uniforms.tint.value.copy(color);
  body.uniforms.tintAmt.value = amount;
  dyed.copy(color).multiplyScalar(0.85);
  cap.color.copy(restCap).lerp(dyed, amount);
  handTint.copy(restHand).lerp(dyed, amount);
  for (const hand of hands) hand.skin.color.copy(handTint);
  const [red, green, blue] = cap.color.getStyle().match(/\d+/g) ?? ["255", "111", "168"];
  shadow.style.background = `radial-gradient(ellipse at center, rgba(${red}, ${green}, ${blue}, 0.7), rgba(${red}, ${green}, ${blue}, 0) 70%)`;
}
