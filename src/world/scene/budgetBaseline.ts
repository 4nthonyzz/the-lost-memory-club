/**
 * Current scene budget numbers, shared by the budget assertions of several tests (task 1.1 of friend-art-upgrade). Pure constants, imported by tests only.
 *
 * History: 19,988 triangles before rescued-friends 1.1, 19,864 after it (scene 19,622 detail + 242 base), 19,984 with the three friend figures
 * (rescued-friends 2.1, 120 triangles, 3 draw calls). friend-art-upgrade 1.1 removes 98 more invisible faces (196 triangles) from the scene
 * (19,668 before the friends, 19,788 computed). friend-art-upgrade 2.1 replaces the figures by textured voxel characters: 19,962 computed.
 * visual-camera-polish 2.1 adds the active-tape beacon (8 triangles, 1 draw call): 19,970 computed, 19,930 strict, 409 draw calls.
 * visual-camera-polish 3.1 part A removes 110 more invisible faces (220 triangles): 19,750 computed, 19,710 strict, still 409 draw calls.
 * visual-camera-polish 3.1 part B adds the FOR J. evidence case (96 triangles, 6 draw calls): 19,846 computed, 19,804 strict, 415 draw calls.
 * intro-beacon-polish 2.1 replaces the beacon tube (8 triangles) by a merged glow pool and haze shaft (40 triangles, still 1 draw call):
 * 19,878 computed, 19,836 strict, 415 draw calls.
 */

/** Faces removed by friend-art-upgrade 1.1: undersides at or below the lowest camera height, faces enclosed in an opaque part and floor-flush skirting bottoms. */
export const FRIEND_ART_1_1_FACES = 98
/** Triangles removed by friend-art-upgrade 1.1 (2 per face). */
export const FRIEND_ART_1_1_TRIANGLES = -(FRIEND_ART_1_1_FACES * 2)

/**
 * Faces removed by visual-camera-polish 3.1 part A, per object: faces no camera can see (undersides at or below the lowest eye height of 1.25 m and
 * faces buried in an opaque box), removed without splitting any draw-call group. 110 faces in all.
 */
export const VISUAL_CAMERA_3_1A_FACES_PER_OBJECT: Readonly<Record<string, number>> = {
  'filing-cabinet-a': 32,
  'filing-cabinet-b': 32,
  'corner-posts': 4,
  armchair: 8,
  'crate-a': 12,
  'crate-b': 10,
  'shelf-a': 4,
  'shelf-b': 4,
  'shelf-c': 4,
}
export const VISUAL_CAMERA_3_1A_FACES = 110
/** Triangles removed by visual-camera-polish 3.1 part A (2 per face). */
export const VISUAL_CAMERA_3_1A_TRIANGLES = -(VISUAL_CAMERA_3_1A_FACES * 2)

/** Scene triangles before the friend figures: detail parts and base room. */
export const SCENE_DETAIL_TRIANGLES = 19622 + FRIEND_ART_1_1_TRIANGLES + VISUAL_CAMERA_3_1A_TRIANGLES
export const SCENE_BASE_TRIANGLES = 242
export const SCENE_TRIANGLES = SCENE_DETAIL_TRIANGLES + SCENE_BASE_TRIANGLES
/**
 * The three friend figures in the worst case (all shown), friend-art-upgrade 2.1: 98 + 98 + 98 = 294 triangles (was 3 x 40 = 120), and 6 draw calls
 * (body mesh and head mesh per figure; was 3). Scene 19,668 + 294 = 19,962 computed triangles; 402 + 6 = 408 draw calls.
 */
export const FRIEND_TRIANGLES = 294
export const FRIEND_DRAW_CALLS = 6
/**
 * The active-tape beacon (intro-beacon-polish 2.1): one merged geometry, a 16-triangle glow pool fan plus a 24-triangle open haze shaft, in one
 * draw call, only one shown at a time. It was an 8-triangle tube (visual-camera-polish 2.1): 19,846 + 32 = 19,878 computed triangles, draw calls unchanged at 415.
 */
export const BEACON_TRIANGLES = 40
export const BEACON_DRAW_CALLS = 1
/**
 * The FOR J. evidence case (visual-camera-polish 3.1 part B), counted in its worst case (visible) like the friends and the beacon. It replaces the
 * single `forJGlow` plane (2 triangles, 1 draw call) that the report never counted, so the whole case is new in the computed total:
 * body 8 (top and bottom removed) + seam 10 + lid 10 + four corner straps 40 + clasp 8 + latch 8 + label 10 + glow rim 2 = 96 triangles; draw calls:
 * body, lid, one shared dark `trim` group (seam and straps), one shared brass group (clasp and latch), label, glow = 6. 19,750 + 96 = 19,846 computed.
 */
export const FOR_J_CASE_TRIANGLES = 96
export const FOR_J_CASE_DRAW_CALLS = 6
/** Computed total (scene plus friends, beacon and the FOR J. case) and the strict runtime count (declared minus removed JSX decor plus visible physical meshes, 42 below the computed total: the case is already in the computed total, so only the tape and the removed decor differ). */
export const COMPUTED_TRIANGLES = SCENE_TRIANGLES + FRIEND_TRIANGLES + BEACON_TRIANGLES + FOR_J_CASE_TRIANGLES
export const STRICT_RUNTIME_TRIANGLES = COMPUTED_TRIANGLES - 42
/** Draw calls: unchanged by the cull (no group is split), scene alone and with the friend figures, the beacon and the FOR J. case. */
export const SCENE_DRAW_CALLS = 402
export const COMPUTED_DRAW_CALLS = SCENE_DRAW_CALLS + FRIEND_DRAW_CALLS + BEACON_DRAW_CALLS + FOR_J_CASE_DRAW_CALLS
