import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import * as topojson from 'topojson-client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.basename(__dirname) === 'dist' ? path.resolve(__dirname, '..') : __dirname;

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD =
  process.env.NODE_ENV === 'production' || path.basename(__filename) === 'server.mjs';

const ALLOWED_MODELS = new Set([
  'gemini-4-argon',
  'gemini-3.1-pro-preview',
  'gemini-4-hydrogen',
]);

const CAD_SYSTEM_INSTRUCTION = `Eres un ingeniero CAD mecánico experto en diseño paramétrico para impresión 3D FDM y Three.js.
Tu misión es generar el cuerpo de una función JavaScript limpia, determinista y ejecutable que construya una pieza funcional 3D cerrada (watertight / manifold) a partir de la descripción del usuario y/o una imagen de boceto o referencia.

REGLAS ESTRICTAS DE ENTORNO Y EJECUCIÓN:
1. Tu salida debe ser únicamente un objeto JSON con: "title" (nombre corto en español), "summary" (breve descripción técnica de medidas y geometría en español) y "code" (código JavaScript puro del cuerpo de la función).
2. El código NO debe incluir sentencias "import", "export", "require", "fetch", "window" ni "document".
3. Recibirás exactamente 3 parámetros en el ámbito de ejecución: (THREE, CSG, BufferGeometryUtils).
   - THREE: módulo completo de Three.js.
   - CSG: objeto con { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION, union, subtract, intersect }.
     * CSG.union(a, b) -> devuelve THREE.Mesh resultante de unir A y B (acepta Mesh, Brush o BufferGeometry).
     * CSG.subtract(a, b) -> devuelve THREE.Mesh resultante de restar B a A (A - B).
     * CSG.intersect(a, b) -> devuelve THREE.Mesh resultante de la intersección de A y B.
     * También puedes usar new CSG.Brush(geometry) + new CSG.Evaluator() manualmente si prefieres.
   - BufferGeometryUtils: utilidades de Three.js (ej. mergeGeometries).
4. UNIDADES Y ORIENTACIÓN:
   - 1 unidad de Three.js = 1 milímetro (1 mm). Respeta exactamente todas las medidas en mm pedidas por el usuario.
   - Eje +Y es arriba (altura). El plano de la cama de impresión es Y = 0.
   - Centra la pieza alrededor de X = 0 y Z = 0, y asegúrate de que la base repose en Y = 0 (sin coordenadas Y negativas).
5. CALIDAD MECÁNICA Y GEOMETRÍA WATERTIGHT:
   - Usa ExtrudeGeometry (con bevelEnabled: true para chaflanes imprimibles), LatheGeometry (para ejes, poleas, perillas o bujes), primitivas BoxGeometry/CylinderGeometry y operaciones CSG booleanas reales para todos los agujeros pasantes, ranuras, avellanados y cavidades.
   - NUNCA simules agujeros dibujando cilindros encima: usa CSG.subtract(cuerpo, agujero) donde el cilindro cortador sobresalga 2 mm por ambos lados para evitar caras coplanares.
   - Para ExtrudeGeometry con agujeros 2D, asegúrate de que los Shape y Path estén cerrados correctamente, o usa CSG.subtract para mayor robustez.
   - Para cilindros o revoluciones de impresión 3D, usa suficientes segmentos (32 a 48) para curvas suaves.
   - Evita espesores menores a 1.6 mm para piezas estructurales.
   - NUNCA uses FontLoader, TextGeometry ni recursos externos.
   - Al final del código, retorna el THREE.Mesh o THREE.Group principal: \`return finalMesh;\` (o \`return group;\`).`;

interface GeneratePartBody {
  prompt?: string;
  imageBase64?: string;
  imageMimeType?: string;
  model?: string;
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  // Load world-atlas 10m TopoJSON lazily into memory for instant GeoJSON extraction
  interface CachedCountry {
    id: string;
    name: string;
    bbox: [number, number, number, number];
    feature: unknown;
  }

  let countriesCache: CachedCountry[] | null = null;
  let lakesGeoJsonCache: Array<{ bbox: [number, number, number, number]; feature: unknown }> | null = null;
  const demTileCache = new Map<string, Buffer>();

