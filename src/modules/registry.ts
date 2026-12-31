import type { ComponentType } from 'react';
import { Columns2, Cpu, CupSoda, Mountain } from 'lucide-react';
import type { StudioMode } from '../types/studio';

export type PieceCategory = 'cad' | 'maps' | 'decor' | 'holders';

export interface PieceModuleDescriptor {
  id: StudioMode;
  label: string;
  title: string;
  category: PieceCategory;
  description: string;
  icon: ComponentType<{ className?: string }>;
  /** Isolated folder containing all files for this piece */
  folder: string;
  /** Primary 3D mesh generator file */
  builderFile: string;
  /** Independent UI controls panel file */
  panelFile: string;
  /** Piece-specific TypeScript types file */
  typesFile: string;
  /** Optional default configuration file */
  defaultsFile?: string;
  /** Optional specialized sub-builders inside the same piece folder */
  subBuilders?: Record<string, string>;
}

/**
 * ARCHIVO MAESTRO DE REGISTRO DE PIEZAS 3D
 * ---------------------------------------------------------------------------
 * Cada pieza independiente vive aislada en `src/modules/<pieza>/` con su
 * propio `builder.ts`, `Panel.tsx`, `types.ts` y `defaults.ts`.
 *
 * Para agregar una nueva pieza sin tocar ni dañar las existentes:
 *   1. Crear `src/modules/<nueva-pieza>/` con `types.ts`, `defaults.ts`, `builder.ts`, `Panel.tsx`.
 *   2. Agregar su ID en `StudioMode` (`src/types/studio.ts`) y re-exportar sus tipos.
 *   3. Registrar la entrada en `STUDIO_PIECE_MODULES` aquí abajo.
 *   4. Conectar su estado y render en `src/App.tsx` y documentarla en `ARCHITECTURE_MAP.md`.
 */
export const STUDIO_PIECE_MODULES: PieceModuleDescriptor[] = [
  {
    id: 'cad',
    label: 'Pieza CAD',
    title: 'Generador CAD con IA / Presets',
    category: 'cad',
    description: 'Generación libre de piezas mecánicas y funcionales mediante código CSG/Three.js.',
    icon: Cpu,
    folder: 'src/modules/cad-piece',
    builderFile: 'src/modules/cad-piece/builder.ts',
    panelFile: 'src/modules/cad-piece/Panel.tsx',
    typesFile: 'src/modules/cad-piece/types.ts',
  },
  {
    id: 'topo',
    label: 'Mapa 3D',
    title: 'Mapa Topográfico 3D + Canal LED',
    category: 'maps',
    description: 'Relieves topográficos reales de países listos para FDM con canal LED opcional.',
    icon: Mountain,
    folder: 'src/modules/topo-map',
    builderFile: 'src/modules/topo-map/builder.ts',
    panelFile: 'src/modules/topo-map/Panel.tsx',
    typesFile: 'src/modules/topo-map/types.ts',
    defaultsFile: 'src/modules/topo-map/defaults.ts',
  },
  {
    id: 'tray',
    label: 'Bandejas',
    title: 'Bandejas, Organizadores y Tapas',
    category: 'decor',
    description:
      '9 formas base, 11 patrones exteriores cerámicos/textiles/texto 3D, divisiones asimétricas/radiales y tapas independientes.',
    icon: Columns2,
    folder: 'src/modules/trays',
    builderFile: 'src/modules/trays/builder.ts',
    panelFile: 'src/modules/trays/Panel.tsx',
    typesFile: 'src/modules/trays/types.ts',
    defaultsFile: 'src/modules/trays/defaults.ts',
    subBuilders: {
      lids: 'src/modules/trays/lidBuilder.ts',
      reliefText: 'src/modules/trays/textBuilder.ts',
      quiltBows: 'src/modules/trays/quiltBowBuilder.ts',
      kitPresets: 'src/modules/trays/kitPresets.ts',
    },
  },
  {
    id: 'can-dispenser',
    label: '2 Latas',
    title: 'Soporte Dispensador 2 Latas (Push-Through)',
    category: 'holders',
    description:
      'Dispensador vertical de recarga por empuje inferior con pestañas elásticas base + apoyo intermedio 50/50 ajustable.',
    icon: CupSoda,
    folder: 'src/modules/can-dispenser',
    builderFile: 'src/modules/can-dispenser/builder.ts',
    panelFile: 'src/modules/can-dispenser/Panel.tsx',
    typesFile: 'src/modules/can-dispenser/types.ts',
    defaultsFile: 'src/modules/can-dispenser/defaults.ts',
  },
];

export const STUDIO_PIECE_BY_ID: Record<StudioMode, PieceModuleDescriptor> =
  STUDIO_PIECE_MODULES.reduce(
    (acc, mod) => {
      acc[mod.id] = mod;
      return acc;
    },
    {} as Record<StudioMode, PieceModuleDescriptor>
  );
