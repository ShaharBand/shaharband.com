import * as THREE from "three";

export type Track = {
  geo: <T extends THREE.BufferGeometry>(geometry: T) => T;
  mat: <T extends THREE.Material>(material: T) => T;
  keep: (texture: THREE.Texture) => void;
};

/** Remembers every geometry, material, and texture so the scene can dispose them together. */
export function createTrack() {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const track: Track = {
    geo(geometry) {
      geometries.push(geometry);
      return geometry;
    },
    mat(material) {
      materials.push(material);
      return material;
    },
    keep(texture) {
      textures.push(texture);
    },
  };
  return {
    track,
    dispose() {
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      textures.forEach((texture) => texture.dispose());
    },
  };
}
