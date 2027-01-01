# Proyectos

Un proyecto es una carpeta de tu PC. Si eliges un proyecto en un panel de IA, la IA trabaja conociendo los archivos, las instrucciones, la memoria y los chats de esa carpeta. Reúne en una carpeta los documentos de un mismo trabajo y podrás seguir en Hangul o en Slides un chat que empezaste en Docs, sin volver a explicar el contexto en cada documento.

Un proyecto se abre en su propia pestaña, y ahí mantienes al día entre sí los documentos de un mismo trabajo. Cuando cambia una fecha, una hora, un importe o un lugar que comparten varios documentos, la app encuentra el valor antiguo en cada documento y lo cambia todo de una vez. Lo hace en tu PC sin IA, así que también funciona con la IA desactivada.

## Elegir un proyecto

- En el panel de IA de cada editor, el nombre del proyecto actual aparece a la izquierda, debajo del campo de entrada. Si no has elegido ninguno, pone **Sin proyecto**. **Ask AI** de Inicio pregunta sobre tus archivos destacados y no tiene proyecto.
- Haz clic en él para abrir la lista: proyectos **Fijados** y **Recientes**, **Nuevo proyecto**, **Añadir carpeta** y **Sin proyecto**. Escribe en el cuadro de arriba para buscar; si ningún proyecto coincide, puedes crear uno nuevo con ese nombre.
- Al pasar el cursor por una fila aparecen fijar, **Abrir carpeta** y **Quitar de la lista**. Quitar un proyecto de la lista no toca la carpeta ni sus archivos.
- Un proyecto cuya carpeta se movió o se borró aparece atenuado como **Carpeta no encontrada**. Haz clic en él y elige la carpeta movida para seguir con el mismo proyecto.
- Al abrir un documento que está dentro de la carpeta de un proyecto, ese proyecto ya viene elegido. Si cambias ese documento a **Sin proyecto**, seguirá así la próxima vez que lo abras. El proyecto que elijas para un documento de fuera de la carpeta también se recuerda para ese documento.
- El proyecto elegido se usa a partir de la siguiente petición de ese panel. Cambiarlo en mitad de un chat abre un chat nuevo; el chat en el que estabas se queda donde estaba.
- Cuando hay un proyecto elegido, junto a su nombre hay un botón pequeño que solo tiene un icono. Si pasas el ratón por encima, verás su nombre, **Abrir el proyecto**. Abre la pestaña del proyecto.

## Nuevo proyecto y Añadir carpeta

- **Nuevo proyecto**: escribe un nombre y se crea una carpeta con ese nombre en tu carpeta de guardado predeterminada (al principio `Documentos\GenOffice`; puedes cambiarla en Configuración). Con **Crear en otro lugar…** eliges otra ubicación. Si ya existe una carpeta con ese nombre, se te pregunta si quieres usarla como proyecto, y **Usar esta carpeta** empieza con ella. Si esa carpeta ya es un proyecto de tu lista, se abre directamente, sin preguntar.
- **Añadir carpeta** (**Usar una carpeta existente** en la pantalla Proyectos de Inicio): usa una carpeta que ya tienes. Sus subcarpetas también cuentan. No se puede elegir una unidad entera, tu carpeta de usuario completa ni carpetas que guardan datos de inicio de sesión o los datos de la app.
- Si abres un documento que está dentro de la carpeta de un proyecto que no figura en tu lista, debajo del campo de entrada aparece «Este documento está en la carpeta del proyecto "…"» con un botón **Usar**. Pulsarlo equivale a Añadir carpeta.
- Cuando una carpeta que te ha pasado otra persona ya trae instrucciones o memoria, `AGENTS.md` o `CLAUDE.md`, o chats escritos en otro PC, la app te los muestra una vez y te pregunta. **Ver todo** te deja leerlo todo antes. **Usar con instrucciones** lo aprovecha todo. **Usar sin instrucciones** no deja que esas instrucciones ni esa memoria lleguen a la IA, oculta los chats de otros PC y deja de añadir memoria; la lectura de archivos sigue funcionando. Más adelante puedes cambiarlo con **Usar también las instrucciones** en la configuración del proyecto. Si pulsas **Cancelar** o cierras la pregunta sin elegir, la carpeta no se añade.
- Después ya no vuelve a preguntar. Si las instrucciones o la memoria cambian fuera de GenOffice, el panel de IA muestra una vez «Las instrucciones han cambiado», y **Ver** abre esa parte de la configuración del proyecto.

