import React, {useEffect, useRef} from "react";
import * as THREE from "three";
import {Text as TroikaText} from "troika-three-text";

interface Dynamic3DWordProps {
  text: string;
  fontSize: number;
  color: string;
  borderColor: string;
  borderWidth: number;
  isHero: boolean;
  enter: number;   // 0→1 spring progress
  exit: number;    // 1→0 fade
  rotation: number;
  canvasWidth: number;
  canvasHeight: number;
}

function buildScene(canvas: HTMLCanvasElement, props: Dynamic3DWordProps) {
  const {text, fontSize, color, borderColor, borderWidth: bw, isHero, canvasWidth, canvasHeight} = props;

  const renderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true});
  renderer.setSize(canvasWidth, canvasHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, canvasWidth / canvasHeight, 0.1, 1000);
  camera.position.set(0, 0, 5);

  // Lighting
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2, 3, 4);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x4488ff, 0.4);
  fill.position.set(-3, -1, 2);
  scene.add(fill);
  scene.add(new THREE.AmbientLight(0xffffff, 0.5));

  // troika Text mesh
  const mesh = new TroikaText() as TroikaText & THREE.Mesh;
  mesh.text = text;
  mesh.fontSize = fontSize / canvasHeight * 5.5;
  mesh.color = new THREE.Color(color).getHex();
  mesh.anchorX = "center";
  mesh.anchorY = "middle";
  mesh.outlineWidth = `${Math.round((bw / fontSize) * 8)}%`;
  mesh.outlineColor = new THREE.Color(borderColor).getHex();
  mesh.outlineOpacity = 1;
  mesh.depthOffset = -0.01;

  // Emissive glow on hero word
  mesh.material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    emissive: new THREE.Color(isHero ? "#00E5FF" : "#000000"),
    emissiveIntensity: isHero ? 0.35 : 0,
    roughness: 0.3,
    metalness: 0.2,
  });
  scene.add(mesh);
  mesh.sync();

  return {renderer, scene, camera, mesh};
}

export const Dynamic3DWord: React.FC<Dynamic3DWordProps> = (props) => {
  const {enter, exit, rotation, canvasWidth, canvasHeight, isHero} = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ReturnType<typeof buildScene> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      sceneRef.current = buildScene(canvas, props);
    } catch {
      // WebGL not available — canvas stays blank, SVG fallback handles it
    }
    return () => {
      sceneRef.current?.renderer.dispose();
      sceneRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;

    // Entrance: flip X from -90deg → 0, z from 120 → 0
    const flipX = THREE.MathUtils.lerp(-Math.PI / 2, 0, enter);
    const zOff = THREE.MathUtils.lerp(120 / canvasHeight * 5, 0, enter);
    const sc = THREE.MathUtils.lerp(0.3, 1.0, enter) * exit;

    s.mesh.rotation.x = flipX;
    s.mesh.rotation.z = (rotation * Math.PI) / 180;
    s.mesh.position.z = zOff;
    s.mesh.scale.setScalar(isHero ? sc * 1.06 : sc);

    s.renderer.render(s.scene, s.camera);
  }, [enter, exit, rotation, canvasWidth, canvasHeight, isHero]);

  return (
    <canvas
      ref={canvasRef}
      width={canvasWidth}
      height={canvasHeight}
      style={{display: "block", pointerEvents: "none"}}
    />
  );
};
