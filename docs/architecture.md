# Arquitectura y topología del estudio

**Breast RRSS Studio** es un espacio de trabajo editorial *cloud-first* sincronizado en tiempo real entre múltiples dispositivos (Mac Mini, portátil y móvil), respaldado por **Vercel Pro**, **Supabase** (Postgres + Auth + Realtime) y **Cloudflare R2** (véase [ADR-0003](adr/0003-cloud-first-vercel-supabase-r2-topology.md), que sustituye al antiguo [ADR-0001](adr/0001-file-based-local-first-mac-mini-topology.md)).

Este diseño permite que la aplicación web online y los agentes externos (Antigravity y Claude Code) ejecutados desde **cualquier ordenador** lean y escriban sobre exactamente la misma fuente única de verdad en la nube, sin depender del Mac Mini encendido ni sufrir conflictos de Git.

## 1. Topología Cloud + Multi-dispositivo

```mermaid
flowchart LR
  subgraph Devices["Cualquier dispositivo (Mac Mini / Portátil / Móvil)"]
    Browser["Navegador web (Tablero, Guion, Calendario, Base de Conocimiento, Guía)"]
    Agents["Agentes externos (Antigravity / Claude Code)"]
    CLI["CLI de Piezas y Conocimiento (src/cli/studio-pieces.ts)"]
    VideoCLI["CLI de vídeo local (src/cli/studio-video-editor.ts + .studio-cache/)"]
  end

  subgraph Cloud["Plataforma Online (Vercel Pro + Supabase + Cloudflare R2)"]
    Vercel["Vercel Pro (Frontend React + API Serverless /api/* + Cron keepalive)"]
    SupabaseDB["Supabase Postgres (Piezas + Base de Conocimiento)"]
    SupabaseAuth["Supabase Auth (Email/contraseña privado)"]
    SupabaseRT["Supabase Realtime (Sincronización en vivo)"]
    R2["Cloudflare R2 privado (raw.*, edited.*, cover.*, thumbnail.*)"]
  end

  Browser <-->|"HTTPS + JWT Supabase"| Vercel
  Browser <-->|"Auth"| SupabaseAuth
  Browser <-->|"Eventos en vivo"| SupabaseRT
  Browser <-->|"Subida PUT / Streaming GET directo (Presigned URLs)"| R2

  Agents -->|"Invocan skills"| CLI
  Agents -->|"Invocan postproducción local"| VideoCLI
  CLI <-->|"HTTPS + STUDIO_API_TOKEN"| Vercel
  CLI -->|"Subida directa raw.*, edited.* y cover.* (Presigned PUT)"| R2
  VideoCLI <-->|"Descarga raw / Sube edited (Presigned URLs)"| R2
  VideoCLI <-->|"Lee Pieza / marca Editado"| Vercel

  Vercel <-->|"Service Role Key"| SupabaseDB
  Vercel -->|"Verifica JWT / Token"| SupabaseAuth
  Vercel -->|"Emite Presigned URLs"| R2
  SupabaseDB -->|"postgres_changes"| SupabaseRT
```

## 2. Almacenamiento y responsabilidades

| Dato / Recurso | Dónde vive | Acceso y privacidad | Quién escribe |
| --- | --- | --- | --- |
| **Piezas** (`pieces`) | Tabla Postgres en **Supabase** (`supabase/schema.sql`) | Privado (JWT Supabase o `STUDIO_API_TOKEN`) | App web y agentes (vía `studio-pieces.ts` / `studio-video-editor.ts`) |
| **Base de Conocimiento** (`context_documents`) | Tabla Postgres en **Supabase** (`formatos.md`, `estilo_y_tono.md`, `guia_estilos_visual.md`, `fuentes_cientificas.md`, `disclaimers.md`, `ejemplos_aprobados/*`) | Privado (JWT Supabase o `STUDIO_API_TOKEN`) | Creadora (app web) y agentes (`studio-pieces context update` con confirmación explícita) |
| Vídeos y **Portada** (`raw.*`, `edited.*`, `cover.*`, `thumbnail.png`, `thumbnail-config.json`) | Bucket privado en **Cloudflare R2** (`pieces/<slug>/*`) | Privado mediante *presigned URLs* temporales (sin acceso público directo) | App web (subida directa PUT a R2) y agentes (`link-raw-video` / `link-edited-video` / `link-cover` / `studio-video-editor.ts`) |
| Caché de postproducción (`graphics/`, proyecto CapCut) | Disco local del Mac donde se edita (`.studio-cache/<slug>/media/`, excluido de Git) | Local al Mac de edición | `studio-video-editor.ts` (Whisper, HyperFrames, CapCut) |
| Documentación viva (`docs/*.md`) | Repositorio Git empaquetado en el despliegue de Vercel | Solo lectura autenticada (`/api/guide`) | Desarrolladores y agentes al cambiar el sistema |

## 3. Ciclo de vida de la Pieza

Cada **Pieza** recorre seis estados de producción visibles en el tablero Kanban, más un estado terminal **Descartado** que funciona como memoria negativa para impedir que el agente investigador vuelva a proponer el mismo tema.

