---
name: studio-video-editor
description: Edit and assemble a recorded Piece video using HyperFrames graphics and capcut-kit. Use when running postproduction on a Pendiente de editar Piece, previewing its visual plan, or re-rendering approved Visual Cues into a CapCut project.
---

# Agente Editor de vídeo (`studio-video-editor`)

Transforma una **Pieza** en estado **Pendiente de editar** (`to_edit`) con vídeo bruto vinculado (`media.raw`) e **Indicaciones Visuales** aprobadas en gráficos animados renderizados con **HyperFrames** y un proyecto editable de CapCut ensamblado con **`capcut-kit`** (9:16 por defecto, `1080x1920`), vinculando `media.edited` y transicionando la **Pieza** a **Editado** (`edited`).

## Requisitos previos del entorno

- `hyperframes` ya instalado como dependencia local del proyecto (invocado vía `pnpm exec hyperframes render`, o configurable mediante `HYPERFRAMES_BIN`). Renderiza overlays en `.mov` (ProRes 4444 con canal alfa) y gráficos a pantalla completa en `.mp4`.
- `CAPCUT_KIT_DIR` (obligatorio para ensamblar): ruta local de tu instalación de `capcut-kit` (ej. `/Users/javipiqueras/git/jpdev/capcut-kit`), que usa `uv run capcut-bridge.py replay` y `graphics`.
- `CAPCUT_KIT_BIN` (opcional, por defecto `uv`).
- `ffmpeg` y `uv` en el `PATH` + aplicación de escritorio de CapCut instalada en macOS.

## Pasos

1. **Verifica la Pieza y su vídeo bruto**
   - Inspecciona la **Pieza** con `pnpm tsx src/cli/studio-pieces.ts get <slug>`.
   - Confirma que `media.raw` apunta a un archivo existente dentro de `content/<slug>/media/` y que el estado es `to_edit` (**Pendiente de editar**) o `edited` (re-edición).
   - Si la creadora entrega el vídeo bruto en la misma conversación, vincúlalo primero con `pnpm tsx src/cli/studio-pieces.ts link-raw-video <slug> <ruta-del-video>`.
   - *Criterio de completitud:* `piece.md` localizado con `media.raw` existente en disco.

2. **Inspecciona el plan de edición (`plan`)**
   - Ejecuta `pnpm tsx src/cli/studio-video-editor.ts plan <slug>` (añade `--aspect-ratio 16:9` o `1:1` solo si la creadora pide un formato distinto a `9:16`).
   - Revisa en la salida JSON:
     - `overlayCues` (`track: "overlay_graphics"`): rótulos y tarjetas transparentes sobre cámara.
     - `fullscreenCues` (`track: "fullscreen_inserts"`): gráficos y diagramas a pantalla completa.
     - `skippedUnapprovedCueIds`: si hay **Indicaciones Visuales** sin aprobar que la creadora quiere incluir, pregunta si prefiere aprobarlas en la app web o ejecutar con `--allow-unapproved`.
   - *Criterio de completitud:* plan revisado sin cues críticos omitidos por error.

3. **Ejecuta el pipeline de postproducción (`edit`)**
   - Lanza el flujo completo:
     `pnpm tsx src/cli/studio-video-editor.ts edit <slug>`
   - El pipeline ejecuta en orden:
     1. Genera las composiciones HTML y renderiza los clips MP4 deterministas mediante HyperFrames en `content/<slug>/media/graphics/`.
     2. Escribe el manifiesto `content/<slug>/media/capcut-project.json` combinando vídeo bruto, subtítulos del **Guion** y clips de HyperFrames.
     3. Invoca `capcut-kit` para ensamblar el proyecto editable en `content/<slug>/media/capcut-project/` y la vista previa renderizada en `content/<slug>/media/edited.mp4`.
     4. Vincula `media.edited: "media/edited.mp4"` en `piece.md` y transiciona `status` a `edited` (**Editado**).
   - *Criterio de completitud:* salida JSON con `piece.status === "edited"` y `piece.media.edited === "media/edited.mp4"`.

4. **Entrega el resumen para revisión final en la web y CapCut**
   - Responde en español usando el vocabulario de `GLOSSARY.md`.
   - Indica:
     - `slug` y confirmación del nuevo estado **Editado**.
     - Clips generados en `content/<slug>/media/graphics/` (diferenciando superpuestos y pantalla completa) y cues omitidos si los hubo.
     - Ruta del proyecto editable de CapCut (`content/<slug>/media/capcut-project/`) para ajustes finos manuales y confirmación de que el vídeo editado ya puede previsualizarse en la app web de Breast RRSS Studio.

Para consultar todas las opciones disponibles, ejecuta `pnpm tsx src/cli/studio-video-editor.ts --help`.
