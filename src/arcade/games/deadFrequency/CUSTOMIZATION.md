# Dead Frequency "Lost Signal": guía de personalización

Esta guía es para personas que **no conocen TypeScript**. Explica qué valores puedes cambiar de la radio de Dead Frequency (colores, texturas, tamaños, pantalla, onda, perilla, botones, voces, sonidos, escenas, tiempos y efectos) sin tocar las reglas del juego.

Todas las rutas de esta guía son relativas a la carpeta del proyecto. Los nombres entre comillas invertidas, como `palette.signal`, son rutas dentro del archivo `presentationConfig.ts`: el primer nombre es la sección y el siguiente es la propiedad.

## 0. Cómo editar un valor (leer primero)

- Abre el archivo con un editor de texto y busca el nombre de la propiedad.
- Cambia **solo el valor**: lo que está entre las comillas (`'#91E65D'`) o lo que está después de los dos puntos (`speed: 2.2`).
- **Conserva las comas** al final de cada línea y las comillas de los textos. Una coma o llave que falte rompe el archivo.
- Los colores se escriben con 6 dígitos hexadecimales: `#RRGGBB`.
- Guarda y ejecuta las pruebas de la sección 15. Si algún valor es inválido, `presentationConfig.test.ts` lo indica.
- No añadas propiedades nuevas: el juego solo lee las que ya existen en el archivo.

## 1. Qué es cada archivo

Carpeta: `src/arcade/games/deadFrequency/`

| Archivo | Para qué sirve | ¿Cambia las reglas? |
| --- | --- | --- |
| `presentationConfig.ts` | **Solo presentación**: colores, texturas, tamaños, pantalla CRT, onda, perilla, botones, archivos de audio, volúmenes, escenas, tiempos de narración y horror, efectos. | No |
| `config.ts` | **Reglas de juego**: rondas, longitud de secuencias, puntos, errores máximos, umbral y tiempo de sintonía, zonas de los objetivos de sintonía, estabilidad y dificultad. | Sí |
| `deadFrequencyView.css` | Estilos de la barra de idioma y subtítulos, el aviso de pausa y la pantalla final. | No |
| `src/arcade/shared/arcade.css` | Estilos de la caja de la radio (reglas `.df-radio`). Está compartido con otros juegos. Sus colores y tamaños vienen de `presentationConfig.ts`: no hace falta editarlo. | No |
| `cssVars.ts` | Convierte los valores de `presentationConfig.ts` en variables CSS (`--df-...`) y calcula el reparto de la caja. No hace falta editarlo. | No |
| `pixelTextures.ts` | Genera las texturas de píxel art (madera, metal, plástico y rejilla) a partir de `palette`, `buttons.colors` y `textures`. No hace falta editarlo. | No |
| `dialogue.ts` | Textos: líneas de la señal perdida en español e inglés (`LOST_SIGNAL_LINES`). | No |
| `PatternButtons.tsx` | Dibujo de los cuatro iconos de los botones (código de interfaz). | No |

Regla práctica: si solo quieres cambiar cómo se ve o suena, usa `presentationConfig.ts`. Si quieres cambiar la dificultad (por ejemplo dónde caen los objetivos de sintonía), eso está en `config.ts` y requiere acuerdo del equipo (sección 17).

### Estado real de cada propiedad

Todas las propiedades de `presentationConfig.ts` que describe esta guía están **activas**: el juego usa el valor y verás el cambio. Las pocas notas especiales se indican en cada sección.

## 2. Apariencia de la radio y colores (`palette`)

Sección `palette` en `presentationConfig.ts`. Valores actuales:

```ts
  palette: {
    background: '#0C110D',
    wood: '#644632',
    woodDark: '#382419',
    woodLight: '#926841',
    metal: '#9A9175',
    controls: '#C2AB79',
    signal: '#91E65D',
    signalDim: '#1F3A14',
    danger: '#9E3939',
    led: '#E0583A',
    text: '#D8E6C8',
  },
```

Todas están **activas**:

- `palette.background`: fondo de la caja.
- `palette.wood`: tono base de la madera. `palette.woodDark` y `palette.woodLight` son los tonos oscuro y claro con los que se pintan la veta, los bordes y el desgaste (las texturas de la sección 3 se generan a partir de ellos).
- `palette.metal`: base del metal envejecido del marco de la pantalla y de los tornillos.
- `palette.controls`: texto de las teclas REPETIR y TRANSMITIR y marcas alrededor de la perilla.
- `palette.signal`: color de la onda, de las etiquetas de la pantalla CRT, del título, del marco exterior, de la tecla TRANSMITIR y de la luz de conexión.
- `palette.signalDim`: sombra del título y del contador.
- `palette.danger`: color de peligro de la interfaz.
- `palette.led`: luz de peligro.
- `palette.text`: texto de la barra de idioma y de la pantalla final.
- Algunos tonos de detalle (por ejemplo la placa ámbar de frecuencia y el marco del cristal) siguen fijos en `src/arcade/shared/arcade.css`. No hace falta tocarlos para cambiar el aspecto general.

Ejemplo: cambiar la onda de verde a ámbar. Antes:

```ts
    signal: '#91E65D',
```

Después:

```ts
    signal: '#FFB000',
```

## 3. Texturas de píxel art (`textures`)

La madera, el metal, el plástico de los botones y la rejilla del altavoz son imágenes de píxel art que se generan **una sola vez**, de forma determinista, a partir de la paleta. No hay archivos de imagen que reemplazar. Valores actuales:

```ts
  textures: {
    pixelScale: 4,
    seed: 20260,
    wood: { width: 128, height: 64, scratches: 16, wearPatches: 3 },
    metal: { size: 32 },
    plastic: { size: 32 },
    grille: { slotHeight: 4, slotPitch: 8, margin: 6, dust: 90, scratches: 9, wearBlobs: 2 },
  },
```

