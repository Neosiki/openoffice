# Slides: presentaciones

Slides es el editor de presentaciones: abre y guarda archivos .pptx.

**Revisar → Contraseña de apertura** (`.pptx`). Los cambios se aplican al guardar. Las copias ya guardadas conservan su contraseña.

## La interfaz

- **Cinta de opciones**: la pestaña Inicio reúne insertar y dar formato (cuadro de texto/forma/imagen/tabla/gráfico), fuente y párrafo, alinear y organizar (orden de superposición, alinear, distribuir).
- **Carril de miniaturas** (izquierda): hacer clic para cambiar, arrastrar para reordenar, menú contextual para nuevo/duplicar/eliminar.
- **Lienzo**: edición WYSIWYG; arrastre, tiradores de tamaño, guías.
- **Notas**: notas del orador por diapositiva, se conservan en los flujos de exportación.

- **Comentarios**: los comentarios de revisión se guardan en el pptx. El panel de comentarios muestra la diapositiva actual por defecto; cámbielo a **Todas las páginas** para ver los de toda la presentación, y la IA los lee cuando se lo pida.

## Pestañas de la cinta de opciones

La barra de pestañas (en macOS empieza por Inicio; en Windows se añade una pestaña Archivo):

- **Inicio**: portapapeles, diapositivas y diseños, fuente y párrafo, alinear y organizar, buscar. El botón pequeño al final de los grupos de fuente y de párrafo abre el cuadro completo de **Fuente** o de **Párrafo**; en el de fuente se eligen por separado la fuente latina y la de Asia oriental. En **Pegar** ▾ está **Pegado especial**, y en **Buscar** ▾ está **Reemplazar fuente**, que cambia una fuente en toda la presentación.
- **Insertar**: cuadro de texto, tabla (filas y columnas a elegir), imágenes, número de página, un botón de salto (púlselo durante la presentación para ir a una diapositiva) y más. **Ecuación** y **Símbolo** se insertan donde está escribiendo.
- **Dibujar**: el **lápiz** (dibujar a mano en la diapositiva, guardado como tinta en la página) y el **marcador de resaltado** (trazos translúcidos y más gruesos), con grosor de trazo; pulsar otra vez la herramienta la cancela.
- **Diseño**: temas, esquema de color y fondo; patrones y diseños.
- **Transiciones**: elija cómo aparece la diapositiva actual. **Opciones de efectos** fija la dirección; al lado están la duración y el sonido. Con **Después de**, la presentación avanza sola cuando pasa ese tiempo. **Aplicar a todo** da la misma transición a todas las diapositivas; **Ninguna** la quita.

![La pestaña Transiciones](img/slides-transitions.png)

- **Animaciones**: efectos de **Entrada**, **Énfasis** y **Salida** para los objetos seleccionados, y **Animación de trayectoria** para moverlos a lo largo de una ruta. **Opciones de efectos** fija la dirección y si el texto entra de una vez o párrafo a párrafo; **Desencadenador** inicia un efecto al hacer clic en otro objeto. El **Panel de animación** muestra los efectos en orden con sus tiempos. **Vista previa** los reproduce en el lienzo; **Ninguna** los quita.

![La pestaña Animaciones](img/slides-animations.png)

Pruébelo: seleccione el cuadro de texto del título ▸ pestaña Animaciones ▸ elija un efecto de entrada ▸ **Vista previa** lo reproduce en el lienzo.

- **Presentación con diapositivas**: presentar desde el principio o desde la diapositiva actual, más los ajustes de presentación. Un archivo guardado con intervalos avanza solo; para cambiarlo, abra **Configurar presentación con diapositivas**.
- **Revisar**: **nuevo comentario** en la diapositiva actual (se escribe en el pptx y es visible en PowerPoint). En **Autocorrección** se decide qué se corrige al escribir.
- **Vista**: **Normal** (miniaturas y lienzo), **Vista Esquema** (recorrer y saltar por el texto), **Clasificador de diapositivas** (vista general en cuadrícula, doble clic para editar), **Vista de lectura** (pantalla completa, diapositiva a diapositiva; Esc para salir); además **Patrón de diapositivas**, **Vista Moderador**, **Presentación personalizada** y **Ocultar diapositiva**, y conmutadores para **Regla**, **Líneas de cuadrícula**, **Guías**, **Notas** y el **Panel de miniaturas**. Acercar/alejar/100 % y **Ajustar a la ventana** también están aquí.
  - Esos conmutadores son por sesión — vuelven a su valor predeterminado al reabrir la aplicación. Las excepciones son las que no querrías perder: las posiciones de las **guías** se guardan con la presentación, y el panel de miniaturas recuerda su ancho.
  - **Presentación personalizada** elige qué diapositivas reproduce una ejecución en modo quiosco, y se guarda con la presentación.

## Escribir texto

- Empiece una línea con `- `, `* ` o `1. `, escriba algo y pulse Entrar: se convierte en una lista. Retroceso al principio de un elemento quita la viñeta, y Tab lo baja un nivel.
- Al escribir, `1/2` pasa a ½, el st de `1st` se convierte en superíndice, `--` pasa a ser un guion largo y las comillas rectas se vuelven tipográficas. Pulse Ctrl+Z (⌘Z) enseguida para recuperar lo que escribió. En **Revisar → Autocorrección** puede desactivar cada corrección.
- En un texto mixto, una fuente latina solo cambia las letras latinas y los números; el texto en coreano, chino o japonés conserva su fuente. Una fuente coreana cambia ambos.

## Tablas

- Al seleccionar una tabla aparecen dos pestañas más en la cinta. En **Diseño de tabla** están los estilos de tabla, el sombreado y los bordes. En **Disposición de tabla** se insertan y eliminan filas y columnas, se combinan y dividen celdas, y se ajustan el tamaño, la alineación y los márgenes.

