# App: limpieza automática, listas fáciles, navegación y animaciones

Fecha: 2026-12-26. Aprobado por Cristhian en la conversación ("Dale, que borre sola y avise, arrancá").

## Para qué

Que la tablet no se llene de música que no se escucha sin tener que limpiar a mano, que armar listas desde el
celular sea rápido, y que moverse entre pantallas sea más fluido y se sienta más vivo.

## Objetivos

1. **Limpieza automática** (opción en Ajustes de la app, apagada de entrada).
   - "Quitar lo que no escucho hace": Nunca / 30 / 60 / 90 / 180 días.
   - "Incluir listas": si está apagado, solo se quitan álbumes. Favoritas nunca se quitan.
   - Cuenta solo lo que se escucha en el celular (es el espacio del celular lo que importa).
   - "Quitar" = desmarcar el álbum o la lista en Descargas. La sincronización borra esas canciones del celular
     (si no las pide otra cosa marcada). En la compu siguen igual; volver a marcar las baja de nuevo.
   - Borra sola y avisa: "Se quitaron 3 álbumes que no escuchabas hace 60 días · Volver a marcar". En Ajustes
     queda la lista de lo quitado últimamente, cada uno con "Volver a marcar".
2. **Listas fáciles.**
   - "Agregar a lista…" para un álbum entero (pantalla del álbum).
   - Menú "⋯" en el reproductor con las acciones de la canción que suena (agregar a lista, ir al artista…).
   - "Elegir varias" desde el menú de una canción: se tocan las filas para marcarlas y abajo aparece una barra
     con "Agregar a lista (N)", "Agregar a la cola" y "Cancelar".
   - Dentro de una lista propia, "Agregar canciones": buscador sobre toda la música de la compu, marcar varias y
     agregarlas juntas.
3. **Navegación.**
   - En el reproductor, el artista lleva a su página (el álbum ya lleva al álbum).
   - En la pantalla de un álbum, "Más de <artista>": los otros álbumes de ese artista que están en el celular.
   - En la vista previa de Descargas, "Abrir en la biblioteca" cuando ese álbum o lista ya está en el celular.
4. **Animaciones.**
   - Transiciones al entrar a pantallas (deslizar desde la derecha) y el reproductor subiendo desde abajo.
   - Botones y filas que responden al toque (se achican un poco).
   - Filas que aparecen y se van suaves al agregar o quitar (listas, cola, selección).
   - El aviso de limpieza entra y sale deslizándose.
   - Todo respeta "reducir movimiento" de Android: sin animación si está activo.

## Fuera de alcance

Estadísticas, auriculares, ajustes de la web, listas automáticas, cambios en la web o el servidor.

## Anti-objetivos

- Que la limpieza quite algo recién marcado o que está sonando.
- Que quite Favoritas.
- Que se pierdan las listas: solo se desmarcan para el celular, nunca se borran.

## Restricciones

- Hace falta un APK nuevo (cambia la app).
- Sin dependencias nativas nuevas: animaciones con `Animated` y `LayoutAnimation` de React Native y las
  transiciones del `Stack` de expo-router.
- La app no guardaba qué se escuchó (manda cada escucha a la compu y la olvida) ni cuándo se marcó cada cosa.
  Desde esta versión guarda las dos; lo marcado antes cuenta desde la instalación. Por eso la limpieza recién
  quita algo cuando pasa el plazo elegido desde que se instala la versión nueva.

## Enfoques considerados

- **Borra sola y avisa** (elegido) vs. **muestra la lista y el usuario confirma**. Elegido por Cristhian: no
  hay que acordarse, y "Volver a marcar" cubre el error.
- **Escuchas del celular** (elegido, decisión de Claude) vs. **escuchas de todos lados** (catálogo con la última
  escucha desde el servidor). Lo que importa es el espacio del celular, funciona sin conexión y no toca el
  servidor. Costo si es la otra: un álbum que se escucha mucho en la compu igual se quita del celular.
- **Animaciones con React Native puro** (elegido) vs. **react-native-reanimated**. Sin dependencia nativa
  nueva ni configuración de Babel; alcanza para lo pedido.

## Cómo funciona la limpieza (decidido)

- El celular guarda, por canción, la última vez que sonó (cuando la escucha cuenta, la misma regla de 30 s).
- Cada álbum o lista marcada guarda cuándo se marcó. Lo marcado antes de esta versión toma la fecha de la
  actualización.
- En cada sincronización, después de traer el catálogo y antes del plan: un álbum (o lista, si está la
  opción) se quita si pasaron más días que el plazo desde lo más reciente entre "cuándo se marcó" y "la última
  vez que sonó alguna de sus canciones". Nunca se quitan Favoritas ni lo que tiene la canción que suena.
- Lo quitado se agrega al historial (los últimos 20, con nombre, tipo y fecha) y el reporte de la
  sincronización lo trae para el aviso.
- "Volver a marcar" lo vuelve a marcar con fecha de ahora, así no se quita de nuevo enseguida.

## Lo que queda al constructor

Textos finos, estilos, duraciones de animación, dónde exactamente va cada botón dentro de cada pantalla.
