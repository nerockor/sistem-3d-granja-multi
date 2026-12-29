import { MaterialProfile, PrinterProfile, PromptPreset } from '../types/studio';

export const PRINTER_PROFILES: Record<string, PrinterProfile> = {
  'creality-k2-pro': {
    id: 'creality-k2-pro',
    name: 'Creality K2 Pro',
    shortName: 'K2 Pro (350³)',
    volumeMm: { x: 350, y: 350, z: 350 },
    architecture: 'CoreXY Alta Velocidad',
    warmupMinutes: 4,
  },
  'creality-sparkx-i7': {
    id: 'creality-sparkx-i7',
    name: 'Creality SparkX i7',
    shortName: 'SparkX i7 (260³)',
    volumeMm: { x: 260, y: 260, z: 260 },
    architecture: 'CoreXY Alta Velocidad',
    warmupMinutes: 3.5,
  },
};

export const MATERIAL_PROFILES: Record<string, MaterialProfile> = {
  pla_plus: {
    id: 'pla_plus',
    name: 'PLA+',
    densityGcm3: 1.24,
    nozzleTempC: 215,
    bedTempC: 60,
    previewColor: '#e08b26',
    notes: 'Rígido y preciso para prototipos y soportes.',
  },
  petg: {
    id: 'petg',
    name: 'PETG',
    densityGcm3: 1.27,
    nozzleTempC: 245,
    bedTempC: 80,
    previewColor: '#38bdf8',
    notes: 'Resistente a impactos y humedad.',
  },
  tpu_95a: {
    id: 'tpu_95a',
    name: 'TPU 95A',
    densityGcm3: 1.21,
    nozzleTempC: 225,
    bedTempC: 50,
    previewColor: '#84cc16',
    notes: 'Elastómero flexible para amortiguación.',
  },
  asa: {
    id: 'asa',
    name: 'ASA',
    densityGcm3: 1.07,
    nozzleTempC: 260,
    bedTempC: 100,
    previewColor: '#cbd5e1',
    notes: 'Resistente a rayos UV y exterior.',
  },
};

