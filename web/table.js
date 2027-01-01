import { Group, Mesh, MeshStandardMaterial } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Retarget the canonical 285 + 250 mm arm chains to this slightly shorter
// skeleton. Raising the top 62 mm keeps both wrists within reach throughout
// the stroke. X and Z follow the Rust paths without scaling or time warps.
export const tableY = -275;
const clothHeight = 12;
export function countertopWrist(path, sign) {
  const [x, , z] = path.hands[sign > 0 ? 1 : 0];
  return [x, tableY + (sign > 0 ? 19 : 28 + clothHeight), z];
}

function block(parent, size, center, color, corner, roughness = 0.6) {
  const shape = new RoundedBoxGeometry(...size, 3, corner);
  const box = new Mesh(shape, new MeshStandardMaterial({ color, roughness }));
  box.position.set(...center);
  parent.add(box);
  return box;
}

export class Table {
  constructor() {
    this.group = new Group();
    this.group.visible = false;
    const height = 1193 + tableY;
    block(this.group, [1040, 41, 516], [0, tableY - 20.5, 430], 0x8c5533, 9, 0.37);
    block(this.group, [1018, 24, 494], [0, tableY - 49, 430], 0x402a22, 5);
    for (const x of [-456, 456])
      for (const z of [233, 627]) {
        block(this.group, [41, height - 60, 41], [x, tableY - (height + 60) / 2, z], 0x302923, 5);
      }
    this.cloth = new Group();
    this.group.add(this.cloth);
    for (let i = 0; i < 2; ++i) {
      block(this.cloth, [174 - 4 * i, 6, 205 - i * 4], [2 * i, 3 + 6 * i, -2 * i], 0xffead5, 2.9, 0.9);
    }
    this.cloth.position.y = tableY;
    this.cloth.rotation.y = 0.11;
  }

  follow(path) {
    const [x, , z] = countertopWrist(path, -1);
    this.cloth.position.x = x + 10;
    this.cloth.position.z = z + 67;
  }
}