- `textures.pixelScale` (4): tamaño de un píxel de arte, en píxeles de referencia. Lo usan todos los materiales y las sombras escalonadas. Un valor mayor da píxeles más gruesos.
- `textures.seed` (20260): semilla del generador. La misma semilla da siempre las mismas texturas; otro número entero da un desgaste distinto.
- `textures.wood`: tamaño de la baldosa de madera en píxeles de arte (`textures.wood.width`, `textures.wood.height`, enteros de 16 o más), número de rasguños (`textures.wood.scratches`) y de zonas de desgaste (`textures.wood.wearPatches`).
- `textures.metal.size` y `textures.plastic.size`: lado de la baldosa de metal y de plástico (enteros de 8 o más).
- `textures.grille`: la rejilla del altavoz. `textures.grille.slotHeight` es el alto de una ranura (3 o más), `textures.grille.slotPitch` la distancia de una ranura a la siguiente (al menos `slotHeight` más 2), `textures.grille.margin` el margen hasta el marco (3 o más), y `textures.grille.dust`, `textures.grille.scratches` y `textures.grille.wearBlobs` la cantidad de polvo, rasguños y manchas de desgaste.
- Los contadores deben ser enteros de 0 o más. El tamaño de la rejilla sigue al diseño de la caja (sección 4): no se escribe a mano.
- El color de la madera, del metal y del plástico no está en `textures`: sale de `palette.wood`, `palette.woodDark`, `palette.woodLight`, `palette.metal` y de `buttons.colors` (sección 8).

## 4. Dimensiones, escalado (`layout`) y tipografía (`typography`)

```ts
  typography: {
    fontFamily: '"Courier New", Consolas, "Lucida Console", monospace',
    sizes: { title: 32, label: 19.2, readout: 29.44, small: 17.92 },
    letterSpacing: 1.28,
    textShadow: 2,
  },
  layout: {
    aspectRatio: 16 / 9,
    conceptualWidth: 1280,
    padding: 25.6,
    regions: { header: 0.12, screen: 0.56, buttonsRow: 0.24 },
    columns: { grille: 0.2, screen: 0.52, knobPanel: 0.28 },
    gap: 15.36,
    border: 5,
    panelBorder: 4,
    minRegions: { header: 64, screen: 340, buttonsRow: 120 },
    minColumns: { grille: 180, screen: 560, knobPanel: 300 },
    knobPanel: { padding: 15.36, gap: 12.8, platePadding: 9, plateBorder: 4, minKnob: 200 },
    bottomRow: {
      paddingX: 16,
      paddingY: 10,
      gap: 16,
      padGap: 12,
      keyGap: 12,
      padSize: 88,
      ledSize: 28,
      keyHeight: 60,
      keyPaddingX: 14,
      keyBorder: 3,
      keyWidths: { clear: 112, repeat: 136, transmit: 170 },
    },
  },
```

Todas están **activas**.

Tipografía:

- `typography.fontFamily`: la fuente es una **pila de fuentes monoespaciadas del sistema** porque en el repositorio no existe ninguna fuente de píxeles local. No se carga ninguna fuente externa. Si algún día se añade una fuente local con licencia, se podrá poner aquí.
- `typography.sizes`: tamaños de letra en píxeles de referencia. `typography.sizes.title` es el título, `typography.sizes.label` el contador de ronda y puntos y la etiqueta de la perilla, `typography.sizes.readout` la frecuencia de la placa ámbar y `typography.sizes.small` la unidad MHz y las teclas.
- `typography.letterSpacing` (1.28): espacio extra entre letras.
- `typography.textShadow` (2): desplazamiento de la sombra dura (sin desenfoque) del texto.

Reparto de la caja:

- `layout.aspectRatio`: proporción de la caja. Debe seguir siendo 16:9.
- `layout.conceptualWidth` (1280): ancho de referencia en píxeles. Los tamaños en píxeles se miden sobre una radio de este ancho y luego se escalan con la radio. Si lo cambias, todos esos tamaños cambian a la vez.
- `layout.padding`: margen interior de la caja (arriba se usa el 80 %).
- `layout.gap`, `layout.border` y `layout.panelBorder`: espacio entre paneles, grosor del marco de la caja y grosor del borde de cada panel de madera. Deben ser positivos.
- `layout.regions`: alto relativo de la cabecera (`header`), de la pantalla (`screen`) y de la fila de botones (`buttonsRow`).
- `layout.columns`: ancho relativo del altavoz (`grille`), de la pantalla (`screen`) y del panel de la perilla (`knobPanel`).
- Las fracciones de `layout.regions` y de `layout.columns` no pueden sumar más de 1. Las pruebas lo comprueban.
- `layout.minRegions` y `layout.minColumns`: tamaño mínimo de cada fila y de cada columna. Una fila o columna nunca baja de ese mínimo, aunque su fracción sea menor.
- Distribución de la caja: arriba va la cabecera en todo el ancho. En el medio van el altavoz (columna izquierda), la pantalla (columna central) y el panel de la perilla (columna derecha). **El altavoz ocupa también la altura de la fila de abajo**, y la **fila de botones ocupa las columnas central y derecha juntas** (debajo de la pantalla y del panel de la perilla).
- `layout.knobPanel`: panel derecho con la placa de frecuencia, la perilla y su etiqueta. `layout.knobPanel.padding` y `layout.knobPanel.gap` son el margen y el espacio interior, `layout.knobPanel.platePadding` y `layout.knobPanel.plateBorder` el margen y el borde de la placa, y `layout.knobPanel.minKnob` la perilla más pequeña que el panel debe poder contener (no puede superar `knob.size`).
- `layout.bottomRow`: fila de abajo, con los cuatro botones cuadrados, la luz y las teclas BORRAR, REPETIR y TRANSMITIR. `layout.bottomRow.padSize` es el lado de cada botón, `layout.bottomRow.ledSize` el de la luz, `layout.bottomRow.keyHeight` el alto de las teclas y `layout.bottomRow.keyWidths` (`clear`, `repeat`, `transmit`) su ancho. El resto (`paddingX`, `paddingY`, `gap`, `padGap`, `keyGap`, `keyPaddingX`, `keyBorder`) son márgenes y espacios. Todos deben ser positivos. Si agrandas los botones o las teclas, la fila puede dejar de caber: las pruebas de `cssVars` lo detectan.
- La caja de la radio se adapta al ancho disponible: los tamaños crecen y encogen con ella.