export const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'drill-wall-mount',
    title: 'Soporte de pared para taladro',
    category: 'Taller',
    prompt:
      'Soporte de pared para taladro de 90x70mm con placa trasera de 6mm, 2 agujeros de 5mm avellanados, cuna horizontal con ranura en U de 42mm y nervaduras laterales de refuerzo.',
    summary: 'Escuadra de 90 × 70 × 85 mm con 2 orificios Ø5 mm avellanados, cuna en U de 42 mm y doble nervadura.',
    code: `// Soporte de pared reforzado para taladro (1 unidad = 1 mm)
const wallW = 70;
const wallH = 85;
const wallT = 6;
const armDepth = 90;
const armT = 8;

// 1. Placa trasera vertical con esquinas superiores redondeadas
const backShape = new THREE.Shape();
const r = 8;
backShape.moveTo(-wallW / 2, 0);
backShape.lineTo(wallW / 2, 0);
backShape.lineTo(wallW / 2, wallH - r);
backShape.quadraticCurveTo(wallW / 2, wallH, wallW / 2 - r, wallH);
backShape.lineTo(-wallW / 2 + r, wallH);
backShape.quadraticCurveTo(-wallW / 2, wallH, -wallW / 2, wallH - r);
backShape.closePath();

const backGeo = new THREE.ExtrudeGeometry(backShape, {
  depth: wallT,
  bevelEnabled: true,
  bevelThickness: 1,
  bevelSize: 1,
  bevelSegments: 2,
});
backGeo.translate(0, 0, -armDepth / 2);

// 2. Brazo horizontal (cuna inferior apoyada en Y = 0)
const armShape = new THREE.Shape();
const ar = 10;
armShape.moveTo(-wallW / 2, -armDepth / 2);
armShape.lineTo(wallW / 2, -armDepth / 2);
armShape.lineTo(wallW / 2, armDepth / 2 - ar);
armShape.quadraticCurveTo(wallW / 2, armDepth / 2, wallW / 2 - ar, armDepth / 2);
armShape.lineTo(-wallW / 2 + ar, armDepth / 2);
armShape.quadraticCurveTo(-wallW / 2, armDepth / 2, -wallW / 2, armDepth / 2 - ar);
armShape.closePath();

const armGeo = new THREE.ExtrudeGeometry(armShape, {
  depth: armT,
  bevelEnabled: true,
  bevelThickness: 1,
  bevelSize: 1,
  bevelSegments: 2,
});
armGeo.rotateX(Math.PI / 2);
armGeo.translate(0, armT, 0);

// 3. Nervaduras triangulares laterales
const ribShape = new THREE.Shape();
ribShape.moveTo(0, 0);
ribShape.lineTo(armDepth - 14, 0);
ribShape.lineTo(0, wallH - 18);
ribShape.closePath();

const ribGeoL = new THREE.ExtrudeGeometry(ribShape, {
  depth: 6,
  bevelEnabled: true,
  bevelThickness: 0.6,
  bevelSize: 0.6,
  bevelSegments: 1,
});
ribGeoL.rotateY(-Math.PI / 2);
ribGeoL.translate(-wallW / 2 + 8, armT - 1, -armDepth / 2 + wallT);

const ribGeoR = ribGeoL.clone();
ribGeoR.translate(wallW - 10, 0, 0);

let body = CSG.union(backGeo, armGeo);
body = CSG.union(body, ribGeoL);
body = CSG.union(body, ribGeoR);

// 4. Ranura en U de 42mm en el brazo para encajar el cuello del taladro
const slotCyl = new THREE.CylinderGeometry(21, 21, 24, 36);
slotCyl.translate(0, armT / 2, 12);
const slotBox = new THREE.BoxGeometry(42, 24, 38);
slotBox.translate(0, armT / 2, 31);
const uCut = CSG.union(slotCyl, slotBox);
body = CSG.subtract(body, uCut);

// 5. Dos agujeros de montaje de 5mm con avellanado en la placa trasera
for (const hx of [-20, 20]) {
  const hole = new THREE.CylinderGeometry(2.5, 2.5, 24, 24);
  hole.rotateX(Math.PI / 2);
  hole.translate(hx, wallH - 18, -armDepth / 2 + wallT / 2);
  body = CSG.subtract(body, hole);

  const countersink = new THREE.CylinderGeometry(5, 2.5, 4, 24);
  countersink.rotateX(Math.PI / 2);
  countersink.translate(hx, wallH - 18, -armDepth / 2 + wallT + 0.5);
  body = CSG.subtract(body, countersink);
}

return body;`,
  },
  {
    id: 'pipe-clamp-25',
    title: 'Abrazadera para tubo Ø25 mm',
    category: 'Fijación',
    prompt:
      'Abrazadera de montura para tubo de 25mm de diámetro con base plana de 68x26mm, pared de 4mm y 2 orejas con agujeros de 5.2mm para tornillo M5.',
    summary: 'Abrazadera omega de 68 × 26 × 31 mm con paso Ø25 mm y dos taladros M5.',
    code: `// Abrazadera para tubo Ø25mm con orejas M5
const pipeR = 12.5;
const wall = 4.2;
const width = 26;
const outerR = pipeR + wall;
const centerY = pipeR + 2;

const profile = new THREE.Shape();
profile.moveTo(-34, 0);
profile.lineTo(34, 0);
profile.lineTo(34, 6);
profile.lineTo(outerR, 6);
profile.lineTo(outerR, centerY);
profile.absarc(0, centerY, outerR, 0, Math.PI, false);
profile.lineTo(-outerR, 6);
profile.lineTo(-34, 6);
profile.closePath();

let clamp = new THREE.ExtrudeGeometry(profile, {
  depth: width,
  bevelEnabled: true,
  bevelThickness: 0.6,
  bevelSize: 0.6,
  bevelSegments: 2,
});
clamp.translate(0, 0, -width / 2);

// Paso circular Ø25 mm
const pipeCut = new THREE.CylinderGeometry(pipeR, pipeR, width + 8, 40);
pipeCut.rotateX(Math.PI / 2);
pipeCut.translate(0, centerY, 0);
clamp = CSG.subtract(clamp, pipeCut);

// Ranura inferior de apriete
const gap = new THREE.BoxGeometry(3, 10, width + 8);
gap.translate(0, 3, 0);
clamp = CSG.subtract(clamp, gap);

// Taladros M5 (Ø5.2mm) en las orejas
for (const x of [-25, 25]) {
  const bolt = new THREE.CylinderGeometry(2.6, 2.6, 16, 24);
  bolt.translate(x, 4, 0);
  clamp = CSG.subtract(clamp, bolt);
}

return clamp;`,
  },
  {
    id: 'ventilated-enclosure',
    title: 'Caja electrónica ventilada',
    category: 'Electrónica',
    prompt:
      'Caja electrónica de 100x70x34mm con esquinas redondeadas, paredes de 2.8mm, 4 postes internos para tornillos M3 y ranuras de ventilación en los laterales.',
    summary: 'Carcasa de 100 × 70 × 34 mm con pared de 2.8 mm, 4 postes M3 y rejillas de ventilación.',
    code: `// Caja electrónica ventilada 100x70x34 mm
const L = 100;
const W = 70;
const H = 34;
const wall = 2.8;
const r = 6;

function roundedRect(w, d, radius) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + radius, -d / 2);
  s.lineTo(w / 2 - radius, -d / 2);
  s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + radius);
  s.lineTo(w / 2, d / 2 - radius);
  s.quadraticCurveTo(w / 2, d / 2, w / 2 - radius, d / 2);
  s.lineTo(-w / 2 + radius, d / 2);
  s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - radius);
  s.lineTo(-w / 2, -d / 2 + radius);
  s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + radius, -d / 2);
  return s;
}

const outerGeo = new THREE.ExtrudeGeometry(roundedRect(L, W, r), {
  depth: H - 1,
  bevelEnabled: true,
  bevelThickness: 1,
  bevelSize: 1,
  bevelSegments: 2,
});
outerGeo.rotateX(-Math.PI / 2);

const cavityGeo = new THREE.ExtrudeGeometry(roundedRect(L - wall * 2, W - wall * 2, Math.max(2, r - wall)), {
  depth: H + 4,
  bevelEnabled: false,
});
cavityGeo.rotateX(-Math.PI / 2);
cavityGeo.translate(0, wall, 0);

let box = CSG.subtract(outerGeo, cavityGeo);

// 4 postes internos con taladro piloto M3 (Ø2.5 mm)
const bossPositions = [
  [-L / 2 + 8, -W / 2 + 8],
  [L / 2 - 8, -W / 2 + 8],
  [-L / 2 + 8, W / 2 - 8],
  [L / 2 - 8, W / 2 - 8],
];
for (const [bx, bz] of bossPositions) {
  const post = new THREE.CylinderGeometry(4.2, 4.2, H - wall - 1, 20);
  post.translate(bx, (H + wall - 1) / 2, bz);
  box = CSG.union(box, post);

  const pilot = new THREE.CylinderGeometry(1.3, 1.3, 16, 16);
  pilot.translate(bx, H - 6, bz);
  box = CSG.subtract(box, pilot);
}

// Ranuras de ventilación en ambos laterales largos
for (let i = -2; i <= 2; i++) {
  const vent = new THREE.BoxGeometry(5, 14, W + 8);
  vent.translate(i * 12, H / 2 + 2, 0);
  box = CSG.subtract(box, vent);
}

return box;`,
  },
  {
    id: 'lathe-flanged-pulley',
    title: 'Polea / Buje con valona (Lathe)',
    category: 'Mecánica',
    prompt:
      'Polea acanalada con valona hecha por revolución de 56mm de diámetro exterior, 28mm de altura, eje central pasante de 8mm con chavetero de 3mm.',
    summary: 'Polea por revolución Ø56 × 28 mm con garganta para correa, eje Ø8 mm y chavetero.',
    code: `// Polea acanalada por revolución (LatheGeometry) + chavetero CSG
const pts = [
  new THREE.Vector2(4, 0),
  new THREE.Vector2(28, 0),
  new THREE.Vector2(28, 4),
  new THREE.Vector2(22, 6),
  new THREE.Vector2(22, 18),
  new THREE.Vector2(28, 20),
  new THREE.Vector2(28, 24),
  new THREE.Vector2(14, 24),
  new THREE.Vector2(14, 28),
  new THREE.Vector2(4, 28),
  new THREE.Vector2(4, 0),
];

const latheGeo = new THREE.LatheGeometry(pts, 48);

// Asegurar eje pasante exacto Ø8 mm y chavetero 3x1.8 mm mediante CSG
const bore = new THREE.CylinderGeometry(4, 4, 34, 32);
bore.translate(0, 14, 0);

const keyway = new THREE.BoxGeometry(3, 34, 3.2);
keyway.translate(0, 14, 4.2);

let pulley = CSG.subtract(latheGeo, bore);
pulley = CSG.subtract(pulley, keyway);

return pulley;`,
  },
  {
    id: 'l-corner-gusset',
    title: 'Escuadra estructural L-90°',
    category: 'Estructural',
    prompt:
      'Escuadra estructural en L de 70x70x30mm con espesor de 6mm, refuerzo triangular central y 4 agujeros de 5mm para perfilería 2020.',
    summary: 'Escuadra para perfil 2020 de 70 × 70 × 30 mm con 4 orificios Ø5 mm y refuerzo central.',
    code: `// Escuadra estructural L-90° para perfilería
const len = 70;
const width = 30;
const thick = 6;

const base = new THREE.BoxGeometry(len, thick, width);
base.translate(len / 2 - thick / 2, thick / 2, 0);

const upright = new THREE.BoxGeometry(thick, len, width);
upright.translate(0, len / 2, 0);

const gussetShape = new THREE.Shape();
gussetShape.moveTo(0, 0);
gussetShape.lineTo(len - 12, 0);
gussetShape.lineTo(0, len - 12);
gussetShape.closePath();

const gusset = new THREE.ExtrudeGeometry(gussetShape, {
  depth: 6,
  bevelEnabled: false,
});
gusset.translate(thick / 2 - 1, thick - 1, -3);

let bracket = CSG.union(base, upright);
bracket = CSG.union(bracket, gusset);

// Agujeros horizontales (base)
for (const hx of [22, 48]) {
  const hole = new THREE.CylinderGeometry(2.6, 2.6, 16, 24);
  hole.translate(hx, thick / 2, 0);
  bracket = CSG.subtract(bracket, hole);
}

// Agujeros verticales
for (const hy of [24, 50]) {
  const hole = new THREE.CylinderGeometry(2.6, 2.6, 16, 24);
  hole.rotateZ(Math.PI / 2);
  hole.translate(0, hy, 0);
  bracket = CSG.subtract(bracket, hole);
}

return bracket;`,
  },
];
