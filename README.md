# JaguarSync

Aplicación de escritorio para Linux que sincroniza música con memorias USB,
discos externos y teléfonos Android accesibles desde el sistema de archivos.

**Tu música donde quieras, fácil y rápido.**

## Funciones

- Mantiene los controles de sincronización a la izquierda y muestra la biblioteca o las listas en pestañas a la derecha; el contenido musical se desplaza dentro de su panel.
- Adapta el tamaño inicial de la ventana a la pantalla y aprovecha resoluciones horizontales o verticales.
- Escanea una carpeta de música y permite elegir canciones o una lista completa.
- Muestra el progreso del análisis y organiza la biblioteca por artista, álbum y canción, con artistas plegables; no selecciona canciones automáticamente.
- Permite plegar y desplegar álbumes tanto en la biblioteca como dentro de cada lista.
- Usa una identidad visual en tonos ámbar y café, con un icono simple de sincronización; el diálogo Acerca de acredita a Copilot y a Fabian Collque.
- Incluye controles para reproducir canciones desde la biblioteca.
- Al seleccionar o reproducir una canción muestra a la derecha su carátula y sus metadatos.
- Durante la sincronización muestra arriba el progreso de copia con archivo actual y conteo.
- Crea y guarda listas de reproducción locales, por ejemplo, una lista de favoritos.
- Permite crear listas vacías desde el panel Listas, o iniciarlas con canciones seleccionadas; añade canciones con clic derecho o desde el botón de opciones de cada pista.
- Con la biblioteca local ya seleccionada, contrasta la música de un dispositivo conectado contra esa biblioteca y crea una lista solo con las canciones que existen en ambos lados. Al sincronizar esa lista a otro dispositivo se copian los archivos desde la biblioteca local.
- El reproductor muestra el avance real con barra propia de posición, tiempos y volumen, sin depender del búfer del navegador.
- Copia y actualiza sin borrar (`Añadir y actualizar`) o sincroniza en modo espejo.
- Coloca la música en `Music/Artista/Álbum/` en el dispositivo.
- Puede extraer la portada incrustada a `cover.jpg` en la carpeta del álbum y
  conservar el tamaño original o limitar sus dimensiones a 300, 480, 600, 1000 o 1500 píxeles.
- En modo espejo, solo elimina archivos de audio sobrantes dentro de `Music/`
  y siempre pide confirmación. Otros tipos de archivos no se eliminan.

La opción de carátulas genera una copia JPEG aparte en la carpeta del álbum.
En FLAC, MP3 y MP4 la copia de audio queda además sin la imagen incrustada.
En el resto de formatos la copia conserva su imagen incrustada original.

## Requisitos para teléfonos

Conecta el teléfono Android y desbloquéalo. Selecciona el modo de transferencia
de archivos (MTP). JaguarSync utiliza las ubicaciones USB/MTP que Linux tenga
montadas. En algunos entornos,
el teléfono debe abrirse primero desde el gestor de archivos para que GVFS lo
monte. JaguarSync busca tanto los puntos de montaje del sistema como las carpetas
GVFS de MTP. No se admiten dispositivos Apple.

## Desarrollo

Requiere Node.js y npm:

```sh
npm ci
npm start
```

Para generar un AppImage local:

```sh
npm run dist:linux
```

Al publicar un tag `v*` en GitHub, la acción de release compila y adjunta el
AppImage a una nueva versión de GitHub Releases.