## La pestaña del proyecto

Abre un proyecto desde **Proyectos** en Inicio o con **Abrir el proyecto** en un panel de IA. A la izquierda está el chat del proyecto y en el centro, tus documentos.

- **Documentos que preparas**: los que se mantienen iguales entre sí. La primera vez, la pestaña te pide que los elijas. **Omitir** lo deja para más tarde. Mientras haya menos de dos elegidos, **Elegir documentos**, en **Contenido común**, vuelve a abrir la elección; después, lo hace el botón **Documentos**. Una vez elegidos, los documentos que la IA crea en este proyecto y los de la carpeta que editas y guardas en la app se añaden solos.
- **Documentos de referencia**: los demás archivos. Al unificar nunca se cambian, y la IA tampoco los cambia si no pulsas **Empezar** en un plan. Para pasar un documento de una lista a la otra, arrastra su fila o usa su menú. Se queda donde lo pongas.
- Cada fila dice lo que falta por hacer: lugares antiguos, lugares cambiados por revisar, o **No se puede unificar** y el motivo, como una contraseña, cambios sin guardar u otro programa que usa el archivo. Inicio muestra esas cifras junto al nombre del proyecto.
- Puedes poner la pestaña junto a un documento en vista dividida, pero no moverla a una ventana aparte.

## Contenido común

El **Contenido común** es lo que varios documentos comparten: fechas, horas, importes y textos como un lugar o un nombre.

- **Agregar contenido común** añade uno. Un texto puede tener una forma corta, como «Casa de la Cultura» para «Casa de la Cultura, auditorio de la segunda planta».
- La app también encuentra fechas, horas e importes que se repiten en dos o más documentos. Pulsa **Ver**, marca los que quieras, corrige sus nombres y añádelos. **No volver a mostrar** descarta uno para siempre. La app no sugiere textos.
- Si un importe sugerido está también en una celda de Excel, puedes enlazarlos. La app te avisa cuando esa celda cambia, y el contenido común solo cambia cuando pulsas **Cambiar**.
- **Editar** cambia un valor. La app recuerda el antiguo y lo busca en los documentos que preparas. Si ningún documento tiene el valor que has añadido, te pregunta qué pone ahora en ellos.

## Lugares por unificar

**Ver lugares por unificar** muestra, documento por documento, qué pasaría a ser qué. Todavía no se ha cambiado nada.

- El mismo valor se encuentra aunque esté escrito de otra manera, como «13 de marzo de 2027», «sábado, 13 de marzo» y «2027-03-13». El nuevo se escribe como lo hace ese documento, con el día de la semana correcto.
- Los lugares de los que la app está segura aparecen marcados. Otros, como una fecha después de «el año pasado» o un número sin moneda, no lo están, y se indica el motivo.
- **Unificar N lugares** cambia los lugares marcados. Solo cambia el texto; el formato se mantiene.
- Un lugar seguro que desmarcas, o en el que pulsas **Dejar como está**, deja de contar como antiguo. **Volver a mostrar** lo recupera.
- **Texto parecido** y **Para cambiar a mano** son lugares que la app solo muestra, como el texto de una fórmula. Abre el documento y cámbialos allí.
- Un documento abierto se vuelve a abrir después de unificar, y se pierden su historial de deshacer y lo que estabas escribiendo en su panel de IA. Un documento con cambios sin guardar queda fuera, así que guárdalo antes.
- En un documento con control de cambios no hay nada marcado, y lo que cambia la app no queda registrado.
- Funciona con archivos `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` y `.xmind`.

