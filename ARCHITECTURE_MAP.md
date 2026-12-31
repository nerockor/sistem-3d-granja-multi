# Archivo Maestro de Arquitectura — 3D Forge & Pre-Slicer Studio

> **Regla principal de ingeniería:** Todas las piezas se generan para **impresión 3D FDM** (Creality / Bambu Lab; PLA, PETG, HIPS, ABS, ASA, TPU): malla 100% cerrada (*watertight manifold*, `open=0 | over=0 | badDir=0 | deg=0`), bajo conteo de vértices/triángulos, voladizos `≤ 45°` (`0%` soportes siempre que sea posible) y **Zero-CSG** prioritario.
>
> **Regla de aislamiento:** Cada pieza independiente vive en su propia carpeta dentro de `src/modules/<pieza>/`. Al modificar una pieza o agregar una nueva, **no se toca el código de las demás piezas**.

---

## 1. Registro Maestro de Piezas (`src/modules/registry.ts`)

| ID (`StudioMode`) | Pestaña UI | Carpeta aislada | Generador (`builder.ts`) | Panel UI (`Panel.tsx`) | Tipos / Defaults |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cad` | **Pieza CAD** | `src/modules/cad-piece/` | `src/modules/cad-piece/builder.ts` | `src/modules/cad-piece/Panel.tsx` | `types.ts` |
| `topo` | **Mapa 3D** | `src/modules/topo-map/` | `src/modules/topo-map/builder.ts` | `src/modules/topo-map/Panel.tsx` | `types.ts`, `defaults.ts` |
| `tray` | **Bandejas** | `src/modules/trays/` | `src/modules/trays/builder.ts` (+ sub-builders) | `src/modules/trays/Panel.tsx` | `types.ts`, `defaults.ts` |
| `can-dispenser` | **2 Latas** | `src/modules/can-dispenser/` | `src/modules/can-dispenser/builder.ts` | `src/modules/can-dispenser/Panel.tsx` | `types.ts`, `defaults.ts` |

---

## 2. Mapa Detallado por Pieza

### A. Bandejas, Organizadores y Tapas (`src/modules/trays/`)
- **Tipos y parámetros:** `src/modules/trays/types.ts` (`TrayConfig`, `TrayShape`, `TrayPattern`, `TrayLidStyle`, `TrayFdmReport`)
- **Valores predeterminados:** `src/modules/trays/defaults.ts` (`DEFAULT_TRAY_CONFIG`)
- **Panel de controles:** `src/modules/trays/Panel.tsx`
- **Generador principal:** `src/modules/trays/builder.ts` (`buildParametricTray`)
  - **9 Formas base (`TrayShape`):**
    - `circular`, `oval`, `capsule`, `rectangular`
    - `heart` (Corazón paramétrico)
    - `paw` (Pata de Gato con 5 valles y 6 lóbulos)
    - `cloud` (Nube de 8 lóbulos con smooth-min SDF)
    - `arch` (Rectángulo con lado curvo)
    - `crescent` (Luna Creciente C1 de 4 arcos analíticos)
  - **11 Patrones / Texturas exteriores (`TrayPattern`):**
    - `pleated` (Plisado cerámico)
    - `pillars` (Cilindros cerámicos + inclinación S-chata `pillarTiltDeg`)
    - `melt` (Efecto derretido con charco en cama `meltSpreadMm`, `meltHeightRatio`, `meltSeedDeg`)
    - `puffy-cloud` (Nube mullida 3D volumétrica de 2 niveles `≤ 41.3°` FDM, `puffyCloudDepthMm`)
    - `quilted` (Acolchado / Capitoné `diamond` romboidal y `tufted` almohadón + botones/moños)
    - `text` (Letras en relieve 3D en hasta 4 lados independientes)
    - `knit` (Tejido punto), `waves` (Ondas), `bubbles` (Burbujas), `pearls` (Perlas), `cloud` (Textura nube)
  - **Divisiones internas (`TrayDivisionStyle`):**
    - `grid`: Grilla X×Z con desplazamiento asimétrico (`gridSplitX`, `gridSplitZ`) y diseños en T (`grid2x2Layout`) habilitados exclusivamente para `≤ 2×2`.
    - `radial`: Círculo central + radios (`centerCircleDiameterMm`, `radialSpokeCount`, `radialRotationDeg`).
  - **Bordes superiores:** `rounded`, `inner-roll`, `beveled`, `flat` + borde de altura variable (`variableHeightEnabled`).
- **Sub-builders especializados dentro de `src/modules/trays/`:**
  - `src/modules/trays/lidBuilder.ts` → Sistema independiente de **Tapas** (`knob`: redondo/cilindro/barra, `slot`: abertura pañuelos/papeles con bisel 45°, `plain`: lisa; vista `bed` / `fitted` y exportación separada).
  - `src/modules/trays/textBuilder.ts` → **Letras en Relieve 3D** incrustadas (tipografía gruesa `src/constants/heavyRoundedFont.ts`, 4 lados independientes, auto-redimensionado).
  - `src/modules/trays/quiltBowBuilder.ts` → **Botones y Moños 3D** para el patrón `quilted` (`buttons`, `front-bow`, `grid-bows`).
  - `src/modules/trays/kitPresets.ts` → **Modo Kit / Colección** (bloqueo de ADN estético exterior + escala proporcional `mm/motivo` por perímetro + selector de 6 piezas en silueta **Cilíndrica/Orgánica** o **Prisma Elevado**).

### B. Soporte Dispensador de 2 Latas (`src/modules/can-dispenser/`)
- **Tipos y parámetros:** `src/modules/can-dispenser/types.ts` (`CanDispenserConfig`, `CanPresetId`, `CanDispenserFdmReport`, `CanDispenserBarrelSpec`)
- **Valores predeterminados:** `src/modules/can-dispenser/defaults.ts` (`DEFAULT_CAN_DISPENSER_CONFIG`)
- **Panel de controles:** `src/modules/can-dispenser/Panel.tsx` (sub-pestañas `Mecánica (Fase 1)` + hook modular `Personalizar (Fase 2)`)
- **Generador 100% Zero-CSG:** `src/modules/can-dispenser/builder.ts` (`buildCanDispenserMesh`)
  - **Presets:** `std-355`, `slim-250`, `sleek-355`, `tall-473`, `custom`.
  - **Base Push-Through:** embudo de entrada + labio elástico (`bottomRetentionMm`) + ranuras de alivio con techo gótico `41.6°` (`0%` soportes).
  - **Apoyo intermedio 50/50:** pestañas en voladizo ajustables en altura (`midSupportEnabled`, `midSupportHeightMm`, `midRetentionMm`) con rampa de empuje `35°` y arco superior `40.3°` (`0%` soportes).
  - **Collar superior:** retención de estabilización al beber (`topRetentionMm`) + ranuras en V invertida (`0°` voladizo).
  - **Hook Fase 2 (`barrelSpec`):** expone `{ outerRadiusMm, barrelStartYMm, barrelEndYMm, midZoneStartYMm, midZoneEndYMm }` para acoplar texto/logos/texturas en Fase 2 sin tocar la mecánica.

### C. Mapa Topográfico 3D (`src/modules/topo-map/`)
- **Tipos / Defaults:** `src/modules/topo-map/types.ts`, `src/modules/topo-map/defaults.ts`
- **Panel:** `src/modules/topo-map/Panel.tsx`
- **Generador:** `src/modules/topo-map/builder.ts` (`buildTopographicCountryMesh`) — terreno real + canal trasero LED.

### D. Pieza CAD con IA / Presets (`src/modules/cad-piece/`)
- **Tipos:** `src/modules/cad-piece/types.ts`
- **Panel:** `src/modules/cad-piece/Panel.tsx`
- **Generador:** `src/modules/cad-piece/builder.ts` (`evaluatePartCode` — sandbox Three.js + CSG).

---

## 3. Infraestructura Compartida (Usada por Todas las Piezas)

| Archivo | Función |
| :--- | :--- |
| `src/App.tsx` | Orquestador del estudio (usa `STUDIO_PIECE_MODULES` desde `src/modules/registry.ts`). |
| `src/types/studio.ts` | Tipos base compartidos (Impresoras, Filamentos, Pre-Slicer, `StudioMode`) + re-exportación de los tipos de cada módulo. |
| `src/constants/studioData.ts` | Perfiles de impresoras (Creality K2 Pro, SparkX i7), filamentos (PLA+, PETG, TPU, ASA) y presets CAD. |
| `src/constants/heavyRoundedFont.ts` | Fuente gruesa redondeada optimizada para impresión FDM. |
| `src/components/Viewport3D.tsx` | Visor 3D interactivo, cama de impresora, rejilla, modos sólido/wireframe/rayos-X y clonado múltiple. |
| `src/components/RightPreSlicerPanel.tsx` | Panel derecho de Pre-Slicer (impresora, boquilla `0.4/0.6 mm`, filamento, relleno, paredes, peso, tiempo). |
| `src/utils/preSlicer.ts` | Cálculos de volumen, gramos, metros de filamento, tiempo estimado y verificación de volumen de cama. |
| `src/utils/stlExporter.ts` | Exportador binario `.STL` optimizado. |
| `src/components/CodeHistoryDrawer.tsx` | Drawer de código e historial para el modo `Pieza CAD`. |
| `src/components/LoginScreen.tsx` | Pantalla negra de inicio de sesión del panel. |
| `server.ts` | Servidor Express + autenticación HMAC-SHA256 (`HttpOnly`), API Gemini y datos geográficos; compila a `dist/server.mjs`. |

---

## 4. Cómo Agregar una Nueva Pieza Independiente (Sin Tocar las Existentes)

1. Crear carpeta `src/modules/<nombre-pieza>/` con:
   - `types.ts` (configuración, reporte FDM y resultado)
   - `defaults.ts` (`DEFAULT_<PIEZA>_CONFIG`)
   - `builder.ts` (generador procedural Zero-CSG 100% manifold y `0%` soportes)
   - `Panel.tsx` (controles UI y exportación `.STL`)
2. En `src/types/studio.ts`: agregar el nuevo ID a `StudioMode` y añadir `export * from '../modules/<nombre-pieza>/types';`.
3. En `src/modules/registry.ts`: agregar el descriptor en `STUDIO_PIECE_MODULES`.
4. En `src/App.tsx`: conectar el estado y renderizado condicional del nuevo `Panel.tsx` y `builder.ts`.
5. Actualizar este archivo `ARCHITECTURE_MAP.md`.
