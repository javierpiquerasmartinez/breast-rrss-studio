# Breast RRSS Studio

Espacio de trabajo editorial para investigar, guionizar, producir y publicar contenido divulgativo audiovisual sobre radiología y salud mamaria.

## Language

### Entidades editoriales

**Pieza**:
La unidad central de contenido audiovisual que recorre todo el ciclo de vida editorial, desde la detección de un tema hasta su publicación en redes sociales. En código y esquema técnico se denomina `Piece`.
_Avoid_: Ficha, tarjeta, propuesta, vídeo (cuando se refiere a la unidad editorial completa)

**Guion**:
El texto estructurado de una **Pieza** (gancho, desarrollo, cierre/CTA e **Indicaciones Visuales**) pensado para ser grabado a cámara.
_Avoid_: Libreto, texto, borrador (cuando se refiere al contenido y no al estado)

**Indicación Visual**:
Especificación anclada a un fragmento del **Guion** que describe un recurso gráfico o animación (superpuesto sobre cámara o a pantalla completa) para ilustrar lo que se explica.
_Avoid_: Efecto, b-roll (cuando se refiere a gráficos animados o texto en pantalla)

**Publicación por Plataforma**:
Registro independiente del estado de distribución (`no aplica`, `pendiente`, `agendado`, `publicado`), fecha y *copy* de una **Pieza** en cada red social (Instagram, TikTok, YouTube).
_Avoid_: Post, subida

**Calendario Editorial**:
Vista temporal que organiza las fechas agendadas y publicadas de cada **Pieza** desglosadas por **Publicación por Plataforma**.
_Avoid_: Agenda, cronograma

**Base de Conocimiento**:
El conjunto de documentos maestros de la creadora (formatos, estilo y tono, fuentes científicas permitidas, disclaimers y ejemplos de estilo) que rigen la investigación y la redacción.
_Avoid_: Prompts, contexto, wiki

**Portada**:
La imagen fija vertical (`9:16`) que representa una **Pieza** en la cuadrícula del perfil y como miniatura del Reel. Se guarda en Cloudflare R2 (`pieces/<slug>/cover.<ext>`) y no cambia el estado de la **Pieza**. En código y esquema técnico se denomina `media.cover`.
_Avoid_: Miniatura, thumbnail, cover (en textos para la creadora)

**Tema Evergreen**:
Un tema atemporal de divulgación médica basado en dudas frecuentes de pacientes que no depende de la actualidad científica del día.
_Avoid_: Tema genérico, relleno

### Estados del ciclo de vida

**Radar**:
Estado inicial de una **Pieza** que contiene una idea de tema y sus fuentes científicas validadas, pendiente de revisión y aprobación de la creadora antes de redactar el **Guion**.
_Avoid_: Backlog, ideas sueltas

**Borrador**:
Estado en el que la **Pieza** cuenta con un **Guion** y sus **Indicaciones Visuales** en elaboración o revisión médica antes de aprobarse para cámara.
_Avoid_: En progreso

**Pendiente de grabar**:
Estado de una **Pieza** cuyo **Guion** e **Indicaciones Visuales** han sido validados por la creadora y están listos para grabarse a cámara.
_Avoid_: Aprobado, listo para rodar

**Pendiente de editar**:
Estado de una **Pieza** que ya tiene su vídeo bruto vinculado y espera montaje, subtítulos y gráficos animados.
_Avoid_: Grabado, en montaje

**Editado**:
Estado de una **Pieza** con el vídeo final montado, revisado y listo para agendar o publicar en plataformas.
_Avoid_: Terminado, listo

**Publicado**:
Estado de una **Pieza** que ya ha sido publicada en al menos una plataforma, manteniendo visible en el **Calendario Editorial** el estado de las plataformas restantes.
_Avoid_: Subido, cerrado

**Descartado**:
Estado terminal para una **Pieza** rechazada por la creadora que actúa como memoria negativa para evitar que se vuelva a proponer el mismo tema.
_Avoid_: Borrado, papelera
