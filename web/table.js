import { Group, Mesh, MeshStandardMaterial } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// The Rust guide and the skinned avatar share a worktop. Apply each
// palm's thickness and the towel offset only once.
export const tableY = -304;
export const worktop = { width: 1040, depth: 516, center: 610 };
const clothHeight = 12;
export function countertopWrist(path, sign) {
  const [x, , z] = path.hands[sign > 0 ? 1 : 0];
  return [x, tableY + (sign > 0 ? 19 : 28 + clothHeight), z];
}

function block(parent, size, center, color, corner, roughness = 0.6) {
  const shape = new RoundedBoxGeometry(...size, 3, corner);
  const box = new Mesh(shape, new MeshStandardMaterial({ color, roughness }));
  box.position.set(...center);
  box.receiveShadow = true;
  parent.add(box);
  return box;
}

// Coordinates stay attached to the wood and the folded towel as the
// camera turns. Filter the grain and stitching at distant view angles.
function surface(mesh, linen) {
  const material = mesh.material;
  material.customProgramCacheKey = () => (linen ? "nr-linen" : "nr-wood");
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 nrLocal;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nnrLocal=position;",
      );
    const pattern = linen
      ? `
      float trim=abs(abs(p.x)-67.);
      float stripe=(1.-smoothstep(1.8,3.2,trim))+.74*(1.-smoothstep(.7,1.8,abs(trim-5.)));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.17,.36,.46),stripe);
      float thread=sin(2.9*p.x)*sin(2.9*p.y);
      diffuseColor.rgb*=1.+.12*thread*(1.-smoothstep(.45,1.3,span));
    `
      : `
      float band=floor((p.y+258.)/86.);
      float grain=p.y+1.83*sin(.015*p.x+.91*band)+2.63*sin(.005*p.x-.064*p.y);
      float fine=sin(grain*2.18+.68*sin(.035*p.x+grain*.093));
      float line=abs(fract((p.y+258.)/86.)-.5);
      diffuseColor.rgb*=.96+.052*sin(7.18*band)+.081*sin(.537*grain)+.041*cos(.161*grain)
        +.061*fine*(1.-smoothstep(.6,2.5,span))-.12*smoothstep(.483,.5,line);
    `;
    shader.fragmentShader =
      "varying vec3 nrLocal;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
      vec2 p=nrLocal.xz;
      float span=max(length(dFdx(p)),length(dFdy(p)));
      ${pattern}`,
      );
  };
}

export class Table {
  constructor() {
    this.group = new Group();
    this.group.visible = false;
    const height = 1193 + tableY;
    this.bench = new Group();
    this.group.add(this.bench);
    this.bench.position.z = worktop.center - 430;
    this.top = block(
      this.bench,
      [worktop.width, 41, worktop.depth],
      [0, tableY - 20.5, 430],
      0x493838,
      9,
      0.64,
    );
    surface(this.top, false);
    block(this.bench, [1018, 24, 494], [0, tableY - 49, 430], 0x402a22, 5);
    for (const x of [-456, 456])
      for (const z of [233, 627]) {
        block(this.bench, [41, height - 60, 41], [x, tableY - (height + 60) / 2, z], 0x302923, 5);
      }
    // A deep island fills the foreground of a tall video. Keep the back
    // edge and surface height identical to the table used by the arm rig.
    this.island = new Group();
    this.island.visible = false;
    this.group.add(this.island);
    const depth = 946,
      center = worktop.center + (depth - worktop.depth) / 2;
    this.islandTop = block(this.island, [1310, 38, depth], [0, tableY - 19, center], 0xdddad4, 5, 0.43);
    block(
      this.island,
      [1260, height - 38, depth - 60],
      [0, tableY - (height + 38) / 2, center],
      0x695547,
      4,
    );
    this.cloth = new Group();
    this.group.add(this.cloth);
    for (let i = 0; i < 2; ++i) {
      const fold = block(
        this.cloth,
        [174 - 4 * i, 6, 205 - i * 4],
        [2 * i, 3 + 6 * i, -2 * i],
        0xeee7d5,
        2.9,
        0.9,
      );
      fold.castShadow = true;
      fold.rotation.y = i * 0.026;
      surface(fold, true);
    }
    this.cloth.position.y = tableY;
    this.cloth.rotation.y = 0.11;
  }

  follow(path, kitchen = false) {
    this.bench.visible = !kitchen;
    this.island.visible = kitchen;
    const [x, , z] = countertopWrist(path, -1);
    this.cloth.position.x = x + 10;
    this.cloth.position.z = z + 94;
  }
}
