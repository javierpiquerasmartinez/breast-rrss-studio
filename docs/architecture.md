# Arquitectura y topología del estudio

**Breast RRSS Studio** es un espacio de trabajo editorial *local-first* basado exclusivamente en archivos Markdown con frontmatter YAML versionados en Git, sin base de datos y sin chat integrado (véase [ADR-0001](adr/0001-file-based-local-first-mac-mini-topology.md) y [ADR-0002](adr/0002-headless-agent-cli-for-automation.md)).

Este diseño permite que la aplicación web visual y los agentes externos (Antigravity y Claude Code) lean y escriban sobre exactamente la misma fuente única de la verdad en disco.

## 1. Topología Mac Mini + MacBook Air

El **Mac Mini** actúa como nodo único donde residen el repositorio Git, los archivos multimedia pesados, el servidor HTTP local (Fastify), la interfaz web (Vite + React) y la automatización programada. El **MacBook Air** (o el móvil) accede únicamente a través del navegador por red local (LAN) o Tailscale, evitando conflictos de Git multi-máquina y sincronización de vídeos pesados.

```mermaid
flowchart LR
  subgraph MacBook["MacBook Air / Dispositivo secundario"]
    Browser["Navegador web (Tablero, Guion, Calendario, Base de Conocimiento, Guía)"]
  end

  subgraph MacMini["Mac Mini (Nodo único principal)"]
    Server["Servidor HTTP Fastify (API REST + Range vídeo + SSE)"]
    Watcher["File Watcher (fs.watch)"]
    CLI["CLI de Piezas (src/cli/studio-pieces.ts)"]
    VideoCLI["CLI de vídeo (src/cli/studio-video-editor.ts + src/video/)"]
    Agents["Agentes externos (Antigravity / Claude Code)"]
    Cron["Automatización launchd 07:00 (automation/)"]

    subgraph Disk["Repositorio local en disco"]
      Content["content/<slug>/piece.md (Markdown + YAML en Git)"]
      Media["content/<slug>/media/ (Vídeos excluidos de Git)"]
      Context["context/*.md (Base de Conocimiento)"]
      Docs["docs/*.md (Documentación viva / Guía)"]
    end
  end

  Browser <-->|"HTTP / SSE por LAN o Tailscale"| Server
  Server <--> Content
  Server <--> Media
  Server <--> Context
  Server -->|"Solo lectura"| Docs
  Watcher -->|"Observa cambios en disco"| Content
  Watcher -->|"Notifica eventos SSE"| Server
  Agents -->|"Invocan skills"| CLI
  Agents -->|"Invocan postproducción"| VideoCLI
  CLI <-->|"Validación Zod (PieceSchema)"| Content
  CLI -->|"Vincula vídeo bruto"| Media
  VideoCLI <-->|"Lee Indicaciones Visuales / marca Editado"| Content
  VideoCLI <-->|"Genera HyperFrames + proyecto CapCut"| Media
  Agents -->|"Leen / proponen mejoras"| Context
  Cron -->|"CLI headless (ADR-0002)"| Agents
```

## 2. Estructura de archivos en disco

| Ruta | Propósito | Versionado en Git | Quién escribe |
| --- | --- | --- | --- |
| `content/<slug>/piece.md` | **Pieza** individual: frontmatter YAML (estado, formato, fuentes científicas, plataformas, medios) y cuerpo Markdown del **Guion** | Sí | App web y agentes (vía `studio-pieces.ts` / `studio-video-editor.ts`) |
| `content/<slug>/media/` | Vídeos pesados (`raw.*` grabado a cámara, gráficos `graphics/`, proyecto CapCut y `edited.*` final) | No (`.gitignore`) | App web (subida / borrado) y agentes (`link-raw-video` / `studio-video-editor.ts`) |
| `context/*.md` | **Base de Conocimiento** (`formatos.md`, `estilo_y_tono.md`, `fuentes_cientificas.md`, `disclaimers.md`, `ejemplos_aprobados/`) | Sí | Creadora (app web) y agente redactor (con confirmación explícita) |
| `docs/*.md` | Documentación viva renderizada en la pestaña **Guía** (`architecture.md`, `agents-and-skills.md`, `creator-playbook.md`) | Sí | Desarrolladores y agentes al cambiar el sistema |
| `automation/` | Pipeline diario *headless*, notificador unidireccional de Telegram y plantilla `launchd` | Sí | Desarrolladores y ejecución programada en Mac Mini |
| `.agents/skills/` | Definiciones de skills compartidas por Antigravity y Claude Code | Sí | Desarrolladores y agentes |

## 3. Ciclo de vida de la Pieza

