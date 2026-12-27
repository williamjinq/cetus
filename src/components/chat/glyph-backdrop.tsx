import { useId, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** The brand glyph's outline, in a 1024 box. */
export const GLYPH_PATH =
  "M512.44 124.72C524.84 124.76 537.24 125.36 549.59 126.50C561.94 127.64 574.23 129.33 586.43 131.57C598.77 133.84 611.01 136.67 623.10 140.04C635.03 143.38 646.82 147.25 658.41 151.65C669.99 156.04 681.38 160.96 692.52 166.37C703.79 171.85 714.81 177.84 725.54 184.32C736.13 190.72 746.43 197.59 756.41 204.90C766.37 212.21 776.01 219.97 785.28 228.14C794.66 236.40 803.66 245.08 812.25 254.16C820.73 263.11 828.81 272.45 836.45 282.12C844.08 291.79 851.28 301.79 858.01 312.10C864.82 322.52 871.14 333.25 876.97 344.25C882.72 355.10 887.97 366.21 892.71 377.53C897.44 388.84 901.66 400.36 905.34 412.05C909.06 423.86 912.24 435.84 914.86 447.94C917.44 459.87 919.48 471.92 920.97 484.04C922.46 496.14 923.40 508.30 923.79 520.49C924.19 532.79 924.02 545.12 923.29 557.41C922.56 569.53 921.29 581.61 919.47 593.62C917.65 605.60 915.28 617.49 912.37 629.26C909.43 641.14 905.93 652.88 901.90 664.44C897.92 675.84 893.41 687.05 888.40 698.03C883.40 708.99 877.89 719.72 871.90 730.17C865.84 740.73 859.30 751.01 852.29 760.96C845.37 770.77 838.00 780.27 830.22 789.41C822.44 798.53 814.25 807.30 805.67 815.66C796.99 824.12 787.93 832.17 778.51 839.78C769.21 847.29 759.57 854.38 749.61 860.98C739.66 867.58 729.41 873.73 718.83 879.25C708.13 884.82 697.10 889.80 685.61 893.49C674.28 897.12 662.45 899.43 650.56 899.27C638.67 899.12 626.83 896.38 616.10 891.25C605.22 886.05 595.57 878.54 586.93 870.12C578.37 861.78 570.69 852.59 563.22 843.26C555.75 833.92 548.51 824.40 541.27 814.88C533.94 805.24 526.64 795.58 519.34 785.93C512.12 776.39 504.91 766.85 497.69 757.31C490.47 747.76 483.26 738.22 476.04 728.68C468.74 719.03 461.44 709.37 454.13 699.71C446.91 690.18 439.70 680.63 432.44 671.13C425.18 661.62 417.90 652.13 410.29 642.90C402.60 633.58 394.56 624.47 385.36 616.63C376.30 608.91 365.95 602.47 354.51 599.19C343.08 595.91 330.72 596.02 319.34 599.46C307.77 602.95 297.38 609.65 288.27 617.58C279.24 625.46 271.32 634.52 263.58 643.67C255.84 652.83 248.30 662.18 240.06 670.89C231.74 679.69 222.62 687.90 212.02 693.74C201.60 699.49 189.63 702.72 177.76 701.82C165.89 700.91 154.50 695.84 145.42 688.15C136.18 680.32 129.26 670.05 123.95 659.17C118.68 648.36 114.88 636.89 111.78 625.26C108.67 613.61 106.31 601.77 104.48 589.85C102.64 577.76 101.37 565.58 100.66 553.37C99.96 541.29 99.82 529.17 100.22 517.07C100.62 504.94 101.58 492.84 103.08 480.80C104.60 468.59 106.69 456.46 109.33 444.44C111.94 432.55 115.10 420.78 118.79 409.17C122.49 397.54 126.72 386.08 131.46 374.84C136.27 363.44 141.61 352.27 147.45 341.36C153.23 330.57 159.50 320.03 166.23 309.80C172.98 299.56 180.19 289.62 187.83 280.02C195.57 270.29 203.76 260.92 212.36 251.93C220.87 243.04 229.78 234.54 239.05 226.44C248.33 218.34 257.98 210.65 267.95 203.41C278.06 196.08 288.50 189.20 299.23 182.81C309.84 176.49 320.74 170.64 331.88 165.30C343.03 159.95 354.42 155.11 366.01 150.79C377.75 146.41 389.68 142.57 401.77 139.28C413.72 136.03 425.82 133.31 438.01 131.14C450.21 128.98 462.51 127.35 474.86 126.28C487.35 125.20 499.90 124.68 512.44 124.72Z";

/** Rings that open inside the outline while the new chat is set to RSI. */
const RINGS = 7;

/**
 * The cetus glyph silhouette, blown up huge and rendered as a faint single-line
 * outline behind the new-chat empty state — the Linear-style ambient backdrop.
 *
 * Derived from the brand glyph (an Figma "inside-stroke" export): the visible
 * path is a thin ring clipped to the inside of the blob via the SVG <mask>. We
 * strip the original drop-shadow filter and swap the hardcoded white for
 * `currentColor` so it tracks the theme (light/dark) through Tailwind's text
 * color. A radial CSS mask fades the edges so it reads as ambient, not a logo.
 * The grainy light under it, the app icon's, is `.glyph-glow` in
 * styles/glyph-backdrop.css.
 */
export function GlyphBackdrop({
  className,
  rsi = false,
}: {
  className?: string;
  /** Turn the light up and open the rings: the new chat will start an owner. */
  rsi?: boolean;
}) {
  // Unique per instance so two mounted backdrops can't collide on the ids.
  const uid = useId();
  const maskId = `${uid}-mask`;
  const gradId = `${uid}-grad`;
  return (
    <div
      aria-hidden
      data-rsi={rsi || undefined}
      className={cn(
        // Settle in instead of popping at full strength when a new chat opens.
        "glyph-backdrop pointer-events-none absolute inset-0 overflow-hidden select-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-700 motion-safe:ease-out",
      )}
    >
      {/* Takes the hero column's optical-center shift (className) on its own
          layer, so it glides with the column without fighting the fade-in. */}
      <div className={cn("absolute inset-0 panel-motion transition-[translate]", className)}>
      <div className="glyph-glow" />
      <svg
        viewBox="0 0 1024 1024"
        fill="none"
        className="absolute left-1/2 top-1/2 h-[72vmin] w-[72vmin] -translate-x-1/2 -translate-y-[52%] text-primary/[0.16] dark:text-primary/[0.22]"
        style={{
          maskImage:
            "radial-gradient(70% 70% at 50% 47%, #000 48%, transparent 86%)",
          WebkitMaskImage:
            "radial-gradient(70% 70% at 50% 47%, #000 48%, transparent 86%)",
        }}
      >
        <defs>
          {/* Top-faint → bottom-bright fade along the stroke, matching the glow
              that lights the glyph from below. Stops use currentColor so the hue still tracks the
              theme; only the alpha varies down the glyph. */}
          <linearGradient
            id={gradId}
            x1="512"
            y1="108"
            x2="512"
            y2="932"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="currentColor" stopOpacity="0.35" />
            <stop offset="0.55" stopColor="currentColor" stopOpacity="0.62" />
            <stop offset="1" stopColor="currentColor" stopOpacity="1" />
          </linearGradient>
        </defs>
        <mask id={maskId} fill="white">
          <path d={GLYPH_PATH} />
        </mask>
        <path
          d={GLYPH_PATH}
          stroke={`url(#${gradId})`}
          strokeWidth={4}
          fill="none"
          mask={`url(#${maskId})`}
        />
        {/* Each ring is the outline again, smaller and turned a little further,
            so the set spirals inward. */}
        <g className="glyph-rings" stroke={`url(#${gradId})`}>
          {Array.from({ length: RINGS }, (_, i) => (
            <path
              key={i}
              d={GLYPH_PATH}
              strokeWidth={1.25}
              vectorEffect="non-scaling-stroke"
              style={
                {
                  "--ring-scale": 1 - (i + 1) * 0.07,
                  "--ring-turn": `${(i + 1) * -7}deg`,
                  "--ring-opacity": 0.95 - i * 0.08,
                  "--ring-delay": `${(RINGS - 1 - i) * 55}ms`,
                } as CSSProperties
              }
            />
          ))}
        </g>
      </svg>
      </div>
    </div>
  );
}
