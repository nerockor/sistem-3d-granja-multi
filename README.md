# 3D Forge & Pre-Slicer Studio — `3d.eslaposta.com`

Estudio paramétrico 3D optimizado para impresión **FDM** (Creality / Bambu Lab; PLA, PETG, HIPS, ABS) con generación de mallas cerradas **watertight / manifold** (`0` errores en Creality Print y Bambu Studio):

- **Bandejas y Organizadores Paramétricos**: 5 formas (`Circular`, `Ovalada`, `Cápsula`, `Rectangular`, `Corazón`), 9 patrones exteriores (incluyendo `Cilindros Cerámicos` con curva S, `Efecto Derretido` 0% soportes y `Letras 3D` en 4 lados), divisiones `Grilla (X×Z)` y `Centro + Radios`, soporte modular encastrable y sistema independiente de **Tapas** (pomo/perilla, abertura pañuelos o lisa).
- **Mapa Topográfico 3D**: generación desde contornos GeoJSON 10m + mosaicos DEM.
- **Pieza CAD con IA**: generación asistida por Gemini + visor y pre-slicer en vivo.

## Desarrollo local

```bash
npm install
PORT=4050 npm run dev
```

Abrir `http://localhost:4050`.

## Despliegue en Hostinger (Plan Base Node.js) — `3d.eslaposta.com`

1. En **hPanel → Sitios web → Añadir sitio web / Aplicación web Node.js**, vincula este repositorio de GitHub y selecciona el subdominio **`3d.eslaposta.com`**.
2. Configura los parámetros de compilación y arranque:
   - **Versión de Node.js**: `20.x` o `22.x`
   - **Rama (Branch)**: `main`
   - **Comando de instalación**: `npm install` (el archivo `.npmrc` aplica `legacy-peer-deps=true` automáticamente)
   - **Comando de compilación (Build command)**: `npm run build`
   - **Comando de inicio (Start command)**: `npm start`
   - **Archivo de entrada (si hPanel pide Entry file)**: `dist/server.mjs`
3. En **Variables de entorno** de Hostinger agrega:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=<tu_clave_gemini>` *(opcional; solo requerida para el modo Pieza CAD con IA)*
4. Verifica el despliegue abriendo:
   - `https://3d.eslaposta.com/`
   - `https://3d.eslaposta.com/api/health` (debe responder `{"ok":true}`)
