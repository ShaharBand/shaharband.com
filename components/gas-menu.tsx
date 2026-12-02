"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Buddy } from "@/components/buddy/buddy";
import { gas } from "@/components/gas/settings";

type Knob = keyof typeof gas;

// `text` is the number with its unit. The stored number is the number on the slider.
const KNOBS: {
  key: Knob;
  label: string;
  min: number;
  max: number;
  step: number;
  text: (value: number) => string;
}[] = [
  { key: "swirl", label: "Swirl", min: 0, max: 200, step: 1, text: (n) => reading(n) },
  { key: "throw", label: "Throw", min: 500, max: 12000, step: 100, text: (n) => reading(n) },
  {
    key: "size",
    label: "Size",
    min: 0.0005,
    max: 0.008,
    step: 0.0001,
    text: (n) => `${(n * 100).toFixed(2)}%`,
  },
  { key: "brightness", label: "Brightness", min: 1, max: 20, step: 0.5, text: (n) => reading(n) },
  {
    key: "colorFade",
    label: "Color fade",
    min: 0.2,
    max: 5,
    step: 0.1,
    text: (n) => `${reading(n)}/s`,
  },
  {
    key: "motionFade",
    label: "Motion fade",
    min: 0,
    max: 4,
    step: 0.1,
    text: (n) => `${reading(n)}/s`,
  },
  { key: "colorShift", label: "Color shift", min: 1, max: 25, step: 1, text: (n) => `${reading(n)}/s` },
];

/** A short reading of a knob: whole numbers stay whole, the rest keep one to three digits. */
function reading(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 1000) / 1000);
}

/** The character stands where the wind button was. Clicking him opens the gas knobs. */
export function GasMenu() {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [values, setValues] = useState(gas);
  const menu = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest(".nav-menu, .buddy-button")) return;
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function change(key: Knob, value: number) {
    gas[key] = value;
    setValues({ ...gas });
  }

  return (
    <div className="nav-menu" ref={menu}>
      <div className="nav-menu-slot" ref={slot} />
      {ready &&
        createPortal(
          <Buddy
            anchor={slot}
            expanded={open}
            controls={panelId}
            onToggle={() => setOpen((current) => !current)}
          />,
          document.body,
        )}
      {open && (
        <div className="nav-panel" id={panelId} role="dialog" aria-label="Gas settings">
          <p className="nav-panel-title">Gas</p>
          {KNOBS.map((knob) => (
            <label className="nav-setting" key={knob.key}>
              <span>{knob.label}</span>
              <input
                type="range"
                min={knob.min}
                max={knob.max}
                step={knob.step}
                value={values[knob.key]}
                onChange={(event) => change(knob.key, Number(event.target.value))}
              />
              <output>{knob.text(values[knob.key])}</output>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
