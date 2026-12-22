---
name: studio-pieces
description: Manage Breast RRSS Studio Pieces and Knowledge Base via the remote cloud API. Use when listing, inspecting, creating, updating status/fields, discarding, reading/updating Knowledge Base documents, or uploading a raw video, edited video or cover image (Portada) to Cloudflare R2.
---

# Gestión de Piezas (`studio-pieces`)

Opera sobre las **Piezas** y la **Base de Conocimiento** del estudio en la nube (Supabase + Cloudflare R2) exclusivamente a través de la CLI validada (`src/cli/studio-pieces.ts`), autenticada con `STUDIO_API_URL` y `STUDIO_API_TOKEN` en `.env`. Así la app web (Vercel) y los agentes en cualquier ordenador (Mac Mini o portátil) trabajan siempre sobre la misma fuente de verdad sin conflictos de Git.

## Regla principal

Ejecuta todas las lecturas y escrituras mediante `pnpm tsx src/cli/studio-pieces.ts`. No edites archivos locales en `content/` ni `context/`; toda escritura pasa por la API remota y supera `PieceSchema`.

## Flujo de trabajo

1. **Identifica la operación y verifica el estado actual**
   - Lista piezas: `pnpm tsx src/cli/studio-pieces.ts list` (filtros opcionales: `--status <estado>`, `--style-examples`).
   - Consulta una pieza: `pnpm tsx src/cli/studio-pieces.ts get <slug>`.
   - Si la creadora menciona una pieza por título aproximado, busca el `slug` exacto con `list` antes de modificarla.

2. **Ejecuta la operación correspondiente**
   - **Crear una Pieza:**
     `pnpm tsx src/cli/studio-pieces.ts create --json '<payload>'`
     (o con flags rápidos `--title "<título>" --format <formato> --status <estado>`).
     El estado inicial por defecto es `radar`.
   - **Actualizar estado, metadatos, guion o plataformas:**
     `pnpm tsx src/cli/studio-pieces.ts update <slug> --json '<patch>'`
     (o `--status <estado>` / `--style-example true|false`).
     Al marcar al menos una plataforma (`instagram`, `tiktok`, `youtube`) como `published`, la CLI transiciona automáticamente la **Pieza** a `published` (**Publicado**).
   - **Descartar una Pieza (memoria negativa):**
     `pnpm tsx src/cli/studio-pieces.ts discard <slug>`
     Establece `status: discarded` (**Descartado**) conservando el archivo para evitar duplicados futuros.
   - **Vincular un vídeo bruto grabado (subida directa a Cloudflare R2):**
     `pnpm tsx src/cli/studio-pieces.ts link-raw-video <slug> <ruta-del-video>`
     Sube el archivo (`.mp4`, `.mov`, `.webm`, `.mkv` o `.m4v`) al bucket privado de Cloudflare R2 (`pieces/<slug>/raw<ext>`), actualiza `media.raw` y transiciona automáticamente el estado a `to_edit` (**Pendiente de editar**).
   - **Vincular el vídeo editado final:**
     `pnpm tsx src/cli/studio-pieces.ts link-edited-video <slug> <ruta-del-video>`
     Sube el montaje a `pieces/<slug>/edited<ext>`, actualiza `media.edited` y pasa la **Pieza** a `edited` (**Editado**).
   - **Vincular la Portada:**
     `pnpm tsx src/cli/studio-pieces.ts link-cover <slug> <ruta-de-la-imagen>`
     Sube la imagen (`.jpg`, `.jpeg`, `.png` o `.webp`) a `pieces/<slug>/cover<ext>`, borra la portada anterior si tenía otra extensión y actualiza `media.cover`. **No** cambia el estado de la **Pieza**.
   - **Consultar o actualizar la Base de Conocimiento en la nube:**
     - Listar documentos: `pnpm tsx src/cli/studio-pieces.ts context list`
     - Leer un documento: `pnpm tsx src/cli/studio-pieces.ts context get <nombre.md>`
     - Actualizar un documento (solo con confirmación explícita): `pnpm tsx src/cli/studio-pieces.ts context update <nombre.md> --content '<markdown>'` (o `--file <ruta>` / `--stdin`).

3. **Confirma el resultado a la creadora**
   - Responde en español usando el vocabulario de `GLOSSARY.md` (**Pieza**, **Radar**, **Borrador**, **Pendiente de grabar**, **Pendiente de editar**, **Editado**, **Publicado**, **Descartado**).
   - Indica siempre el `slug`, el nuevo estado y, si se vinculó vídeo o **Portada**, la clave subida en R2 (`pieces/<slug>/raw<ext>`, `edited<ext>` o `cover<ext>`).

## Referencia rápida de estados

| Clave técnica | Nombre en español |
| --- | --- |
| `radar` | Radar |
| `draft` | Borrador |
| `to_record` | Pendiente de grabar |
| `to_edit` | Pendiente de editar |
| `edited` | Editado |
| `published` | Publicado |
| `discarded` | Descartado |

Para ver todas las opciones de la CLI, ejecuta `pnpm tsx src/cli/studio-pieces.ts --help`.