## Lo que no se busca

Al terminar, la app vuelve a leer los documentos y te dice lo que queda. No busca lo siguiente, así que revísalo tú.

- Expresiones calculadas a partir de una fecha, como «dos semanas antes del evento».
- El texto de las imágenes, las direcciones de los enlaces, las propiedades del documento como el título y el autor, y las macros.
- Los documentos que no pudo leer. En los documentos de referencia solo cuenta los lugares antiguos.

## Lugares cambiados y vuelta atrás

- La app guarda una copia del documento de antes de cada cambio, tanto si lo unificaste como si lo modificó la IA. Pulsa **Revisar** en la fila del documento para ver sus lugares cambiados.
- **Volver atrás** deja el archivo como estaba antes del último cambio, incluso después de cerrar la app. Si editaste el documento después, la app pregunta antes, porque lo que editaste también se pierde. El contenido común conserva su valor. **Deshacer la vuelta atrás** recupera el cambio.
- **Revisión terminada** borra las copias. De todos modos se borran a los 30 días.
- Al abrir el documento, los lugares cambiados se ven marcados en amarillo hasta que pulsas **Revisión terminada** o **Volver atrás**, o haces allí una nueva petición a la IA. Las marcas nunca se guardan, imprimen ni exportan. Algunos lugares, como los encabezados y pies de página, no llevan marca.

## Cuando cambias un valor en un documento

- Si cambias a mano un valor común en uno de los documentos que preparas y lo guardas, una línea encima del documento te dice cuántos lugares antiguos quedan en los demás.
- **Ver lugares por unificar** lleva tu valor al contenido común y abre los lugares. **Solo en este documento** deja los demás documentos como están. Si cierras la línea, la fila del documento muestra **Valor distinto aquí** con **Decidir**.
- Ctrl+F6 va del documento a esa línea, y Esc vuelve.
- Si cambias un importe en una celda de Excel como simple número, sin moneda, la app no lo nota. Cambia tú el contenido común.

## Contenido común e IA

- En un proyecto que se usa con sus instrucciones, el contenido común acompaña a tus peticiones. Desactiva **Incluir al preguntar a la IA** en un valor para no enviarlo.
- Un valor que también está escrito en un documento con partes ocultas a la IA no se envía. Si la app no puede estar segura, por ejemplo porque otro documento tiene cambios sin guardar, esa petición va sin ningún contenido común.
- Di en el chat del proyecto que algo ha cambiado, como «el evento pasa al 21 de marzo», y la IA lo propone en una tarjeta **Cambiar el contenido común**. El contenido común solo cambia cuando pulsas **Cambiar y ver lugares por unificar**, y los documentos, solo cuando los unificas.

## Encargar trabajo

En el chat del proyecto, escribe algo como «Prepara los documentos de este año a partir del taller de primavera del año pasado». La IA reparte el trabajo en documentos y la app los escribe en segundo plano. Pueden ser documentos nuevos o cambios en los que ya tienes, como se explica más abajo en **Modificar documentos que ya tienes**. Puedes encargar hasta doce documentos de Hangul, Word, Excel, PowerPoint y Markdown a la vez.