## 5. Pantalla CRT (`crt`)

```ts
  crt: {
    gridColumns: 10,
    gridRows: 6,
    scanlineAlpha: 0.16,
    glow: 0.42,
    curvature: 0.15,
    noiseAlpha: 0.08,
    noiseDensity: 0.01,
    reflectionAlpha: 0.07,
  },
```

Todas están **activas**:

- `crt.gridColumns` y `crt.gridRows`: cuadrícula de fondo.
- `crt.scanlineAlpha`: oscuridad de las líneas de barrido.
- `crt.glow`: brillo de la onda.
- `crt.noiseAlpha`: intensidad de los puntos de ruido, solo con interferencia.
- `crt.noiseDensity` (0.01): parte de los píxeles de arte del cristal que llevan un punto de ruido (0 a 1).
- `crt.reflectionAlpha` (0.07): opacidad del reflejo suave sobre el cristal (0 a 1).
- `crt.curvature`: efecto de pantalla curva. `0` es plana. Con un valor mayor las esquinas de la pantalla se redondean y los bordes se oscurecen un poco. Usa valores pequeños, por ejemplo `0.1` o `0.2`.
- Los valores `scanlineAlpha`, `glow`, `curvature`, `noiseAlpha`, `noiseDensity` y `reflectionAlpha` deben estar entre 0 y 1.

## 6. La onda (`wave`)

```ts
  wave: {
    samples: 160,
    baseAmplitude: 0.8,
    irregularity: 1,
    harmonics: 3,
    noiseAmplitude: 0.5,
    flatVibration: 0.03,
    lineWidth: 2,
    cycles: 3,
    speed: 2.2,
    noiseStepMs: 60,
  },
```

- `wave.samples`: puntos de la línea (más puntos, onda más suave; mínimo 8).
- `wave.baseAmplitude`: altura de la onda cuando la señal está perdida (claridad 0).
- `wave.flatVibration`: altura cuando la señal está limpia (claridad 1). Debe ser menor que `wave.baseAmplitude`.
- `wave.irregularity`, `wave.harmonics` y `wave.noiseAmplitude`: cuánto se deforma la onda cuando la señal es mala.
- `wave.cycles`: cuántas ondulaciones caben en la pantalla.
- `wave.speed`: velocidad de movimiento.
- `wave.noiseStepMs`: cada cuántos milisegundos cambia el patrón de ruido.
- `wave.lineWidth`: grosor de la línea.
- Todas estas propiedades están **activas**.

## 7. La perilla (`knob`) y su sensibilidad

```ts
  knob: {
    sensitivity: 100 / (1.5 * Math.PI),
    ticks: 11,
    grips: 36,
    size: 280,
    indicator: { style: 'line', length: 0.4, width: 6 },
    minAngle: -0.75 * Math.PI,
    sweep: 1.5 * Math.PI,
    fineStep: 1,
    coarseStep: 10,
  },
```

- `knob.sensitivity`: cuánto cambia la sintonía al arrastrar la perilla. Un número mayor la hace más sensible. Si no quieres cuentas, escribe un número simple, por ejemplo `sensitivity: 20,`.
- `knob.ticks`: cantidad de marcas alrededor de la perilla.
- `knob.grips` (36): cantidad de estrías decorativas alrededor de la perilla. Giran con ella.
- `knob.indicator.length`: largo de la aguja.
- `knob.indicator.style`: `'line'` dibuja una aguja y `'dot'` un punto en la punta.
- `knob.indicator.width`: grosor de la aguja o del punto.
- `knob.size` (280): tamaño máximo de la perilla en píxeles de referencia (ver `layout.conceptualWidth`). La perilla nunca sale de su panel: si el panel es más pequeño, se reduce. Un valor menor, por ejemplo `200`, la hace más pequeña. Debe ser al menos `layout.knobPanel.minKnob`.
- `knob.minAngle` y `knob.sweep`: ángulo inicial y recorrido total. El recorrido debe ser menor que una vuelta completa.
- `knob.fineStep` y `knob.coarseStep`: pasos del teclado (flechas, y flechas con Shift). Son una ayuda de presentación; las reglas de sintonía están en `config.ts` (sección 17).
- Todas están **activas**.

## 8. Botones e iconos (`buttons`, `PatternButtons.tsx`)

```ts
  buttons: {
    colors: {
      normalBackground: '#B89A62',
      normalBorder: '#695032',
      normalIcon: '#292219',
      highlight: '#D9C18D',
      shadow: '#443322',
      litBackground: '#9CDB58',
      litBorder: '#D4FF9C',
      litIcon: '#24391B',
    },
    iconCoverage: 0.62,
    pressShift: 1,
    disabledBrightness: 0.6,
    litMs: 400,
    icons: ['heartbeat', 'bell', 'beep', 'melody'],
    names: {
      es: { heartbeat: 'Latido', bell: 'Campana', beep: 'Pitido', melody: 'Melodía' },
      en: { heartbeat: 'Heartbeat', bell: 'Bell', beep: 'Beep', melody: 'Melody' },
    },
    stateNames: {
      es: { pressed: ', pulsado', lit: ', encendido' },
      en: { pressed: ', pressed', lit: ', lit' },
    },
    labels: { repeat: 'REPETIR', transmit: 'TRANSMITIR' },
    labelsEn: { repeat: 'REPEAT', transmit: 'TRANSMIT' },
  },
```

Todas están **activas**:

