// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Stacked translucent bands drawn still. They once drifted and carried a riding dot; product
// surfaces now keep nothing moving on its own, so only the resting shape remains.
const bands = [
  {
    hue: 160,
    chroma: 0.16,
    light: 0.6,
    opacity: 0.18,
    from: "M0,520 C350,440 600,600 900,500 C1150,420 1300,540 1400,480 L1400,800 L0,800 Z",
  },
  {
    hue: 158,
    chroma: 0.16,
    light: 0.78,
    opacity: 0.14,
    from: "M0,620 C300,560 650,700 950,600 C1200,520 1320,640 1400,590 L1400,800 L0,800 Z",
  },
  {
    hue: 175,
    chroma: 0.14,
    light: 0.85,
    opacity: 0.1,
    from: "M0,700 C320,660 680,760 1000,690 C1220,640 1340,720 1400,680 L1400,800 L0,800 Z",
  },
];

export interface GradientWavesProps {
  className?: string;
  /**
   * SVG viewBox. The band geometry is authored in a 1400×800 space with crests
   * at y≈480–700. The default crops to the crest region (`0 360 1400 440`) so on
   * a short surface the bands sit in the visible upper-middle instead of being
   * clipped below the fold. Pass the full `0 0 1400 800` for a tall surface.
   */
  viewBox?: string;
  /**
   * Overrides every band's oklch hue while keeping the authored lightness and
   * chroma ladder, e.g. ~230 turns the green bands ice-blue for frozen boards.
   */
  hue?: number;
}

export function GradientWaves({ className, viewBox = "0 360 1400 440", hue }: GradientWavesProps) {
  return (
    <svg className={className} viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden>
      {bands.map((band, index) => (
        <path
          key={index}
          d={band.from}
          fill={`oklch(${band.light} ${band.chroma} ${hue ?? band.hue}deg)`}
          opacity={band.opacity}
        />
      ))}
    </svg>
  );
}

export default GradientWaves;