- Si hay dos o más documentos, si hay valores para el contenido común o si se va a modificar un documento que ya tienes, primero se abre **Revisa esto antes de empezar**. Usa **Quitar** con un documento que no quieras y **Editar** con una fecha o un lugar, y pulsa **Empezar**. Antes de eso no se escribe nada. Si es un solo documento nuevo, empieza enseguida.
- **Uno tras otro** termina un documento antes de pasar al siguiente. **A la vez** termina antes, pero también gasta antes el límite de tu suscripción, y los demás documentos esperan si al PC le falta memoria. Las IA gratuitas, las IA de tu propio PC, Antigravity y GitHub Copilot escriben un solo documento a la vez.
- La escritura continúa aunque abras otros documentos o cierres la pestaña del proyecto. Las filas de **Documentos que preparas** muestran por dónde va cada uno, y **Detener** lo detiene.
- Cuando algo no está en ningún archivo, la IA pregunta una vez por documento. Pulsa **Responder** en su fila. Lo que dejes sin responder queda en el documento como ○○○.
- Si se alcanza un límite o se bloquea una conexión, se detienen los documentos que se escribían con esa IA. Ninguna otra IA la sustituye por sí sola, y nada vuelve a empezar hasta que pulses **Reanudar**, aunque el límite ya se haya restablecido.
- Al cerrar la app, el trabajo se detiene. Si todavía se están escribiendo documentos, la app pregunta una vez. Cuando la vuelvas a abrir, los documentos detenidos seguirán ahí, y los que ya se crearon no se crean de nuevo.
- Un documento terminado lleva la marca **Documento nuevo** hasta que lo abres. Ábrelo y comprueba que lo que escribió la IA es correcto.
- La IA que escribe los documentos solo lee los archivos de este proyecto. No puede buscar en la web ni añadir fotos, y no usa tus servidores MCP ni tus habilidades.
- Los documentos nuevos se guardan en la raíz de la carpeta del proyecto. Lo que ya se ha escrito y tus respuestas se quedan solo en este PC hasta que se crea el documento.

## Modificar documentos que ya tienes

En el chat del proyecto, escribe algo como «Ahora la comida es un bufé, ponlo en los documentos», y la IA busca los documentos que lo mencionan y los modifica. Antes de modificar un documento que ya tienes siempre se muestra el plan, aunque sea uno solo, y nada cambia hasta que pulsas **Empezar**.

- Pide «el informe de este año a partir del del año pasado» y la IA modificará una copia. El documento antiguo se queda como está, y el nuevo conserva el formato, las tablas y las imágenes. En el plan puedes pasar de **Modificar una copia** a **Escribir desde cero**.
- La IA cambia textos, párrafos y filas de tablas, y en los archivos de Excel valores, fórmulas y filas. No puede cambiar el formato, las imágenes, los gráficos ni las columnas de una tabla, ni añadir tablas o diapositivas nuevas. Para eso, abre el documento y cámbialo ahí.
- Puedes seguir escribiendo en el documento y guardarlo mientras la IA trabaja en él. Si tiene cambios sin guardar, la IA espera a que guardes. Si lo tiene abierto otro programa, como Word, espera a que se cierre allí. Al poner los cambios, el documento que tengas abierto se vuelve a abrir y ya no podrás deshacer lo que hiciste antes en él.
- Cuando termine, pulsa **Revisar** en la fila del documento para ver uno por uno los lugares que cambió la IA. Si está bien, pulsa **Revisión terminada**. Si no, pulsa **Volver atrás**.
- Los lugares que hayas editado y guardado tú mientras tanto se quedan como los escribiste. En **Sin poner** ves tu texto y el de la IA uno al lado del otro, y **Usar el texto de la IA** cambia solo ese lugar. Si la app no encuentra dónde poner un texto, usa **Copiar texto** y ponlo tú.
- Los documentos que no se pueden modificar aparecen en el plan con el motivo. Un documento con control de cambios, con partes ocultas a la IA, con contraseña o firma, o que no está descargado en este PC no se modifica ni se copia. De un archivo de solo lectura solo se puede modificar una copia.
- Un documento que tú marcaste como documento de referencia tampoco se modifica. Pulsa **Mover a los documentos que preparas** en el plan para permitirlo. Todo documento de referencia que la IA modifica pasa a los documentos que preparas.
- Si más adelante cambia un archivo que la IA leyó para uno de estos documentos, te lo dice la fila del documento. **Actualizar** prepara un plan para poner esos cambios, y nada cambia hasta que pulsas **Empezar**. Con **Dejar como está** no se te vuelve a avisar de ese cambio.

## Instrucciones y memoria