- `buttons.colors`: colores de los botones. Los botones son de plástico beige envejecido cuando están normales y de verde fósforo cuando están iluminados. `buttons.colors.normalBackground`, `buttons.colors.normalBorder` y `buttons.colors.normalIcon` son el fondo, el borde y el icono normales; `buttons.colors.highlight` y `buttons.colors.shadow` son el brillo y la sombra del relieve; `buttons.colors.litBackground`, `buttons.colors.litBorder` y `buttons.colors.litIcon` son el fondo, el borde y el icono del botón iluminado. También tiñen la textura de plástico (sección 3).
- `buttons.iconCoverage` (0.62): parte de la superficie interior del botón que ocupa el icono (entre 0.6 y 0.65).
- `buttons.pressShift` (1): píxeles de arte que se hunde un botón pulsado (1 o 2).
- `buttons.disabledBrightness` (0.6): brillo de un botón desactivado (0 a 1). El icono sigue reconociéndose.
- `buttons.litMs`: cuánto tiempo queda iluminado un botón al pulsarlo.
- `buttons.icons`: orden de los cuatro botones, que es también el orden del teclado (teclas 1 a 4). Los cuatro iconos son `heartbeat` (línea de electrocardiograma), `bell` (campana), `beep` (punto con ondas) y `melody` (nota musical). Solo se pueden reordenar esos cuatro, y debe haber exactamente cuatro.
- `buttons.names`: nombre accesible de cada icono, que leen los lectores de pantalla, en español (`buttons.names.es`) y en inglés (`buttons.names.en`). Por ejemplo `buttons.names.es.heartbeat` es `Latido`. Cambia solo el texto entre comillas.
- `buttons.stateNames`: palabra que se añade al nombre accesible mientras el botón está pulsado o iluminado, por ejemplo `buttons.stateNames.es.pressed` (`, pulsado`) y `buttons.stateNames.es.lit` (`, encendido`). Hay una versión en inglés en `buttons.stateNames.en`.
- `buttons.labels`: textos en español de las teclas REPETIR y TRANSMITIR (idioma `'es'`). Puedes cambiar el texto entre comillas. La tecla BORRAR tiene su texto fijo en el código.
- `buttons.labelsEn`: los mismos textos en inglés; se muestran cuando el jugador elige inglés.
- No hay estado de falsa activación: un botón solo se ilumina con un sonido válido del patrón o con una pulsación aceptada. No existe ningún color para ese estado.
- Los dibujos de los iconos están en `PatternButtons.tsx`, en la función `PadIcon`: son figuras vectoriales (SVG) de 32 × 32 con bordes nítidos, no una cuadrícula de caracteres. Esto es código de interfaz: si quieres otro dibujo, pide ayuda a un desarrollador.
- Cada estado se distingue también por su forma (hundido, brillo), no solo por el color. No elimines esas diferencias, porque ayudan a la accesibilidad.

## 9. Terror visual (`corruptionByRound`, `effects`) y modos reducidos

`corruptionByRound` define cuánta interferencia hay en cada ronda (1 a 5). Valores actuales:

```ts
const corruptionByRound: Record<DfRound, DfRoundCorruption> = {
  1: { interference: 0.05, glitchChance: 0, distortion: 0, falseButtonActivation: 0, scanlineJitter: 0 },
  2: { interference: 0.15, glitchChance: 0.02, distortion: 0.05, falseButtonActivation: 0, scanlineJitter: 0.5 },
  3: { interference: 0.3, glitchChance: 0.05, distortion: 0.15, falseButtonActivation: 0, scanlineJitter: 1 },
  4: { interference: 0.5, glitchChance: 0.1, distortion: 0.3, falseButtonActivation: 0, scanlineJitter: 2 },
  5: { interference: 0.7, glitchChance: 0.15, distortion: 0.5, falseButtonActivation: 0, scanlineJitter: 3 },
};
```

Por ejemplo, `corruptionByRound.5.interference` es `0.7`. Propiedades de cada ronda:

- `interference`: intensidad de la interferencia en pantalla (0 a 1).
- `glitchChance`: probabilidad por segundo de un fallo breve (0 a 1).
- `distortion`: deformación de onda e imagen (0 a 1).
- `falseButtonActivation`: propiedad heredada que ya no hace nada. Debe valer 0 en todas las rondas (la validación lo exige). No la cambies.
- `scanlineJitter`: temblor horizontal de las líneas de barrido.
- La interferencia no puede bajar de una ronda a la siguiente.

Modos reducidos: el juego tiene los ajustes de accesibilidad `reducedMotion` (menos movimiento) y `reducedDistortion` (menos distorsión). No están en `presentationConfig.ts`: vienen de los ajustes del arcade. Con `reducedDistortion` desaparecen el ruido, el temblor y la corrupción de la pantalla CRT, y la interferencia de la caja baja a una cuarta parte. Con `reducedMotion` la animación se congela. No elimines estos modos.

## 10. Reemplazar voces y sonidos

> Block 08 (integrated build): every recording is listed in the explicit local manifest `audioManifest.ts` and
> ships **disabled** (nothing is requested). The full EN/ES voice list, file names and enabling steps are in
> `src/arcade/README.md` ("DEAD FREQUENCY V3"). Summary below.

Los sonidos son archivos WAV. Carpeta base: `public/arcade-audio-local/dead-frequency/` (la ruta está en `audio.basePath`, valor `'arcade-audio-local/dead-frequency/'`, definida en `DF_AUDIO_BASE_PATH`).

- Efectos de sonido (11): carpeta `sfx/`. Manifiesto: `DF_SFX_MANIFEST` (expuesto como `audio.sfx`, solo los activados). Nombres: `breathing`, `disconnect`, `distant-laugh`, `door-creak`, `entity-breathing`, `final-tone`, `footsteps`, `heavy-breathing`, `knocking`, `urgent-knocking`, `whisper`.
- Voces (12 por idioma): carpetas `voices/en/` y `voices/es/`. Manifiesto: `DF_VOICE_MANIFEST.en` y `DF_VOICE_MANIFEST.es` (expuestos como `audio.voices`, solo los activados). Cada idioma usa solo sus propios archivos.

Cómo activar o reemplazar un archivo:

