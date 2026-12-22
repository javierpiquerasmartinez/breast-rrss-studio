---
name: studio-video-editor
description: Edit and assemble a recorded Piece video into a polished 9:16 Reel using Whisper large-v3-turbo silence/retake removal with re-transcription verification, HyperFrames registry components + media-use SFX/grading + editorial captions, animated zoom keyframes, and capcut-kit. Use when running postproduction on a Pendiente de editar Piece, previewing its visual plan, or re-rendering approved Visual Cues into a CapCut project and edited.mp4.
---

# Agente Editor de vídeo (`studio-video-editor`)

Transforma una **Pieza** en estado **Pendiente de editar** (`to_edit`) con vídeo bruto vinculado (`media.raw`) e **Indicaciones Visuales** aprobadas en un **Reel profesional listo para publicar** (`9:16`, `1080×1920`), apoyándose obligatoriamente en las skills reales de **`hyperframes`** (`.agents/skills/hyperframes`, `hyperframes-registry`, `media-use`) y en los presets y comandos de **`capcut-kit`**:

- **Corte quirúrgico verificado** con `whisper-large-v3-turbo` + `silencedetect` + **re-transcripción obligatoria del audio cortado** para demostrar que no queda ninguna toma repetida, traba ni silencio muerto.
- **Reencuadre `9:16` + etalonaje editorial + voz de estudio** (`highpass`, EQ de presencia, compresión suave, `loudnorm -14 LUFS` y micro-crossfades en los cortes).
- **Gráficos animados con componentes reales de `hyperframes-registry`** (`catalog` / `add`: `inline-highlight`, `lt-clean-bar`, `caption-editorial-emphasis`, curvas GSAP) **reestilizados con la paleta de `guia_estilos_visual.md`** — **prohibido** crear cajas genéricas ni tapar los ojos en cámara.
- **SFX reales vía `media-use`** (`pnpm exec hyperframes media-use resolve --type sfx`).
- **Doble entrega:** proyecto editable de **CapCut** en caché local (`.studio-cache/<slug>/media/`, `capcut-kit` con `replay`, `graphics`, `add-overlay` y `keyframe` animados) + archivo final reproducible **`edited.mp4`** verificado fotograma a fotograma, subido a **Cloudflare R2** (`pieces/<slug>/edited.mp4`) y vinculado en la **Pieza** con transición a **Editado** (`edited`).

## Requisitos previos del entorno

- `hyperframes` instalado como dependencia local (`pnpm exec hyperframes`) + skills en `.agents/skills/hyperframes/`, `.agents/skills/hyperframes-registry/` y `.agents/skills/media-use/`.
- `uv` / `uvx` en el `PATH` (`uvx --from mlx-whisper mlx_whisper` en Apple Silicon y `uv run capcut-bridge.py`).
- `CAPCUT_KIT_DIR` configurado en `.env` (ej. `/Users/javipiqueras/git/jpdev/capcut-kit`) con sus presets en `presets/tiktok-raw-style.md` y `presets/captions-style.md`. De esos presets solo se usan las reglas de flujo (transcribir una vez, temporización, correcciones, fraseo de 2–4 palabras); sus secciones **«THE LOOK»** son placeholders y quedan **sustituidas** por el «Estándar visual de marca» de esta skill y la paleta de la creadora.
- `ffmpeg` / `ffprobe` en el `PATH` + aplicación de escritorio de CapCut instalada en macOS.

## Estándar visual de marca (Dra. Tania Valverde)

**Colores:** la única fuente es `guia_estilos_visual.md` de la **Base de Conocimiento** online (paleta de la creadora). Léela antes de diseñar; si un componente de `hyperframes-registry` o un preset de `capcut-kit` trae otros colores, se reestiliza con esa paleta. Resumen: cobre `#C07838` (acento, nunca fondo dominante), trigo `#F5DEBB`, blanco `#FFFFFF`, grafito `#222222`, crema `#FBF6EF`, cobre oscuro `#6B4010` (solo texto sobre trigo); subtítulos en hueso `#FAF6EE` o arena `#F2E2B0`. Máximo 3 colores activos; nunca cobre con azules o verdes.

Todo lo demás (tipografía, infografías, gráficos animados, subtítulos y composición) lo define esta skill:

### Formato y composición

- **Formato:** `9:16` (`1080×1920`, `30 fps`).
- **Sin elementos fijos de plantilla:** no se añaden tag de categoría, título fijo ni barra inferior con el handle.
- **Regla anti-solapamiento facial:** nunca colocar overlays sobre los ojos o la boca de la doctora. Las tarjetas superiores van compactas por encima de la cabeza; los *lower-thirds* van sobre el torso, por encima de la banda de subtítulos.

### Tipografía

Solo **Playfair Display** (titulares de tarjetas y gráficos) e **Inter** (todo lo demás), cargadas con `@font-face` desde Google Fonts en cada proyecto de HyperFrames. Máximo 2 pesos por pieza. Los componentes del registry que traigan otra fuente o cursiva serif se reestilizan.

