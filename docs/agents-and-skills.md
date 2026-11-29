# Catálogo de agentes y skills

Este documento es el inventario vivo de todos los agentes, skills y flujos de automatización de **Breast RRSS Studio**: qué hace cada uno, qué archivos lee y escribe, y cómo se invoca.

> **Regla de mantenimiento:** Cualquier cambio que añada, modifique o elimine un agente, una skill o un modo de invocación debe reflejarse en este documento en la misma entrega (véase `AGENTS.md` y `CLAUDE.md`).

## 1. Mapa visual de agentes, skills e invocación

```mermaid
flowchart TB
  subgraph Trigger["Modos de invocación"]
    Web["App web (Navegador)"]
    Manual["Sesión manual (Antigravity / Claude Code)"]
    Auto["Automático diario 07:00 (launchd)"]
  end

  subgraph Skills["Skills y agentes del repositorio"]
    Pieces["studio-pieces (CLI validada de Piezas)"]
    Researcher["studio-researcher (Agente Investigador)"]
    Writer["studio-writer (Agente Redactor)"]
    Editor["studio-video-editor (Agente Editor de Vídeo)"]
  end

  subgraph Store["Archivos en disco"]
    KB["Base de Conocimiento (context/*.md)"]
    Content["Piezas (content/<slug>/piece.md)"]
    Media["Medios locales (content/<slug>/media/)"]
    Telegram["Resumen Telegram unidireccional"]
  end

  Web -->|"API REST Fastify"| Content
  Web -->|"Subida / streaming vídeo"| Media
  Web -->|"Edición directa"| KB

  Auto -->|"CLI headless"| Researcher
  Auto -->|"Notificación matutina"| Telegram

  Manual --> Researcher
  Manual --> Writer
  Manual --> Pieces
  Manual --> Editor

  Researcher -->|"Lee fuentes y formatos"| KB
  Researcher -->|"Crea solo en Radar"| Pieces
  Writer -->|"Lee estilo, tono y ejemplos"| KB
  Writer -->|"Guarda en Borrador"| Pieces
  Pieces -->|"Lee / valida / escribe"| Content
  Pieces -->|"Copia vídeo bruto -> Pendiente de editar"| Media
  Editor -->|"Lee Indicaciones Visuales y vídeo bruto"| Content
  Editor -->|"Genera gráficos HyperFrames + proyecto CapCut -> Editado"| Media
```

## 2. Inventario completo de agentes y skills

| Agente / Skill | Ruta en el repositorio | Estado | Qué lee | Qué escribe | Cómo se invoca |
| --- | --- | --- | --- | --- | --- |
| **Gestión de Piezas** (`studio-pieces`) | `.agents/skills/studio-pieces/SKILL.md` + `src/cli/studio-pieces.ts` | **Activo (Fase 1)** | `content/<slug>/piece.md` (listado, filtros por estado o `style_example`, detalle de una **Pieza**) | Crea, actualiza o descarta `content/<slug>/piece.md` validado con `PieceSchema`; copia vídeo bruto a `content/<slug>/media/raw.*` y pasa la **Pieza** a **Pendiente de editar** | Manual en Antigravity / Claude Code (directamente o invocada por `studio-researcher` y `studio-writer`) |
| **Agente Investigador** (`studio-researcher`) | `.agents/skills/studio-researcher/SKILL.md` | **Activo (Fase 1)** | `context/fuentes_cientificas.md`, `context/formatos.md` y todo el histórico de `content/` (incluyendo **Descartado** como memoria negativa) | Crea entre 1 y 3 **Piezas** nuevas **exclusivamente en estado Radar** con fuentes científicas verificadas y sin **Guion** | Manual en Antigravity / Claude Code (barrido de actualidad o **Temas Evergreen**) y automático diario a las 07:00 vía `launchd` |
| **Agente Redactor** (`studio-writer`) | `.agents/skills/studio-writer/SKILL.md` | **Activo (Fase 1)** | `context/estilo_y_tono.md`, `context/formatos.md`, `context/disclaimers.md`, `context/fuentes_cientificas.md`, `context/ejemplos_aprobados/*.md` y **Piezas** con `style_example: true` | Actualiza la **Pieza** a estado **Borrador** (`draft`) con **Guion** (Gancho, Desarrollo, Cierre/CTA, Notas visuales), **Indicaciones Visuales** ancladas y *copies* por plataforma. Propone (solo tras aprobación) mejoras en `context/estilo_y_tono.md` | Manual en Antigravity / Claude Code al pedir redactar o iterar un **Guion** |
| **Pipeline diario + Telegram** (`automation/run-daily-radar.ts`) | `automation/daily-radar-pipeline.ts`, `automation/headless-cli-runner.ts`, `automation/telegram-notifier.ts`, `automation/launchd/com.breastrrss.daily-radar.plist.template` | **Activo (Fase 2)** | Invoca `studio-researcher` en modo *headless* (ADR-0002) sobre la **Base de Conocimiento** e histórico de **Piezas** | Crea **Piezas** nuevas en **Radar** y envía un resumen breve unidireccional por Telegram con relevancia, fuente y enlace directo a la app web | Automático diario a las 07:00 vía `launchd` en el Mac Mini (configurable) o manual con `pnpm run pipeline:daily` |
| **Agente Editor de Vídeo** (`studio-video-editor`) | `.agents/skills/studio-video-editor/SKILL.md` + `.agents/skills/hyperframes/` + `hyperframes-registry` + `media-use` + `src/cli/studio-video-editor.ts` + `src/video/` | **Activo (Fase 3)** | `content/<slug>/piece.md` (**Indicaciones Visuales** aprobadas y texto del **Guion**) y `content/<slug>/media/raw.*` | Transcribe con `whisper-large-v3-turbo`, elimina silencios y tomas repetidas con re-transcripción obligatoria de verificación, reencuadra a Reel `9:16` con etalonaje y voz de estudio (`loudnorm -14 LUFS`), construye gráficos y subtítulos editoriales a partir de `hyperframes-registry` (`inline-highlight`, `lt-clean-bar`, `caption-editorial-emphasis`) con canal alfa real (`--format mov`) y SFX reales de `media-use`, ensambla el proyecto editable en CapCut (`capcut-kit` + `keyframe` animados), renderiza `media/edited.mp4` con verificación visual y pasa la **Pieza** a **Editado** (`edited`) | Manual en Antigravity / Claude Code (invocando `studio-video-editor`) cuando una **Pieza** está en **Pendiente de editar** |

