declare module "troika-three-text" {
  import * as THREE from "three";

  export class Text extends THREE.Mesh {
    text: string;
    fontSize: number;
    color: number | string;
    anchorX: "left" | "center" | "right" | number | string;
    anchorY: "top" | "top-baseline" | "middle" | "bottom-baseline" | "bottom" | number | string;
    outlineWidth: number | string;
    outlineColor: number | string;
    outlineOpacity: number;
    depthOffset: number;
    sync(callback?: () => void): void;
    dispose(): void;
  }
}

