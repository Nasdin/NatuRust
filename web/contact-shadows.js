// Ambient contact uses real posed surface points. A short range keeps it
// separate from the key light's long shadow; lifted limbs fade out naturally.
import { Vector3 } from "three";

// Heel, ball, toe and three palm landmarks per side in the CC0 bind frame, mm.
const anchors = [-1, 1].flatMap((side) =>
  [
    [148, 6, -54],
    [160, 3, 69],
    [side < 0 ? 137 : 130, 21, 150],
    [377, 882, 20],
    [378, 851, 60],
    [404, 743, 60],
  ].map(([x, y, z]) => new Vector3(side * x, y, z)),
);
// Each fingertip has its own contact patch. These are material points on
// the pads, so the position used for shading follows the Rust finger fit.
const pads = [
  [-391.8, 784.3, 94.3],
  [-408.7, 755.8, 70.6],
  [-407.7, 745.9, 50.8],
  [-409.8, 759.8, 36],
  [-408.8, 769.1, 25.4],
  [389.8, 789.1, 88.2],
  [405.7, 753.9, 71],
  [408.3, 745.6, 53.6],
  [412.3, 758.9, 40.2],
  [409.9, 770, 22.6],
];
const landmarks = anchors.concat(pads.map((p) => new Vector3(...p)));

function nearest(bind) {
  const point = new Vector3();
  const dist = landmarks.map(() => Infinity);
  const indices = landmarks.map(() => 0);
  for (let i = 0; i < bind.count; i++) {
    const y = bind.getY(i);
    if (y > 950 || (y > 50 && y < 690)) continue;
    point.fromBufferAttribute(bind, i);
    for (let j = 0; j < landmarks.length; j++) {
      const d = point.distanceToSquared(landmarks[j]);
      if (d < dist[j]) {
        dist[j] = d;
        indices[j] = i;
      }
    }
  }
  return indices;
}

export function contactShadows(ground, mesh) {
  const indices = nearest(mesh.geometry.attributes.nrBind);
  const positions = landmarks.map(() => new Vector3());
  const patch = ({ material }) => {
    const original = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-contact";
    material.onBeforeCompile = function (shader, renderer) {
      original.call(this, shader, renderer);
      shader.uniforms.nrContacts = { value: positions };
      shader.vertexShader =
        "varying vec3 nrReceiver;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nnrReceiver=(modelMatrix * vec4(position,1.)).xyz;",
        );
      shader.fragmentShader =
        `varying vec3 nrReceiver;\nuniform vec3 nrContacts[${landmarks.length}];\n` +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        float shade=0.;
        for(int i=0; i<${landmarks.length}; i++){
          vec3 delta=nrContacts[i]-nrReceiver;
          float d=dot(delta,delta);
          if(i<${anchors.length})shade+=.56*exp2(-d/1360.)+.21*exp2(-d/6500.);
          else shade+=1.05*exp2(-d/175.)+.296*exp2(-d/612.);
        }
        outgoingLight*=max(.085,exp2(-1.54*shade));
        #include <opaque_fragment>`,
        );
    };
  };
  patch(ground.side);
  patch(ground.table.top);
  ground.table.cloth.children.forEach(patch);
  return () => {
    if (!ground.group.visible) return;
    indices.forEach((id, i) => mesh.getVertexPosition(id, positions[i]).applyMatrix4(mesh.matrixWorld));
  };
}
