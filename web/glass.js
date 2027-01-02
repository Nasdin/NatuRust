import { Box3, Matrix4, Mesh, Raycaster, ShaderMaterial, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Millimetres in the moving thorax frame. The solver reports the INNER
// surface. Put the entire thickness of the visible sheet outside it.
const thickness = 7;
const width = 390,
  height = 234;
// In view space measure the actual distance to the inner face. A little
// loss of reflection at contact makes a flat patch readable head-on.
// Keep the diagnostic colours of the motion maps unchanged.
export function contactLight(layer, lining) {
  return `
    if(nrPane[3][3]>.5 && ${layer}<1.5){
      vec3 p=(nrPane*vec4(-vViewPosition,1.)).xyz;
      vec2 outside=max(abs(p.xy)-vec2(${width / 2}.,${height / 2}.),0.);
      float gap=abs(p.z+${thickness / 2}+(${lining}));
      float dist=length(vec3(outside,gap));
      float pressed=1.-smoothstep(.85,3.5,dist);
      float edge=1.-smoothstep(.12,1.25,abs(dist-2.4));
      outgoingLight*=1.-pressed*.23;
      outgoingLight+=vec3(.016,.025,.024)*edge;
    }`;
}
function glassMaterial(pass) {
  return new ShaderMaterial({
    uniforms: { nrPass: pass },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 vLocal, vNormalGlass, vEye;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vLocal=position;
        vNormalGlass=normalMatrix*normal;
        vEye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform float nrPass;
      varying vec3 vLocal, vNormalGlass, vEye;
      void main(){
        // Keep the glass out of the skin diffusion buffer.
        if (nrPass==1.) discard;
        vec3 n=normalize(vNormalGlass);
        vec3 v=isOrthographic ? vec3(0.,0.,1.) : normalize(vEye);
        vec3 r=reflect(-v,n);
        float fresnel=pow(1.-clamp(dot(n,v),0.,1.),4.);
        vec2 d=vec2(${width / 2}.,${height / 2}.)-abs(vLocal.xy);
        float edge=min(d.x,d.y);
        float aa=max(.45,.65*fwidth(edge));
        float bevel=1.-smoothstep(1.-aa,2.4+aa,edge);
        float lip=1.-smoothstep(.25,.52+aa,abs(edge-2.3));
        float bar=dot(r,vec3(-.86,.42,.28))+.00053*(vLocal.x-.42*vLocal.y);
        float strip=exp(-410.*bar*bar)+.52*exp(-1500.*pow(abs(bar+.09),2.));
        float rim=pow(max(dot(r,normalize(vec3(-.45,.68,.61))),0.),6.);
        vec3 tint=mix(vec3(.18,.56,.62),vec3(.68,.94,1.),strip);
        vec3 cut=mix(vec3(.022,.20,.23),vec3(.38,.93,.91),clamp(r.y*.5+.55+rim,0.,1.));
        vec3 colour=mix(tint,cut,bevel)+vec3(.61,.81,.82)*lip;
        float alpha=.056+.25*fresnel+.15*strip+.052*rim;
        gl_FragColor=vec4(colour,clamp(alpha+bevel*.61+lip*.4,0.,.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class GlassPane extends Mesh {
  constructor(pass) {
    super(new RoundedBoxGeometry(width, height, thickness, 3, 2.4), glassMaterial(pass));
    this.matrixAutoUpdate = false;
    this.localPose = new Matrix4();
    this.raycaster = new Raycaster();
    this.bounds = new Box3();
    this.visible = false;
    this.renderOrder = 4;
  }

  place(chest, pose, contact) {
    this.visible = !!pose;
    if (!pose) return;
    this.contact = contact;
    const [degrees, distance, offset, lift, halfW, halfH] = pose;
    const theta = (degrees * Math.PI) / 180;
    const s = Math.sin(theta),
      c = Math.cos(theta);
    this.sin = s;
    this.cos = c;
    this.pose = pose;
    const centre = distance + thickness / 2;
    this.localPose
      .makeRotationY(theta)
      .setPosition(s * centre + c * offset, lift, c * centre - s * offset);
    this.matrix.copy(this.parent.matrixWorld).invert().multiply(chest).multiply(this.localPose);
    this.matrixWorldNeedsUpdate = true;
    this.bounds.min.set(-halfW, -halfH, -thickness / 2);
    this.bounds.max.copy(this.bounds.min).negate();
  }

  hit(camera, x, y, tolerance, actor) {
    if (!this.visible) return false;
    const ray = this.raycaster;
    ray.setFromCamera({ x, y }, camera);
    const local = ray.ray.clone().applyMatrix4(new Matrix4().copy(this.matrixWorld).invert());
    const entry = local.intersectBox(this.bounds.clone().expandByScalar(tolerance), new Vector3());
    if (!entry || !actor) return !!entry;
    // Pay the skinned triangle cost only on pointer down. Probe the
    // visible face before accepting a grip through a back or a sleeve.
    const exact = local.intersectBox(this.bounds, new Vector3()) ?? entry;
    ray.far = exact.applyMatrix4(this.matrixWorld).distanceTo(ray.ray.origin);
    const surfaces = [actor.mesh, actor.skirt];
    actor.garment?.mesh?.traverseVisible((mesh) => {
      if (mesh.isMesh) surfaces.push(mesh);
    });
    for (const mesh of surfaces) {
      if (!mesh?.visible) continue;
      // Skinning moves the bounding sphere away from its bind pose.
      if (mesh.isSkinnedMesh) mesh.computeBoundingSphere();
      if (ray.intersectObject(mesh, false).length) return false;
    }
    return true;
  }

  // Work in the screen projection of the actual sheet (including camera
  // zoom, perspective and pose). A sheet seen edge-on has almost no
  // projected width. Use that drag axis for pressure in this case.
  projectDrag(view) {
    const camera = view.lenses.for(view.settings, view.athlete);
    const w = view.width / (view.settings.mode === "split" ? 2 : 1);
    const pixel = (x, y, z) =>
      new Vector3(x, y, z)
        .applyMatrix4(this.matrixWorld)
        .project(camera)
        .multiply(new Vector3(w / 2, -view.height / 2, 0));
    const origin = pixel(0, 0, 0);
    const horizontal = pixel(1, 0, 0).sub(origin);
    const vertical = pixel(0, 1, 0).sub(origin);
    const normal = pixel(0, 0, 1).sub(origin);
    const side =
      Math.abs(horizontal.x * vertical.y - horizontal.y * vertical.x) < 0.32 * view.scale ** 2;
    const u = side ? normal : horizontal;
    const det = u.x * vertical.y - u.y * vertical.x;
    return (dx, dy) => {
      if (Math.abs(det) < 1e-6) return { x: 0, y: 0, normal: 0 };
      const along = (dx * vertical.y - dy * vertical.x) / det;
      const y = (dy * u.x - dx * u.y) / det;
      return { x: side ? 0 : along, y, normal: side ? along : 0 };
    };
  }

  // Signed distance to the inner face, with the same quadratic runout
  // as the solver. Smooth the last few millimetres before hard contact.
  correction(x, y, depth, margin, band) {
    const u = Math.max(0, Math.abs(x) - this.bounds.max.x - margin);
    const v = Math.max(0, Math.abs(y) - this.bounds.max.y - margin);
    const hit = depth - (u * u + v * v) / 22;
    if (hit <= -band) return 0;
    return hit >= band ? hit : (hit + band) ** 2 / (4 * band);
  }

  // The skirt lives in the parent group's millimetres. Preserve its
  // shared first ring, which is already constrained with the bodice.
  constrainSkirt(position, stride) {
    const into = this.matrix.clone().invert();
    const p = new Vector3();
    for (let i = stride; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(into);
      const push = this.correction(p.x, p.y, p.z + thickness / 2 + 0.65, 18, 6);
      if (!push) continue;
      p.z -= push;
      p.applyMatrix4(this.matrix);
      position.setXYZ(i, p.x, p.y, p.z);
    }
  }

  // Landmarks transmit force into the surface. Resolve the remaining
  // penetration after skinning, including the cowl and straps, in exactly
  // the same space as the moving face. The rounded runout is in glass.rs.
  constrain(attrs, lining, trunk, band = 6, skirt = false) {
    const { position, nrBind } = attrs;
    const [, distance, offset, lift] = this.pose;
    const { sin: s, cos: c, contact } = this;
    // A coarse triangle can straddle a bevel with all three vertices
    // outside the sheet. Carry the flat constraint half a cell past it.
    const margin = trunk ? 12 : 10;
    let changed = false;
    for (let i = 0; i < position.count; i++) {
      if (trunk && (trunk[i] < 0.54 || nrBind.getY(i) < 670 || nrBind.getY(i) > 1510)) continue;
      contact.skin(attrs, i);
      const { x, y, z } = contact.p.fromBufferAttribute(position, i).applyMatrix4(contact.matrix);
      const edge = skirt ? margin + 8 * Math.max(0, 8 * attrs.uv.getY(i) - 7) : margin;
      const push = this.correction(
        c * x - s * z - offset,
        y - lift,
        s * x + c * z - distance + lining,
        edge,
        band,
      );
      if (!push) continue;
      changed = true;
      // Transform the normal displacement back to this vertex's bind
      // coordinates. Only contacting points need an inverse.
      const q = contact.matrix.invert().elements;
      position.setXYZ(
        i,
        position.getX(i) - push * (s * q[0] + c * q[8]),
        position.getY(i) - push * (s * q[1] + c * q[9]),
        position.getZ(i) - push * (s * q[2] + c * q[10]),
      );
    }
    return changed;
  }
}
