# Dra. Tania Valverde — Breast RRSS Studio

Estudio editorial y de postproducción **local-first** diseñado para operar en un **Mac Mini (Apple Silicon)** para la creación de vídeos cortos de divulgación médica en radiología mamaria (Instagram Reels, TikTok y YouTube Shorts).

Combina:
- **Aplicación web local** (React + Fastify): tablero Kanban de **Piezas**, editor de **Guiones** con **Indicaciones Visuales** ancladas, vista de lectura limpia, gestor de vídeo bruto/editado, **Calendario Editorial**, editor de **Base de Conocimiento** (`context/`) y pestaña **Guía** con documentación viva.
- **Agentes y skills** (`.agents/skills/`): `studio-researcher`, `studio-writer`, `studio-video-editor` y `studio-pieces`, junto con las skills oficiales de **HyperFrames** (`hyperframes`, `hyperframes-registry`, `media-use`).
- **Pipeline automático diario (`launchd`)**: barrido científico matutino con resumen unidireccional por Telegram.
- **Postproducción profesional `9:16`**: transcripción y eliminación verificada de silencios/tomas repetidas (`mlx-whisper` `large-v3-turbo`), etalonaje y voz de estudio, gráficos animados con canal alfa (`HyperFrames`) y proyecto editable en **CapCut** (`capcut-kit`).

---

## 1. Requisitos previos en el Mac Mini (macOS Apple Silicon)

