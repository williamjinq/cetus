import localFont from "next/font/local";

// Fonts used by the app, all self-hosted from @fontsource (SIL OFL) so the
// open-source build ships without any proprietary fonts:
// - Inter (variable) for the UI — the Linear-style sans; CJK falls through to
//   the system stack (PingFang SC) in globals.css. Mono follows the OS.
// - Old Standard TT for the serif headings and hero titles.
//
// NOTE: next/font requires every value here — including `src` paths — to be a
// literal written inline (no helpers/variables), hence the repeated paths.

export const oldStandard = localFont({
  variable: "--font-old-standard",
  display: "swap",
  // Size the fallback from serif metrics (the default is Arial) so the italic
  // headline doesn't reflow when the face swaps in on first paint.
  adjustFontFallback: "Times New Roman",
  src: [
    { path: "../../node_modules/@fontsource/old-standard-tt/files/old-standard-tt-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../../node_modules/@fontsource/old-standard-tt/files/old-standard-tt-latin-400-italic.woff2", weight: "400", style: "italic" },
    { path: "../../node_modules/@fontsource/old-standard-tt/files/old-standard-tt-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
});

export const inter = localFont({
  variable: "--font-inter",
  display: "swap",
  src: [
    { path: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", weight: "100 900", style: "normal" },
  ],
});

/** Font variables applied on <html> so `--font-old-standard` resolves; the
 *  sans and serif role vars in globals.css point at them. */
export const fontVariables = `${inter.variable} ${oldStandard.variable}`;
