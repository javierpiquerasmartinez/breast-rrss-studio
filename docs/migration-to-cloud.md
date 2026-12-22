# Guía de despliegue en la nube y migración segura desde el Mac Mini

Esta guía explica paso a paso cómo desplegar **Breast RRSS Studio** online (**Vercel Pro + Supabase + Cloudflare R2**) y cómo migrar **sin perder ni un solo cambio** todos los **Guiones**, la **Base de Conocimiento** y los vídeos que la doctora tiene actualmente en local en su Mac Mini (sin sincronizar con Git).

> **Regla de oro antes de empezar en el Mac Mini:** **NO hagas `git pull`, `git reset` ni `git checkout`** en el Mac Mini hasta haber completado el **Backup local** (Paso 2.1) y comprobado que todos sus **Guiones** y vídeos están visibles en la nueva web online (Paso 2.3).

---

## Parte 1 — Configurar la infraestructura cloud (una sola vez)

### 1.1 Supabase (Postgres + Auth + Realtime)
1. Crea un proyecto nuevo en [supabase.com](https://supabase.com) (plan gratuito sobra para 1–2 cuentas).
2. Abre **SQL Editor** y ejecuta el contenido completo de [`supabase/schema.sql`](../supabase/schema.sql).
   - Esto crea las tablas `pieces` y `context_documents`, activa Row Level Security y habilita **Supabase Realtime**.
3. En **Authentication → Providers → Email**, desactiva **Enable Sign Ups** (registro público bloqueado).
4. En **Authentication → Users → Add User**, crea las cuentas privadas (la de la doctora y la tuya) con email y contraseña, marcando **Auto Confirm User**.
5. Anota en **Project Settings → API**:
   - `SUPABASE_URL` / `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY` (clave `anon public`)
   - `SUPABASE_SERVICE_ROLE_KEY` (clave `service_role`, solo para el servidor en Vercel)

### 1.2 Cloudflare R2 (Bucket privado para vídeos y miniaturas)
1. En el panel de **Cloudflare → R2 Object Storage**, crea un bucket **privado** llamado `breast-rrss-studio-media` (sin acceso público).
2. En **Settings → CORS Policy** del bucket, añade la política CORS para que el navegador pueda subir y reproducir vídeos directamente con *presigned URLs*:
   ```json
   [
     {
       "AllowedOrigins": ["https://studio.drataniavalverde.com", "https://breast-rrss-studio.vercel.app", "http://localhost:5173"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag", "Content-Length", "Content-Range", "Accept-Ranges"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. En **R2 → Manage R2 API Tokens → Create API Token**, genera un token con permiso **Object Read & Write** sobre ese bucket y anota:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME=breast-rrss-studio-media`

### 1.3 Vercel Pro (Frontend + API + Cron keepalive)
1. Importa este repositorio en tu cuenta de **Vercel Pro**.
2. Genera un token privado largo para las CLIs locales:
   ```bash
   openssl rand -hex 32
   ```
3. Añade en **Vercel → Settings → Environment Variables** todas las variables de [`.env.example`](../.env.example):
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
   - `STUDIO_API_TOKEN` (el token generado arriba)
   - `CRON_SECRET` (opcional, recomendado para proteger `/api/cron/keepalive`)
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
4. Despliega y verifica `https://studio.drataniavalverde.com/api/health` (o `https://breast-rrss-studio.vercel.app/api/health`) → debe responder `{"ok":true}`.
5. El archivo `vercel.json` configura automáticamente un **Vercel Cron** cada 3 días (`/api/cron/keepalive`) para evitar que Supabase Free Tier se pause por inactividad.

---

## Parte 2 — Migración segura del Mac Mini de la doctora (sin perder cambios locales)

Ejecuta estos pasos **en orden** en el Mac Mini donde están sus **Guiones** sin subir a Git:

### 2.1 Hacer una copia de seguridad local antes de tocar nada
Primero guarda una copia de seguridad intacta de sus carpetas `content/` y `context/` fuera del alcance de Git (en `backups/`):

```bash
# Desde la carpeta del proyecto en el Mac Mini (sin hacer git pull todavía)
mkdir -p ~/Desktop/backup-breast-studio
cp -R content context ~/Desktop/backup-breast-studio/
```

*(Si ya tienes la nueva versión del repositorio en otra carpeta o tras hacer `git stash`, también puedes ejecutar `pnpm run backup:local`, que genera `backups/local-backup-<fecha>/` con `manifest.json`.)*

### 2.2 Configurar `.env` y ejecutar la migración idempotente a la nube
1. Crea un clon limpio temporal del repositorio actualizado (o actualiza una rama aparte sin tocar su carpeta original todavía), por ejemplo:
   ```bash
   git clone <url-del-repo> ~/breast-rrss-studio-cloud
   cd ~/breast-rrss-studio-cloud
   pnpm install
   ```
2. Copia `~/Desktop/backup-breast-studio/content` y `~/Desktop/backup-breast-studio/context` dentro de `~/breast-rrss-studio-cloud/` (sobrescribiendo solo esa copia temporal de migración).
3. Crea `~/breast-rrss-studio-cloud/.env` con las dos variables de conexión a la nube:
   ```env
   STUDIO_API_URL=https://studio.drataniavalverde.com
   STUDIO_API_TOKEN=<el-mismo-token-configurado-en-vercel>
   ```
4. Haz primero una simulación en seco para verificar qué se va a subir:
   ```bash
   pnpm run migrate:to-cloud -- --dry-run
   ```
5. Lanza la migración real (es **idempotente**: si se corta Internet, puedes volver a ejecutarla sin duplicar **Piezas**):
   ```bash
   pnpm run migrate:to-cloud
   ```
   Verás el resumen final con cuántas **Piezas**, documentos de **Base de Conocimiento** y vídeos en R2 se han subido sin errores.

### 2.3 Validación visual en la plataforma online
1. Abre `https://studio.drataniavalverde.com` en el navegador e inicia sesión con la cuenta de la doctora.
2. Comprueba que:
   - Aparecen todas sus **Piezas** y sus últimos **Guiones** redactados en el Mac Mini.
   - La **Base de Conocimiento** refleja sus ajustes de estilo y tono.
   - Los vídeos subidos se reproducen correctamente en el panel de medios / **Negatoscopio**.

---

## Parte 3 — Dejar listos ambos ordenadores (Mac Mini y Portátil)

Una vez validado en el Paso 2.3 que todo está en la nube:

1. **En el Mac Mini y en el portátil**:
   - Asegúrate de tener el repositorio actualizado en `main` (`git pull`). *(En el Mac Mini, como ya tienes el backup en `~/Desktop/backup-breast-studio/` y todo validado en la nube, puedes limpiar los cambios locales de `content/` antes de hacer `git pull`.)*
   - Crea el archivo `.env` en la raíz del proyecto en **ambos Macs** con:
     ```env
     STUDIO_API_URL=https://studio.drataniavalverde.com
     STUDIO_API_TOKEN=<tu-token-privado>
     ```
   - Instala dependencias si hace falta (`pnpm install`).
2. **Prueba rápida de conexión desde cada Mac**:
   ```bash
   pnpm tsx src/cli/studio-pieces.ts list
   pnpm tsx src/cli/studio-pieces.ts context list
   ```
3. ¡Listo! A partir de este momento, la doctora puede abrir el navegador en cualquier dispositivo **y** usar Antigravity / Claude Code tanto en el Mac Mini como en el portátil trabajando siempre sobre exactamente los mismos datos en tiempo real.