1. Prepara el audio en formato WAV PCM de 16 bits, mono, 44.1 kHz, con licencia verificada.
2. Cópialo a la carpeta correspondiente con el nombre indicado en `audioManifest.ts`.
3. En `audioManifest.ts`, pon `enabled: true` en esa entrada (o cambia `file` para usar otro nombre).
4. Registra la licencia del archivo en la lista de licencias del proyecto.

Cómo se arma la dirección de cada archivo: el juego une la dirección base del sitio (`BASE_URL` de Vite), el valor de `audio.basePath` y el archivo del mapa. Por ejemplo `knocking` se carga desde `arcade-audio-local/dead-frequency/sfx/knocking.wav`.

Si un archivo falta o no se puede leer, el juego no se rompe: ese sonido no se reproduce y las líneas de voz se muestran como texto (subtítulo) durante el tiempo de `narrative.fallbackMs`. Nunca se lanza un error al jugador.

Si cambias la duración de una voz, ajusta también `narrative.fallbackMs` de esa voz, por ejemplo:

```ts
  'maya-round-01': 5000,
```

Si cambias la duración de un sonido que usa una escena (sección 12), revisa también `durationMs` y `offsetMs` de esa escena.

## 11. Volúmenes, enrutado, fundidos, prioridades, ruido y claridad de voz (`audio`)

Tabla de volúmenes (`audio.gains`), de 0 a 1. Valores actuales:

```ts
  breathing: 0.11, disconnect: 0.18, 'distant-laugh': 0.2, 'door-creak': 0.28,
  'entity-breathing': 0.12, 'final-tone': 0.15, footsteps: 0.23, 'heavy-breathing': 0.22,
  knocking: 0.14, 'urgent-knocking': 0.25, whisper: 0.2,
  'ambient-whisper': 0.1, 'final-whisper': 0.14, 'julian-final': 0.26, 'julian-round-03': 0.24,
  'maya-defeat': 0.24, 'maya-error-01': 0.22, 'maya-response-ok': 0.22, 'maya-round-01': 0.24,
  'maya-round-02': 0.24, 'maya-round-05': 0.24, 'sam-error-02': 0.22, 'sam-round-04': 0.24,
```

- `audio.gains`: por ejemplo `audio.gains.knocking` es `0.14`, `audio.gains.footsteps` es `0.23` y `audio.gains.ambient-whisper` es `0.1`. Son niveles absolutos. Los sonidos del final (`julian-final`, `disconnect`, `final-whisper`, `final-tone`, `maya-defeat`) y las reacciones (`maya-error-01`, `sam-error-02`) conservan sus volúmenes aprobados: no los cambies. Ningún volumen puede superar el límite global de volumen del arcade.
- `audio.routing`: `'radio'` pasa el sonido por el filtro de radio; `'supernatural'` lo deja fuera de la radio, sin filtrar. Dentro de la radio: las voces humanas, `breathing`, `heavy-breathing`, `knocking`, `urgent-knocking` y `disconnect`. Fuera de la radio: `footsteps`, `door-creak`, `distant-laugh`, `entity-breathing`, `whisper`, `final-tone`, `ambient-whisper` y `final-whisper`. Los sonidos fuera de la radio se desplazan un poco (±0.25) a izquierda o derecha.
- `audio.fadeInMs` (200) y `audio.fadeOutMs` (300): fundidos de entrada y salida en milisegundos. No pueden ser demasiado cortos (hay un mínimo global para evitar chasquidos).
- `audio.priorities`: orden de importancia cuando dos sonidos coinciden (número menor gana): `patterns` 1 (tonos de la secuencia), `dialogue` 2 (línea de la ronda), `feedback` 3 (reacciones a acierto y error), `horror` 4. **Activa** en dos decisiones: si `patterns` gana a `feedback`, un tono de la secuencia corta la voz de reacción; si `dialogue` gana a `horror`, mientras suena la línea de la ronda solo puede sonar la respiración suave y con menos volumen (las pausas entre fragmentos admiten cualquier efecto permitido, a volumen normal). Las escenas garantizadas nunca se atenúan por este motivo.
- `audio.staticGain`: volumen del ruido de sintonía, en la misma escala absoluta que las voces. Solo se editan tres números: `audio.staticGain.min` (0.005) es el ruido con la señal limpia, casi inaudible; `audio.staticGain.max` (0.12) es el ruido con la señal perdida; `audio.staticGain.exponent` (1.4) hace que el ruido baje más rápido al acercarse al objetivo. **Cómo escala el ruido con la claridad está fijado dentro del código y no se puede editar**: el ruido va de `max` a `min` al subir la claridad, con la curva que marca el exponente. El ruido solo suena mientras se sintoniza.
- `audio.voiceClarity`: la voz se oye más clara cuanto mejor está sintonizada. La curva es **lineal** (los dos exponentes valen 1). Valores actuales:

```ts
    voiceClarity: {
      minVoiceGain: 0.04,
      maxVoiceGain: 0.26,
      lowpassMinHz: 900,
      lowpassMaxHz: 6000,
      gainExponent: 1,
      filterExponent: 1,
    },
```

  `audio.voiceClarity.minVoiceGain` y `audio.voiceClarity.maxVoiceGain` son el volumen de la voz con la señal peor y mejor; `audio.voiceClarity.lowpassMinHz` y `audio.voiceClarity.lowpassMaxHz` son el filtro que apaga los agudos cuando la señal es mala. `audio.voiceClarity.gainExponent` y `audio.voiceClarity.filterExponent` curvan el cambio: con 1 sube en línea recta, con un valor mayor la mejora llega más tarde.
- `audio.radioFilter`: el filtro de radio. Valores actuales:

```ts
    radioFilter: { highpassHz: 200, lowpassHz: 5500, q: 0.7 },
```

  `audio.radioFilter.highpassHz` corta los graves, `audio.radioFilter.lowpassHz` corta los agudos y `audio.radioFilter.q` (0.7) es la resonancia de los filtros: un valor mayor da un sonido más metálico.

