# NAS y servidores WebDAV

Conecta un NAS o un servidor compatible con WebDAV, como Nextcloud, para abrir sus documentos en GenOffice. Al guardar, el documento vuelve al servidor.

## Conectar

1. Activa WebDAV en el servidor y busca su dirección.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: instala el paquete **WebDAV Server** en el NAS y usa `https://nas.example.com:5006/documents`
2. Abre **Configuración ▸ Integraciones** y pulsa **Añadir un servidor** en WebDAV.
3. Introduce la dirección, tu usuario y tu contraseña, y pulsa **Conectar**.

Si tu cuenta usa la verificación en dos pasos, crea una contraseña de aplicación en el servidor e introdúcela.

## Cuando el certificado no es de confianza

Muchos NAS firman su propio certificado. En ese caso GenOffice se detiene antes de enviar tu contraseña y muestra la huella del certificado. Compárala con la que muestra la pantalla de tu NAS y pulsa **Confiar en este certificado y conectar** solo si coinciden. Se confía únicamente en ese certificado y solo para ese servidor. Si cambia más adelante, GenOffice se detiene y vuelve a preguntar.

## Abrir y guardar

- Pulsa **WebDAV** en la barra lateral de inicio, entra en la carpeta y elige un archivo.
- Guarda como siempre. Poco después el archivo se sube al servidor.
- Si alguien cambió el archivo en el servidor después de que lo abrieras, eliges entre sobrescribirlo, guardar una copia al lado o conservar el cambio solo en este PC.
- Si falla una subida, tus cambios se quedan en este PC y GenOffice lo vuelve a intentar, también la próxima vez que se inicie la aplicación.

## Conviene saber

- Una dirección `http://` envía la contraseña y los archivos de forma legible. Úsala solo en una red de confianza.
- La IA no puede explorar el servidor. Solo ve los documentos que abres o adjuntas.
- No se pueden introducir direcciones FTP ni SMB. Una carpeta conectada en el sistema como unidad de red se abre como cualquier otra.
- La aplicación móvil aún no tiene esta función.

Para desconectar, pulsa **Quitar servidor** en **Configuración ▸ Integraciones**. Los archivos del servidor no se eliminan.
