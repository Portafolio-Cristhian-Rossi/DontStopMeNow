# DontStopMeNow

Tu propio ecosistema de música: un servidor en la compu que organiza tu biblioteca a partir de la metadata
de los archivos, y una app Android que sincroniza los álbumes y listas que elijas y los reproduce sin conexión.

## Instalación

### Windows

1. Bajá `DontStopMeNow-Setup-<versión>.exe` desde la página de
   [Releases](https://github.com/Portafolio-Cristhian-Rossi/DontStopMeNow/releases) y abrilo. Si aparece
   **"Windows protegió su PC"** (el programa no está firmado digitalmente), tocá **Más información → Ejecutar
   de todas formas**. En Windows 11 con **Control inteligente de aplicaciones** activado no aparece esa opción:
   hay que desactivarlo en Seguridad de Windows.
2. Se instala solo (sin pedir permisos de administrador) y deja un acceso directo en el Escritorio y en el
   menú Inicio. Se abre DontStopMeNow en su propia ventana.
3. La primera vez, Windows pregunta si permitís el acceso a la red para **DontStopMeNow**: aceptá para **redes
   privadas** (si no, el celular no encuentra la compu).

- **Cerrar la ventana** corta la música pero no apaga el programa: sigue junto al reloj para que el celular
  pueda sincronizar. Desde ese ícono: clic abre la ventana; clic derecho → **Iniciar con Windows** (arranca
  solo, sin abrir la ventana) o **Salir**.
- **Si ya está abierto**, el acceso directo trae su ventana al frente.
- **Actualizar:** la app busca versiones nuevas al arrancar y cada 6 horas, y las baja sola. Se instala al
  salir, o antes desde el ícono junto al reloj → **Reiniciar para actualizar**.
- **Desinstalar:** Configuración → Aplicaciones → DontStopMeNow.
- La biblioteca, las listas y los celulares vinculados se guardan en `%APPDATA%\DontStopMeNow` (los problemas,
  en `registro.log` dentro de esa carpeta), así que se conservan al actualizar o reinstalar.
- **Si venías del `.zip` (0.4.0 o anterior):** cerrá el programa viejo, instalá con el `Setup` y borrá la
  carpeta vieja y el acceso que hubieras puesto en `shell:startup`. Tus datos se conservan.

### Linux (Docker)

```bash
git clone https://github.com/Portafolio-Cristhian-Rossi/DontStopMeNow.git
cd DontStopMeNow
# Editá docker-compose.yml: cambiá /ruta/a/tu/musica por tu carpeta de música.
docker compose up -d --build
```

Los datos del servidor quedan en el volumen de Docker `dsmn-data`.

Abrí http://localhost:4747 en esa misma máquina y, en **Ajustes**, agregá la carpeta como `/music`.

El contenedor usa la **red del host** (`network_mode: host`): la necesita para anunciarse por mDNS y porque
la web de gestión solo responde a pedidos locales; con la red "bridge" de Docker los pedidos llegarían desde
otra IP y la gestión respondería 403.

Sin Docker, también está el binario de Linux (`DontStopMeNow-linux-x64.zip` en Releases): se ejecuta con
`./DontStopMeNow` desde la carpeta descomprimida, no abre el navegador solo y guarda los datos en
`~/.local/share/dontstopmenow`.

## Cómo se usa

En **http://localhost:4747**, desde la misma compu:

1. **Ajustes:** agregá tu carpeta de música (por ejemplo `D:\Música`) con "Examinar…" o pegando la ruta. El
   servidor la escanea y después vigila los cambios.
2. **Biblioteca:** álbumes, artistas y canciones armados desde la metadata.
3. **Listas:** listas manuales (agregás canciones desde la biblioteca) o de carpeta (todo lo que haya en
   una carpeta, se actualiza sola).
4. **Descargar:** bajá música de YouTube con [yt-dlp](https://github.com/yt-dlp/yt-dlp) y
   [ffmpeg](https://ffmpeg.org/) (instalalos aparte). Una vez:
   en **Ajustes → Descargas con yt-dlp** indicá dónde está `yt-dlp.exe` (si está en tu carpeta de música, ya
   aparece sugerido). Después, en **Descargar**: pegá el link de una playlist o un video, revisá la lista (las
   repetidas, las que ya tenés y los videos no disponibles vienen desmarcados; las versiones distintas se
   agrupan), elegí la carpeta y agregalo a la cola. Baja de a una canción en MP3 con metadata y portada, en
   `Carpeta\Playlist\NN - Título.mp3`, y crea una lista de carpeta con el nombre de la playlist. En "Tus
   playlists de YouTube", **Buscar nuevas** trae solo lo que se agregó después.
5. **Dispositivos:** el código QR para vincular el celular.

### La app del celular

Se compila con EAS (en la nube) y se instala como APK: los pasos están en
[apps/mobile/README.md](apps/mobile/README.md).

## Estructura

| Carpeta            | Qué es                                                                      |
| ------------------ | --------------------------------------------------------------------------- |
| `packages/shared`  | Tipos, esquemas y lógica compartida                                         |
| `apps/server`      | Servidor (Node + Fastify + SQLite) — ver [su README](apps/server/README.md) |
| `apps/web`         | Interfaz de gestión (React)                                                 |
| `scripts`          | Empaquetado del servidor y prueba de humo                                   |
| `docs/superpowers` | Diseño y planes de implementación                                           |

## Desarrollo

Requisitos: Node.js 22.22 o superior (recomendado: 24 LTS).

```bash
npm install
npm start                      # compila la web y arranca el servidor en :4747
npm start -w @dsmn/server      # servidor en :4747
npm run dev -w @dsmn/web       # web con recarga en caliente en :5173 (usa el servidor de :4747)
npm test                       # todos los tests
npm run lint && npm run typecheck && npm run format:check
npm run package                # arma el ejecutable de esta plataforma en release/
npm run smoke -- <ejecutable>  # prueba de humo del ejecutable (o de dist/bundle/server.cjs)
```

### Publicar una versión

```bash
npm run bump 0.2.0             # misma versión en los package.json, app.json y el lockfile
# commit con esos cambios, y después:
git tag v0.2.0
git push origin v0.2.0
```

El workflow **Release** arma el instalador de Windows (`node scripts/desktop.mjs`, Electron + electron-builder)
y el ejecutable de Linux, los prueba, arma el APK y crea el release con el instalador y su `latest.yml`, el zip
de Linux, el APK y `SHA256SUMS.txt`. La app de Windows se actualiza sola desde `releases/latest` con
`latest.yml` (los borradores y las pre-releases no cuentan); para probarla sin instalar,
`npm start -w @dsmn/desktop`. El ejecutable de Linux toma su versión de `apps/server/package.json`. Para probar la actualización contra un servidor falso, `DSMN_UPDATE_API` reemplaza la URL de la API
del repo (`https://api.github.com/repos/Portafolio-Cristhian-Rossi/DontStopMeNow`).
