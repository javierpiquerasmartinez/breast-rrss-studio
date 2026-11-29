---
name: studio-video-editor
description: Edit and assemble a recorded Piece video into a polished 9:16 Reel using Whisper word-level silence/retake removal, bespoke animated HyperFrames motion graphics + karaoke captions, zoom emphasis, subtle SFX, and capcut-kit. Use when running postproduction on a Pendiente de editar Piece, previewing its visual plan, or re-rendering approved Visual Cues into a CapCut project and edited.mp4.
---

# Agente Editor de vídeo (`studio-video-editor`)

Transforma una **Pieza** en estado **Pendiente de editar** (`to_edit`) con vídeo bruto vinculado (`media.raw`) e **Indicaciones Visuales** aprobadas en un **Reel profesional listo para publicar** (`9:16`, `1080×1920`):

- **Corte quirúrgico** de silencios muertos y tomas repetidas/trabas a partir de transcripción palabra a palabra (Whisper).
- **Reencuadre vertical `9:16`** cuando el bruto sea horizontal (`16:9`).
- **Gráficos animados a medida con HyperFrames** (nunca cajas de texto genéricas ni estáticas): citas científicas con subrayado animado, diagramas SVG animados y *lower-thirds* cinéticos con transparencia alfa real (ProRes 4444 `--format mov`).
- **Subtítulos dinámicos palabra a palabra** sincronizados en zona segura.
- **Énfasis de cámara** (zoom-in / zoom-out en ganchos, preguntas y matices clave) y **SFX sutiles** (`highlight`, `swoosh`, `pop`) en entradas de gráficos.
- **Doble entrega:** proyecto editable de **CapCut** (`capcut-kit`) + archivo final reproducible **`content/<slug>/media/edited.mp4`** vinculado en `piece.md` con transición a **Editado** (`edited`).

## Requisitos previos del entorno

- `hyperframes` instalado como dependencia local (`pnpm exec hyperframes render`) + skills oficiales de HyperFrames en `.agents/skills/hyperframes/`.
- `uv` y `uvx` en el `PATH` (para transcripción rápida en Apple Silicon vía `uvx --from mlx-whisper mlx_whisper` y ejecución de `capcut-kit`).
- `CAPCUT_KIT_DIR` configurado en `.env` (ej. `/Users/javipiqueras/git/jpdev/capcut-kit`) con `capcut-bridge.py`.
- `ffmpeg` / `ffprobe` en el `PATH` + aplicación de escritorio de CapCut instalada en macOS.

## Estándar visual de marca (Dra. Tania Valverde)

- **Formato por defecto:** `9:16` (`1080×1920`, `30 fps`), salvo indicación expresa de la creadora.
- **Paleta editorial:** crema cálido `#fdfaf7`, rosa editorial `#b55365` / `#8f3747`, acento pastel `#f4b6c2`, tinta oscura `#1e242b`, resaltador amarillo suave `#fde68a` (para subrayados de artículos).
- **Zonas seguras:** dejar libres los 180 px superiores y los **300 px inferiores** (interfaz de Instagram Reels / TikTok). Colocar los subtítulos en torno a `bottom: 320px` y los *lower-thirds* por encima de los subtítulos (`top: 1180px`) para evitar cualquier colisión.

## Flujo obligatorio de postproducción

### 1. Verifica la Pieza y el vídeo bruto

1. Ejecuta `pnpm tsx src/cli/studio-pieces.ts get <slug>` y comprueba:
   - `media.raw` apunta a un archivo existente dentro de `content/<slug>/media/`.
   - `status` es `to_edit` (**Pendiente de editar**) o `edited` (re-edición).
   - Revisa `visual_cues` aprobadas (`approved: true`). Si faltan aprobaciones importantes, pregunta antes de omitirlas.
