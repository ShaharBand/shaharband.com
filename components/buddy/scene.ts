import * as THREE from "three";
import { placeGlasses, placeHands } from "./accessories";
import { buildCharacter } from "./character";
import { applyDye } from "./dye";
import { lookAtPointer } from "./look";
import { createPoses } from "./poses";
import { EYE_X, EYE_Y, clamp, damp, surfaceZ } from "./shape";
import { createTrack } from "./track";

/**
 * The little capsule that sits on the nav. The body is a flat anime gradient, like a sticker wrapped
 * on the form, and the face eases toward the pointer. Hovering him puts red under the eyes
 * and opens the mouth. Hovering a nav label dyes him that label's color. Moving gas ripples him in place, like water. Accessories take turns: shades, the Matrix
 * pose, then disco, which cycles his color.
 */
export function mountBuddy(
  canvas: HTMLCanvasElement,
  shadow: HTMLElement,
  gas: {
    watch(spot: { x: number; y: number; span: number } | null): void;
    flow(): { amount: number; x: number; y: number; rush: number };
  } | null,
): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  camera.position.set(0, 0.58, 2.9);
  camera.lookAt(0, 0.55, 0);

  const resources = createTrack();
  const buddy = buildCharacter(resources.track);
  scene.add(buddy.rig);
  const poses = createPoses();

  let cute = 0;
  let onBuddy = false;
  let tintAmt = 0;
  let tintTarget = 0;
  const tint = new THREE.Color(0xffd86a);
  const targetTint = new THREE.Color(0xffd86a);
  let eyeOpen = 1;
  let lookX = 0;
  let lookY = 0.32;
  let targetX = 0;
  let targetY = 0.32;
  let hopY = 0;
  let hopV = 0;
  let blinking = false;
  let blinkPhase = 0;
  let blinksLeft = 0;
  let blinkDelay = 0;
  let nextBlink = 1.6;
  let time = 0;
  let movedAt = 0;
  let pointerX = window.innerWidth / 2;
  let pointerY = window.innerHeight / 2;
  let seenPointer = false;
  let wink = 0;
  let winkSide = 1;
  let winking = false;
  let winkT = 0;
  let nextWink = 1.6;
  let gasRush = 0;
  let gasSpeed = 0;
  let wavePhase = 0;
  let gasX = 0;
  let gasY = 0;
  let leanX = 0;
  let leanY = 0;
  let leanVX = 0;
  let leanVY = 0;

  const nav = document.querySelector<HTMLElement>(".nav");
  const button = canvas.closest<HTMLElement>(".buddy-button");

  function linkAccent(target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    const link = target.closest(".nav-link");
    if (!(link instanceof HTMLElement) || !nav?.contains(link)) return null;
    const accent = link.style.getPropertyValue("--accent").trim();
    return accent || null;
  }

  function takeAccent(accent: string) {
    targetTint.set(accent);
    if (targetTint.r + targetTint.g + targetTint.b < 0.45) {
      targetTint.lerp(new THREE.Color("#ffffff"), 0.62);
    }
    tintTarget = 1;
  }

  function onLinkOver(event: PointerEvent) {
    const accent = linkAccent(event.target);
    if (!accent) return;
    takeAccent(accent);
    if (reduce) render();
  }

  function onLinkOut(event: PointerEvent) {
    if (linkAccent(event.relatedTarget)) return;
    tintTarget = 0;
    if (reduce) render();
  }

  function onLinkFocus(event: FocusEvent) {
    const accent = linkAccent(event.target);
    if (!accent) return;
    takeAccent(accent);
    if (reduce) render();
  }

  function onLinkBlur(event: FocusEvent) {
    if (linkAccent(event.relatedTarget)) return;
    tintTarget = 0;
    if (reduce) render();
  }

  function onBuddyEnter() {
    if (onBuddy) return;
    onBuddy = true;
    if (reduce) render();
  }

  function onBuddyLeave(event: PointerEvent) {
    if (event.relatedTarget instanceof Node && button?.contains(event.relatedTarget)) return;
    onBuddy = false;
    if (reduce) render();
  }

  function onBuddyBlur(event: FocusEvent) {
    if (event.relatedTarget instanceof Node && button?.contains(event.relatedTarget)) return;
    onBuddy = false;
    if (reduce) render();
  }

  function onMove(event: PointerEvent) {
    pointerX = event.clientX;
    pointerY = event.clientY;
    movedAt = performance.now();
    seenPointer = true;
    const accent = linkAccent(event.target);
    if (accent) takeAccent(accent);
    if (reduce) render();
  }

  nav?.addEventListener("pointerover", onLinkOver);
  nav?.addEventListener("pointerout", onLinkOut);
  nav?.addEventListener("focusin", onLinkFocus);
  nav?.addEventListener("focusout", onLinkBlur);
  button?.addEventListener("pointerenter", onBuddyEnter);
  button?.addEventListener("pointerleave", onBuddyLeave);
  button?.addEventListener("focusin", onBuddyEnter);
  button?.addEventListener("focusout", onBuddyBlur);
  window.addEventListener("pointermove", onMove);

  function update(dt: number) {
    time += dt;
    const pointer = lookAtPointer(canvas, pointerX, pointerY);
    const idle = !onBuddy && (!seenPointer || performance.now() - movedAt > 1600);
    targetX = onBuddy ? 0 : idle ? Math.sin(time * 0.45) * 0.14 : pointer.x;
    targetY = onBuddy ? 0.32 : idle ? 0.34 + Math.sin(time * 0.31) * 0.05 : pointer.y;

    lookX = damp(lookX, targetX, 7, dt);
    lookY = damp(lookY, targetY, 7, dt);
    cute = damp(cute, onBuddy ? 1 : 0, onBuddy ? 7 : 4.5, dt);
    buddy.blushMat.opacity = cute;
    tint.lerp(targetTint, dt >= 1 ? 1 : 1 - Math.exp(-8 * dt));
    tintAmt = damp(tintAmt, tintTarget, 7, dt);

    if (!blinking && blinksLeft > 0) {
      blinkDelay -= dt;
      if (blinkDelay <= 0) {
        blinking = true;
        blinkPhase = 0;
        blinksLeft -= 1;
      }
    } else if (!blinking && !reduce && time > nextBlink) {
      blinking = true;
      blinkPhase = 0;
    }

    if (blinking) {
      blinkPhase += dt / 0.13;
      const t = Math.min(blinkPhase, 1);
      eyeOpen = 1 - Math.sin(t * Math.PI);
      if (blinkPhase >= 1) {
        blinking = false;
        eyeOpen = 1;
        nextBlink = time + 2.3 + Math.random() * 3.1;
        if (blinksLeft > 0) blinkDelay = 0.1;
        if (!reduce && blinksLeft === 0 && Math.random() < 0.18) {
          blinksLeft = 1;
          blinkDelay = 0.12;
        }
      }
    }

    if (!reduce) {
      const force = -250 * hopY - 12.5 * hopV;
      hopV += force * dt;
      hopY += hopV * dt;
    }

    const spot = watchSpot(canvas);
    gas?.watch(spot);
    const flow = gas?.flow() ?? { amount: 0, x: 0, y: 0, rush: 0 };
    const kick = reduce ? 0 : Math.min(1, flow.rush * 1.35) * Math.min(1, flow.amount * 1.6);
    gasRush = damp(gasRush, kick, 3, dt);
    gasSpeed = damp(gasSpeed, reduce ? 0 : flow.rush, 5, dt);
    if (dt < 1 && !reduce) wavePhase += gasSpeed * 22 * dt;
    gasX = damp(gasX, flow.x, 2.4, dt);
    gasY = damp(gasY, flow.y, 2.4, dt);
    const goalX = clamp(-gasX * gasRush * 0.32, -0.12, 0.12);
    const goalY = clamp(gasY * gasRush * 0.08, -0.04, 0.04);
    if (dt >= 1 || reduce) {
      leanX = goalX;
      leanY = goalY;
      leanVX = 0;
      leanVY = 0;
    } else {
      leanVX += ((goalX - leanX) * 26 - leanVX * 9) * dt;
      leanVY += ((goalY - leanY) * 26 - leanVY * 9) * dt;
      leanX += leanVX * dt;
      leanY += leanVY * dt;
    }
    buddy.bodyMat.uniforms.uPhase.value = wavePhase;
    buddy.bodyMat.uniforms.uRush.value = gasRush;
    buddy.bodyMat.uniforms.uLean.value.set(leanX, leanY);
    buddy.face.position.set(0, 0, 0);

    const hopStretch = clamp(hopY * 1.15, -0.07, 0.14);
    const breathe = reduce ? 0 : Math.sin(time * 1.6);
    const squish = cute * 0.16;
    buddy.rig.position.x = 0;
    buddy.rig.position.y = Math.max(hopY, -0.03);
    buddy.rig.scale.set(
      (1 - breathe * 0.01) * (1 - hopStretch * 0.35) * (1 + squish * 0.45),
      (1 + breathe * 0.012) * (1 + hopStretch) * (1 - squish),
      (1 - breathe * 0.01) * (1 - hopStretch * 0.35) * (1 + squish * 0.45),
    );

    const faceCamera = Math.atan2(camera.position.x, camera.position.z);
    const wobble = reduce ? 0 : Math.sin(time * 17) * Math.min(Math.max(hopY, 0) * 1.4, 0.07);
    buddy.rig.rotation.y = faceCamera + lookX * 0.55;
    buddy.rig.rotation.x = -lookY * 0.1;
    buddy.rig.rotation.z = -lookX * 0.06 + wobble;

    if (!reduce && !winking && !blinking && time > nextWink) {
      winking = true;
      winkT = 0;
      winkSide = Math.random() < 0.5 ? -1 : 1;
    }
    if (winking) {
      winkT += dt;
      const through = Math.min(winkT / 0.42, 1);
      wink = Math.sin(through * Math.PI);
      if (through >= 1) {
        winking = false;
        wink = 0;
        nextWink = time + 3.4 + Math.random() * 4;
      }
    }

    const { shades, matrix, disco } = poses.step(time, dt, reduce);
    const blushing = cute > 0.55;
    buddy.mouth.visible = !blushing;
    buddy.open.visible = blushing;
    applyDye(buddy.bodyMat, buddy.capMat, buddy.hands, shadow, tint, tintAmt, disco, tintTarget >= 0.5, time);

    const covered = shades > 0.45 || matrix > 0.45;
    for (const eye of buddy.eyes) {
      const winkShut = eye.side === winkSide && !covered ? wink : 0;
      const shut = Math.max(winkShut, cute);
      eye.root.position.x = eye.side * EYE_X + (onBuddy ? 0 : lookX * 0.022);
      eye.root.position.y = EYE_Y + (onBuddy ? 0 : lookY * 0.006);
      const winkLine = 0.12;
      const bodyY = (1 + breathe * 0.012) * (1 + hopStretch) * (1 - squish);
      eye.root.scale.y = Math.max(eyeOpen * (1 - shut), cute > 0.8 ? (winkLine * 2) / bodyY : winkLine);
    }

    const lensZ = surfaceZ(0, EYE_Y) + 0.05;
    placeGlasses(buddy.glasses, shades, EYE_Y + (1 - shades) * 0.34 - wink * shades * 0.16, lensZ);
    placeGlasses(buddy.neo, matrix, EYE_Y + (1 - matrix) * 0.34, lensZ);
    placeHands(buddy.hands, matrix);

    const lift = Math.max(hopY, 0);
    shadow.style.setProperty("--sx", (1 - Math.min(lift * 1.8, 0.45)).toFixed(3));
    shadow.style.opacity = String(Math.max(0.25, 0.95 - lift * 2.2));
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function render() {
    update(reduce ? 1 : 0);
    renderer.render(scene, camera);
  }

  resize();
  render();

  let raf = 0;
  const clock = new THREE.Clock();
  function frame() {
    raf = requestAnimationFrame(frame);
    if (document.hidden) {
      clock.getDelta();
      return;
    }
    update(Math.min(clock.getDelta(), 0.033));
    renderer.render(scene, camera);
  }
  if (!reduce) frame();

  const observer = new ResizeObserver(() => {
    resize();
    renderer.render(scene, camera);
  });
  observer.observe(canvas);

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    nav?.removeEventListener("pointerover", onLinkOver);
    nav?.removeEventListener("pointerout", onLinkOut);
    nav?.removeEventListener("focusin", onLinkFocus);
    nav?.removeEventListener("focusout", onLinkBlur);
    button?.removeEventListener("pointerenter", onBuddyEnter);
    button?.removeEventListener("pointerleave", onBuddyLeave);
    button?.removeEventListener("focusin", onBuddyEnter);
    button?.removeEventListener("focusout", onBuddyBlur);
    window.removeEventListener("pointermove", onMove);
    gas?.watch(null);
    resources.dispose();
    renderer.dispose();
  };
}

function watchSpot(canvas: HTMLCanvasElement): { x: number; y: number; span: number } | null {
  const gasCanvas = document.querySelector("canvas.gas");
  if (!(gasCanvas instanceof HTMLCanvasElement)) return null;
  const face = canvas.getBoundingClientRect();
  const bounds = gasCanvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  return {
    x: (face.left + face.width * 0.5 - bounds.left) / bounds.width,
    y: 1 - (face.top + face.height * 0.5 - bounds.top) / bounds.height,
    span: (Math.max(face.width, face.height) * 0.62) / bounds.width,
  };
}