Todas las demás propiedades de esta sección están **activas**.

## 12. Narración, fragmentos, escenas y confirmaciones (`narrative`)

Tiempos de la narración, en milisegundos:

- `narrative.incomingMs` (1200): pausa de "señal entrante" antes de la línea de la ronda.
- `narrative.prepareMs` (800): pausa tras la línea, antes de la secuencia.
- `narrative.reactionMs` (2500): espera máxima de las reacciones a acierto y error.
- `narrative.victorySilenceMs` (3000): silencio antes del final. Debe seguir siendo 3000.
- `narrative.fallbackMs`: duración de cada voz cuando no hay audio (sección 10).

Fragmentos de la línea de la ronda mientras se sintoniza (con mala señal solo se oyen trozos de la voz):

- `narrative.fragmentMinMs` (500) y `narrative.fragmentMaxMs` (1200): duración de cada fragmento.
- `narrative.samFragmentMinMs` (250) y `narrative.samFragmentMaxMs` (550): lo mismo para la línea de Sam, que usa fragmentos más cortos.
- `narrative.fragmentPauseMinMs` (2000) y `narrative.fragmentPauseMaxMs` (4000): silencio entre dos fragmentos.
- `narrative.fragmentMaxRatio` (0.55): parte máxima del audio que puede durar un fragmento.
- `narrative.clarityRampMs` (120): lo que tarda el volumen y el filtro de un fragmento en seguir a la claridad.
- `narrative.fragmentEdgeFadeMs` (80): fundido en cada extremo de un fragmento (máximo 80, y nunca más de la mitad del fragmento).
- Al estabilizarse la señal, el fragmento se desvanece y el mensaje completo suena una sola vez con volumen `audio.voiceClarity.maxVoiceGain` y filtro `audio.voiceClarity.lowpassMaxHz`.

Escenas garantizadas (`narrative.scenes`): cada ronda de la 2 a la 5 tiene una escena de sonido antes del mensaje completo; la ronda 1 no tiene (`narrative.scenes.1` está vacía). Cada escena es una lista de pasos que suenan en orden. Cada paso tiene estas propiedades:

- `id`: el sonido (nombre de las secciones 10 o 11).
- `offsetMs`: dónde empieza el trozo dentro del archivo, en milisegundos.
- `durationMs`: duración del trozo. **`0` significa el archivo completo**, hasta el final.
- `gain`: volumen absoluto del paso (nada se atenúa encima).
- `gapBeforeMs`: silencio entre el final del paso anterior y el inicio de este (se ignora en el primer paso).
- Solo en el último paso, una de estas dos formas de dar paso al mensaje: `gapAfterMs` (silencio entre el final del paso y el inicio del mensaje) o `voiceLeadMs` junto con `gainUnderVoice` (el mensaje empieza `voiceLeadMs` después de que el paso EMPEZÓ, el paso sigue sonando y su volumen baja a `gainUnderVoice` en `narrative.sceneDuckRampMs`).

Valores actuales:

```ts
  2: [{ id: 'breathing', offsetMs: 0, durationMs: 5500, gain: 0.11, gapBeforeMs: 0, voiceLeadMs: 2000, gainUnderVoice: 0.08 }],
  3: [{ id: 'knocking', offsetMs: 0, durationMs: 3000, gain: 0.14, gapBeforeMs: 0, gapAfterMs: 350 }],
  4: [
    { id: 'footsteps', offsetMs: 0, durationMs: 2500, gain: 0.23, gapBeforeMs: 0 },
    { id: 'ambient-whisper', offsetMs: 0, durationMs: 0, gain: 0.1, gapBeforeMs: 350, gapAfterMs: 350 },
  ],
  5: [
    { id: 'door-creak', offsetMs: 5200, durationMs: 1500, gain: 0.28, gapBeforeMs: 0 },
    { id: 'entity-breathing', offsetMs: 0, durationMs: 4500, gain: 0.12, gapBeforeMs: 300, voiceLeadMs: 2000, gainUnderVoice: 0.07 },
  ],
```

- Ronda 2: respiración con `narrative.scenes.2` (primer paso `breathing`, 0 a 5500 ms, volumen 0.11); el mensaje empieza 2000 ms después y la respiración baja a 0.08.
- Ronda 3: `knocking` de 0 a 3000 ms con 0.14, un hueco de 350 ms y entra Julian.
- Ronda 4: `footsteps` de 0 a 2500 ms con 0.23, 350 ms, `ambient-whisper` completo con 0.1, 350 ms y entra Sam.
- Ronda 5: `door-creak` (trozo fijo que empieza en 5200 ms y dura 1500) con 0.28, 300 ms, `entity-breathing` de 0 a 4500 ms con 0.12; el mensaje empieza 2000 ms después y baja a 0.07.
- `narrative.sceneDuckRampMs` (250): duración de la bajada de volumen de un paso bajo el mensaje.
- Si un sonido de la escena no puede sonar (sin audio, silenciado, inglés), no se espera por él y solo se muestra el texto.

Confirmaciones tras una ronda correcta (`narrative.confirmations`):

- `narrative.confirmations.r3SilenceMs` (600): tras la ronda 3, silencio después de la confirmación electrónica.
- `narrative.confirmations.r4TransitionMs` (1000): tras la ronda 4, transición inquietante con material que ya existe.
- La ronda 1 dice "¡Funcionó!" una sola vez por partida, la ronda 2 solo usa la confirmación electrónica y la ronda 5 conserva el final.

## 13. Terror opcional por ronda (`horror`)

```ts
const horrorByRound: Record<DfRound, DfHorrorRound> = {
  1: { allowed: [], minIntervalMs: 60000 },
  2: { allowed: ['breathing', 'knocking'], minIntervalMs: 6000 },
  3: { allowed: ['breathing', 'heavy-breathing', 'knocking', 'whisper'], minIntervalMs: 5000 },
  4: { allowed: ['heavy-breathing', 'entity-breathing', 'urgent-knocking', 'footsteps', 'whisper'], minIntervalMs: 4000 },
  5: { allowed: ['entity-breathing', 'footsteps', 'whisper', 'distant-laugh', 'door-creak'], minIntervalMs: 3000 },
};
```

