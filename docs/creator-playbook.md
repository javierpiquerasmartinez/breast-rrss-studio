# Guía práctica de la creadora

Esta guía reúne recetas rápidas paso a paso para cada momento de tu flujo editorial diario en **Breast RRSS Studio**, indicando exactamente qué hacer desde la **aplicación web** y qué pedir a tus agentes en **Antigravity** o **Claude Code**.

## Vista rápida del flujo completo

```mermaid
flowchart LR
  A["1. Revisar Radar (App web)"] --> B["2. Pedir Guion (Agente Redactor)"]
  B --> C["3. Revisar Guion e Indicaciones Visuales (App web)"]
  C --> D["4. Grabar y subir vídeo bruto (App web o Agente)"]
  D --> E["5. Editar vídeo y marcar Editado"]
  E --> F["6. Agendar en Calendario Editorial (App web)"]
```

---

## Receta 1: Revisar el Radar

**Cuándo usarla:** cada mañana (o tras un barrido de investigación) para decidir qué **Piezas** merecen convertirse en vídeo y cuáles descartar.

1. Abre la aplicación web y entra en la pestaña **Tablero**.
2. Revisa la columna **Radar**: cada **Pieza** muestra el título, formato y las fuentes científicas validadas.
3. Haz clic en una **Pieza** para abrir su detalle y verificar la sección de **Fuentes científicas** (título, fecha, enlace directo y resumen de evidencia).
4. Decide una de estas tres acciones:
   - **Aprobar para guionizar:** anota el título o `slug` y sigue la [Receta 3: Redactar un Guion](#receta-3-redactar-un-guion-con-indicaciones-visuales).
   - **Guardar para más adelante:** déjala en **Radar**.
   - **Rechazar el tema:** cambia su estado a **Descartado** desde el selector de la **Pieza** o el editor. El tema desaparece del tablero principal y pasa a la pestaña **Descartado** como memoria negativa para que el agente investigador no vuelva a proponerlo. *(Si cambias de opinión, puedes restaurarlo desde esa misma pestaña.)*

---

## Receta 2: Pedir un barrido de actualidad o Temas Evergreen

**Cuándo usarla:** cuando quieras ideas nuevas a demanda (por ejemplo, si necesitas preparar varios vídeos para la semana o buscas dudas frecuentes de consulta).

1. Abre **Antigravity** o **Claude Code** en el repositorio del estudio.
2. Escribe una petición clara en español (el agente activará automáticamente la skill `studio-researcher`):

> «Haz un barrido de noticias científicas recientes sobre radiología mamaria y añade 2 piezas nuevas en Radar.»

O para **Temas Evergreen**:

> «Propón 3 Temas Evergreen sobre dudas frecuentes de pacientes antes de una mamografía o biopsia de mama y créalos en Radar.»

3. El agente consultará únicamente las fuentes permitidas de `fuentes_cientificas.md` (en la **Base de Conocimiento** online), comprobará el histórico y los temas en **Descartado**, y guardará las nuevas **Piezas** directamente en **Radar** (sin redactar guiones).
4. Vuelve a la aplicación web: verás aparecer las nuevas **Piezas** en **Radar** en tiempo real sin necesidad de recargar.

---

## Receta 3: Redactar un Guion con Indicaciones Visuales

**Cuándo usarla:** cuando ya elegiste una **Pieza** en **Radar** (o quieres redactar directamente una idea propia) y necesitas el **Guion** listo para revisar.

1. Abre **Antigravity** o **Claude Code** y pide la redacción (se activará `studio-writer`):

> «Redacta el guion completo con indicaciones visuales y copies por plataforma para la pieza `<slug o título>` y pásala a Borrador.»

2. El agente leerá tu **Base de Conocimiento** (`estilo_y_tono.md`, `formatos.md`, `disclaimers.md`, `ejemplos_aprobados/`) y las **Piezas** que hayas marcado como ejemplo de estilo (`style_example: true`).
3. Abre la **Pieza** en la columna **Borrador** de la aplicación web:
   - Ajusta libremente los bloques del **Guion**: **Gancho**, **Desarrollo**, **Cierre / CTA** y **Notas visuales**.
   - Revisa cada **Indicación Visual** anclada al texto (distinguiendo si es recurso superpuesto sobre cámara o gráfico a pantalla completa) y valida cuáles quieres mantener antes de grabar.
   - Usa la **vista de lectura limpia** para leer el texto en voz alta y comprobar que suena natural con tu forma de hablar.
4. Cuando estés satisfecha con el **Guion**, mueve la **Pieza** a **Pendiente de grabar**.

> **Nota sobre cambios simultáneos:** Si el agente actualiza una **Pieza** desde cualquiera de tus ordenadores mientras tú la tienes abierta sin cambios locales, el editor se recarga automáticamente en vivo mediante **Supabase Realtime**. Si tienes cambios sin guardar, la web muestra un aviso inmediato (y valida conflictos de versión al guardar) para que elijas entre recargar la versión en la nube o conservar tus cambios locales.

---

## Receta 4: Subir o vincular el vídeo bruto

**Cuándo usarla:** justo después de grabarte a cámara leyendo el **Guion**.

### Opción A — Desde la aplicación web (recomendada en el día a día)

1. En el **Tablero**, localiza la **Pieza** en la columna **Pendiente de grabar**.
2. Abre el panel de medios de la **Pieza** (desde el botón **Vídeo** en el tablero o en la pestaña **Vídeo** del editor).
3. Arrastra o selecciona el archivo de vídeo grabado (`.mp4`, `.mov`, `.webm`, `.mkv` o `.m4v`).
4. El archivo se sube directamente al almacenamiento privado en **Cloudflare R2** (`pieces/<slug>/raw.*`) y el estado cambia **automáticamente** a **Pendiente de editar**.
5. Puedes reproducirlo y avanzar por la línea de tiempo directamente desde la web en cualquier dispositivo para verificar audio y encuadre.

### Opción B — Mediante Antigravity o Claude Code

Si tienes el archivo en una carpeta local de tu Mac Mini o portátil, pídele al agente (activará `studio-pieces`):

> «Vincula el vídeo `/ruta/al/video.mov` como vídeo bruto de la pieza `<slug>`.»

El agente subirá el vídeo directamente a Cloudflare R2 y moverá automáticamente la **Pieza** a **Pendiente de editar**.

---

## Receta 5: Postproducción automática con HyperFrames y CapCut

**Cuándo usarla:** cuando la **Pieza** ya está en **Pendiente de editar** (vídeo bruto subido e **Indicaciones Visuales** aprobadas) y quieres generar el montaje inicial.

1. Abre **Antigravity** o **Claude Code** y pídele al agente editor (activará `studio-video-editor`):

> «Edita el vídeo de la pieza `<slug>` generando los gráficos animados con HyperFrames y ensamblando el proyecto de CapCut.»

2. El agente descargará el vídeo bruto desde Cloudflare R2 a una caché local temporal (`.studio-cache/<slug>/media/`), lo transcribirá palabra a palabra (Whisper) para eliminar silencios y tomas repetidas, lo reencuadrará a formato vertical `9:16`, diseñará gráficos animados a medida con HyperFrames y subtítulos dinámicos con tu paleta de colores (`guia_estilos_visual.md` de la **Base de Conocimiento**), ensamblará el proyecto editable en CapCut (`capcut-kit`), renderizará `edited.mp4`, lo subirá de vuelta a **Cloudflare R2** y pasará la **Pieza** automáticamente a **Editado**.
3. Abre la **Pieza** en la app web para previsualizar el resultado (o abre el proyecto en CapCut si deseas hacer algún ajuste fino antes de publicar).
4. **Portada:** pídele al agente una portada o sube tu propia imagen `9:16` (JPG, PNG o WebP) desde la tarjeta **Portada** de la pestaña **Vídeo**. El agente la vincula con `studio-pieces.ts link-cover <slug> <ruta-imagen>`. Subir o cambiar la portada **no** cambia el estado de la **Pieza**.

---

## Receta 6: Agendar en el Calendario Editorial y gestionar plataformas

**Cuándo usarla:** cuando el vídeo final ya está montado y revisado (estado **Editado**) y quieres planificar cuándo sale en Instagram, TikTok y YouTube.

1. Mueve la **Pieza** a **Editado** una vez subido y revisado el montaje final.
2. Abre el panel de **Publicación por Plataforma** de la **Pieza** (desde las píldoras de plataforma en el tablero, en la pestaña **Plataformas** del editor o desde el **Calendario Editorial**).
3. Para cada red social (**Instagram**, **TikTok**, **YouTube**) configura de forma independiente:
   - **Estado:** `no aplica`, `pendiente`, `agendado` o `publicado`.
   - **Fecha objetivo** de publicación.
   - **Copy y hashtags** adaptados (con el disclaimer médico correspondiente).
4. En el **Calendario Editorial** verás cada publicación agendada o publicada diferenciada por plataforma, y podrás abrir directamente el editor completo de la **Pieza** haciendo clic sobre cualquier evento.
5. Cuando publiques el vídeo en la **primera plataforma** y cambies su estado a `publicado`, la **Pieza** pasará **automáticamente** a la columna **Publicado**, manteniendo visibles en la **Pieza** y en el calendario las demás redes que sigan agendadas o pendientes.

---

## Receta 7: Editar estilo, tono y reglas en la Base de Conocimiento

**Cuándo usarla:** cuando quieras afinar tu voz, añadir nuevas fuentes científicas permitidas, ajustar la duración de un formato o actualizar tus disclaimers médicos.

### Edición directa desde la aplicación web

1. Entra en la pestaña **Base de Conocimiento**.
2. Selecciona en la barra lateral el documento que quieras modificar:
   - `estilo_y_tono.md` — tu voz, expresiones preferidas, muletillas a evitar y aprendizajes de estilo.
   - `formatos.md` — duración, estructura y ritmo de cada formato (`noticia_cientifica`, `evergreen`, `mito_vs_realidad`, `reel_educativo`, `paso_a_paso`).
   - `fuentes_cientificas.md` — lista blanca de sociedades y revistas permitidas.
   - `disclaimers.md` — avisos legales y médicos por plataforma.
   - `ejemplos_aprobados/` — guiones de referencia.
3. Cambia al modo **Editar**, haz tus cambios y pulsa **Guardar cambios** (o `Cmd + S`). Los agentes leerán la versión actualizada en su siguiente ejecución.

### Marcar una Pieza real como ejemplo de estilo

Si un **Guion** quedó exactamente con tu tono real, activa la opción **Ejemplo de estilo** (`style_example`) en el editor de esa **Pieza**. A partir de ese momento, `studio-writer` la tomará automáticamente como referencia en futuras redacciones.

### Aprendizaje transparente durante una sesión con el agente

Si mientras corriges un **Guion** con el agente redactor repites una preferencia (por ejemplo, *"evita empezar con preguntas retóricas"* o *"usa siempre 'densidad mamaria' explicada con una metáfora sencilla"*), el agente te propondrá explícitamente añadir esa regla a `estilo_y_tono.md` (en la **Base de Conocimiento** online). Solo la guardará si le das tu aprobación expresa.