## 3. Detalle operativo de la CLI `studio-pieces`

Todos los agentes operan sobre las **Piezas** mediante `pnpm tsx src/cli/studio-pieces.ts` para garantizar que ningún archivo rompa el esquema esperado por la aplicación web:

| Comando | Qué hace | Transición automática |
| --- | --- | --- |
| `list [--status <estado>] [--style-examples]` | Lista **Piezas** existentes (incluyendo **Descartado** si no se filtra) | — |
| `get <slug>` | Muestra la **Pieza** completa en JSON estructurado | — |
| `create --json '<payload>'` | Crea una nueva **Pieza** validada (por defecto en `radar`) | — |
| `update <slug> --json '<patch>'` | Actualiza estado, metadatos, **Guion**, **Indicaciones Visuales** o plataformas | Si alguna plataforma pasa a `published`, la **Pieza** pasa a **Publicado** (`published`) |
| `discard <slug>` | Marca la **Pieza** como **Descartado** (`discarded`) conservando el archivo | Pasa a **Descartado** (memoria negativa) |
| `link-raw-video <slug> <ruta-del-video>` | Copia el vídeo grabado a `content/<slug>/media/raw<ext>` y actualiza `media.raw` | Pasa a **Pendiente de editar** (`to_edit`) |

## 4. Reparto de responsabilidades: App web vs. Agentes

| Acción editorial | App web | Antigravity / Claude Code |
| --- | --- | --- |
| Ver el tablero Kanban, mover columnas y filtrar **Piezas** | Sí (interfaz principal) | Sí (vía `studio-pieces`) |
| Buscar novedades científicas o proponer **Temas Evergreen** | No (sin chat integrado) | Sí (`studio-researcher`) |
| Redactar el primer **Guion**, **Indicaciones Visuales** y *copies* | Edición manual directa | Sí (`studio-writer`) |
| Revisar, aprobar **Indicaciones Visuales** y leer el **Guion** antes de grabar | Sí (Editor de **Pieza** y vista de lectura limpia) | Sí (iteración conversacional) |
| Subir o vincular el vídeo bruto grabado | Sí (arrastrar y soltar en la tarjeta/pieza) | Sí (`link-raw-video`) |
| Agendar fechas y controlar el estado por red social | Sí (**Calendario Editorial** y panel de plataformas) | Sí (`studio-pieces update`) |
| Editar estilo, tono, formatos, fuentes y disclaimers | Sí (pestaña **Base de Conocimiento**) | Sí (con confirmación explícita en `estilo_y_tono.md`) |
| Consultar esta documentación y los diagramas del estudio | Sí (pestaña **Guía**, solo lectura) | Sí (lectura directa en `docs/`) |