- `horror.byRound.3.allowed`: efectos permitidos en esa ronda (nombres de la sección 10). Es la **única** lista: el programa no tiene otra copia. `ambient-whisper` se suma automáticamente desde la ronda `horror.ambientWhisperFromRound` (4) en adelante.
- `horror.byRound.3.minIntervalMs`: tiempo mínimo entre dos efectos de terror en esa ronda. En la ronda 1 no suena ninguno (`allowed` vacío).
- `horror.maxConcurrent` (2): cuántos efectos de terror pueden sonar a la vez. Solo se admite 1 o 2.
- `horror.jitterFraction` (0.3): parte extra aleatoria que se suma al intervalo mínimo (0 a 1).
- `horror.resumeDelayMs` (2500): espera antes de retomar el terror tras una fase en la que no puede sonar.
- `horror.fadeInMs`: fundido de entrada de cada efecto opcional, por ejemplo `horror.fadeInMs.footsteps` es `400`.
- `horror.narrativeDuckGain` (0.5): factor de volumen de un efecto opcional que empieza mientras suena la narración. Nunca se aplica a los sonidos de las escenas.
- `horror.duckableIds`: los únicos efectos que pueden empezar mientras suena la narración: `breathing`, `heavy-breathing` y `entity-breathing`.
- `horror.sceneGuardMs` (3000): un efecto opcional con el mismo nombre que un sonido de la escena garantizada de la ronda no se lanza en estos milisegundos antes de que la escena pueda empezar.
- `horror.sceneStopFadeMs` (120): fundido rápido con el que se apaga ese efecto opcional si ya estaba sonando cuando la escena empieza.
- Los efectos opcionales no suenan durante la secuencia, la respuesta ni la preparación, y se cancelan al pausar, reintentar, salir o terminar.

## 14. Activar y desactivar efectos (`effects`)

```ts
  effects: { crtScanlines: true, waveNoise: true, corruption: true, horrorSfx: true, ambientStatic: true },
```

Escribe `true` (activo) o `false` (apagado).

- `effects.corruption`: interferencia y temblor en la pantalla CRT. **Activa.**
- `effects.horrorSfx`: sonidos de terror opcionales. **Activa.**
- `effects.ambientStatic`: ruido de sintonía. **Activa.**
- `effects.crtScanlines`: líneas de barrido de la pantalla CRT (y su temblor). **Activa.**
- `effects.waveNoise`: ruido irregular de la onda cuando la señal es mala. Con `false` la onda sigue deformándose con la mala señal, pero sin ruido. **Activa.**

## 15. Subtítulos, idioma y doblaje en inglés

```ts
    defaultLanguage: 'es',
    subtitlesDefault: false,
```

- `narrative.subtitlesDefault`: `false` empieza sin subtítulos y `true` los muestra desde el principio. El jugador puede cambiarlo en la barra de la vista durante la sesión. Si el audio está silenciado, bloqueado o no disponible, el texto se muestra igual.
- `narrative.defaultLanguage`: `'es'` o `'en'`. Es el idioma con el que empieza la sesión (subtítulos, voces, nombres accesibles y etiquetas de las teclas). El jugador puede cambiarlo en la barra. Con `'en'` no suenan voces, porque solo existe el doblaje en español.
- Los textos de los subtítulos están en `dialogue.ts`, en `LOST_SIGNAL_LINES`. Cada línea tiene este formato:

```ts
  line('round1', 'maya-round-01', 'maya', '¿Hola?... ¿Hay alguien ahí? Si puedes escucharme, responde.', 'Hello?... Is anyone there? If you can hear me, answer.'),
```

  Los datos, en orden, son: el identificador de la línea, el nombre del archivo de voz (sin `.wav`), quién habla, el texto en español y el texto en inglés. Cambia solo los textos entre comillas. Las comillas simples dentro de un texto en inglés obligan a usar comillas dobles.
- Los subtítulos de susurros no muestran nombre de hablante (`anonymous`).

Doblaje en inglés y en español (Block 08):

- El soporte existe para ambos idiomas: `DF_VOICE_MANIFEST.en` y `DF_VOICE_MANIFEST.es` en `audioManifest.ts`. El controlador pregunta `hasRecording(slot, idioma)` y el reproductor (`dfSamples.ts`) busca la voz **solo** en el idioma actual. Una voz que falta en inglés nunca se sustituye por la española (ni al revés): se muestra el subtítulo.
- Ninguna grabación está incluida todavía. Todas las entradas están desactivadas hasta que se aporten archivos con licencia verificada.
- La función heredada `recordingFor` de `dialogue.ts` conserva su comportamiento original (solo español) y ya no la usa el controlador.

## 16. Cómo probar

Abre una terminal en la carpeta del proyecto y ejecuta:

```
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

- `typecheck` busca errores de escritura en el código.
- `test` ejecuta todas las pruebas. `presentationConfig.test.ts` valida los valores y `customizationDoc.test.ts` comprueba que esta guía solo menciona propiedades que existen.
- `build` genera la versión final en la carpeta `dist`. **Un build local es solo para validar: no se distribuye** (ver la nota de licencias de la sección 19).

Para ver el resultado en el navegador:

```
npm.cmd run dev
```

Con el servidor en marcha, abre el arnés de pruebas del arcade: `http://localhost:5173/src/arcade/dev/harness.html` (el puerto puede variar; la terminal muestra la dirección real). Recarga la página después de cada cambio.

## 17. Parámetros de jugabilidad frente a parámetros de presentación

Hay dos archivos de valores con funciones distintas:

