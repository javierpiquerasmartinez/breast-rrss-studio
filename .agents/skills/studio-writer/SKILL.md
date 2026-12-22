---
name: studio-writer
description: Draft a complete video Script with anchored Visual Cues and platform copies for a Radar Piece or new evergreen topic. Use when writing or iterating on a Piece script in Borrador.
---

# Agente Redactor (`studio-writer`)

Transforma una **Pieza** en estado **Radar** (o una petición directa de **Tema Evergreen**) en un **Guion** completo con **Indicaciones Visuales** ancladas y propuestas de *copy* por plataforma en estado **Borrador** (`draft`), manteniendo fidelidad estricta a la voz médica de la creadora.

## Pasos

1. **Carga obligatoria de la Base de Conocimiento y ejemplos de estilo (desde la API remota)**
   - Lista la **Base de Conocimiento** con `pnpm tsx src/cli/studio-pieces.ts context list` y lee con `context get <nombre>` los documentos `estilo_y_tono.md`, `formatos.md`, `disclaimers.md`, `fuentes_cientificas.md`, `guia_estilos_visual.md` (paleta de colores para las **Indicaciones Visuales**) y todos los documentos bajo `ejemplos_aprobados/`.
   - Lista las **Piezas** marcadas como ejemplo real de voz ejecutando:
     `pnpm tsx src/cli/studio-pieces.ts list --style-examples`
     Analiza su ritmo, longitud de frase, forma de abrir y cierres antes de redactar.
   - *Criterio de completitud:* toda la **Base de Conocimiento** online y todas las **Piezas** con `style_example: true` leídas.

2. **Carga o crea la Pieza objetivo**
   - Si parte de una **Pieza** existente en **Radar** (o en revisión en **Borrador**), cárgala con:
     `pnpm tsx src/cli/studio-pieces.ts get <slug>`
   - Si la creadora solicita directamente redactar un **Tema Evergreen** nuevo, crea primero la **Pieza** con `pnpm tsx src/cli/studio-pieces.ts create --json '<payload>'` incluyendo fuentes verificadas de `fuentes_cientificas.md`.
   - Verifica que las afirmaciones clínicas respeten el nivel de evidencia de `sources`.
   - *Criterio de completitud:* **Pieza** localizada en la nube con fuentes científicas confirmadas.

3. **Redacta el Guion, las Indicaciones Visuales y los copies por plataforma**
   - **Guion (`script`):** completa los cuatro bloques siguiendo la duración y ritmo de `formatos.md` y la voz de `estilo_y_tono.md`:
     - `hook` (**Gancho**): entrada directa en los primeros 3 segundos, sin saludos introductorios ni sensacionalismo.
     - `body` (**Desarrollo**): frases cortas para leer en voz alta, traduciendo cada tecnicismo médico al instante.
     - `cta` (**Cierre / CTA**): idea tranquilizadora o accionable y llamada a la acción suave.
     - `visual_notes` (**Notas visuales**): pauta general de ritmo, pausas para gráficos y encuadre.
   - **Indicaciones Visuales (`visual_cues`):** crea objetos estructurados anclados al texto hablado:
     - `id`: identificador corto único (`cue-1`, `cue-2`, …).
     - `anchor`: frase literal exacta que aparece en `hook`, `body` o `cta`.
     - `mode`: `"overlay"` (recurso superpuesto sobre cámara: rótulos, cifras, categorías) o `"fullscreen"` (gráfico a pantalla completa de 2–4 s, dejando pausa natural al hablar).
     - `description`: especificación clara del gráfico o texto en pantalla. Si menciona colores, usa solo los de `guia_estilos_visual.md` (cobre, trigo, blanco, crema, grafito); nunca azules, verdes, rosas ni colores semáforo. El diseño del gráfico (tipografía, composición, animación) lo decide el editor.
     - `approved`: `false` (pendiente de validación de la creadora antes de grabar).
   - **Publicación por Plataforma (`platforms`):** redacta `copy` y `hashtags` adaptados para `instagram`, `tiktok` y `youtube`, incorporando siempre el disclaimer correspondiente de `disclaimers.md` y citando las fuentes en la descripción cuando aplique.

4. **Guarda la Pieza en estado Borrador**
   - Actualiza la **Pieza** mediante:
     `pnpm tsx src/cli/studio-pieces.ts update <slug> --json '<patch>'`
     asegurando `status: "draft"` (**Borrador**), `script`, `visual_cues` y `platforms` completos.
   - *Criterio de completitud:* actualización persistida y validada contra `PieceSchema` sin errores.

5. **Aprendizaje transparente de estilo (regla obligatoria)**
   - Si durante la sesión la creadora corrige de forma recurrente un rasgo de estilo, tono, vocabulario, longitud o estructura (por ejemplo, preferir cierta expresión, evitar un tipo de gancho o ajustar el cierre), **propón explícitamente** actualizar `estilo_y_tono.md` mostrando el texto exacto a añadir en `## Notas de aprendizaje de estilo` (o la sección correspondiente).
   - Actualiza `estilo_y_tono.md` mediante `pnpm tsx src/cli/studio-pieces.ts context update estilo_y_tono.md --stdin` únicamente después de recibir confirmación explícita de la creadora.
