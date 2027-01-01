import { Vector3 } from "three";

// The base uses a continuous torso. Clothing, the inspection grid and the
// two anchored strips are independent layers in resting body coordinates.
export function clothing(material, tint) {
  const uniforms = {
    nrFabric: { value: tint },
    nrStyle: { value: 0 },
    nrForm: { value: 0 },
    nrNet: { value: 0 },
    nrTip: { value: new Vector3() },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "attribute vec4 nrBind; varying vec4 nrBody;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nnrBody=nrBind;");
    shader.fragmentShader =
      "varying vec4 nrBody; uniform vec3 nrFabric; uniform float nrStyle; uniform float nrForm; uniform float nrNet; uniform vec3 nrTip;\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        float a = abs(nrBody.x);
        float h = nrBody.y;
        float f = nrBody.z;
        float trunk = smoothstep(.1,.43,nrBody.w);
        float core=smoothstep(1020.,1052.,h)*(1.-smoothstep(1407.,1432.,h))*trunk;
        float skin=core;
        float rib=1.+.012*sin(h*2.)+.025*cos((nrBody.x+f)*1.7);
        float coverage=0.;
        float tape = 0.;
        vec3 dye = nrFabric;
        if(nrForm>1.5) {
          // A fired-clay study surface, with a simplified painted head
          // and graphite leggings. Only the ribbons use the fabric dye.
          vec3 clay=vec3(.59,.295,.19);
          // Quantise the head texture into a small painted palette. Keep
          // highlights in the eyes and the contrast of brows and hair.
          float tone=dot(diffuseColor.rgb,vec3(.23,.67,.10));
          vec3 painted=mix(vec3(.037,.018,.023),vec3(.135,.063,.046),smoothstep(.02,.10,tone));
          painted=mix(painted,vec3(.42,.172,.108),smoothstep(.098,.18,tone));
          painted=mix(painted,clay,smoothstep(.19,.28,tone));
          painted=mix(painted,vec3(.78,.49,.36),smoothstep(.44,.59,tone));
          float neutral=1.-smoothstep(.08,.18,abs(diffuseColor.r-diffuseColor.b));
          painted=mix(painted,vec3(.86,.77,.68),neutral*smoothstep(.20,.47,tone));
          vec3 base=mix(clay,painted,smoothstep(1390.,1440.,h));
          float waist=984.+.0012*min(a*a,26000.);
          vec3 leggings=vec3(.028,.038,.064)*(1.+.45*smoothstep(waist-26.,waist-24.,h));
          diffuseColor.rgb=mix(base,leggings,trunk*(1.-smoothstep(waist-1.,waist+1.,h)));
          if(f>72. && trunk>.5) {
            // Rest-space coordinates keep the strips attached as the mesh bends.
            vec2 uv=vec2((atan(a,f+8.)-nrTip.x)*nrTip.z,h-nrTip.y);
            vec2 p=abs(vec2(uv.x+uv.y,uv.x-uv.y))*.7071;
            float ribbon=max(max(p.x,p.y)-33.,min(p.x,p.y)-11.);
            float aa=max(fwidth(ribbon)*.6,.45);
            tape=1.-smoothstep(-aa,aa,ribbon);
            float edge=smoothstep(-2.1,-.6,ribbon);
            float overlap=1.-smoothstep(.2,1.4,abs(p.x-11.));
            dye=nrFabric*(1.12-.21*overlap-.31*edge)*rib;
            diffuseColor.rgb=mix(diffuseColor.rgb,dye,tape);
            // Pick out the narrow selvage of the darkest dye on the navy mesh.
            float dark=1.-smoothstep(.055,.12,max(max(nrFabric.r,nrFabric.g),nrFabric.b));
            dye+=dark*vec3(.14,.20,.31)*smoothstep(-3.,-1.,ribbon);
          }
        } else if(nrForm>.5) {
          diffuseColor.rgb=vec3(.115,.215,.285);
        } else {
          float sports=1.-step(.5,nrStyle);
          float fitted=step(.5,nrStyle)*(1.-step(1.5,nrStyle));
          float satin=step(1.5,nrStyle);
          float front=smoothstep(-48.,24.,f);
          float v=clamp(a/95.,0.,1.);
          float collar=mix(1214.+fitted*47.,1244.+fitted*46.,front);
          collar+=(33.+satin*25.-fitted*12.)*pow(v,2.25);
          float lateral=smoothstep(.90,1.35,atan(a,f+8.))*(1.-smoothstep(1.86,2.42,atan(a,f+8.)));
          collar=mix(collar,1189.,lateral);
          float hem=985.+sports*150.;
          float bodice=smoothstep(hem,hem+1.5,h)*(1.-smoothstep(collar-1.,collar+1.,h));
          float bandX=mix(83.,94.,front)-.025*clamp(h-1280.,0.,100.);
          float width=mix(21.,7.,satin);
          float straps=(1.-smoothstep(width-1.,width,abs(a-bandX)))*smoothstep(1219.,1245.,h);
          coverage=max(bodice,straps)*smoothstep(.72,.95,nrBody.w)*(1.-smoothstep(1408.,1422.,h));
          float seam=1.-smoothstep(.5,2.3,abs(abs(a-bandX)-width+3.));
          vec3 cloth=nrFabric*rib*(1.-seam*.28*straps);
          cloth*=1.-sports*.4*(1.-smoothstep(1140.,1146.,h));
          vec3 porcelain=vec3(.70,.385,.262);
          diffuseColor.rgb=mix(diffuseColor.rgb,porcelain,skin);
          diffuseColor.rgb=mix(diffuseColor.rgb,cloth,coverage);
        }
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        if(nrNet>.5) {
          float sky = clamp(.5+.5*dot(normal,normalize(vec3(-.28,.52,.84))),0.,1.);
          float edge = pow(1.-abs(normal.z),2.);
          vec3 net=vec3(.010,.032,.053)*sky+vec3(.013,.083,.123)*edge;
          // A continuous inspection grid in the bind pose. Triangle
          // density changes at the shoulders must not suggest a garment.
          vec3 cell=nrBody.xyz/12.;
          vec3 fw=max(fwidth(cell),vec3(.0001));
          vec3 dist=abs(fract(cell+.5)-.5)/fw;
          vec3 lines=(1.-smoothstep(.12,.9,dist))*smoothstep(.012,.05,fw)*(1.-smoothstep(.36,.86,fw));
          float grid=max(lines.x,max(lines.y,lines.z));
          net+=vec3(.055,.27,.32)*grid*(.55+.45*sky);
          outgoingLight=mix(net,dye*(.56+.58*sky),tape);
        }
        #include <opaque_fragment>
      `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        vec3 baseNormal=normal;
        #include <normal_fragment_maps>
        normal=normalize(mix(normal,baseNormal,max(skin,coverage)));
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        #include <metalnessmap_fragment>
        if(nrForm>.5 || skin>.5) metalnessFactor=0.;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=nrForm>.5 ? .68 : mix(mix(roughnessFactor,.68,skin),nrStyle>1.5 ? .39:.65,coverage);
      `,
        );
  };
  return uniforms;
}
