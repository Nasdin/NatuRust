// Ambient contact uses real posed surface points. A short range keeps it
// separate from the key light's long shadow; lifted limbs fade out naturally.
import { Vector3 } from "three";

// Heel, ball, toe and three palm landmarks per side in the CC0 bind frame, mm.
const landmarks = [-1, 1].flatMap((side) =>
  [
    [148, 6, -54],
    [160, 3, 69],
    [side < 0 ? 137 : 130, 21, 150],
    [377, 882, 20],
    [378, 851, 60],
    [404, 743, 60],
  ].map(([x, y, z]) => new Vector3(side * x, y, z)),
);

function nearest(bind) {
  const point = new Vector3();
  const dist = landmarks.map(() => Infinity);
  const indices = landmarks.map(() => 0);
  for (let i = 0; i < bind.count; i++) {
    const y = bind.getY(i);
    if (y > 950 || (y > 50 && y < 690)) continue;
    point.fromBufferAttribute(bind, i);
    const start = (point.x < 0 ? 0 : 6) + (y > 50 ? 3 : 0);
    for (let j = start; j < start + 3; j++) {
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
        "varying vec3 nrReceiver;\nuniform vec3 nrContacts[12];\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        float shade=0.;
        for(int i=0; i<12; i++){
          vec3 delta=nrContacts[i]-nrReceiver;
          float d=dot(delta,delta);
          shade+=.56*exp2(-d/1360.)+.21*exp2(-d/6500.);
        }
        outgoingLight*=max(.30,exp2(-1.54*shade));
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
