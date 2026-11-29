# Automatización diaria de Radar (Fase 2)

Este módulo ejecuta cada mañana (por defecto a las **07:00**, horario configurable) al agente investigador (`studio-researcher`) mediante la CLI agéntica instalada en modo *headless* (según [ADR-0002](../docs/adr/0002-headless-agent-cli-for-automation.md)), detecta las nuevas **Piezas** creadas en **Radar** y envía un resumen unidireccional por Telegram con enlace directo a la app web en el Mac Mini / Tailscale.

## Arquitectura del flujo

1. **Snapshot previo**: `automation/daily-radar-pipeline.ts` lee el inventario actual de **Piezas** mediante `PieceRepository`.
2. **Investigación headless**: `automation/headless-cli-runner.ts` invoca `${AGENT_CLI_BIN:-claude} -p "<prompt>"` dentro del repositorio.
   - Si hay novedades científicas válidas (Nivel 1 / Nivel 2), añade 1–3 **Piezas** en `status: "radar"` sin redactar **Guion**.
   - Si no hay actualidad relevante ese día, propone 1 **Tema Evergreen** (`format: "evergreen"`) respetando las fuentes permitidas y evitando duplicados con histórico y **Descartado**.
3. **Detección y resumen en Telegram**: `automation/telegram-notifier.ts` identifica únicamente las nuevas **Piezas** añadidas a **Radar** y envía un mensaje HTTP unidireccional con fecha, recuento (indicando claramente si es respaldo **Tema Evergreen**), título tentativo, relevancia en 1–2 líneas, fuente científica con enlace y URL directa del tablero web (`STUDIO_WEB_URL`).

## Requisitos previos en el Mac Mini

- Repositorio clonado con dependencias instaladas (`pnpm install --frozen-lockfile`).
- CLI agéntica autenticada en la sesión del usuario del Mac Mini (por ejemplo `claude`, verificable con `claude --version`).
- Bot de Telegram creado con `@BotFather` y `chat_id` obtenido.

## 1. Configurar variables de entorno

Copia `.env.example` a `.env` en la raíz del repositorio y rellena tus valores:

```bash
cp .env.example .env
```

Variables principales:

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `STUDIO_WEB_URL` | No (defecto `http://localhost:3000`) | URL accesible desde tu MacBook Air / móvil (LAN o Tailscale, p. ej. `http://mac-mini.tailnet.ts.net:3000`). |
| `AGENT_CLI_BIN` | No (defecto `claude`) | Binario o ruta absoluta de la CLI agéntica a ejecutar en modo *headless*. |
| `AGENT_CLI_TIMEOUT_MS` | No (defecto `600000`) | Timeout máximo en milisegundos para la ejecución del agente investigador. |
| `TELEGRAM_BOT_TOKEN` | Sí (salvo `--dry-run`) | Token del bot de Telegram emitido por `@BotFather`. |
| `TELEGRAM_CHAT_ID` | Sí (salvo `--dry-run`) | ID del chat o grupo privado donde recibir el resumen matutino. |

> `.env` está excluido de Git en `.gitignore`. El entrypoint `automation/run-daily-radar.ts` carga automáticamente `.env` si existe.

## 2. Probar manualmente antes de programar

Prueba sin enviar mensajes reales a Telegram (`--dry-run` imprime el mensaje formateado por consola):

```bash
pnpm run pipeline:daily -- --dry-run
```

Prueba completa con envío real a Telegram:

```bash
pnpm run pipeline:daily
```

## 3. Instalar la tarea programada diaria en macOS (`launchd`)

1. Crea el directorio de logs y genera el archivo `.plist` sustituyendo las variables de la plantilla `automation/launchd/com.breastrrss.daily-radar.plist.template`:

```bash
REPO_DIR="$(pwd)"
PNPM_BIN="$(which pnpm)"
LOG_DIR="$HOME/Library/Logs/breast-rrss-studio"
PLIST_DEST="$HOME/Library/LaunchAgents/com.breastrrss.daily-radar.plist"

mkdir -p "$LOG_DIR" "$HOME/Library/LaunchAgents"

sed \
  -e "s|{{REPO_DIR}}|$REPO_DIR|g" \
  -e "s|{{PNPM_BIN}}|$PNPM_BIN|g" \
  -e "s|{{PATH}}|$PATH|g" \
  -e "s|{{LOG_DIR}}|$LOG_DIR|g" \
  automation/launchd/com.breastrrss.daily-radar.plist.template > "$PLIST_DEST"
```

2. Carga y activa el LaunchAgent para tu usuario:

```bash
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.breastrrss.daily-radar.plist"
```

3. (Opcional) Cambia la hora de ejecución editando `StartCalendarInterval` (`Hour` y `Minute`) en `$HOME/Library/LaunchAgents/com.breastrrss.daily-radar.plist` y recargando el agente (`bootout` + `bootstrap`).

## 4. Diagnóstico y mantenimiento

- **Forzar una ejecución inmediata** sin esperar a las 07:00:
  ```bash
  launchctl kickstart -k "gui/$(id -u)/com.breastrrss.daily-radar"
  ```
- **Comprobar estado del LaunchAgent**:
  ```bash
  launchctl print "gui/$(id -u)/com.breastrrss.daily-radar"
  ```
- **Revisar logs**:
  ```bash
  tail -n 100 ~/Library/Logs/breast-rrss-studio/daily-radar.out.log
  tail -n 100 ~/Library/Logs/breast-rrss-studio/daily-radar.err.log
  ```
- **Desactivar o eliminar la tarea programada**:
  ```bash
  launchctl bootout "gui/$(id -u)/com.breastrrss.daily-radar"
  ```
- **Problemas frecuentes**:
  - *`claude: command not found` o error `ENOENT`*: verifica que `PATH` en el `.plist` incluye el directorio donde está instalada tu CLI o define la ruta absoluta en `AGENT_CLI_BIN` dentro de `.env`.
  - *Sesión caducada en la CLI*: abre una terminal en el Mac Mini, vuelve a iniciar sesión en la CLI agéntica y lanza `launchctl kickstart`.
  - *Error `400/401` de Telegram*: comprueba `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` y que hayas pulsado **Start** en la conversación con tu bot.
