/**
 * Current scene budget numbers, shared by the budget assertions of several tests (task 1.1 of friend-art-upgrade). Pure constants, imported by tests only.
 *
 * History: 19,988 triangles before rescued-friends 1.1, 19,864 after it (scene 19,622 detail + 242 base), 19,984 with the three friend figures
 * (rescued-friends 2.1, 120 triangles, 3 draw calls). friend-art-upgrade 1.1 removes 98 more invisible faces (196 triangles) from the scene
 * (19,668 before the friends, 19,788 computed). friend-art-upgrade 2.1 replaces the figures by textured voxel characters: 19,962 computed.
 */

/** Faces removed by friend-art-upgrade 1.1: undersides at or below the lowest camera height, faces enclosed in an opaque part and floor-flush skirting bottoms. */
export const FRIEND_ART_1_1_FACES = 98
/** Triangles removed by friend-art-upgrade 1.1 (2 per face). */
export const FRIEND_ART_1_1_TRIANGLES = -(FRIEND_ART_1_1_FACES * 2)

/** Scene triangles before the friend figures: detail parts and base room. */
export const SCENE_DETAIL_TRIANGLES = 19622 + FRIEND_ART_1_1_TRIANGLES
export const SCENE_BASE_TRIANGLES = 242
export const SCENE_TRIANGLES = SCENE_DETAIL_TRIANGLES + SCENE_BASE_TRIANGLES
/**
 * The three friend figures in the worst case (all shown), friend-art-upgrade 2.1: 98 + 98 + 98 = 294 triangles (was 3 x 40 = 120), and 6 draw calls
 * (body mesh and head mesh per figure; was 3). Scene 19,668 + 294 = 19,962 computed triangles; 402 + 6 = 408 draw calls.
 */
export const FRIEND_TRIANGLES = 294
export const FRIEND_DRAW_CALLS = 6
/** Computed total (scene plus friends) and the strict runtime count (declared minus removed JSX decor plus visible physical meshes, 40 below the computed total). */
export const COMPUTED_TRIANGLES = SCENE_TRIANGLES + FRIEND_TRIANGLES
export const STRICT_RUNTIME_TRIANGLES = COMPUTED_TRIANGLES - 40
/** Draw calls: unchanged by the cull (no group is split), scene alone and with the friend figures. */
export const SCENE_DRAW_CALLS = 402
export const COMPUTED_DRAW_CALLS = SCENE_DRAW_CALLS + FRIEND_DRAW_CALLS
