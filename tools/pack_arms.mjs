// Rebuild the two arm capsules used by native and WASM playback after
// changing the GLB, retargeting or IK. Run after npm --prefix web run build.
// This samples *bones*, never the deformed surface or a camera projection.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { loadFigure } from "../web/test/figure.mjs";
import { Athlete } from "../web/athlete.js";
import { rigPath } from "../web/path.js";

const { instance } = await WebAssembly.instantiate(
  await readFile(new URL("../dist/naturust.wasm", import.meta.url)),
);
const folder = new URL("../film/data/arms/", import.meta.url);
await mkdir(folder, { recursive: true });
const { scene, animations } = await loadFigure();
const actor = new Athlete(scene, animations);
const { skeleton } = actor.mesh;
const bones = ["Left", "Right"].flatMap((side) =>
  ["Arm", "ForeArm", "Hand"].map((joint) => skeleton.getBoneByName(side + joint)),
);
const inverse = actor.chest.clone();
const point = actor.group.position.clone();
// Spine01 carries the translation from the marker frame to the arm solve.
const origin = point.clone().set(3.25723, 0, -31.7255);
for (const [id, name] of [
  [0, "run"],
  [6, "wipe"],
  [7, "walk"],
  [9, "pushup"],
]) {
  const path = rigPath(instance.exports, id);
  const bytes = Buffer.alloc(path.length * bones.length * 3 * 2);
  let offset = 0;
  for (const [i, key] of path.entries()) {
    if (!actor.exercise.apply(id, i / path.length, key)) throw Error("Missing skeletal action " + name);
    actor.group.updateMatrixWorld(true);
    inverse.multiplyMatrices(actor.spine.matrixWorld, actor.spineInverse).invert();
    for (const bone of bones) {
      point.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse).add(origin);
      for (const value of point.toArray()) {
        if (!Number.isFinite(value)) throw Error("Nonfinite joint " + bone.name);
        offset = bytes.writeInt16LE(Math.round(32 * value), offset);
      }
    }
  }
  await writeFile(new URL(name + ".i16", folder), bytes);
}
actor.dispose();
