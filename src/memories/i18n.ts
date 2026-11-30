import type { TransportMode } from './restoration/types';

export type Language = 'en' | 'es';

export interface PlayerStrings {
  region: string;
  screenLabel: string;
  modes: Record<TransportMode, string>;
  rewind: string;
  play: string;
  pause: string;
  stop: string;
  fastForward: string;
  stepBack: string;
  stepForward: string;
  trackingDown: string;
  trackingUp: string;
  trackingSlider: string;
  trackingLabel: string;
  signalLabel: string;
  mute: string;
  unmute: string;
  close: string;
  clueRecorded: string;
  perfectTracking: string;
  inserting: string;
  hint: string;
  keyboardHelp: string;
  capturePrompt: string;
  captured: string;
  timeline: string;
  timelineAnomaly: string;
  stepPause: string;
  stepTune: string;
  anomalyHud: string;
  captureButton: string;
  missedAnomaly: string;
}

const EN: PlayerStrings = {
  region: 'VHS player',
  screenLabel: 'Tape playback screen',
  modes: { stopped: 'STOP', playing: 'PLAY', paused: 'PAUSE', rewind: 'REW', ffwd: 'FF' },
  rewind: 'Rewind',
  play: 'Play',
  pause: 'Pause',
  stop: 'Stop',
  fastForward: 'Fast forward',
  stepBack: 'Previous frame',
  stepForward: 'Next frame',
  trackingDown: 'Tracking down',
  trackingUp: 'Tracking up',
  trackingSlider: 'Tracking adjustment',
  trackingLabel: 'Tracking',
  signalLabel: 'Signal',
  mute: 'Mute',
  unmute: 'Unmute',
  close: 'Eject and close',
  clueRecorded: 'CLUE RECORDED',
  perfectTracking: '100% TRACKING \u00b7 PERFECT SIGNAL',
  inserting: 'INSERTING TAPE \u00b7 PLEASE WAIT',
  hint: 'Pause on the strange frame and adjust the tracking.',
  keyboardHelp: 'Space play/pause \u00b7 \u2190/\u2192 rewind/forward \u00b7 , . step frame \u00b7 [ ] or \u2193/\u2191 tracking (Shift for \u00b15) \u00b7 Esc close',
  capturePrompt: 'Press Space or click to capture memory',
  captured: 'MEMORY CAPTURED',
  timeline: 'Tape position',
  timelineAnomaly: 'Anomaly zone',
  stepPause: '1. Pause on the anomaly',
  stepTune: '2. Tune the tracking',
  anomalyHud: 'ANOMALY DETECTED \u2014 CAPTURE IT NOW',
  captureButton: '[SPACE] CAPTURE ANOMALY NOW!',
  missedAnomaly: 'Anomaly missed \u2014 Replay the tape and press [SPACE] during the distortion to capture the Polaroid',
};

const ES: PlayerStrings = {
  region: 'Reproductor VHS',
  screenLabel: 'Pantalla de reproducci\u00f3n de la cinta',
  modes: { stopped: 'DETENIDO', playing: 'REPRODUCIENDO', paused: 'PAUSA', rewind: 'REBOBINANDO', ffwd: 'AVANZANDO' },
  rewind: 'Rebobinar',
  play: 'Reproducir',
  pause: 'Pausar',
  stop: 'Detener',
  fastForward: 'Avance r\u00e1pido',
  stepBack: 'Fotograma anterior',
  stepForward: 'Fotograma siguiente',
  trackingDown: 'Bajar tracking',
  trackingUp: 'Subir tracking',
  trackingSlider: 'Ajuste de tracking',
  trackingLabel: 'Tracking (Sinton\u00eda)',
  signalLabel: 'Se\u00f1al',
  mute: 'Silenciar',
  unmute: 'Activar sonido',
  close: 'Expulsar y cerrar',
  clueRecorded: 'PISTA REGISTRADA',
  perfectTracking: '100% TRACKING \u00b7 SE\u00d1AL PERFECTA',
  inserting: 'INSERTANDO CINTA \u00b7 ESPERA',
  hint: 'Pausa en el fotograma extra\u00f1o y ajusta el tracking.',
  keyboardHelp: 'Espacio reproducir/pausa \u00b7 \u2190/\u2192 rebobinar/avanzar \u00b7 , . fotograma \u00b7 [ ] o \u2193/\u2191 tracking (May\u00fas para \u00b15) \u00b7 Esc para cerrar',
  capturePrompt: 'Pulsa Espacio o haz clic para capturar el recuerdo',
  captured: 'RECUERDO CAPTURADO',
  timeline: 'Posici\u00f3n en la cinta',
  timelineAnomaly: 'Zona de anomal\u00eda',
  stepPause: '1. Pausa en la anomal\u00eda',
  stepTune: '2. Ajusta el tracking',
  anomalyHud: 'ANOMAL\u00cdA DETECTADA \u2014 CAPT\u00daRALA YA',
  captureButton: '[ESPACIO] \u00a1CAPTURA LA ANOMAL\u00cdA YA!',
  missedAnomaly: 'Anomal\u00eda perdida \u2014 Reproduce la cinta de nuevo y pulsa [ESPACIO] durante la distorsi\u00f3n para capturar la Polaroid',
};

export function getPlayerStrings(language: Language): PlayerStrings {
  return language === 'es' ? ES : EN;
}