![Diseño de tabla](img/slides-table-design.png)

- Coloque el puntero justo fuera del borde de la tabla y aparecerá una flecha. Haga clic para seleccionar toda la fila o la columna, o arrastre para seleccionar varias. Con filas o columnas enteras seleccionadas, Retroceso las quita y Supr borra solo su texto.
- Arrastre la línea entre dos columnas para cambiar su ancho, o haga doble clic en ella para ajustar la columna al texto. Mantenga pulsada la tecla Mayús mientras arrastra una esquina de la tabla y el tamaño del texto cambiará con ella.

## Menús contextuales

El menú depende de dónde haga clic derecho:

- **Sobre el lienzo vacío**: diapositiva nueva (diseño a elegir), cortar/copiar/pegar la diapositiva (también **Pegar como imagen** y **Pegar conservando el formato de origen**), duplicar/quitar/ocultar la diapositiva, **agregar sección** (antes), renombrar la sección/mover arriba/mover abajo/quitar/contraer todo/expandir todo, **formato del fondo** / **cambiar la imagen del fondo**, restablecer el diseño de la diapositiva.
- **Sobre un elemento seleccionado**: editar texto, hipervínculo, tamaño y posición, **alinear** (izquierda/centrar horizontal/derecha/arriba/centrar vertical/abajo) y distribuir horizontal y verticalmente, traer al frente / enviar al fondo, agrupar/desagrupar/reagrupar, voltear horizontal/verticalmente, recortar imagen / reemplazar imagen / guardar como imagen, cambiar la forma, **establecer como forma predeterminada**, editar puntos; los elementos de texto reciben además negrita/cursiva/subrayado/viñetas/numeración. Mientras edita texto, desde aquí también se abren los cuadros **Fuente…** y **Párrafo…**.
- **Sobre una tabla seleccionada**: insertar filas/columnas (arriba/abajo/izquierda/derecha), quitar filas/columnas, combinar celdas, dividir celdas en el número de columnas y filas que indique, **sombreado de celda**, anclar el contenido de la celda (arriba/centro/abajo).

## Contenido

- Cuadros de texto, formas (relleno/contorno/sombra), imágenes (recortar/reemplazar), tablas, gráficos (columnas/barras/líneas/circulos, …, con datos editables).
- Pestaña **Diseño de gráfico**: aparece al seleccionar un gráfico. **Diseño rápido** coloca de una vez el título, la leyenda y las etiquetas, y **Cambiar tipo de gráfico** cambia el tipo. En el gráfico seleccionado, un clic en una barra o línea elige su serie y otro clic solo ese elemento, al que puede dar su propio color.
- Pestaña **Diseño de SmartArt**: aparece al seleccionar un gráfico SmartArt. Agregue o mueva elementos y cambie el diseño, los colores y el estilo. Haga doble clic en un elemento para editar su texto ahí mismo, o abra **Panel de texto** para editarlo como lista. Seleccione un cuadro de texto y elija **Convertir a SmartArt** en la pestaña Inicio para convertir su lista en SmartArt.
- Patrones y diseños: unifican fuentes, marcadores de posición y fondos; las diapositivas nuevas heredan el diseño elegido.
- Los colores y las fuentes del tema siguen al tema.

## Generación con IA

- El mosaico **Slides** de la pantalla de inicio: dé un tema o un esquema y la IA construye la presentación.
- Si no hay forma de crear imágenes (ni su plan de ChatGPT a través del programa Codex ni la clave de un proveedor de imágenes), la IA no puede generar imágenes, y la presentación usa en su lugar imágenes encontradas mediante la búsqueda de imágenes; vea [Modelos de IA y ajustes](help://ai-models). Con Google Antigravity conectado, las imágenes también se pueden generar con tu plan de Google AI.
- Sigua ajustando después con el panel de IA.
- Clic derecho sobre una selección de texto o un elemento imagen/vídeo/audio ▸ **Ocultar la selección a la IA** lo saca de la vista del modelo (detalles en el capítulo del panel de IA); una diapositiva con contenido oculto se salta la revisión automática por captura.

- Abre **Plantilla** en el asistente de IA y busca por nombre o filtra por finalidad. Revisa la portada, el contenido y la tabla o el diagrama, y pulsa **Usar este estilo** para las próximas diapositivas que genere la IA.

## Presentar y exportar

- **Exportar como PDF**: rasterizado diapositiva a diapositiva en una ventana oculta, con progreso y vigilancia de tiempo de espera para presentaciones grandes.
- Exportación de imágenes: un PNG por diapositiva.
- **Exportar como video (MP4)** (menú Archivo): crea un vídeo con las transiciones, animaciones, vídeos y sonidos. Puede usar la narración y los intervalos grabados.
- **Presentación con diapositivas**: presenta a pantalla completa. Elige un lápiz o marcador en el menú contextual y decide al final si lo dibujado se queda en las diapositivas. Lo que ajustes en **Configurar presentación con diapositivas** (bucle, diapositivas, avance) se guarda en el archivo.
- **Grabar** (pestaña **Presentación con diapositivas**): graba tu voz y el tiempo de cada diapositiva mientras presentas. Si eliges conservarlo, el sonido se guarda en el documento. No se envía a ningún sitio.
- Pestaña **Reproducción**: aparece al seleccionar un vídeo o un audio. Permite recortar, ajustar el volumen, la repetición y el inicio, o reproducirlo en todas las diapositivas.

## Guardar

Ida y vuelta completa en.pptx: las páginas sin modificar quedan idénticas byte a byte; las notas, los patrones y las anotaciones se conservan.
