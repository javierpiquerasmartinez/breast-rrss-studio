# Catálogo de agentes y skills

Este documento es el inventario vivo de todos los agentes, skills y flujos de trabajo de **Breast RRSS Studio**: qué hace cada uno, qué datos lee y escribe en la nube, y cómo se invoca desde cualquier ordenador (Mac Mini o portátil).

> **Regla de mantenimiento:** Cualquier cambio que añada, modifique o elimine un agente, una skill o un modo de invocación debe reflejarse en este documento en la misma entrega (véase `AGENTS.md` y `CLAUDE.md`).

## 1. Mapa visual de agentes, skills e invocación

```mermaid
flowchart TB
  subgraph Trigger["Modos de invocación (Mac Mini o Portátil)"]
    Web["App web online (Vercel Pro)"]
    Manual["Sesión manual (Antigravity / Claude Code)"]
  end

  subgraph Skills["Skills y agentes del repositorio"]
    Pieces["studio-pieces (CLI remota de Piezas y Conocimiento)"]
    Researcher["studio-researcher (Agente Investigador)"]
    Writer["studio-writer (Agente Redactor)"]
    Editor["studio-video-editor (Agente Editor de Vídeo)"]
  end

  subgraph Cloud["Fuente única de verdad en la nube"]
    KB["Base de Conocimiento (Supabase: context_documents)"]
    Content["Piezas (Supabase: pieces)"]
    Media["Medios privados (Cloudflare R2: pieces/<slug>/*)"]
    Cache["Caché local temporal (.studio-cache/<slug>/media/)"]
  end

  Web -->|"API REST + JWT Supabase"| Content
  Web -->|"Presigned PUT/GET"| Media
  Web -->|"Edición directa"| KB

  Manual --> Researcher
  Manual --> Writer
  Manual --> Pieces
  Manual --> Editor

  Researcher -->|"Lee fuentes y formatos vía CLI"| Pieces
  Researcher -->|"Crea solo en Radar"| Pieces
  Writer -->|"Lee estilo, tono y ejemplos vía CLI"| Pieces
  Writer -->|"Guarda en Borrador"| Pieces
  Pieces -->|"HTTPS + STUDIO_API_TOKEN"| Content
  Pieces -->|"HTTPS + STUDIO_API_TOKEN"| KB
  Pieces -->|"Sube vídeo bruto -> Pendiente de editar"| Media
  Editor -->|"Lee Pieza y descarga bruto"| Media
  Editor -->|"Renderiza HyperFrames + CapCut"| Cache
  Editor -->|"Sube edited.mp4 -> Editado"| Media
```

## 2. Inventario completo de agentes y skills

| Agente / Skill | Ruta en el repositorio | Estado | Qué lee | Qué escribe | Cómo se invoca |
| --- | --- | --- | --- | --- | --- |
| **Gestión de Piezas y Conocimiento** (`studio-pieces`) | `.agents/skills/studio-pieces/SKILL.md` + `src/cli/studio-pieces.ts` | **Activo (Cloud)** | **Piezas** y **Base de Conocimiento** desde la API remota (`STUDIO_API_URL` + `STUDIO_API_TOKEN`) | Crea, actualiza o descarta **Piezas** en Supabase; actualiza **Base de Conocimiento**; sube vídeo bruto a Cloudflare R2 (`pieces/<slug>/raw.*`) y pasa la **Pieza** a **Pendiente de editar**; sube el montaje final (`edited.*`, pasa a **Editado**) y la **Portada** (`cover.*`, sin cambiar el estado) | Manual en Antigravity / Claude Code (directamente o invocada por `studio-researcher` y `studio-writer`) desde cualquier Mac |
| **Agente Investigador** (`studio-researcher`) | `.agents/skills/studio-researcher/SKILL.md` | **Activo (Cloud)** | `fuentes_cientificas.md` y `formatos.md` (vía `studio-pieces context get`) y todo el histórico de **Piezas** (incluyendo **Descartado** como memoria negativa) | Crea entre 1 y 3 **Piezas** nuevas **exclusivamente en estado Radar** en Supabase con fuentes científicas verificadas y sin **Guion** | Manual en Antigravity / Claude Code (barrido de actualidad o **Temas Evergreen**) |
| **Agente Redactor** (`studio-writer`) | `.agents/skills/studio-writer/SKILL.md` | **Activo (Cloud)** | Toda la **Base de Conocimiento** online (vía `studio-pieces context list/get`) y **Piezas** con `style_example: true` | Actualiza la **Pieza** en Supabase a estado **Borrador** (`draft`) con **Guion** (Gancho, Desarrollo, Cierre/CTA, Notas visuales), **Indicaciones Visuales** ancladas y *copies* por plataforma. Propone (solo tras confirmación) actualizar `estilo_y_tono.md` vía `context update` | Manual en Antigravity / Claude Code al pedir redactar o iterar un **Guion** |
| **Agente Editor de Vídeo** (`studio-video-editor`) | `.agents/skills/studio-video-editor/SKILL.md` + `src/cli/studio-video-editor.ts` + `src/video/` | **Activo (Local + R2)** | **Pieza** y `guia_estilos_visual.md` (paleta de la creadora) desde la API remota y vídeo bruto descargado desde Cloudflare R2 a `.studio-cache/<slug>/media/` | Ejecuta postproducción local (Whisper, `ffmpeg`, HyperFrames, CapCut en caché local), sube `edited.mp4` a Cloudflare R2 (`pieces/<slug>/edited.mp4`) y pasa la **Pieza** a **Editado** (`edited`) | Manual en Antigravity / Claude Code (invocando `studio-video-editor`) cuando una **Pieza** está en **Pendiente de editar** |
| **Pipeline diario + Telegram** (`automation/run-daily-radar.ts`) | `automation/daily-radar-pipeline.ts` | **Opcional / En pausa** | Compatible con la API remota (`StudioApiClient`) | Crea **Piezas** en **Radar** y notifica por Telegram si se reactiva | Opcional bajo demanda (`pnpm run pipeline:daily`); desactivado de momento al trabajar bajo demanda |

