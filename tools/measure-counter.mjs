// Run after the web build. Evaluate the same fitted avatar and camera as
// Full cycle, without a WebGL context, video encoder or generated footage.
import { readFile } from "node:fs/promises";
import { Athlete } from "../web/athlete.js";
import { Engine, points } from "../web/engine.js";
import { platform } from "../web/exercise.js";
import { rows } from "../web/garment.js";
import { labSettings } from "../web/lab-settings.js";
import { poseTake } from "../web/render-take.js";
import { homePitch, Lenses } from "../web/stage.js";
import { counterTake, takeFps } from "../web/take.js";
import { checkCloth } from "../web/test/cloth-contact.mjs";
import { loadFigure } from "../web/test/figure.mjs";
import { csv } from "./blouse-study.mjs";

const check = process.argv.includes("--check");
const header =
  "frame,t_s,towel_x_px,towel_y_px,N3_left_y_mm,N3_right_y_mm,N3_left_z_mm,N3_right_z_mm,cowl_y_mm,cowl_z_mm,cowl_x_px,cowl_y_px";
const mod = await WebAssembly.compile(
  await readFile(new URL("../dist/naturust-simd.wasm", import.meta.url)),
);
const engine = new Engine(new WebAssembly.Instance(mod), mod);
const settings = labSettings({ search: "?motion=counter&outfit=dress&view=solid&light=window" });
engine.configure(settings);
const view = { engine, pitch: homePitch, yaw: 0, panX: 0, panY: 0, zoom: 1, scale: 1 };
const take = counterTake(view, settings);
const ground = platform();
const camera = new Lenses().for(settings, true);
const { scene, animations } = await loadFigure();
const actor = new Athlete(scene, animations, engine.wasm);
actor.fit(engine.rest, settings.volume);
const n3 = points.indexOf("N3") * 3;
const data = [];
for (let i = 0; i < take.frameCount; i++) {
  const sample = take.at(i / takeFps);
  poseTake(actor, camera, ground, take.width, take.height, sample);
  actor.group.updateMatrixWorld(true);
  ground.group.updateMatrixWorld(true);
  if (check) checkCloth(actor, i);

  // Track the folded towel at the middle of its top, in guide pixels.
  const p = actor.group.position.clone();
  const cloth = ground.table.cloth;
  cloth.localToWorld(p.set(0, 12, 0)).project(camera);
  const x = ((1 + p.x) * take.width) / 2,
    y = ((1 - p.y) * take.height) / 2;

  // Follow five *fixed* vertices at the centre of the free edge relative
  // to the rib cage. This avoids switching vertices as the cowl tilts.
  const mesh = actor.garment.mesh;
  const local = actor.chest.clone().invert().multiply(mesh.matrixWorld);
  const lip = p.clone().setScalar(0);
  for (let col = 35; col <= 39; col++) {
    lip.add(mesh.getVertexPosition(col * (rows + 1), p).applyMatrix4(local));
  }
  lip.divideScalar(5);
  // Project that same material point even if the fold hides it. The
  // visible opening in a compressed video can have a different outline.
  const projected = lip.clone().applyMatrix4(actor.chest).project(camera);
  const cowlX = ((1 + projected.x) * take.width) / 2;
  const cowlY = ((1 - projected.y) * take.height) / 2;
  const offsets = (axis) => actor.body.control.map((side) => 1000 * side[n3 + axis]);
  data.push([i, i / takeFps, x, y, ...offsets(1), ...offsets(2), lip.y, lip.z, cowlX, cowlY]);
}
actor.dispose();
const content = [header, ...data.map(csv)].join("\n") + "\n";
if (check) {
  const file = new URL("../assets/demos/counter.csv", import.meta.url);
  const [name, ...ref] = (await readFile(file, "utf8")).trim().split(/\r?\n/);
  if (name !== header || ref.length !== data.length) throw Error("Counter CSV layout changed");
  ref.forEach((line, i) => {
    const expected = line.split(",").map((cell) => (cell.trim() ? Number(cell) : NaN));
    if (
      expected.length !== data[i].length ||
      !expected.every((v, j) => Math.abs(v - data[i][j]) < 0.0001)
    )
      throw Error("Different Counter data at frame " + i);
  });
  console.error(data.length + " frames match the CSV. No sampled triangle crossings.");
}
if (process.argv.includes("--summary")) {
  const labels = header.split(",");
  for (let j = 2; j < labels.length; j++) {
    const values = data.map((row) => row[j]);
    console.log(labels[j], (Math.max(...values) - Math.min(...values)).toFixed(3));
  }
  console.log(
    "Rightmost towel frames",
    data
      .filter(([i, , x]) => i > 0 && i + 1 < data.length && x > data[i - 1][2] && x >= data[i + 1][2])
      .map((row) => row[0]),
  );
} else if (!check) process.stdout.write(content);