Cada **Pieza** recorre seis estados de producción visibles en el tablero Kanban, más un estado terminal **Descartado** que funciona como memoria negativa para impedir que el agente investigador vuelva a proponer el mismo tema.

```mermaid
stateDiagram-v2
  [*] --> Radar: Idea manual o agente investigador
  Radar --> Borrador: Redacción de Guion (studio-writer) o edición manual
  Radar --> Descartado: Tema rechazado (memoria negativa)

  Borrador --> Pendiente_de_grabar: Creadora valida Guion e Indicaciones Visuales
  Borrador --> Descartado: Tema descartado

  Pendiente_de_grabar --> Pendiente_de_editar: Subida web o link-raw-video (transición automática)
  Pendiente_de_editar --> Editado: Montaje finalizado y revisado
  Editado --> Publicado: Primera plataforma marcada como publicado (transición automática)

  Descartado --> Radar: Restauración manual desde archivo
  Descartado --> Borrador: Restauración manual desde archivo
```

### Reglas de transición automática

1. **Solo `Radar` en investigación:** el agente investigador (`studio-researcher`) y el pipeline diario (`automation/run-daily-radar.ts`) crean **Piezas** exclusivamente en estado **Radar** (`radar`), nunca en **Borrador** sin aprobación previa de la creadora.
2. **Vídeo bruto → `Pendiente de editar`:** al subir un vídeo bruto desde la app web o vincularlo con `studio-pieces.ts link-raw-video`, la **Pieza** pasa automáticamente a **Pendiente de editar** (`to_edit`).
3. **Primera plataforma publicada → `Publicado`:** al marcar cualquiera de las plataformas (`instagram`, `tiktok` o `youtube`) en estado `publicado`, la **Pieza** pasa automáticamente a **Publicado** (`published`), manteniendo visibles en el **Calendario Editorial** el resto de plataformas pendientes o agendadas.

## 4. Flujo de datos y sincronización en vivo

Cuando un agente externo (Antigravity o Claude Code) modifica una **Pieza** en disco, la aplicación web se actualiza automáticamente sin recargar la página. Para evitar sobrescrituras accidentales si la creadora estaba editando la misma **Pieza**, las escrituras usan control optimista de concurrencia.

```mermaid
sequenceDiagram
  participant Creadora as Creadora (App web)
  participant Fastify as Servidor Fastify
  participant Disco as Disco (content/<slug>/piece.md)
  participant Agente as Agente (Antigravity / Claude Code)

  Agente->>Disco: Actualiza piece.md vía CLI studio-pieces.ts
  Disco-->>Fastify: Evento del File Watcher
  Fastify-->>Creadora: Evento SSE (/api/events)
  Creadora->>Fastify: GET /api/pieces (si no hay cambios sin guardar)
  Fastify-->>Creadora: Estado actualizado en tiempo real

  Note over Creadora,Disco: Control de conflictos al guardar desde la web
  Creadora->>Fastify: PATCH /api/pieces/:slug (con version: hash SHA-256 del archivo)
  alt El archivo no cambió en disco
    Fastify->>Disco: Escribe piece.md validado con Zod
    Fastify-->>Creadora: 200 OK (Pieza guardada)
  else El archivo cambió externamente
    Fastify-->>Creadora: 409 Conflict (versión actual en disco)
    Note right of Creadora: La interfaz ofrece recargar o conservar cambios locales
  end
```

## 5. Módulos técnicos principales

- **Dominio compartido (`src/shared/`):** esquemas Zod (`PieceSchema`, filtros, **Base de Conocimiento**, **Guía**), máquina de estados y serialización bidireccional Markdown + YAML.
- **Servidor HTTP (`src/server/`):** API REST de **Piezas**, proyección del **Calendario Editorial**, subida, borrado y streaming de vídeo con cabeceras HTTP `Range` (`206 Partial Content`), lectura/escritura de **Base de Conocimiento**, lectura segura de **Guía** y canal SSE (`fs.watch`).
- **CLIs de agentes (`src/cli/studio-pieces.ts` y `src/cli/studio-video-editor.ts`):** puntos de entrada deterministas para gestionar **Piezas** y ejecutar la postproducción respetando exactamente las mismas reglas que la web.
- **Motor de postproducción (`src/video/`):** planificador de **Indicaciones Visuales**, renderizador determinista HyperFrames y ensamblador de proyectos CapCut (`capcut-kit`).
- **Aplicación web (`src/web/`):** vistas de Tablero Kanban, Editor de **Pieza** (**Guion** + **Indicaciones Visuales** + fuentes + vídeo + plataformas con sincronización SSE en vivo), **Calendario Editorial**, archivo de **Descartado**, **Base de Conocimiento** y pestaña **Guía** de solo lectura.
