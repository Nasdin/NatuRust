// Short-range skin transport in view space. The first pass writes only
// diffuse skin light to the marked pixels. Shading in the final pass keeps
// specular reflections, lashes, makeup and fabric sharp at native resolution.
import {
  DepthTexture,
  HalfFloatType,
  NearestFilter,
  UnsignedByteType,
  Vector4,
  WebGLRenderTarget,
} from "three";

export class Diffusion {
  uniforms = {
    nrPass: { value: 0 },
    nrEnergy: { value: null },
    nrDepth: { value: null },
    nrViewport: { value: new Vector4() },
    nrLens: { value: new Vector4() },
  };
  render(renderer, scene, camera, enabled) {
    const u = this.uniforms;
    const viewport = renderer.getCurrentViewport(u.nrViewport.value);
    if (!enabled || viewport.w < 240) {
      renderer.render(scene, camera);
      return;
    }
    // Reduce bandwidth on high-DPI screens. The light field is smoother
    // than the surface, and reused by every skin pixel in this viewport.
    const scale = Math.min(0.68, 720 / viewport.w, 1024 / viewport.z);
    const w = Math.max(1, Math.ceil(viewport.z * scale)),
      h = Math.max(1, Math.ceil(viewport.w * scale));
    if (!this.target) {
      this.target = new WebGLRenderTarget(w, h, {
        // Preserve light above unit intensity until the surface reflection
        // and exposure are applied. Retain the byte target on modest GPUs.
        type: renderer.extensions.has("EXT_color_buffer_float") ? HalfFloatType : UnsignedByteType,
        depthTexture: new DepthTexture(w, h),
        minFilter: NearestFilter,
        magFilter: NearestFilter,
      });
    }
    this.target.setSize(w, h);
    u.nrLens.value.set(
      camera.near,
      camera.far,
      camera.projectionMatrix.elements[5] * 0.5,
      camera.isPerspectiveCamera ? 1 : 0,
    );
    const previous = renderer.getRenderTarget();
    try {
      u.nrPass.value = 1;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(previous);
      u.nrEnergy.value = this.target.texture;
      u.nrDepth.value = this.target.depthTexture;
      u.nrPass.value = 2;
      renderer.render(scene, camera);
    } finally {
      // Do not sample a target while drawing into it on the next frame.
      u.nrEnergy.value = u.nrDepth.value = null;
      u.nrPass.value = 0;
      if (renderer.getRenderTarget() !== previous) renderer.setRenderTarget(previous);
    }
  }
  dispose() {
    this.target?.dispose();
  }
}

export const transport = `
uniform float nrPass;
uniform sampler2D nrEnergy;
uniform sampler2D nrDepth;
uniform vec4 nrLens;
uniform vec4 nrViewport;

float nrDistance(float d) {
  float n=nrLens.x, f=nrLens.y;
  return nrLens.w>.5 ? n*f/(f+(n-f)*d) : n+(f-n)*d;
}
vec3 nrDiffuseLight(vec3 here, float z, vec3 normal,float head) {
  vec2 uv=(gl_FragCoord.xy-nrViewport.xy)/nrViewport.zw;
  vec2 stepUV=nrLens.z*vec2(nrViewport.w/nrViewport.z,1.)/mix(1.,max(z,.01),nrLens.w);
  // Three diffusion scales in scene millimetres. Red light travels
  // further. Reject silhouettes, non-skin fragments and depth breaks.
  vec3 total=vec3(.24,.40,.53);
  vec3 flux=total*here;
  vec2 dir=vec2(1.,0.);
  float occlusion=0.;
  for(int i=0;i<24;i++) {
    float radius=i<6?1.48:i<12?4.38:i<18?10.2:23.6;
    vec3 weight=(i<6?vec3(.32,.39,.34):i<12?vec3(.29,.16,.108):i<18?vec3(.15,.05,.022):vec3(0.))/6.;
    vec2 probe=uv+dir*stepUV*radius;
    vec4 hit=texture2D(nrEnergy,probe);
    float dz=nrDistance(texture2D(nrDepth,probe).r)-z;
    float delta=dz/(2.6+radius*1.22);
    float visible=1.-smoothstep(.52,1.52,abs(delta));
    if(any(lessThan(probe,vec2(0.)))||any(greaterThan(probe,vec2(1.))))visible=0.;
    else {
      // A close surface can occlude incident light without contributing
      // any of its own pigment. Project the offset back into eye space.
      vec2 xy=dir*radius+(probe-.5)*nrLens.w*dz/(stepUV*z);
      vec3 diff=vec3(xy,-dz);
      float len=max(length(diff),.01);
      float facing=max(0.,dot(diff,normal)/len-.14);
      if(i>=6)occlusion+=facing*(1.-smoothstep(21.,97.,len));
      // Opaque cloth near the receiving surface blocks the surrounding
      // light. Let a moving strap lift away, and ignore distant foreground
      // silhouettes and the wet eye mask in the diffusion buffer.
      float contact=(1.-head)*smoothstep(.82,.986,hit.a)*(1.-smoothstep(3.,14.,len));
      occlusion+=contact*smoothstep(.11,.59,facing)*.62;
    }
    weight*=visible*(1.-hit.a);
    flux+=weight*hit.rgb;
    total+=weight;
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return (flux/total)*exp(-occlusion*vec3(.102,.134,.15));
}
`;
