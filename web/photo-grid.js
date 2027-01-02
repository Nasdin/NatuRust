import {
  BufferGeometry,
  Camera,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix3,
  Mesh,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  Vector4,
} from "three";
import { panelTransform, protection, usableFit } from "./photo-fit.js";
import { releasePhoto } from "./photo-source.js";

// Match film/src/mesh/photo.rs. Rows in the solver run from bottom to top.
const cols = 49,
  rows = 41,
  stride = 8;
const size = cols * rows;

function geometry(data) {
  const geo = new BufferGeometry();
  const grid = [],
    index = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const a = row * cols + col,
        b = a + 1,
        c = a + cols,
        d = c + 1;
      grid.push(col / 3, row / 2.5);
      if (row + 1 < rows && col + 1 < cols) index.push(a, b, c, b, d, c);
    }
  geo.setIndex(index);
  geo.setAttribute("grid", new Float32BufferAttribute(grid, 2));
  geo.setAttribute("uv", new InterleavedBufferAttribute(data, 2, 0));
  geo.setAttribute("position", new InterleavedBufferAttribute(data, 3, 2)); // x, y, light gain
  geo.setAttribute("influence", new InterleavedBufferAttribute(data, 2, 5)); // weight, depth
  return geo;
}

// A static full image behind the actual projected 3D garment. The same
// transform and texture are used for both, preserving every pixel at rest.
function layer(geo, uniforms, panel) {
  const material = new ShaderMaterial({
    uniforms,
    defines: panel ? { PANEL: 1 } : {},
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
   uniform vec4 rect;
   uniform mat3 placement;
   varying vec2 source;
   #ifdef PANEL
   attribute vec2 grid;
   attribute vec2 influence;
   varying vec4 trace;
   varying float gain;
   #endif
   void main(){
     vec2 target=uv;
     source=uv;
     float depth=0.;
     #ifdef PANEL
     source=(placement*vec3(uv,1.)).xy;
     target=(placement*vec3(position.xy,1.)).xy;
     trace=vec4(grid,influence);
     gain=position.z;
     depth=-influence.y/1000.;
     #endif
     vec2 screen=rect.xy+target*rect.zw;
     gl_Position=vec4(2.*screen.x-1.,1.-2.*screen.y,depth,1.);
   }`,
    fragmentShader: `
   uniform sampler2D portrait;
   varying vec2 source;
   #ifdef PANEL
   uniform float wire;
   uniform float pixels;
   varying vec4 trace;
   varying float gain;
   #endif
   void main(){
     if(any(lessThan(source,vec2(0.)))||any(greaterThan(source,vec2(1.)))) discard;
     vec4 color=texture2D(portrait,source);
     #ifdef PANEL
     color.rgb*=gain;
     if(wire>0.){
       vec2 cell=abs(fract(trace.xy+.5)-.5)/max(fwidth(trace.xy),vec2(.0001));
       float edge=1.-smoothstep(.10,1.05*pixels,min(cell.x,cell.y));
       float node=1.-smoothstep(.60*pixels,1.36*pixels,length(cell));
       float side=smoothstep(7.6,8.4,trace.x);
       vec3 tint=mix(vec3(.33,.93,1.),vec3(1.,.62,.39),side);
       float cover=wire*smoothstep(.005,.62,trace.z);
       float line=.81*edge+.36*node;
       color.rgb=mix(color.rgb,tint*(.81+trace.w*.0013),cover*clamp(.09+line,0.,1.));
     }
     #endif
     gl_FragColor=color;
   }`,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = panel ? 1 : 0;
  return mesh;
}

export class PhotoGrid {
  constructor({ bitmap, detection, fit }) {
    this.width = bitmap.width;
    this.height = bitmap.height;
    this.texture = new Texture(bitmap);
    this.texture.flipY = false;
    this.texture.needsUpdate = true;
    this.border = protection({}, this.width, this.height);
    this.subject =
      detection.mask || detection.poses?.length ? protection(detection, this.width, this.height) : null;
    this.protect = !!this.subject;
    this.data = new InterleavedBuffer(new Float32Array(size * stride), stride).setUsage(
      DynamicDrawUsage,
    );
    this.uniforms = {
      portrait: { value: this.texture },
      wire: { value: 0 },
      pixels: { value: 1 },
      rect: { value: new Vector4() },
      placement: { value: new Matrix3() },
    };
    this.scene = new Scene();
    this.camera = new Camera();
    this.panel = layer(geometry(this.data), this.uniforms, true);
    this.scene.add(layer(new PlaneGeometry(), this.uniforms, false), this.panel);
    this.place(fit);
  }

  place(fit) {
    this.fit = fit;
    this.map = panelTransform(fit, this.width, this.height);
    const { source } = this.map;
    this.weight = this.protect ? this.subject : this.border;
    this.usable = usableFit(source, this.weight);
    const a = source(0, 0),
      b = source(1, 0),
      c = source(0, 1);
    this.uniforms.placement.value.set(b.x - a.x, c.x - a.x, a.x, b.y - a.y, c.y - a.y, a.y, 0, 0, 1);
    this.dirty = true;
  }

  update(engine, strength) {
    const api = engine.wasm;
    const { pitch, yaw } = this.fit;
    const read = (amount) => {
      const address = api.photo_project(pitch, yaw, amount);
      if (!address) throw new Error("The photo surface could not be projected.");
      return new Float32Array(api.memory.buffer, address, size * stride);
    };
    if (this.rest !== engine.rest) {
      this.coverage = api.photo_prepare();
      this.rest = engine.rest;
      this.dirty = true;
    }
    if (this.dirty) {
      const initial = read(0);
      const mask = new Float32Array(api.memory.buffer, this.coverage, size);
      for (let i = 0; i < size; i++) {
        const { x, y } = this.map.source(initial[i * stride], initial[i * stride + 1]);
        mask[i] = this.weight(x, y);
      }
      this.dirty = false;
    }
    // Do not retain typed views across growth of the WASM heap.
    this.data.array.set(read(strength));
    this.data.needsUpdate = true;
  }

  pick(u, v) {
    const buf = this.data.array;
    let best = 1.25,
      control = -1;
    for (let i = 0; i < buf.length; i += stride) {
      if (buf[i + 5] < 0.1 || buf[i + 7] < 0) continue;
      const dist = ((buf[i + 2] - u) * cols) ** 2 + ((buf[i + 3] - v) * rows) ** 2;
      if (dist < best) {
        control = buf[i + 7];
        best = dist;
      }
    }
    if (control >= 0) return { side: Math.floor(control / 19), i: control % 19, dist: 0 };
  }

  render(renderer, rect, pw, ph, mode, split) {
    this.uniforms.rect.value.set(rect.x / pw, rect.y / ph, rect.w / pw, rect.h / ph);
    this.uniforms.pixels.value = renderer.getPixelRatio();
    renderer.setScissorTest(split);
    this.panel.visible = mode !== "original";
    for (let k = 0; k < (split ? 2 : 1); k++) {
      this.uniforms.wire.value = mode === "mesh" || (split && k === 0) ? 1 : 0;
      renderer.setViewport(k * pw, 0, pw, ph);
      if (split) renderer.setScissor(k * pw, 0, pw, ph);
      renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    for (const m of this.scene.children) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.texture.dispose();
    releasePhoto(this.texture.image);
  }
}
