// The tests only need the rig. Skip decoding JPEGs under Node.
import { readFile } from "node:fs/promises";
import { MeshStandardMaterial } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export async function loadFigure() {
  const binary = await readFile(new URL("../media/athlete.glb", import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: "test:no-images",
    loadMaterial: async () => new MeshStandardMaterial(),
  }));
  return loader.parseAsync(
    binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength),
    "",
  );
}
