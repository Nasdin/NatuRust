// The depth buffer misses surfaces behind the camera-facing layer. Approximate
// their share of the sky with a chain of spheres inside the posed skeleton.
// Each centre is in the same millimetre bind frame as the skin coordinates.
import { Vector3, Vector4 } from "three";

const volumes = [
  ["Head", 3, 1557, -7, 89],
  ["Head", 3, 1493, 48, 56],
  ["neck", 1, 1395, 2, 44],
  ["Spine", 0, 1287, -8, 87],
  ["Spine01", 0, 1161, 4, 93],
  ["Spine02", 0, 1030, 0, 88],
  ["Hips", 0, 899, -15, 111],
];
for (const [side, sign] of [
  ["Left", 1],
  ["Right", -1],
]) {
  for (const [bone, x, y, z, radius] of [
    ["Shoulder", 112, 1284, -7, 59],
    ["Arm", 182, 1285, -23, 44],
    ["Arm", 217, 1194, -32, 39],
    ["ForeArm", 268, 1080, -20, 34],
    ["ForeArm", 321, 1004, 2, 28],
    ["Hand", 394, 853, 42, 29],
    ["UpLeg", 91, 789, 1, 78],
    ["UpLeg", 103, 661, 12, 67],
    ["Leg", 114, 503, 12, 51],
    ["Leg", 123, 357, -22, 48],
    ["Leg", 132, 207, -27, 32],
    ["Foot", 148, 58, 38, 42],
  ])
    volumes.push([side + bone, x * sign, y, z, radius]);
}

export class SkyVisibility {
  constructor(mesh) {
    const { skeleton, bindMatrix } = mesh;
    this.centres = volumes.map(([name, x, y, z, r]) => {
      const bone = skeleton.getBoneByName(name);
      const origin = new Vector3(x, y, z)
        .multiplyScalar(0.001)
        .applyMatrix4(bindMatrix)
        .applyMatrix4(skeleton.boneInverses[skeleton.bones.indexOf(bone)]);
      return { bone, origin, view: new Vector4(0, 0, 0, r) };
    });
    this.uniform = { value: this.centres.map((c) => c.view) };
    this.point = new Vector3();
  }

  update(camera) {
    const p = this.point;
    for (const { bone, origin, view } of this.centres) {
      p.copy(origin).applyMatrix4(bone.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      view.set(p.x, p.y, p.z, view.w);
    }
  }
}

export const skyVisibility = `
uniform vec4 nrBlocker[${volumes.length}];
vec4 nrObstruction(vec3 point, vec3 normal) {
  vec4 result=vec4(0.);
  for (int i=0; i<${volumes.length}; i++){
    vec3 d=nrBlocker[i].xyz-point;
    float r=nrBlocker[i].w;
    float inv=inversesqrt(max(dot(d,d),1.));
    vec3 direction=d*inv;
    // Projected solid angle times the foreshortening of the receiving
    // patch. Fade at the horizon and over distances beyond three radii.
    float radius=min(1.,r*inv);
    float cosine=dot(direction,normal);
    float area=radius*radius*smoothstep(.14,.39,radius);
    float visible=max(0.,cosine+.28*radius);
    result+=vec4(direction,1.)*area*visible*visible/(visible+.48*radius+.001);
  }
  return result;
}
`;
