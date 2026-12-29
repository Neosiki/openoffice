import type { zh } from './zh'

export const es = {
  pdfConvertMenu: 'Convertir a Word, Excel o imágenes',
  pdfConvertTitle: 'Convertir a otro formato',
  pdfConvertFormat: 'Formato',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Imagen',
  pdfConvertText: 'Texto',
  pdfConvertPages: 'Páginas',
  pdfConvertAllPages: 'Todas',
  pdfConvertThisPage: 'Esta página',
  pdfConvertSomePages: 'Elegir',
  pdfConvertNote:
    'Se convierte en este dispositivo y no se envía nada. El original no cambia y se crea un archivo nuevo. Las páginas complejas pueden verse distintas.',
  pdfConvertMarks:
    'La escritura, los resaltados, los cuadros de texto, las imágenes añadidas, etc. no aparecen en las páginas que se pasan como texto. Para conservarlos, convierte a imágenes.',
  pdfConvertTape: 'El texto tapado con cinta se puede leer en el archivo nuevo.',
  pdfConvertMemos: 'El contenido de las notas no se incluye en el archivo nuevo.',
  pdfConvertMakeWord: 'Crear archivo de Word',
  pdfConvertMakeExcel: 'Crear archivo de Excel',
  pdfConvertMakePicture: 'Crear archivo de imagen',
  pdfConvertMakeText: 'Crear archivo de texto',
  pdfConvertNoText:
    'Estas páginas son escaneos sin texto. Reconoce primero el texto y luego conviértelas.',
  pdfConvertDenied: 'Este documento no permite copiar su contenido, así que no se puede convertir.',
  pdfConvertAsPictures: 'Páginas incluidas como imagen porque su texto no se pudo pasar: {pages}',
  pdfConvertLeftOut: 'Páginas que no se pudieron convertir: {pages}',
  pdfConvertNoPassword: 'El archivo nuevo no tiene contraseña.',
} as const satisfies Record<keyof typeof zh, string>