  function computeRingBbox(coords: number[][]): [number, number, number, number] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of coords) {
      if (pt[0] < minX) minX = pt[0];
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[1] > maxY) maxY = pt[1];
    }
    return [minX, minY, maxX, maxY];
  }

  function computeFeatureBbox(geom: { type: string; coordinates: unknown }): [number, number, number, number] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const expand = (b: [number, number, number, number]) => {
      if (b[0] < minX) minX = b[0];
      if (b[1] < minY) minY = b[1];
      if (b[2] > maxX) maxX = b[2];
      if (b[3] > maxY) maxY = b[3];
    };
    if (geom.type === 'Polygon') {
      const rings = geom.coordinates as number[][][];
      if (rings[0]) expand(computeRingBbox(rings[0]));
    } else if (geom.type === 'MultiPolygon') {
      const polys = geom.coordinates as number[][][][];
      for (const poly of polys) {
        if (poly[0]) expand(computeRingBbox(poly[0]));
      }
    }
    return [minX, minY, maxX, maxY];
  }

  function getCountriesData(): CachedCountry[] {
    if (countriesCache) return countriesCache;
    const atlasPath = path.resolve(ROOT_DIR, 'node_modules/world-atlas/countries-10m.json');
    const raw = JSON.parse(fs.readFileSync(atlasPath, 'utf8'));
    const fc = topojson.feature(raw, raw.objects.countries) as unknown as {
      features: Array<{
        id?: string | number;
        properties?: { name?: string };
        geometry: { type: string; coordinates: unknown } | null;
      }>;
    };

    const list: CachedCountry[] = [];
    for (const feat of fc.features) {
      if (!feat.geometry || !feat.properties?.name) continue;
      const id = String(feat.id ?? feat.properties.name);
      list.push({
        id,
        name: feat.properties.name,
        bbox: computeFeatureBbox(feat.geometry),
        feature: feat,
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    countriesCache = list;
    return list;
  }

  async function getLakesData() {
    if (lakesGeoJsonCache) return lakesGeoJsonCache;
    try {
      const resp = await fetch(
        'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson',
        { signal: AbortSignal.timeout(5000) }
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        features?: Array<{ geometry: { type: string; coordinates: unknown } | null }>;
      };
      const items: Array<{ bbox: [number, number, number, number]; feature: unknown }> = [];
      for (const f of json.features || []) {
        if (!f.geometry) continue;
        items.push({ bbox: computeFeatureBbox(f.geometry), feature: f });
      }
      lakesGeoJsonCache = items;
      return items;
    } catch {
      return [];
    }
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/geo/countries', (_req: Request, res: Response) => {
    try {
      const list = getCountriesData().map(({ id, name, bbox }) => ({ id, name, bbox }));
      res.json({ countries: list });
    } catch (err) {
      res.status(500).json({
        error: `No se pudo cargar el atlas cartográfico: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  app.get('/api/geo/country/:id', async (req: Request, res: Response) => {
    try {
      const targetId = decodeURIComponent(String(req.params.id || ''));
      const list = getCountriesData();
      const match =
        list.find((c) => c.id === targetId) ||
        list.find((c) => c.name.toLowerCase() === targetId.toLowerCase());

      if (!match) {
        res.status(404).json({ error: 'País o región no encontrada en el atlas GeoJSON.' });
        return;
      }

      const [cMinX, cMinY, cMaxX, cMaxY] = match.bbox;
      const lakes = await getLakesData();
      const intersectingLakes = lakes
        .filter((l) => {
          const [lMinX, lMinY, lMaxX, lMaxY] = l.bbox;
          return lMaxX >= cMinX && lMinX <= cMaxX && lMaxY >= cMinY && lMinY <= cMaxY;
        })
        .map((l) => l.feature);

      res.json({
        id: match.id,
        name: match.name,
        bbox: match.bbox,
        feature: match.feature,
        lakes: intersectingLakes,
      });
    } catch (err) {
      res.status(500).json({
        error: `Error procesando contorno GeoJSON: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  app.get('/api/dem-tile/:z/:x/:y.png', async (req: Request, res: Response) => {
    const z = parseInt(String(req.params.z), 10);
    const x = parseInt(String(req.params.x), 10);
    const y = parseInt(String(req.params.y), 10);

    if (
      Number.isNaN(z) ||
      Number.isNaN(x) ||
      Number.isNaN(y) ||
      z < 0 ||
      z > 12 ||
      x < 0 ||
      y < 0 ||
      x >= Math.pow(2, z) ||
      y >= Math.pow(2, z)
    ) {
      res.status(400).send('Coordenadas de mosaico DEM inválidas.');
      return;
    }

    const key = `${z}/${x}/${y}`;
    const cached = demTileCache.get(key);
    if (cached) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached);
      return;
    }

    try {
      const tileUrl = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      const upstream = await fetch(tileUrl, { signal: AbortSignal.timeout(10000) });
      if (!upstream.ok) {
        res.status(upstream.status).send('No se pudo obtener el mosaico DEM de elevación.');
        return;
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);

      if (demTileCache.size >= 450) {
        const oldestKey = demTileCache.keys().next().value;
        if (oldestKey) demTileCache.delete(oldestKey);
      }
      demTileCache.set(key, buf);

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch (err) {
      res.status(502).send(`Error descargando mosaico DEM: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  app.post('/api/generate-part', async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as GeneratePartBody;
      const promptText = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const imageMimeType = typeof body.imageMimeType === 'string' ? body.imageMimeType.trim() : 'image/png';

      if (!promptText && !imageBase64) {
        res.status(400).json({
          error: 'Describe la pieza en milímetros o sube una imagen de boceto antes de generar.',
        });
        return;
      }

      const requestedModel =
        typeof body.model === 'string' && ALLOWED_MODELS.has(body.model)
          ? body.model
          : 'gemini-4-argon';

      const ai = getGenAIClient();

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (imageBase64) {
        const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: imageMimeType || 'image/png',
            data: cleanBase64,
          },
        });
      }

      const userInstruction = promptText
        ? `Diseña esta pieza 3D imprimible en milímetros: "${promptText}".${
            imageBase64
              ? ' Toma la geometría, proporciones y agujeros del boceto/imagen adjunta combinándolos con las medidas indicadas.'
              : ''
          }`
        : 'Analiza el boceto o fotografía adjunta y genera una pieza funcional 3D imprimible con proporciones realistas en milímetros (entre 40 mm y 140 mm salvo que el dibujo indique cotas específicas).';

      parts.push({ text: userInstruction });

      const config: Record<string, unknown> = {
        systemInstruction: CAD_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: 'Nombre técnico corto de la pieza en español.',
            },
            summary: {
              type: Type.STRING,
              description: 'Resumen breve en español de las dimensiones y características CAD.',
            },
            code: {
              type: Type.STRING,
              description:
                'Código JavaScript limpio (cuerpo de función) usando THREE, CSG y BufferGeometryUtils que finaliza con return meshOrGroup;',
            },
          },
          required: ['title', 'summary', 'code'],
        },
      };

      if (requestedModel === 'gemini-4-argon' || requestedModel === 'gemini-4-hydrogen') {
        config.thinkingConfig = {
          thinkingLevel: ThinkingLevel.MEDIUM,
        };
      }

      const response = await ai.models.generateContent({
        model: requestedModel,
        contents: { parts },
        config,
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'El modelo no devolvió código geométrico. Intenta detallar más las medidas.',
        });
        return;
      }

      let parsed: { title?: string; summary?: string; code?: string };
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const codeMatch = rawText.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
        if (codeMatch?.[1]) {
          parsed = {
            title: 'Pieza Paramétrica',
            summary: 'Generada desde descripción multimodal.',
            code: codeMatch[1].trim(),
          };
        } else {
          res.status(502).json({
            error: 'La respuesta del modelo no tuvo un formato JSON válido. Intenta nuevamente.',
          });
          return;
        }
      }

      if (!parsed.code || typeof parsed.code !== 'string') {
        res.status(502).json({
          error: 'La respuesta no contiene código ejecutable de Three.js.',
        });
        return;
      }

      res.json({
        title: parsed.title || 'Pieza 3D Generada',
        summary: parsed.summary || 'Malla paramétrica watertight generada con IA.',
        code: parsed.code,
        modelUsed: requestedModel,
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const message = errorObj?.message || 'Error inesperado al generar la pieza.';

      if (message === 'GEMINI_API_KEY_MISSING') {
        res.status(500).json({
          error:
            'No se encontró GEMINI_API_KEY en el servidor. Configura tu clave en Settings > Secrets.',
        });
        return;
      }

      if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || errorObj?.status === 403 || errorObj?.status === 400) {
        res.status(errorObj?.status || 400).json({
          error:
            'Clave de API inválida o sin permisos para el modelo seleccionado. Verifica tu clave en Settings > Secrets.',
        });
        return;
      }

      if (message.includes('RESOURCE_EXHAUSTED') || errorObj?.status === 429) {
        res.status(429).json({
          error:
            'Cuota agotada o modelo de pago requerido (429). Selecciona una clave con facturación en Settings > Secrets o prueba con gemini-4-hydrogen.',
        });
        return;
      }

      res.status(500).json({
        error: `Error al comunicarse con Gemini: ${message}`,
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`3D Forge & Pre-Slicer Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