2. Inspecciona `media/raw.*` con `ffprobe` para conocer resolución, orientación, códec y duración.
3. Si el bruto es horizontal (`16:9`, ej. `1920×1080`) y el objetivo es `9:16`, genera una copia reencuadrada vertical limpia en `/tmp/<slug>-work/raw-9x16.mp4` (`crop=ih*9/16:ih,scale=1080:1920`, H.264 `yuv420p`, AAC 192k) manteniendo intacto el `media/raw.*` original.

### 2. Transcripción palabra a palabra y EDL quirúrgico (`cuts.json`)

1. Extrae audio WAV mono 16 kHz y transcribe con marcas de tiempo por palabra:
   ```bash
   ffmpeg -y -i content/<slug>/media/raw.* -vn -ac 1 -ar 16000 /tmp/<slug>-work/audio.wav
   uvx --from mlx-whisper mlx_whisper /tmp/<slug>-work/audio.wav \
     --model mlx-community/whisper-small-mlx --language es \
     --word-timestamps True --output-format json --output-dir /tmp/<slug>-work
   ```
2. Lee la transcripción completa con marcas de tiempo y construye `/tmp/<slug>-work/cuts.json` (contrato de `capcut-kit`: `{ clip, fps, segments: [{ clip, start, end, note }] }`):
   - Recorta todo silencio muerto inicial y final.
   - **Elimina tomas repetidas, trabas y falsos inicios** (conserva siempre la última toma limpia y fluida).
   - Recorta pausas internas largas (`>= 0.40s`) dejando un respiro natural (`~0.08s`).
3. Remapea todas las palabras y marcas de tiempo al nuevo timeline recortado (`/tmp/<slug>-work/remapped-transcript.json`), deduplicando palabras en bordes de corte y corrigiendo ortografía médica española (nombres de autores, términos clínicos).
4. Localiza el **segundo exacto** en el timeline recortado donde la creadora pronuncia el ancla de cada **Indicación Visual** aprobada.

### 3. Diseña y renderiza gráficos animados a medida con HyperFrames

**Regla crítica:** nunca entregues tarjetas de texto estáticas ni genéricas. Lee `.agents/skills/hyperframes/SKILL.md` (y `references/runtimes.md`) y crea composiciones HTML deterministas controladas por `hf-seek` en `content/<slug>/media/graphics/`:

- **Cita científica (`overlay`):** tarjeta editorial tipo *paper* / PubMed con cabecera de revista/autores y **subrayado fluorescente animado** (`clip-path` o `scaleX`) sincronizado con el momento en que la creadora menciona el dato.
- **Explicación clínica / diagrama (`fullscreen`):** **diagrama SVG animado** (trazos `stroke-dashoffset`, capas progresivas, comparativas visuales claras y etiquetas legibles en móvil).
- **Matiz / advertencia (`overlay`):** *lower-third* editorial cinético con barra lateral animada y jerarquía tipográfica limpia.

Renderiza cada composición respetando el canal alfa real:
- Para **`overlay`**: pasa **siempre `--format mov`** (genera ProRes 4444 `yuva444p12le` con transparencia real):
  ```bash
  pnpm exec hyperframes render content/<slug>/media/graphics \
    --composition 01-cue-1-overlay.html --format mov \
    --output content/<slug>/media/graphics/01-cue-1-overlay.mov --fps 30 --quality looks
  ```
- Para **`fullscreen`**: pasa `--format mp4`.
- Verifica con `ffprobe` que todos los `.mov` de overlay tengan `pix_fmt=yuva444p12le` (o `yuva444p10le`).

### 4. Subtítulos dinámicos palabra a palabra (`captions-overlay.mov`)

1. Agrupa el transcript remapeado en bloques breves de 3–4 palabras (rompiendo en signos de puntuación y pausas `>= 0.45s`).
2. Genera `content/<slug>/media/graphics/captions-overlay.html` con animación determinista `hf-seek` (píldora oscura de alto contraste en `bottom: 320px`, palabra activa resaltada en rosa claro `#f9c6d0` con ligero pop `scale(1.07)`).
3. Renderiza con `--format mov --fps 30 --quality looks` a `content/<slug>/media/graphics/captions-overlay.mov`.

