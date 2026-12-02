"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useGas } from "@/components/gas/gas";
import { mountBuddy } from "./scene";

/** The capsule that stands in the wind-button slot and opens the gas settings. */
export function Buddy({
  anchor,
  expanded,
  controls,
  onToggle,
}: {
  anchor: RefObject<HTMLElement | null>;
  expanded: boolean;
  controls: string;
  onToggle: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const gas = useGas();

  useLayoutEffect(() => {
    const anchorEl = anchor.current;
    const buttonEl = button.current;
    const shadowEl = shadow.current;
    if (!anchorEl || !buttonEl || !shadowEl) return;
    let frame = 0;
    const place = () => {
      const box = anchorEl.getBoundingClientRect();
      const center = box.left + box.width / 2;
      buttonEl.style.left = `${center}px`;
      shadowEl.style.left = `${center}px`;
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [anchor]);

  useEffect(() => {
    const canvasEl = canvas.current;
    const shadowEl = shadow.current;
    if (!canvasEl || !shadowEl) return;
    return mountBuddy(canvasEl, shadowEl, gas);
  }, [gas]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="buddy-button"
        aria-label="Gas settings"
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={onToggle}
      >
        <canvas ref={canvas} className="buddy" />
      </button>
      <div ref={shadow} className="buddy-shadow" aria-hidden="true" />
    </>
  );
}
