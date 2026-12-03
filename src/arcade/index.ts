/**
 * Public entry of `src/arcade/`. The application shell (through `src/ui/ArcadeCabinets.tsx`) imports the
 * custom minigames from here, so no other module reaches into the arcade internals.
 *
 * SNAKE.EXE, LAST EXIT (UNKNOWN OPPONENT) and DEAD FREQUENCY V3 are integrated. Components here take plain props (language, mute, reduced
 * distortion, two result callbacks). They import nothing from `src/ui`, `src/memories`, `src/world`,
 * `src/App` or `src/core`: progression stays in the application.
 */
export { SnakeArcade, type SnakeArcadeProps } from './adapters/SnakeArcade';
export { createSnakeRunBridge, SNAKE_DEFEAT_HOLD_MS, type SnakeRunBridge } from './adapters/snakeRunBridge';
export type { SnakeLanguage } from './games/snake/snakeText';
export { UnknownOpponentArcade, type UnknownOpponentArcadeProps } from './adapters/UnknownOpponentArcade';
export {
  createUnknownOpponentRunBridge,
  UO_DEFEAT_HOLD_MS,
  type UnknownOpponentRunBridge,
} from './adapters/unknownOpponentRunBridge';
export { DeadFrequencyArcade, type DeadFrequencyArcadeProps } from './adapters/DeadFrequencyArcade';
export { createDeadFrequencyRunBridge, type DeadFrequencyRunBridge } from './adapters/deadFrequencyRunBridge';