### 5. SFX sutiles y ensamblaje en CapCut (`capcut-kit`)

1. Prepara efectos de sonido discretos (`highlight.wav`, `swoosh.wav`, `pop.wav`) para acompañar la entrada de cada gráfico (volumen de mezcla discreto, sin competir con la voz).
2. Prepara el directorio de trabajo del contrato de `capcut-kit` en `<padre-de-CAPCUT_KIT_DIR>/projects/<slug>/`:
   - `raw/raw-9x16.mp4` (o el clip de referencia de `cuts.json`)
   - `transcript/cuts.json`
   - `assets/` con todos los gráficos `.mov`/`.mp4` + `captions-overlay.mov`
   - `graphics-plan.json` con los timestamps exactos remapeados
3. Ejecuta desde `CAPCUT_KIT_DIR`:
   - `uv run capcut-bridge.py replay <slug> --name <slug>` (crea el proyecto editable en CapCut con todos los cortes)
   - `uv run capcut-bridge.py graphics <slug> <slug>` (coloca gráficos y subtítulos en el timeline)
   - Aplica **zoom-in / zoom-out de énfasis** (`keyframe` / `transform` `1.06–1.11`) en gancho, preguntas clave, matiz clínico y CTA.
   - Coloca los SFX en los puntos de entrada de cada gráfico.

### 6. Renderiza `media/edited.mp4`, verifica fotogramas y actualiza la Pieza

1. Ensambla con `ffmpeg` el archivo final reproducible **`content/<slug>/media/edited.mp4`** (`1080×1920`, H.264 `yuv420p`, AAC 192k, `+faststart`) aplicando exactamente:
   - Los segmentos de `cuts.json` con el énfasis de zoom en los beats seleccionados.
   - Superposición con canal alfa real de los overlays (`01-cue-1-overlay.mov`, `03-cue-3-overlay.mov`), inserción de los fullscreen (`02-cue-2-fullscreen.mp4`) y capa superior de subtítulos (`captions-overlay.mov`).
   - Mezcla de audio con los SFX en los timestamps exactos (`amix` / `adelay`, SFX atenuados `-14 dB` a `-18 dB`).
2. **Verificación visual obligatoria:** extrae al menos 3 fotogramas clave de `content/<slug>/media/edited.mp4` (uno por cada **Indicación Visual** + subtítulos) con `ffmpeg -ss <t> -i content/<slug>/media/edited.mp4 -frames:v 1` e inspecciónalos con `read_file` para confirmar:
   - Encuadre vertical `9:16` limpio con la doctora bien centrada.
   - Transparencia alfa real en los overlays (vídeo visible detrás).
   - Gráficos animados legibles, estéticos y sin solapamiento con los subtítulos.
3. Vincula el vídeo final y pasa la **Pieza** a **Editado**:
   ```bash
   pnpm tsx src/cli/studio-pieces.ts update <slug> --json '{"status":"edited","media":{"edited":"media/edited.mp4"}}'
   ```
4. Limpia los archivos temporales en `/tmp/<slug>-work/`.

### 7. Resumen final para la creadora

Responde en español usando el vocabulario de `GLOSSARY.md` indicando:
- `slug`, duración original vs. duración final recortada (silencios y tomas repetidas eliminadas) y confirmación del estado **Editado**.
- Detalle de los gráficos animados creados en `content/<slug>/media/graphics/` (diferenciando superpuestos con alfa y pantalla completa), subtítulos dinámicos, puntos de zoom y SFX.
- Nombre del proyecto editable listo en CapCut y confirmación de que `media/edited.mp4` ya puede previsualizarse directamente en la pestaña **Vídeo** de la app web.