- Las **instrucciones** son las reglas de este proyecto, por ejemplo «Redacta los informes en viñetas y no abrevies nunca el nombre de la organización». Escríbelas en la configuración del proyecto y pulsa **Guardar**. Si en la raíz de la carpeta hay un `AGENTS.md` o un `CLAUDE.md`, también se leen, y puedes desactivarlos en la configuración del proyecto.
- Mientras no haya instrucciones, puedes usar **Crear borrador con IA**. La IA lee el principio de los documentos que elijas y propone frases sobre cómo trabajas; tú las eliges, las cambias y las agregas. En el chat del proyecto, una petición como «A partir de ahora, no pongas el nombre de contacto en los avisos» muestra una tarjeta **¿Agregar esto a las instrucciones?** En ambos casos, las instrucciones solo cambian cuando pulsas el botón.
- La **memoria** son notas que la IA escribe durante los chats: datos, preferencias y decisiones que servirán más adelante, una por línea y con fecha. Cada vez que escribe una, el panel de IA muestra «Recordado: …» con un botón **Borrar**. Si esa nota ya se eliminó, la línea dice «Memoria borrada: …» y no tiene botón **Borrar**. No te pide permiso antes.
- Cuando la memoria se alarga, el panel de IA muestra «La memoria se ha vuelto larga» con **Ordenar**. Al pulsarlo se fusionan las notas que se solapan o han quedado anticuadas. La versión anterior se conserva y **Deshacer** la recupera. Solo se ordena cuando pulsas el botón, y eso envía una petición a la IA.
- En la configuración del proyecto puedes borrar notas, editar la memoria entera y desactivarla. Desactivada, no se escribe nada nuevo y la memoria que ya existe se sigue leyendo.
- Si las instrucciones son muy largas, se pierde la parte final, y el panel de IA te lo indica. La memoria se envía siempre completa, por larga que sea.

## Archivos que ve la IA