| Elemento | Fuente | Peso | Tamaño en lienzo 1080 |
|----------|--------|------|------------------------|
| Titular de tarjeta o gráfico | Playfair Display | 400–500 | 60–108 px (nunca por debajo de 60 px) |
| Subtítulos quemados | Inter | 500 (énfasis 600) | 48–56 px |
| Encabezado de tarjeta / lista / etiqueta | Inter | 500 | 44–54 px |

### Subtítulos

- Activados en todos los vídeos, centrados en la banda `y 1152–1440` (60–75 % de la altura); **nunca por debajo de `y 1440`** (lo tapa la interfaz de Instagram).
- Inter 500 con la palabra clave en Inter 600 (nunca un tercer peso, nunca Playfair ni cursiva serif).
- Hueso sobre la imagen de cámara, arena sobre fondo grafito, siempre con contorno o sombra negra suave.

### Infografías y gráficos animados

| Formato (`format`) | Fondo de gráficos a pantalla completa y tarjetas |
|--------------------|--------------------------------------------------|
| `reel_educativo`, `noticia_cientifica`, `evergreen`, `paso_a_paso` | Blanco |
| `mito_vs_realidad` | Grafito |
| Vídeos de día a día (si la creadora lo indica) | Crema |
| Tarjeta de CTA final | Grafito (o cobre como excepción) |

- Subrayados, resaltados y acentos en cobre (o trigo sobre fondo grafito).
- Escalas y diagramas (BI-RADS, densidad A–D…) en gradación de un solo tono (crema → cobre o grafito → cobre), nunca en colores semáforo. Las imágenes médicas esquemáticas pueden ir en escala de grises.

## Flujo obligatorio de postproducción

### 1. Verifica la Pieza y consulta las skills de ambos repositorios

1. Ejecuta `pnpm tsx src/cli/studio-pieces.ts get <slug>` y valida `media.raw` y `visual_cues` aprobadas.
2. Descarga el vídeo bruto desde Cloudflare R2 a la caché local (`.studio-cache/<slug>/media/`) usando `pnpm tsx src/cli/studio-video-editor.ts edit <slug>` (o descargando desde la URL firmada de `/api/pieces/<slug>/media/raw/url`).
3. Lee (si no están en contexto):
   - `.agents/skills/hyperframes-registry/SKILL.md`
   - `.agents/skills/media-use/SKILL.md`
   - `guia_estilos_visual.md` con `pnpm tsx src/cli/studio-pieces.ts context get guia_estilos_visual.md` (paleta de colores obligatoria)
   - `<CAPCUT_KIT_DIR>/presets/tiktok-raw-style.md` y `<CAPCUT_KIT_DIR>/presets/captions-style.md` (solo flujo y temporización, no su aspecto visual)

### 2. Transcripción `large-v3-turbo`, detección de retakes y verificación obligatoria

1. Extrae audio WAV mono 16 kHz y transcribe con marcas por palabra usando `mlx-community/whisper-large-v3-turbo`:
   ```bash
   ffmpeg -y -i .studio-cache/<slug>/media/raw.* -vn -ac 1 -ar 16000 /tmp/<slug>-work/audio.wav
   uvx --from mlx-whisper mlx_whisper /tmp/<slug>-work/audio.wav \
     --model mlx-community/whisper-large-v3-turbo --language es \
     --word-timestamps True --output-format json --output-dir /tmp/<slug>-work
   ```
2. **Detección de tomas repetidas y falsos inicios:**
   - Inspecciona cualquier palabra cuya duración en Whisper supere `1.5 s` (suele ocultar un *retake* o traba) y re-transcribe esas ventanas cortas + ejecuta `ffmpeg -af silencedetect=noise=-35dB:d=0.25` para obtener los límites acústicos exactos.
   - Construye `/tmp/<slug>-work/cuts.json` conservando **únicamente la toma limpia y completa** de cada frase y recortando silencios muertos (`>= 0.35 s`).
3. **Puerta de calidad obligatoria (re-transcripción del corte):**
   - Genera `/tmp/<slug>-work/cut-audio.wav` con los segmentos de `cuts.json` y vuelve a transcribirlo con `whisper-large-v3-turbo`.
   - Comprueba que la transcripción resultante no contiene **ninguna frase ni palabra repetida** ni cortes bruscos. Usa **esas marcas de tiempo reales del audio cortado** como fuente de verdad para los subtítulos y las **Indicaciones Visuales**.

### 3. Reencuadre `9:16`, etalonaje y voz de estudio

Genera `/tmp/<slug>-work/raw-9x16-graded.mp4` preservando intacto `media/raw.*`:
- Vídeo: `crop=ih*9/16:ih,scale=1080:1920:flags=lanczos`, ligero etalonaje editorial cálido (`eq`, `colorbalance`, `unsharp`, `vignette`), `yuv420p`, `30 fps`.
- Voz: `highpass=f=85`, EQ limpia (`-1.5 dB @ 220 Hz`, `+2.5 dB @ 3.2 kHz`), `acompressor` suave y `loudnorm=I=-14:TP=-1.5:LRA=9`.

