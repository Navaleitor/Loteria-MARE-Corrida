# Lotería Mare · Cantor

App para Android y iPhone que **canta la baraja** de la lotería en voz alta con las 54 figuras de Loterías Mare
y avisa la **bonita** de cada jugador: «La Estrella. ¡Bonita de Ana!».

**No necesita internet.** Las figuras, la pantalla y la voz van dentro de la app.

## Cómo se usa

1. En **Jugadores y su bonita**, escribe el nombre y elige su carta bonita. Puedes buscarla en la lista o
   escribirla en *Escribe la carta*: sirve el nombre o el número, sin importar acentos (`estrella`, `catrin`, `35`). Agrega a todos.
2. Toca **Comenzar corrida**. La app baraja y canta una carta cada *N* segundos (lo ajustas en *Tiempo entre cartas*).
3. La **primera bonita** que salga en la corrida, sea de quien sea, se dice en voz alta y se marca en amarillo.
   Las bonitas que salgan después ya no se anuncian. En cada corrida nueva vuelve a contar desde cero.
4. Cuando alguien grite, toca **¡Lotería!**: la baraja se detiene y puedes revisar el tablero de **Cartas salidas**.
   - **Nueva corrida**: vuelve a barajar desde cero.
   - **Fue falsa, seguir**: continúa donde iba.
5. Las bonitas solo se pueden cambiar **antes de la corrida** o **después de que alguien grite ¡Lotería!**. Mientras se canta, quedan bloqueadas.

Otros controles: Pausar / Reanudar, Siguiente (modo manual), Repetir carta, Regresar una, velocidad de la voz,
elegir voz, y decir también el número de la carta. Los jugadores y ajustes se guardan en el teléfono.
La pantalla no se apaga mientras corre la baraja.

### Voces
En *Voz* se elige quién canta:
- **Edu** y **Marta**: son pistas de audio, una por carta, pensadas para **bocina Bluetooth**.
  Entre carta y carta suena un fondo casi inaudible para que la bocina no se duerma. También dicen el nombre
  del jugador en la bonita si está entre los 503 grabados (`www/js/nombres.js`), solo o combinado: `Lupita`, `Tía Lupita`,
  `Mesa 3`. Los que no están los dice la voz del teléfono.
- **Voz del teléfono**: la voz del sistema, como en la versión 1.0.

### Voz del teléfono sin internet
- **iPhone**: la voz en español ya viene incluida. Sube el volumen (suena aunque esté en modo silencio).
- **Android**: usa el motor de voz del teléfono (Google). Para que funcione sin internet, revisa una vez en
  *Ajustes › Sistema › Idiomas › Salida de texto a voz › Motor de Google › Instalar datos de voz* que esté
  descargado **Español (México)** o **Español (Estados Unidos)**.

## Conseguir la app

### Android (APK)
Cada vez que se sube un cambio a `main`, GitHub compila el APK solo (pestaña **Actions › APK de Android**).
Entra a la última ejecución, descarga **LoteriaMare-APK**, descomprímelo y abre `app-debug.apk` en el teléfono
(acepta «instalar apps de origen desconocido»).

Para compilarlo en tu computadora: instala Android Studio y Node 22, luego
```
npm ci
npx cap sync android
npx cap open android      # y en Android Studio: Build › Build APK(s)
```

### iPhone
Apple solo permite compilar en una **Mac con Xcode**:
```
npm ci
npx cap sync ios
npx cap open ios          # en Xcode elige tu equipo (Signing) y presiona ▶ con el iPhone conectado
```
Con un Apple ID gratis la app dura 7 días en el teléfono; para que sea permanente o subirla a la App Store
se necesita la cuenta de Apple Developer (99 USD al año).

## Cambiar las figuras

Las imágenes salen de `Loterias-MARE-web/imagenes_loteria/` (`1.jpg` … `54.jpg`). Si cambias alguna:
```
pip install pillow
python scripts/preparar_imagenes.py RUTA/Loterias-MARE-web/imagenes_loteria
npx cap sync
```
Los nombres que se cantan están en `www/js/app.js` (lista `CARTAS`, en el mismo orden que las imágenes).
Si cambias un nombre, vuelve a generar las pistas de voz.

## Cambiar las voces grabadas

Las pistas están en `www/audio/edu` y `www/audio/marta`: `c1.mp3` … `c54.mp3` (cartas), `n1.mp3` … `n54.mp3` (números) y las frases
`corre`, `barajando`, `loteria`, `acabo`, `bonita`, `bonitade` y `yde`; los nombres son `x-lupita.mp3`, etc. Puedes reemplazar cualquiera por una grabación tuya con el mismo nombre.
Son voces sintéticas hechas a partir de grabaciones de Edu y Marta con `scripts/generar_voces.py` (instrucciones al inicio del
archivo) y [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) (Apache-2.0). Usa solo voces de quien dio su permiso.

## Estructura
```
www/                 la app (index.html, js/app.js, img/1..54.jpg, audio/)
android/, ios/       proyectos nativos (Capacitor 8)
assets/              ícono y pantalla de inicio (fuente de @capacitor/assets)
scripts/             preparar_imagenes.py, generar_voces.py
.github/workflows/   compila el APK en GitHub
```