```mermaid
stateDiagram-v2
  [*] --> Radar: Idea manual o agente investigador
  Radar --> Borrador: Redacción de Guion (studio-writer) o edición manual
  Radar --> Descartado: Tema rechazado (memoria negativa)

  Borrador --> Pendiente_de_grabar: Creadora valida Guion e Indicaciones Visuales
  Borrador --> Descartado: Tema descartado

  Pendiente_de_grabar --> Pendiente_de_editar: Subida a R2 o link-raw-video (transición automática)
  Pendiente_de_editar --> Editado: Montaje finalizado y subido a R2
  Editado --> Publicado: Primera plataforma marcada como publicado (transición automática)

  Descartado --> Radar: Restauración manual desde archivo
  Descartado --> Borrador: Restauración manual desde archivo
```

### Reglas de transición automática

1. **Solo `Radar` en investigación:** el agente investigador (`studio-researcher`) crea **Piezas** exclusivamente en estado **Radar** (`radar`), nunca en **Borrador** sin aprobación previa de la creadora.
2. **Vídeo bruto → `Pendiente de editar`:** al completar la subida de un vídeo bruto a Cloudflare R2 desde la app web o con `studio-pieces.ts link-raw-video`, la **Pieza** pasa automáticamente a **Pendiente de editar** (`to_edit`). La **Portada** (`media.cover`) es independiente y **no** cambia el estado.
3. **Primera plataforma publicada → `Publicado`:** al marcar cualquiera de las plataformas (`instagram`, `tiktok` o `youtube`) en estado `publicado`, la **Pieza** pasa automáticamente a **Publicado** (`published`), manteniendo visibles en el **Calendario Editorial** el resto de plataformas pendientes o agendadas.

## 4. Flujo de datos y sincronización en vivo

Cuando un agente externo (Antigravity o Claude Code) modifica una **Pieza** desde cualquier Mac, la API guarda en Supabase Postgres y **Supabase Realtime** notifica al instante a todas las pestañas abiertas sin recargar la página. Para evitar sobrescrituras accidentales si la creadora estaba editando la misma **Pieza**, las escrituras mantienen control optimista de concurrencia (`version`).

```mermaid
sequenceDiagram
  participant Creadora as Creadora (App web en Vercel)
  participant API as API Serverless (Vercel)
  participant DB as Supabase Postgres + Realtime
  participant Agente as Agente (Antigravity / Claude Code)

  Agente->>API: PATCH /api/pieces/:slug (con STUDIO_API_TOKEN)
  API->>DB: UPDATE pieces (valida Zod + recalcula version)
  DB-->>Creadora: Evento Realtime (postgres_changes)
  Creadora->>API: GET /api/pieces (si no hay cambios sin guardar)
  API-->>Creadora: Estado actualizado en tiempo real

  Note over Creadora,DB: Control de conflictos al guardar desde la web
  Creadora->>API: PATCH /api/pieces/:slug (con JWT + version SHA-256)
  alt La versión coincide en Postgres
    API->>DB: UPDATE pieces WHERE slug = ... AND version = ...
    API-->>Creadora: 200 OK (Pieza guardada)
  else La Pieza cambió externamente
    API-->>Creadora: 409 Conflict (versión actual en nube)
    Note right of Creadora: La interfaz ofrece recargar o conservar cambios locales
  end
```

## 5. Módulos técnicos principales

- **Dominio compartido (`src/shared/`):** esquemas Zod (`PieceSchema`, filtros, **Base de Conocimiento**, **Guía**), máquina de estados y serialización Markdown + YAML (usada para cálculo de versión y migración).
- **Servidor HTTP y adaptadores cloud (`src/server/` + `api/index.ts`):** API REST en Vercel Functions con autenticación dual (`Supabase Auth` JWT + `STUDIO_API_TOKEN`), repositorios `SupabasePieceStore` y `SupabaseContextStore`, almacenamiento privado `R2MediaStorage` con *presigned URLs*, cron keepalive (`/api/cron/keepalive`) y lectura de **Guía**.
- **CLIs remotas de agentes (`src/cli/studio-api-client.ts`, `src/cli/studio-pieces.ts`, `src/cli/studio-video-editor.ts`):** clientes autenticados con `.env` (`STUDIO_API_URL` + `STUDIO_API_TOKEN`) para gestionar **Piezas**, **Base de Conocimiento** y vídeos en R2 desde cualquier Mac.
- **Motor de postproducción local (`src/video/`):** descarga `raw` desde R2 a `.studio-cache/<slug>/media/`, ejecuta el planificador de **Indicaciones Visuales**, HyperFrames y CapCut (`capcut-kit`), y sube el `edited.mp4` final de vuelta a R2.
- **Migración segura (`scripts/backup-local.ts`, `scripts/migrate-to-cloud.ts`):** copia de seguridad local y subida idempotente de todo el trabajo previo del Mac Mini a la nube (véase [migration-to-cloud.md](migration-to-cloud.md)).
- **Aplicación web (`src/web/`):** acceso privado con Supabase Auth, Tablero, **Estudio de Pieza**, **Calendario Editorial**, archivo de **Descartado**, **Base de Conocimiento**, pestaña **Guía** y reproducción directa desde R2, sincronizada vía **Supabase Realtime**.
