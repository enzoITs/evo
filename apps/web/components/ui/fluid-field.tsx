"use client";

import type { CSSProperties } from "react";

export type FluidFieldBackgroundProps = {
  mode?: "dark" | "light";
  hue?: number;
  saturation?: number;
  brightness?: number;
  className?: string;
  style?: CSSProperties;
};

const DEFAULTS = {
  hue: 0,
  saturation: 1,
  brightness: 1,
} as const;

const BACKGROUND = "#030306";

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Documento do iframe: só o canvas do shader. Os scripts vêm de `/vendor` (mesma origem do Evo), sem CDN de terceiros
 * e sem script inline, para caber num CSP com `script-src 'self'` (o srcdoc herda o CSP da página). O visual é o do
 * original: o isolamento de "threeui" deixava visível só o canvas, sobre #030306.
 */
const DOCUMENT = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Fundo animado</title>
<style>html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:${BACKGROUND}}#bg-canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}</style>
</head><body>
<canvas id="bg-canvas"></canvas>
<script src="/vendor/three-r128.min.js"></script>
<script src="/vendor/fluid-field.js"></script>
</body></html>`;

function FluidFieldBackground({
  mode = "dark",
  hue = DEFAULTS.hue,
  saturation = DEFAULTS.saturation,
  brightness = DEFAULTS.brightness,
  className,
  style,
}: FluidFieldBackgroundProps) {
  const source = DOCUMENT;
  const safeHue = clamp(hue, -180, 180);
  const safeSaturation = clamp(saturation, 0, 2);
  const safeBrightness = clamp(brightness, 0.35, 1.65);
  const filter =
    safeHue === 0 && safeSaturation === 1 && safeBrightness === 1
      ? undefined
      : `hue-rotate(${safeHue}deg) saturate(${safeSaturation}) brightness(${safeBrightness})`;

  return (
    <iframe
      className={className}
      data-mode={mode}
      title="Aura UI fluid background"
      srcDoc={source}
      sandbox="allow-scripts"
      loading="eager"
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        border: 0,
        background: BACKGROUND,
        filter,
        ...style,
      }}
    />
  );
}

export default FluidFieldBackground;
