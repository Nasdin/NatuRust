// The camera receives linear light. Keep labels, the physical mesh and
// measurement overlays out of both the lens and the exposure transform.
import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearMipmapLinearFilter,
  NoBlending,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { lights, lightFor } from "./lighting.js";

export function captureSize(width, height) {
  // Bound the colour/depth targets when the viewer is expanded on a
  // high-DPI monitor. Never downsample the mesh or the picking surface.
  const scale = Math.min(1, 2560 / Math.max(width, height), Math.sqrt(2457600 / (width * height)));
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
}

// Focus follows the posed skull, not a pixel under the cursor. A table
// close-up shares focus between the eyes and the front of the moving dress.
export function focusDistance(camera, actor, frame, target = new Vector3()) {
  const eye = -target
    .set(0.003, 1.536, 0.096)
    .applyMatrix4(actor.headBind)
    .applyMatrix4(actor.head.matrixWorld)
    .applyMatrix4(camera.matrixWorldInverse).z;
  const torso = -target.set(0, 0, 132).applyMatrix4(actor.chest).applyMatrix4(camera.matrixWorldInverse)
    .z;
  const distance = frame === "face" ? eye : frame === "beauty" ? eye * 0.62 + torso * 0.38 : torso;
  return Math.max(camera.near, Math.min(camera.far, distance));
}

const cameraShader = `
varying vec2 vUv;
uniform sampler2D image;
uniform sampler2D depth;
uniform vec4 optics;
uniform float pixelPitch;
uniform vec3 wall;
uniform vec3 spill;
uniform vec3 source;
uniform vec2 resolution;
uniform float sceneType;
uniform float exposure;
uniform float finish;

float nrLuma(vec3 light) { return dot(light,vec3(.2126,.7152,.0722)); }

// An out-of-focus studio sweep. A window or a low sun throws a pattern on
// the opposite wall. The softbox lights the sweep with a broad ellipse.
vec3 room(vec2 uv) {
  vec2 p=uv*2.-1.;
  p.x*=clamp(resolution.x/resolution.y,.83,1.8);
  vec2 centre=vec2(-.62*source.x,.26-.29*source.y);
  vec2 q=p-centre;
  float pool=exp(-dot(q,q)*.92);
  float fall=1.-.33*smoothstep(.25,1.68,length(p));
  if(sceneType==1.) return wall*fall+spill*(.021+.53*pool);
  float x=q.x+.38*q.y*source.x;
  float height=1.-smoothstep(.53,1.17,abs(q.y-.53));
  float pane=1.-smoothstep(.3,1.22,abs(x));
  float gap=1.-smoothstep(.02,.22,abs(x-.27));
  float pattern=height*pane*(1.-.25*gap);
  if(sceneType==2.) {
    float band=smoothstep(-.36,.46,q.y-.3*x*source.x);
    pattern=band*exp(-.74*x*x)*(.45+.33*height);
  }
  float power=.44+.56*smoothstep(-.55,.42,source.z);
  return wall*fall+spill*(.017+power*(.18*pool+.235*pattern));
}
float distanceMM(vec2 uv) {
  float d=texture2D(depth,uv).x;
  if(optics.w==0.)return mix(optics.x,optics.y,d);
  return optics.x*optics.y/(optics.y+(optics.x-optics.y)*d);
}
// Approximate short range visibility from opposing depth samples.
// A planar slope cancels. A cuff, cord or folded edge shades only
// the neighbouring surface on its recessed side. Drop distant samples
// at silhouettes, and keep the radius physical as the camera zooms.
float foldVisibility(vec2 uv) {
  float z=distanceMM(uv);
  float mm=pixelPitch*(optics.w==0.?1.:z);
  vec2 dir=vec2(.971,.239);
  float sum=0.;
  for(int i=0;i<7;i++){
    float r=max(mm*1.36,1.9+float(i)*1.68);
    vec2 offset=(r/mm)*dir/resolution;
    vec2 dz=z-vec2(distanceMM(uv+offset),distanceMM(uv-offset));
    vec2 angle=dz*inversesqrt(dz*dz+r*r);
    angle*=1.-smoothstep(vec2(2.5*r+3.),vec2(6.*r+12.),abs(dz));
    sum+=clamp(angle.x+angle.y-.105,0.,1.);
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return max(.48,1.-.083*sum);
}
vec3 defocus(vec2 uv,vec3 rgb) {
  if(optics.w<=0.)return rgb;
  float z=distanceMM(uv);
  // Project the aperture onto the focus plane. The last uniform is its
  // radius in pixels. Keep a small in-focus zone around the eyes.
  float radius=min(3.25,max(0.,abs(optics.z/z-1.)*optics.w-.24));
  if(radius<.38)return rgb;
  vec2 dir=vec2(.8944,.4472);
  vec3 sum=rgb;
  float weights=1.;
  for(int i=0;i<8;i++) {
    vec2 p=uv+dir*(radius/resolution)*(i<4?.538:.91);
    vec4 tap=textureLod(image,p,0.);
    float dz=abs(distanceMM(p)-z);
    float weight=smoothstep(.55,1.,tap.a)*(1.-smoothstep(25.,85.,dz));
    sum+=tap.rgb*weight;
    weights+=weight;
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return mix(rgb,sum/weights,smoothstep(.38,.92,radius));
}
vec3 lensGlow(vec2 uv) {
  // Downsampled radiance carries the shoulder of a bright reflection
  // just beyond its boundary, independently of the skin diffusion pass.
  vec3 local=textureLod(image,uv,2.25).rgb;
  vec3 broad=textureLod(image,uv,4.35).rgb;
  return .044*local*smoothstep(.49,1.36,nrLuma(local))+
    vec3(.036,.024,.019)*broad*smoothstep(.39,.98,nrLuma(broad));
}
vec3 response(vec3 rgb) {
  // Gentle toe and continuous highlight roll-off. Keep middle grey nearly
  // fixed, with a unit derivative at the start of the shoulder.
  rgb*=mix(.89,1.035,smoothstep(.013,.367,nrLuma(rgb)));
  vec3 high=max(vec3(0.),rgb-.48);
  return min(rgb,vec3(.48))+.52*(1.-exp(high*(-1./.52)));
}
void main() {
  vec4 colour=textureLod(image,vUv,0.);
  vec3 rgb=colour.rgb;
  if(finish>.5&&colour.a>.99)rgb=defocus(vUv,rgb)*foldVisibility(vUv);
  // MSAA resolves a premultiplied silhouette against transparent black.
  rgb+=room(vUv)*(1.-colour.a);
  if(finish>.5) {
    vec2 ray=vUv-.5;
    float falloff=1.-.27*smoothstep(.07,.56,dot(ray,ray));
    rgb=(rgb+lensGlow(vUv))*falloff;
  }
  rgb=max(vec3(0.),rgb*exposure);
  if(finish>.5)rgb=response(rgb);
  gl_FragColor=vec4(rgb,1.);
  #include <colorspace_fragment>
  // A fixed sub-code-value dither keeps smooth gradients from banding.
  // Its seed never advances on a held pose or a repeated export frame.
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  gl_FragColor.rgb+=((noise-.5)*finish*1.35)/255.;
}`;

