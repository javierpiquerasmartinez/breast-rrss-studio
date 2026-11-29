---
name: studio-pieces
description: Manage Breast RRSS Studio Pieces on disk. Use when listing, inspecting, creating, updating status/fields, discarding, or linking a raw recorded video to a Piece.
---

# Gestión de Piezas (`studio-pieces`)

Opera sobre las **Piezas** del estudio (`content/<slug>/piece.md`) exclusivamente a través de la CLI validada con el esquema compartido (`src/shared/piece.ts`), manteniendo compatibilidad 100 % con la app web y el *file watcher*.

## Regla principal

Ejecuta todas las lecturas y escrituras mediante `pnpm tsx src/cli/studio-pieces.ts`. Evita editar manualmente el YAML de `piece.md` salvo que la CLI no cubra el caso; toda escritura debe superar `PieceSchema`.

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
   - **Vincular un vídeo bruto grabado:**
     `pnpm tsx src/cli/studio-pieces.ts link-raw-video <slug> <ruta-del-video>`
     Copia el archivo (`.mp4`, `.mov`, `.webm`, `.mkv` o `.m4v`) a `content/<slug>/media/raw<ext>`, actualiza `media.raw` y transiciona automáticamente el estado a `to_edit` (**Pendiente de editar**).

3. **Confirma el resultado a la creadora**
   - Responde en español usando el vocabulario de `GLOSSARY.md` (**Pieza**, **Radar**, **Borrador**, **Pendiente de grabar**, **Pendiente de editar**, **Editado**, **Publicado**, **Descartado**).
   - Indica siempre el `slug`, el nuevo estado y, si se vinculó vídeo, la ruta local `content/<slug>/media/raw<ext>`.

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