### 4. Gráficos y subtítulos con `hyperframes-registry` + SFX/BGM con `media-use`

1. **Regla de densidad visual (ritmo Reel, `presets/tiktok-raw-style.md`):** no dejar tramos de más de **8–10 segundos** solo hablando a cámara sin estímulo visual. Además de las **Indicaciones Visuales** del guion, añade beats editoriales ligeros (badge de gancho en `0–5 s`, pasos/checklist en enumeraciones, tarjeta de CTA en los últimos `5 s`).
2. Busca e instala componentes reales del catálogo de HyperFrames en `/tmp/<slug>-work/hf-reg` (`pnpm exec hyperframes catalog --query "..." --json` y `pnpm exec hyperframes add <item> --dir ...`), como mínimo:
   - `editorial-flash-overlay` (barridos cálidos de luz en entrada de gancho y transiciones a pantalla completa).
   - `mk-specs-list` (listas y checklists animados con barrido de línea para pasos o enumeraciones de pruebas).
   - `inline-highlight` (subrayado animado en cobre para citas científicas).
   - `lt-clean-bar` (*lower-third* con barrido `clip-path` y barra lateral cobre animada).
   - `caption-editorial-emphasis` (subtítulos editoriales reestilizados: Inter 500 con palabra clave en Inter 600, hueso/arena con contorno negro suave; sin serif cursiva).
3. Resuelve SFX reales y música de fondo con `media-use` (requiere `hyperframes auth login` y `heygen` CLI para catálogo BGM; si falta `heygen` CLI, añade una cama ambiental mínima muy suave a `-26 dB` bajo la voz):
   ```bash
   pnpm exec hyperframes media-use resolve --type bgm --intent "calm modern medical documentary soft minimal ambient piano" --project /tmp/<slug>-work/hf-reg
   pnpm exec hyperframes media-use resolve --type sfx --intent "soft airy whoosh transition" --project /tmp/<slug>-work/hf-reg
   pnpm exec hyperframes media-use resolve --type sfx --intent "subtle ui pop click" --project /tmp/<slug>-work/hf-reg
   pnpm exec hyperframes media-use resolve --type sfx --intent "marker pen highlight paper" --project /tmp/<slug>-work/hf-reg
   ```
4. Adapta los componentes instalados al contenido clínico de la **Pieza** a la paleta de `guia_estilos_visual.md` y a la tipografía, subtítulos y composición del «Estándar visual de marca» de esta skill en `.studio-cache/<slug>/media/graphics/` y renderiza:
   - Todos los `overlay` y `captions-overlay.html` con **`--format mov`** (ProRes 4444 con canal alfa real `yuva444p12le`, verificado con `ffprobe`).
   - Todos los `fullscreen` con **`--format mp4`**.

### 5. Ensamblaje en CapCut (`capcut-kit`) con `keyframe` animados

1. Prepara `<padre-de-CAPCUT_KIT_DIR>/projects/<slug>/` (`raw/raw-9x16-graded.mp4`, `transcript/cuts.json`, `assets/`, `graphics-plan.json`).
2. Ejecuta desde `CAPCUT_KIT_DIR`:
   - `uv run capcut-bridge.py replay <slug> --name <draft>`
   - `uv run capcut-bridge.py graphics <draft> <slug>`
   - `uv run capcut-bridge.py add-overlay <draft> <path/captions-overlay.mov> --at 0.0 --layer 2`
   - Aplica **curvas de zoom animadas** con `keyframe` (ej. `1.00 -> 1.08` progresivo en gancho, preguntas y CTA) en lugar de saltos estáticos.

### 6. Render de `media/edited.mp4`, verificación visual y cierre

1. Ensambla `.studio-cache/<slug>/media/edited.mp4` (`1080×1920`, H.264 `yuv420p`, AAC 192k, `+faststart`) aplicando los cortes de `cuts.json`, micro-crossfades de audio (`20 ms`) en cada corte, zooms progresivos suaves en los beats de énfasis, overlays con canal alfa real, gráficos fullscreen, subtítulos arriba de todo y mezcla discreta de los SFX reales de `media-use`.
2. **Verificación visual obligatoria:** extrae fotogramas clave (gancho + cada **Indicación Visual** + subtítulos) con `ffmpeg` e inspecciónalos con `read_file` para confirmar que nada tapa la cara, el alfa es limpio, los subtítulos son legibles, solo se usan colores de la paleta (máximo 3) y se cumple el «Estándar visual de marca» (solo Playfair + Inter, subtítulos fuera del 25 % inferior, sin tag, título fijo ni barra con el handle).
3. Vincula y actualiza la **Pieza**:
   ```bash
   pnpm tsx src/cli/studio-pieces.ts link-edited-video <slug> .studio-cache/<slug>/media/edited.mp4
   ```
4. Limpia `/tmp/<slug>-work/` y entrega el resumen en español usando `GLOSSARY.md`.
