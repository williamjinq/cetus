import { createLucideIcon } from "lucide-react";
import { GLYPH_PATH } from "@/components/chat/glyph-backdrop";

/** RSI's icon: the Cetus glyph as a line, sized and weighted like the lucide
 *  icons it sits next to. */
export const RsiIcon = createLucideIcon("Rsi", [
  [
    "path",
    {
      d: GLYPH_PATH,
      // The outline lives in a 1024 box; this fits it to lucide's 24, and the
      // stroke comes out at 2 after scaling.
      transform: "translate(-1.31 -1.31) scale(0.026)",
      strokeWidth: "77",
      key: "glyph",
    },
  ],
]);