- `presentationConfig.ts` (secciones 2 a 15) cambia **solo cómo se ve y suena** el juego. Ningún valor de ese archivo cambia rondas, secuencias, errores, puntos, umbral de sintonía ni tiempo de enganche.
- `config.ts` cambia **las reglas y la dificultad**. **No lo cambies sin acuerdo del equipo**: el juego exige, por ejemplo, 5 rondas, 100 puntos en total y 3 errores como máximo, y comprueba los valores al arrancar.

Zonas de los objetivos de sintonía (`config.ts`, jugabilidad): el objetivo de cada una de las cinco rondas se sortea con una semilla dentro de tres zonas del dial (de 0 a 100): baja (`targetZones.low`, de 15 a 30), central (`targetZones.center`, de 40 a 60) y alta (`targetZones.high`, de 70 a 85). Las zonas deben estar ordenadas y sin solaparse, y dentro del rango seguro (entre `toleranceSteps` y 100 menos `toleranceSteps`). `minInitialDistance` (12) es la distancia mínima entre el dial de inicio y el objetivo de la ronda, para que la ronda nunca empiece ya sintonizada; debe ser mayor que la ventana de enganche (`clarityFalloffSteps` por 1 menos `lockThreshold`) y no superar 50. Desde la tarea 3.22 el valor `defaultTuningTarget` ya no es el objetivo de las rondas (esos se sortean en las zonas); es el valor de sintonía de reserva y la base de la frecuencia en MHz que se muestra.

<!-- gameplay-table:start -->

| Parámetro de `config.ts` | Valor actual | Qué controla |
| --- | --- | --- |
| `defaultTuningTarget` | 62 | Sintonía de reserva y base de los MHz mostrados (no es el objetivo de las rondas). |
| `targetZones.low.min` | 15 | Inicio de la zona baja de los objetivos (dial de 0 a 100). |
| `targetZones.low.max` | 30 | Fin de la zona baja. |
| `targetZones.center.min` | 40 | Inicio de la zona central. |
| `targetZones.center.max` | 60 | Fin de la zona central. |
| `targetZones.high.min` | 70 | Inicio de la zona alta. |
| `targetZones.high.max` | 85 | Fin de la zona alta. |
| `minInitialDistance` | 12 | Distancia mínima entre el dial de inicio y el objetivo de la ronda. |
| `toleranceSteps` | 3 | Margen de sintonía seguro. |
| `clarityFalloffSteps` | 30 | Distancia a la que la claridad llega a 0. |
| `lockThreshold` | 0.9 | Claridad mínima para empezar a enganchar la señal. |
| `lockHoldMs` | 1500 | Tiempo seguido por encima del umbral antes de conectar. |
| `tuningStep` | 1 | Paso normal de sintonía. |
| `tuningLargeStep` | 10 | Paso grande de sintonía. |
| `roundLengths` | 1, 2, 3, 5, 6 | Longitud de la secuencia en cada ronda. |
| `roundPoints` | 10, 15, 20, 25, 30 | Puntos por ronda (deben sumar 100). |
| `maxErrors` | 3 | Errores máximos (debe ser 3). |
| `cueOnMs` | 450 | Duración de cada sonido de la secuencia. |
| `cueGapMs` | 250 | Pausa entre sonidos de la secuencia. |
| `preRollMs` | 400 | Silencio antes de reproducir la secuencia. |
| `manifestationLeadMs` | 800 | Aviso antes de una manifestación (rondas 4 y 5). |
| `stability.initial` | 100 | Estabilidad inicial de la conexión. |
| `stability.recoverPerSec` | 20 | Recuperación de estabilidad por segundo. |
| `stability.unstableBelow` | 30 | Nivel por debajo del cual la conexión se marca inestable. |
| `difficulty.2.drainPerSec` | 5 | Pérdida de estabilidad por segundo en la ronda 2. |
| `dialogueMinMs` | 2500 | Pausa mínima entre rondas. |
| `preTransmissionSilenceMs` | 3000 | Silencio antes de la transmisión final. |

<!-- gameplay-table:end -->

Resumen de las secciones de `presentationConfig.ts`. Ninguna afecta a las reglas:

| Sección de presentación | Qué cambia | Afecta a las reglas |
| --- | --- | --- |
| `palette`, `typography`, `layout` | Colores, texto, reparto de la caja | No |
| `textures` | Madera, metal, plástico y rejilla de píxel art | No |
| `crt`, `wave`, `knob` | Pantalla, onda, perilla | No |
| `buttons` | Colores, iconos, nombres accesibles, etiquetas, tiempo de iluminación | No |
| `corruptionByRound`, `effects` | Terror visual y efectos | No |
| `audio`, `narrative`, `horror` | Archivos, volúmenes, enrutado, claridad de voz, escenas, tiempos de narración y terror | No |

## 18. Archivos de otros integrantes: no modificar

Estos archivos pertenecen a otras personas del equipo. No los edites para personalizar Dead Frequency:

- Snake: `src/arcade/games/snake/`.
- Unknown Opponent: `src/arcade/games/unknownOpponent/`.
- El mundo 3D: `src/world/`.
- Las cintas y recuerdos: `src/memories/`.
- La interfaz compartida: `src/ui/`.
- Los contratos y el estado global: `src/core/`.
- La aplicación principal: `src/App.tsx`.
- Los módulos compartidos del arcade: `src/arcade/shared/`. Esto incluye `src/arcade/shared/arcade.css`: lo usan los tres juegos.

Todo lo que necesitas para Dead Frequency está en `src/arcade/games/deadFrequency/` y en la carpeta de audio `public/arcade-audio-local/dead-frequency/`.

## 19. Nota de licencias

Los archivos WAV de `public/arcade-audio-local/` están **excluidos localmente de Git** hasta que se revisen sus licencias: no se suben al repositorio. Al construir el proyecto, Vite copia la carpeta `public/` a `dist/`, así que un build hecho en un equipo que tiene los WAV **incluye esos audios**. Por eso un build local es solo para validar y **no debe distribuirse ni publicarse** sin autorización del equipo. Registra la licencia de cualquier audio nuevo en `docs/THIRD_PARTY_ASSETS.md`.