Instala las herramientas base con [Homebrew](https://brew.sh/):

```bash
brew install node@22 pnpm ffmpeg uv git
```

Comprueba versiones mínimas:

```bash
node -v        # >= 22.x
pnpm -v        # 11.x (el proyecto usa pnpm@11.6.0)
ffmpeg -version
uv --version
```

Además necesitarás en el Mac Mini:
1. **CLI agéntica** para ejecutar agentes desde terminal / `launchd`: **Claude Code** (`claude`) o **Antigravity**.
2. **CapCut para macOS** instalado en `/Applications/CapCut.app` (necesario para abrir y exportar los proyectos generados por `capcut-kit`).
3. **Repositorio hermano `capcut-kit`** clonado en el mismo directorio padre que este repositorio (ej. `~/git/capcut-kit` junto a `~/git/breast-rrss-studio`).
4. **Transcripción local (`mlx-whisper`)**: no requiere instalación manual; `uvx --from mlx-whisper mlx_whisper` descarga y cachea el modelo `mlx-community/whisper-large-v3-turbo` automáticamente en Apple Silicon la primera vez.
5. *(Opcional)* **CLI de HeyGen** (`https://developers.heygen.com/cli`) si quieres desbloquear el catálogo gratuito de 10.000+ músicas de fondo (`bgm`) e imágenes en `hyperframes media-use`.

---

## 2. Instalación paso a paso en el Mac Mini

### 2.1 Clonar repositorios e instalar dependencias

```bash
mkdir -p ~/git && cd ~/git
git clone https://github.com/javierpiquerasmartinez/breast-rrss-studio.git
# Clona también tu copia de capcut-kit al lado:
# git clone <URL-de-capcut-kit> capcut-kit

cd breast-rrss-studio
pnpm install
```

### 2.2 Configurar variables de entorno (`.env`)

Crea tu archivo `.env` a partir de la plantilla [`.env.example`](.env.example):

```bash
cp .env.example .env
```

Edita `.env` con las rutas y credenciales reales del Mac Mini:

```dotenv
# URL de acceso en red local o Tailscale (se incluye en los enlaces de Telegram)
STUDIO_WEB_URL=http://mac-mini.local:3000

# CLI agéntica para el barrido diario headless (ADR-0002)
AGENT_CLI_BIN=claude
AGENT_CLI_TIMEOUT_MS=600000

# Bot de Telegram (opcional, para recibir el resumen diario de Radar)
TELEGRAM_BOT_TOKEN=tu-bot-token
TELEGRAM_CHAT_ID=tu-chat-id

# Ruta absoluta local donde clonaste capcut-kit
CAPCUT_KIT_DIR=/Users/<tu-usuario>/git/capcut-kit
```

### 2.3 Autenticar HyperFrames (cuenta gratuita)

`hyperframes` ya viene instalado como dependencia local del proyecto (`pnpm exec hyperframes`). Inicia sesión una vez en el Mac Mini para habilitar el registro de componentes y los SFX de `media-use`:

```bash
pnpm exec hyperframes auth login
pnpm exec hyperframes auth status
```

---

## 3. Arrancar la aplicación web

### Modo desarrollo (recarga en vivo)

```bash
pnpm run dev
```

- Frontend Vite: `http://localhost:5173` (con proxy a la API)
- Servidor Fastify: `http://localhost:3000`

### Modo producción (recomendado en el Mac Mini)

```bash
pnpm run build
pnpm run start
```

La aplicación queda servida en **`http://localhost:3000`** (y accesible desde otros dispositivos de tu red local o Tailscale en `http://<ip-o-hostname-mac-mini>:3000`).

> **Nota sobre medios locales:** los vídeos brutos (`content/<slug>/media/raw.*`), los gráficos renderizados (`media/graphics/`) y el montaje final (`media/edited.mp4`) viven solo en disco y están excluidos de Git (`.gitignore`). Si grabas en Apple ProRes 10-bit (`.mov`), el servidor genera automáticamente un proxy ligero H.264 (`raw.preview.mp4`) para previsualizarlo en el navegador sin tocar el archivo original.

---

## 4. Automatización diaria de Radar + Telegram (`launchd`)

Para que el **Agente Investigador** busque novedades científicas todos los días a las **07:00** y envíe el resumen a Telegram:

1. Prueba primero el pipeline manualmente:
   ```bash
   pnpm run pipeline:daily
   ```
2. Copia la plantilla [`automation/launchd/com.breastrrss.daily-radar.plist.template`](automation/launchd/com.breastrrss.daily-radar.plist.template) a `~/Library/LaunchAgents/com.breastrrss.daily-radar.plist` y sustituye los marcadores:
   - `{{REPO_DIR}}`: ruta absoluta a `breast-rrss-studio`
   - `{{PNPM_BIN}}`: salida de `which pnpm` (ej. `/opt/homebrew/bin/pnpm`)
   - `{{PATH}}`: `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`
   - `{{LOG_DIR}}`: ej. `/Users/<tu-usuario>/Library/Logs/breast-rrss-studio` (crea la carpeta con `mkdir -p`)
3. Carga el servicio en macOS:
   ```bash
   launchctl unload ~/Library/LaunchAgents/com.breastrrss.daily-radar.plist 2>/dev/null || true
   launchctl load -w ~/Library/LaunchAgents/com.breastrrss.daily-radar.plist
   ```

---

## 5. Flujo de trabajo con agentes y skills

Desde **Antigravity** o **Claude Code** abiertos en este repositorio puedes invocar cualquiera de las skills:

| Skill | Para qué sirve |
| --- | --- |
| `studio-researcher` | Barrido científico de actualidad o propuestas de **Temas Evergreen** (crea **Piezas** en **Radar**). |
| `studio-writer` | Redacta el **Guion** completo con **Indicaciones Visuales** ancladas y *copies* por plataforma en **Borrador**. |
| `studio-video-editor` | Postproducción completa `9:16`: Whisper `large-v3-turbo` (sin silencios ni tomas repetidas), gráficos de `hyperframes-registry`, SFX/música de `media-use`, proyecto editable de CapCut (`capcut-kit`) y `media/edited.mp4`. |
| `studio-pieces` | CLI validada (`pnpm tsx src/cli/studio-pieces.ts`) para listar, consultar, actualizar, descartar o vincular vídeos brutos. |

---

## 6. Documentación del estudio

La documentación operativa es fuente única de verdad y también se renderiza en la pestaña **Guía** de la app web:

- [`docs/creator-playbook.md`](docs/creator-playbook.md) — Recetas paso a paso para el día a día.
- [`docs/agents-and-skills.md`](docs/agents-and-skills.md) — Catálogo de agentes, skills y reparto de responsabilidades.
- [`docs/architecture.md`](docs/architecture.md) — Arquitectura local-first, modelo de datos y diagramas.
- [`GLOSSARY.md`](GLOSSARY.md) — Vocabulario del dominio editorial.
- [`docs/adr/`](docs/adr/) — Decisiones de arquitectura registradas.

---

## 7. Comandos de verificación

```bash
pnpm test            # Tests unitarios y de integración (Vitest)
pnpm run typecheck   # Comprobación de tipos TypeScript
pnpm run build       # Compilación de frontend + servidor
pnpm run test:e2e    # Tests end-to-end (Playwright)
```
