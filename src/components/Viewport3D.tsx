import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ArrowDownToLine,
  Box,
  Copy,
  Crosshair,
  Eye,
  Grid3x3,
  Maximize2,
  Minus,
  Plus,
  RotateCw,
} from 'lucide-react';
import {
  ClonePlacement,
  MaterialProfile,
  OutOfBoundsFlags,
  PrinterId,
  PrinterProfile,
  Vec3Mm,
  ViewMode,
} from '../types/studio';
import { PRINTER_PROFILES } from '../constants/studioData';

interface Viewport3DProps {
  geometry: THREE.BufferGeometry | null;
  naturalSizeMm: Vec3Mm;
  targetSizeMm: Vec3Mm;
  partOffsetXZ: ClonePlacement;
  clonePlacements: ClonePlacement[];
  cloneCount: number;
  printer: PrinterProfile;
  material: MaterialProfile;
  viewMode: ViewMode;
  outOfBounds: OutOfBoundsFlags;
  onChangePrinter: (id: PrinterId) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onCenterBed: () => void;
  onDropToFloor: () => void;
  onRotate90: (axis: 'x' | 'y' | 'z') => void;
  onChangeCloneCount: (next: number) => void;
}

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();

function buildPlateTexture(printer: PrinterProfile, maxAniso: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Textured PEI dark anthracite base
  ctx.fillStyle = '#141820';
  ctx.fillRect(0, 0, size, size);

  // Subtle PEI speckle grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let i = 0; i < 4500; i++) {
    const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const ry = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const x = Math.abs(rx) * size;
    const y = Math.abs(ry) * size;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const bedW = printer.volumeMm.x;
  const bedD = printer.volumeMm.z;
  const pxPerMmX = size / bedW;
  const pxPerMmZ = size / bedD;
  const halfX = bedW / 2;
  const halfZ = bedD / 2;

  // Minor 10mm grid
  ctx.strokeStyle = '#1e2531';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let mm = -Math.floor(halfX / 10) * 10; mm <= halfX; mm += 10) {
    const px = (mm + halfX) * pxPerMmX;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, size);
  }
  for (let mm = -Math.floor(halfZ / 10) * 10; mm <= halfZ; mm += 10) {
    const py = (mm + halfZ) * pxPerMmZ;
    ctx.moveTo(0, py);
    ctx.lineTo(size, py);
  }
  ctx.stroke();

  // Major 50mm grid
  ctx.strokeStyle = '#2d3748';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let mm = -Math.floor(halfX / 50) * 50; mm <= halfX; mm += 50) {
    const px = (mm + halfX) * pxPerMmX;
    ctx.moveTo(px, 0);
    ctx.lineTo(px, size);
  }
  for (let mm = -Math.floor(halfZ / 50) * 50; mm <= halfZ; mm += 50) {
    const py = (mm + halfZ) * pxPerMmZ;
    ctx.moveTo(0, py);
    ctx.lineTo(size, py);
  }
  ctx.stroke();

  // Origin axes (X = amber-red, Z = steel-blue)
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.stroke();

  // Outer perimeter border
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // Crisp millimeter markings along front & left edge
  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  for (let mm = -Math.floor(halfX / 50) * 50; mm <= halfX; mm += 50) {
    if (mm === 0) continue;
    const px = (mm + halfX) * pxPerMmX;
    ctx.fillText(`${mm}`, px, size - 16);
  }

  // Printer model watermark along front-left edge
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 22px "Outfit", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${printer.name.toUpperCase()}  ·  ${bedW} × ${bedD} × ${printer.volumeMm.y} MM`,
    22,
    40
  );

  ctx.fillStyle = '#f59e0b';
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('FRENTE / +Z', size - 22, size - 16);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAniso;
  texture.needsUpdate = true;
  return texture;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  geometry,
  naturalSizeMm,
  targetSizeMm,
  partOffsetXZ,
  clonePlacements,
  cloneCount,
  printer,
  material,
  viewMode,
  outOfBounds,
  onChangePrinter,
  onChangeViewMode,
  onCenterBed,
  onDropToFloor,
  onRotate90,
  onChangeCloneCount,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    bedGroup: THREE.Group;
    partsGroup: THREE.Group;
    cageLine: THREE.LineSegments | null;
    plateTexture: THREE.CanvasTexture | null;
    requestRender: () => void;
    fitCamera: (bedSize: Vec3Mm) => void;
    isSoftwareGl: boolean;
  } | null>(null);

  // Initialize Three.js once in an isolated ref container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('No se pudo inicializar WebGL en este navegador.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B0D10');
    scene.fog = new THREE.FogExp2('#0B0D10', 0.00055);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(42, width / height, 1, 4500);
    camera.position.set(270, 230, 310);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 40;
    controls.maxDistance = 1400;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(0, 35, 0);

    // 3-Point Studio Lighting (Warm key + Cool Hemisphere fill + Rim)
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x111827, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.85);
    keyLight.position.set(220, 360, 210);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 50;
    keyLight.shadow.camera.far = 1100;
    const d = 260;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.03;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.85);
    rimLight.position.set(-240, 200, -240);
    scene.add(rimLight);

    // Infinite studio floor backdrop below bed
    const studioFloorGeo = new THREE.PlaneGeometry(3600, 3600);
    studioFloorGeo.rotateX(-Math.PI / 2);
    const studioFloorMat = new THREE.MeshStandardMaterial({
      color: '#0B0D10',
      roughness: 0.92,
      metalness: 0.05,
    });
    const studioFloor = new THREE.Mesh(studioFloorGeo, studioFloorMat);
    studioFloor.position.y = -14;
    studioFloor.receiveShadow = true;
    scene.add(studioFloor);

    const bedGroup = new THREE.Group();
    const partsGroup = new THREE.Group();
    scene.add(bedGroup);
    scene.add(partsGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let transitionActive = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        if (transitionActive) {
          if (isSoftwareGl) {
            camera.position.copy(_camTargetPos);
            controls.target.copy(_camTargetLook);
            transitionActive = false;
          } else {
            const alpha = 1 - Math.exp(-8 * dt);
            camera.position.lerp(_camTargetPos, alpha);
            controls.target.lerp(_camTargetLook, alpha);
            if (
              camera.position.distanceTo(_camTargetPos) < 0.5 &&
              controls.target.distanceTo(_camTargetLook) < 0.5
            ) {
              camera.position.copy(_camTargetPos);
              controls.target.copy(_camTargetLook);
              transitionActive = false;
            } else {
              renderDirty = true;
            }
          }
        }

        const needsDamping = controls.enableDamping && controls.update();
        if (needsDamping) {
          renderDirty = true;
        } else if (!controls.enableDamping) {
          controls.update();
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const fitCamera = (bedSize: Vec3Mm) => {
      const span = Math.max(bedSize.x, bedSize.z);
      _camTargetPos.set(span * 0.78, span * 0.62, span * 0.9);
      _camTargetLook.set(0, Math.min(55, bedSize.y * 0.16), 0);
      transitionActive = true;
      requestRender();
    };

    const onControlsStart = () => {
      transitionActive = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Se perdió el contexto WebGL. Recarga para restaurar la vista 3D.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, entry.contentRect.width);
        const h = Math.max(1, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    sceneRefs.current = {
      renderer,
      scene,
      camera,
      controls,
      bedGroup,
      partsGroup,
      cageLine: null,
      plateTexture: null,
      requestRender,
      fitCamera,
      isSoftwareGl,
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (sceneRefs.current?.plateTexture) {
        sceneRefs.current.plateTexture.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild printer bed & build volume cage when printer or out-of-bounds state changes
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    const { bedGroup, renderer, requestRender } = refs;

    // Dispose old bed meshes
    while (bedGroup.children.length > 0) {
      const child = bedGroup.children[0];
      bedGroup.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }
    if (refs.plateTexture) {
      refs.plateTexture.dispose();
      refs.plateTexture = null;
    }

    const bedW = printer.volumeMm.x;
    const bedH = printer.volumeMm.y;
    const bedD = printer.volumeMm.z;

    // 1. Machined aluminum sub-plate (below Y=0)
    const frameGeo = new THREE.BoxGeometry(bedW + 18, 8, bedD + 18);
    const frameMat = new THREE.MeshStandardMaterial({
      color: '#1b2029',
      metalness: 0.72,
      roughness: 0.38,
    });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.y = -5.5;
    frameMesh.receiveShadow = true;
    bedGroup.add(frameMesh);

    // 2. Textured PEI magnetic sheet with top face flush at Y = 0
    const plateTex = buildPlateTexture(
      printer,
      renderer.capabilities.getMaxAnisotropy()
    );
    refs.plateTexture = plateTex;

    const sheetGeo = new THREE.BoxGeometry(bedW, 1.5, bedD);
    const sheetMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.68,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const sheetMesh = new THREE.Mesh(sheetGeo, sheetMat);
    sheetMesh.position.y = -0.75;
    sheetMesh.receiveShadow = true;
    bedGroup.add(sheetMesh);

    // 3. Front alignment tabs for Creality PEI sheet realism
    const tabGeo = new THREE.BoxGeometry(28, 1.5, 10);
    const tabMat = new THREE.MeshStandardMaterial({
      color: '#252c38',
      roughness: 0.55,
      metalness: 0.35,
    });
    for (const tx of [-bedW * 0.32, bedW * 0.32]) {
      const tab = new THREE.Mesh(tabGeo.clone(), tabMat.clone());
      tab.position.set(tx, -0.75, bedD / 2 + 5);
      bedGroup.add(tab);
    }
    tabGeo.dispose();
    tabMat.dispose();

    // 4. Build volume bounding wireframe cage
    const cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(bedW, bedH, bedD));
    const cageMat = new THREE.LineBasicMaterial({
      color: outOfBounds.any ? '#ef4444' : '#334155',
      transparent: true,
      opacity: outOfBounds.any ? 0.95 : 0.45,
    });
    const cageLine = new THREE.LineSegments(cageGeo, cageMat);
    cageLine.position.y = bedH / 2;
    bedGroup.add(cageLine);
    refs.cageLine = cageLine;

    requestRender();
  }, [printer, outOfBounds.any]);

  // Rebuild rendered 3D part & clone array whenever geometry, scale, offset, material, viewMode, or OOB changes
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    const { partsGroup, requestRender } = refs;

    while (partsGroup.children.length > 0) {
      const child = partsGroup.children[0];
      partsGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    }

    if (!geometry) {
      requestRender();
      return;
    }

    const scaleX = targetSizeMm.x / Math.max(0.001, naturalSizeMm.x);
    const scaleY = targetSizeMm.y / Math.max(0.001, naturalSizeMm.y);
    const scaleZ = targetSizeMm.z / Math.max(0.001, naturalSizeMm.z);

    const activeColor = outOfBounds.any ? '#ef4444' : material.previewColor;

    // Pre-build edge geometry for CAD parts; skip noisy solid-mode edges on high-density DEM meshes
    const scaledGeo = geometry.clone();
    scaledGeo.scale(scaleX, scaleY, scaleZ);
    scaledGeo.computeVertexNormals();
    const triCount = scaledGeo.index
      ? scaledGeo.index.count / 3
      : scaledGeo.attributes.position.count / 3;
    const isHighDensityTerrain = triCount > 60000;
    const edgesGeo =
      viewMode === 'wireframe' || (viewMode === 'solid' && isHighDensityTerrain)
        ? null
        : new THREE.EdgesGeometry(scaledGeo, isHighDensityTerrain ? 44 : 42);

    let mainMat: THREE.Material;
    let edgeMat: THREE.LineBasicMaterial | null = null;

    if (viewMode === 'solid') {
      mainMat = new THREE.MeshPhysicalMaterial({
        color: activeColor,
        roughness: isHighDensityTerrain ? 0.52 : 0.42,
        metalness: 0.05,
        clearcoat: isHighDensityTerrain ? 0.08 : 0.18,
        clearcoatRoughness: 0.35,
      });
      if (!isHighDensityTerrain) {
        edgeMat = new THREE.LineBasicMaterial({
          color: outOfBounds.any ? '#fca5a5' : '#0f172a',
          transparent: true,
          opacity: 0.28,
        });
      }
    } else if (viewMode === 'wireframe') {
      mainMat = new THREE.MeshBasicMaterial({
        color: activeColor,
        wireframe: true,
      });
    } else {
      // X-Ray mode
      mainMat = new THREE.MeshPhysicalMaterial({
        color: outOfBounds.any ? '#ef4444' : '#38bdf8',
        roughness: 0.25,
        metalness: 0.0,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      edgeMat = new THREE.LineBasicMaterial({
        color: outOfBounds.any ? '#fca5a5' : '#fbbf24',
        transparent: true,
        opacity: isHighDensityTerrain ? 0.48 : 0.72,
      });
    }

    for (const p of clonePlacements) {
      const px = p.x + (cloneCount === 1 ? partOffsetXZ.x : 0);
      const pz = p.z + (cloneCount === 1 ? partOffsetXZ.z : 0);

      const instanceGroup = new THREE.Group();
      instanceGroup.position.set(px, 0, pz);

      const mesh = new THREE.Mesh(scaledGeo.clone(), mainMat.clone());
      mesh.castShadow = viewMode === 'solid';
      mesh.receiveShadow = viewMode === 'solid';
      instanceGroup.add(mesh);

      if (edgeMat && edgesGeo) {
        const edgeLines = new THREE.LineSegments(edgesGeo.clone(), edgeMat.clone());
        instanceGroup.add(edgeLines);
      }

      partsGroup.add(instanceGroup);
    }

    scaledGeo.dispose();
    if (edgesGeo) edgesGeo.dispose();
    mainMat.dispose();
    if (edgeMat) edgeMat.dispose();

    requestRender();
  }, [
    geometry,
    naturalSizeMm,
    targetSizeMm,
    partOffsetXZ,
    clonePlacements,
    cloneCount,
    material,
    viewMode,
    outOfBounds.any,
  ]);

  const handleFitCamera = () => {
    sceneRefs.current?.fitCamera(printer.volumeMm);
  };

  return (
    <div className="relative flex-1 h-full bg-[#0B0D10] overflow-hidden select-none">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B0D10] p-6 text-center">
          <div className="max-w-md rounded-lg border border-red-500/40 bg-[#13171F] p-5">
            <AlertTriangle className="w-7 h-7 text-red-400 mx-auto mb-2" />
            <p className="text-sm text-slate-200">{webglError}</p>
          </div>
        </div>
      )}

      {/* Top HUD Bar: Printer Selector & View Mode */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        {/* Printer Selector */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#13171F]/95 border border-[#262D3B] pointer-events-auto">
          {Object.values(PRINTER_PROFILES).map((p) => {
            const active = p.id === printer.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onChangePrinter(p.id);
                  sceneRefs.current?.fitCamera(p.volumeMm);
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-[#1E2532]'
                }`}
              >
                {p.shortName}
              </button>
            );
          })}
        </div>

        {/* View Mode + Camera Fit */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#13171F]/95 border border-[#262D3B]">
            <button
              type="button"
              onClick={() => onChangeViewMode('solid')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'solid'
                  ? 'bg-[#252D3D] text-amber-400'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E2532]'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              Sólido
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('wireframe')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'wireframe'
                  ? 'bg-[#252D3D] text-amber-400'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E2532]'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" />
              Malla
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('xray')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'xray'
                  ? 'bg-[#252D3D] text-amber-400'
                  : 'text-slate-300 hover:text-white hover:bg-[#1E2532]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Rayos X
            </button>
          </div>

          <button
            type="button"
            onClick={handleFitCamera}
            title="Encuadrar cámara en cama"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#13171F]/95 border border-[#262D3B] text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Encuadrar
          </button>
        </div>
      </div>

      {/* Out-of-bounds warning banner (color + icon + explicit axes text) */}
      {outOfBounds.any && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3.5 py-2 rounded-lg bg-red-950/95 border border-red-500/70 text-red-100 text-xs font-medium shadow-lg">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span className="whitespace-nowrap">
            Fuera de volumen ({printer.name}): excede eje{' '}
            {[
              outOfBounds.x ? 'X' : null,
              outOfBounds.y ? 'Y (Altura)' : null,
              outOfBounds.z ? 'Z' : null,
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        </div>
      )}

      {/* Bottom Quick Plate Toolbar Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 max-w-[96%] overflow-x-auto">
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#13171F]/95 border border-[#262D3B] shadow-xl">
          <button
            type="button"
            onClick={onCenterBed}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 hover:bg-[#1E2532] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Centrar
          </button>

          <button
            type="button"
            onClick={onDropToFloor}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 hover:bg-[#1E2532] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            Apoyar Y=0
          </button>

          <div className="h-4 w-px bg-[#262D3B] mx-0.5 shrink-0" />

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[11px] text-slate-400 px-1 inline-flex items-center gap-1 whitespace-nowrap">
              <RotateCw className="w-3 h-3" />
              90°
            </span>
            {(['x', 'y', 'z'] as const).map((axis) => (
              <button
                key={axis}
                type="button"
                onClick={() => onRotate90(axis)}
                className="px-2 py-1 rounded text-xs font-mono font-semibold text-slate-200 bg-[#1B212D] hover:bg-amber-500 hover:text-slate-950 transition-colors uppercase cursor-pointer"
              >
                {axis}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-[#262D3B] mx-0.5 shrink-0" />

          {/* Clone x N (5mm margin auto-arrange) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 whitespace-nowrap">
              <Copy className="w-3 h-3" />
              Clonar
            </span>
            <button
              type="button"
              onClick={() => onChangeCloneCount(Math.max(1, cloneCount - 1))}
              disabled={cloneCount <= 1}
              aria-label="Reducir copias"
              className="p-1 rounded bg-[#1B212D] text-slate-200 hover:bg-[#273042] disabled:opacity-40 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums text-amber-400">
              ×{cloneCount}
            </span>
            <button
              type="button"
              onClick={() => onChangeCloneCount(Math.min(25, cloneCount + 1))}
              disabled={cloneCount >= 25}
              aria-label="Aumentar copias"
              className="p-1 rounded bg-[#1B212D] text-slate-200 hover:bg-[#273042] disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