function targetOptions(renderer, width, height) {
  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  const gl = renderer.getContext();
  const supports = (format) =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.includes(4);
  const samples =
    width * height <= 1650000 && supports(hdr ? gl.RGBA16F : gl.RGBA8) && supports(gl.DEPTH_COMPONENT24)
      ? 4
      : 0;
  return {
    samples,
    type: hdr ? HalfFloatType : UnsignedByteType,
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: true,
    depthTexture: new DepthTexture(width, height),
  };
}

export class StudioCamera {
  // Only offline masters opt in. Keep the realtime viewport and mobile
  // captures within the normal colour and depth buffer budget.
  nativeResolution = false;
  viewport = new Vector4();
  focus = new Vector3();
  uniforms = {
    image: { value: null },
    depth: { value: null },
    optics: { value: new Vector4() },
    pixelPitch: { value: 1 },
    resolution: { value: new Vector2() },
    wall: { value: new Color() },
    spill: { value: new Color() },
    source: { value: new Vector3() },
    exposure: { value: 1 },
    finish: { value: 1 },
    sceneType: { value: 0 },
  };
  quad = new FullScreenQuad(
    new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
      fragmentShader: cameraShader,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      toneMapped: false,
    }),
  );

  direction(position, target) {
    this.uniforms.source.value.subVectors(position, target).normalize();
  }

  render(renderer, scene, camera, actor, settings) {
    const { z, w } = renderer.getCurrentViewport(this.viewport);
    const [width, height] = this.nativeResolution ? [z, w] : captureSize(z, w);
    if (!this.target || this.target.width !== width || this.target.height !== height) {
      this.target?.dispose();
      this.target = new WebGLRenderTarget(width, height, targetOptions(renderer, width, height));
    }
    const rig = lightFor(settings.lightRig);
    const u = this.uniforms;
    u.wall.value.setHex(rig.wall);
    u.spill.value.setHex(rig.spill);
    u.sceneType.value = rig === lights.softbox ? 1 : rig === lights.sunset ? 2 : 0;
    const focus = focusDistance(camera, actor, settings.frame, this.focus);
    const aperture = settings.frame === "face" ? 4.5 : 2.85;
    const pupil = camera.isPerspectiveCamera
      ? (aperture * camera.projectionMatrix.elements[5] * height * 0.5) / focus
      : 0;
    u.optics.value.set(camera.near, camera.far, focus, pupil);
    u.pixelPitch.value = 2 / (height * camera.projectionMatrix.elements[5]);
    u.exposure.value = 2 ** (settings.exposure ?? 0);
    u.finish.value = settings.lens === false ? 0 : 1;
    u.resolution.value.set(width, height);
    const previous = renderer.getRenderTarget();
    const savedAlpha = renderer.getClearAlpha();
    const savedBackground = scene.background;
    // Keep both the SSS sampling viewport and the final pass local to
    // this panel. Three restores the caller's scissor on return to canvas.
    try {
      scene.background = null;
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(this.target);
      actor.diffusion.render(renderer, scene, camera, actor.uniforms.nrScatter.value > 0);
    } finally {
      renderer.setRenderTarget(previous);
      scene.background = savedBackground;
      renderer.setClearAlpha(savedAlpha);
    }
    u.image.value = this.target.texture;
    u.depth.value = this.target.depthTexture;
    this.quad.render(renderer);
  }

  dispose() {
    this.target?.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}
