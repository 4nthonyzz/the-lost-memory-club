/**
 * Upper bound of the device pixel ratio the WorldCanvas renders at. R3F clamps the browser's
 * devicePixelRatio into [1, MAX_DEVICE_PIXEL_RATIO]. 1.5 keeps a 2x or 3x display from shading
 * 4x to 9x the pixels of a 1x display. Value unchanged from the previous inline literal.
 */
export const MAX_DEVICE_PIXEL_RATIO = 1.5

/** The dpr range handed to the R3F Canvas. */
export const WORLD_DPR_RANGE: [number, number] = [1, MAX_DEVICE_PIXEL_RATIO]
