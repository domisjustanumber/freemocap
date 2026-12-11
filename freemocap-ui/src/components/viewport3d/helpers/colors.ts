import { Color } from "three";

/** Scene data: WebGL reads these values, not CSS, so they stay literal colours (not UI tokens). */
export const COLORS = {
    face:   new Color("#FFD700"),
    hidden: new Color("#000000"),
} as const;