## 3. Detalle operativo de la CLI `studio-pieces`

Todos los agentes operan sobre **Piezas** y **Base de Conocimiento** mediante `pnpm tsx src/cli/studio-pieces.ts` (autenticada automáticamente con `.env` en cada Mac):

| Comando | Qué hace | Transición automática |
| --- | --- | --- |
| `list [--status <estado>] [--style-examples]` | Lista **Piezas** en Supabase (incluyendo **Descartado** si no se filtra) | — |
| `get <slug>` | Muestra la **Pieza** completa en JSON estructurado | — |
| `create --json '<payload>'` | Crea una nueva **Pieza** validada en Supabase (por defecto en `radar`) | — |
| `update <slug> --json '<patch>'` | Actualiza estado, metadatos, **Guion**, **Indicaciones Visuales** o plataformas | Si alguna plataforma pasa a `published`, la **Pieza** pasa a **Publicado** (`published`) |
| `discard <slug>` | Marca la **Pieza** como **Descartado** (`discarded`) conservando el registro | Pasa a **Descartado** (memoria negativa) |
| `link-raw-video <slug> <ruta-video>` | Sube el vídeo grabado al bucket privado de Cloudflare R2 (`pieces/<slug>/raw<ext>`) y actualiza `media.raw` | Pasa a **Pendiente de editar** (`to_edit`) |
| `link-edited-video <slug> <ruta-video>` | Sube el montaje final a Cloudflare R2 (`pieces/<slug>/edited<ext>`) y actualiza `media.edited` | Pasa a **Editado** (`edited`) |
| `link-cover <slug> <ruta-imagen>` | Sube la **Portada** (`.jpg`, `.jpeg`, `.png`, `.webp`) a Cloudflare R2 (`pieces/<slug>/cover<ext>`), borra la anterior y actualiza `media.cover` | — (no cambia el estado) |
| `context list` | Lista todos los documentos de la **Base de Conocimiento** online | — |
| `context get <nombre.md>` | Lee un documento concreto de la **Base de Conocimiento** online | — |
| `context update <nombre.md> (--content \| --file \| --stdin) [--upsert]` | Actualiza (o crea con `--upsert`) un documento de la **Base de Conocimiento** online | — |

## 4. Reparto de responsabilidades: App web vs. Agentes

| Acción editorial | App web (Vercel) | Antigravity / Claude Code (Mac Mini o Portátil) |
| --- | --- | --- |
| Ver el tablero Kanban, mover columnas y filtrar **Piezas** | Sí (interfaz principal, sincronizada en vivo) | Sí (vía `studio-pieces`) |
| Buscar novedades científicas o proponer **Temas Evergreen** | No (sin chat integrado) | Sí (`studio-researcher`) |
| Redactar el primer **Guion**, **Indicaciones Visuales** y *copies* | Edición manual directa | Sí (`studio-writer`) |
| Revisar, aprobar **Indicaciones Visuales** y leer el **Guion** antes de grabar | Sí (Editor de **Pieza** y vista de lectura limpia) | Sí (iteración conversacional) |
| Subir o vincular el vídeo bruto grabado | Sí (arrastrar y soltar directo a Cloudflare R2) | Sí (`link-raw-video` directo a R2) |
| Subir, cambiar o eliminar la **Portada** del Reel | Sí (pestaña **Vídeo** de la **Pieza**) | Sí (`link-cover`; eliminar, solo desde la web) |
| Agendar fechas y controlar el estado por red social | Sí (**Calendario Editorial** y panel de plataformas) | Sí (`studio-pieces update`) |
| Editar estilo, tono, formatos, fuentes y disclaimers | Sí (pestaña **Base de Conocimiento**) | Sí (`studio-pieces context update` con confirmación explícita) |
| Consultar esta documentación y los diagramas del estudio | Sí (pestaña **Guía**, solo lectura) | Sí (lectura directa en `docs/`) |