- Con cada petición, la IA recibe el nombre del proyecto, sus instrucciones y su memoria, y una lista con los nombres de los archivos de la carpeta. Cuando necesita el contenido de un archivo, lo lee ella misma igual que un adjunto, así que lo que está oculto a la IA sigue oculto.
- No lee los documentos abiertos con cambios sin guardar, los archivos ocultos cuyo nombre empieza por un punto ni la carpeta `.ieumoffice`.
- Para que la IA no vea un archivo, pulsa **Ocultar a la IA** en la sección Archivos de la configuración del proyecto. Se puede deshacer. El archivo sigue apareciendo en los resultados de búsqueda de Inicio.
- En carpetas sincronizadas con OneDrive, Google Drive y similares, los archivos que no están descargados en este PC aparecen como «No está en este PC». Si la IA quiere leer uno, primero se te pregunta si quieres descargarlo.
- Escribe `@` en el campo de entrada y, después de los documentos abiertos, aparece «Archivos de este proyecto». Al elegir uno, queda adjunto. Consulta [El panel de IA](help://ai-panel).
- Los documentos nuevos que la IA crea en un proyecto se guardan en la carpeta del documento actual, o en la raíz de la carpeta del proyecto si lo pides en el chat del proyecto. Si el nombre ya existe, se añade `(2)` para no sustituir ningún archivo.

## Chats

- Un panel de IA con un proyecto elegido muestra arriba el título del chat actual. Haz clic en él para ver la lista de chats del proyecto, un cuadro de búsqueda y **Nuevo chat**. Cualquier chat de la lista se puede retomar en cualquier editor.
- Lo que se hizo en otro editor aparece en una sola línea, como «3 herramientas ejecutadas en Hangul "informe.hwp"». La IA solo usa las herramientas del editor en el que estás.
- Al abrir un documento se muestra el último chat usado en él. Si dos ventanas tienen abierto el mismo chat, un mensaje enviado en una aparece en la otra al momento.
- Los chats escritos en otro PC llevan la marca **Otro PC**.
- En la lista puedes renombrar o borrar chats. Un chat borrado va a la papelera.
- Los chats que un documento tenía antes de esta función están al final de la lista, en **Chats anteriores de este documento**.
- Los chats **Sin proyecto** se guardan por documento, como antes. En Ask AI de Inicio, el chat termina al cerrar la app.

## La configuración del proyecto

**Configuración**, en la parte superior de la pestaña del proyecto, abre lo siguiente.

- **General**: el nombre (cambiarlo no renombra la carpeta), la ruta de la carpeta, **Abrir en el Explorador de archivos** (en Mac, **Mostrar en el Finder**), el estado y si la IA lee `AGENTS.md` y `CLAUDE.md` y guarda memoria. Cuando el proyecto se usa sin instrucciones, aparece **Usar también las instrucciones**.
- **Encargar trabajo**: si se muestra el plan antes de empezar (antes de modificar un documento que ya tienes se muestra siempre), el orden de escritura y cuántos documentos a la vez, si se evita que el PC se suspenda mientras se escribe, y los avisos. En **IA que se usa** puedes elegir una IA para el chat de este proyecto y otra para escribir documentos. Estos ajustes se quedan solo en este PC.
- **Instrucciones**: el cuadro de instrucciones, y los `AGENTS.md` y `CLAUDE.md` que se leen junto a él.
- **Memoria**: la lista de notas, **Editar todo** y **Ordenar**.
- **Archivos**: los archivos que ve la IA y los que se le ocultan. Haz clic en el nombre de un archivo para abrirlo.
- **Chats**: los chats de este proyecto. Haz clic en uno para abrir el documento donde se usó por última vez y seguir en ese panel de IA.
- Esta página vuelve a leer la carpeta cada vez que se muestra, así que una nota que la IA acaba de recordar aparece sin salir de ella. Si el archivo de instrucciones o de memoria cambió fuera de GenOffice mientras lo editabas, **Guardar** pregunta primero: **Volver a cargar** lee el archivo cambiado y **Guardar de todos modos** lo sobrescribe con tus cambios.

## Lo que queda en la carpeta y cosas que conviene saber

- Las instrucciones, la memoria, el contenido común y los chats se guardan como archivos de texto en una carpeta `.ieumoffice` dentro de la carpeta del proyecto. Si mueves la carpeta o la copias a otro PC, viajan con ella. En el otro PC, elígela una vez con **Añadir carpeta** en un panel de IA o con **Usar una carpeta existente** en la pantalla Proyectos de Inicio.
- La carpeta `.ieumoffice` solo se crea cuando hay algo que escribir. Puedes abrir y editar sus archivos con el Bloc de notas.
- Las copias de antes de un cambio se quedan en este PC y no en la carpeta, así que desde otro PC no se puede volver atrás en ese cambio. El texto de los archivos que la IA leyó para crear o modificar un documento también se queda en este PC, para que la app sepa si alguno cambia.
- Lo que escribes en un chat puede acabar en la memoria. Para dejar algo fuera, bórralo con **Borrar** en la línea «Recordado» o desactiva la memoria.
- Si eliges una carpeta sincronizada como proyecto, sus instrucciones, su memoria y sus chats también se suben a ese servicio. La app te avisa una vez, la primera vez que la eliges.
- En una carpeta compartida que usan varias personas, la memoria y los chats pueden mezclarse.
- En una carpeta en la que la app no puede escribir, como una de solo lectura, las instrucciones y la lectura de archivos siguen funcionando, pero los chats y la memoria no se guardan. El panel de IA te lo indica. En una carpeta así tampoco se pueden cambiar el contenido común ni las listas de documentos.
- La ventana del agente todavía no usa proyectos. La app impide que un agente lea o modifique los archivos de la carpeta `.ieumoffice`, pero no puede impedir todo lo que hace un comando. Por eso, en una carpeta con material que no conoces, usa una de las formas que preguntan antes. Consulta [Modo agente](help://agent-mode).
