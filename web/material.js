import { Color, Matrix3, Vector3 } from "three";
import { contactLight } from "./glass.js";
import { skinField, skinSlopes } from "./dermis.js";
import { skyVisibility } from "./occlusion.js";
import { relief, skinFunctions, skinColour, skinNormal, skinLight } from "./skin.js";

// Both shader stages use the same varying declarations. The fitted
// axes and colour masks stay in material space. The fourth component
// of the posed diffuse field carries the signed area change.
const surface = `
  uniform float nrForm;
  uniform mat4 nrPane;
  uniform float nrNet;
  uniform sampler2D nrField;
  uniform float nrDetail;
  varying vec3 nrBlend;
  varying vec4 nrZonesV;
  varying float nrTravel;
  varying vec4 nrSoft;
  varying vec4 nrBlocked;
  varying vec2 nrCut;
  varying vec4 nrBody;
  varying vec3 nrSurface;
`;

// The base uses a continuous torso. Clothing, the inspection grid and the
// two anchored strips are independent layers in resting body coordinates.
export function clothing(material, tint, lighting) {
  const uniforms = {
    ...lighting,
    nrField: { value: skinField() },
    nrSlopes: { value: skinSlopes() },
    nrDetail: { value: 1 },
    nrScatter: { value: 1 },
    nrSourceSize: { value: 0.009 },
    nrCeiling: { value: new Color() },
    nrFloor: { value: new Color() },
    nrFabric: { value: tint },
    nrStyle: { value: 0 },
    nrPlane: { value: 0 },
    nrForm: { value: 0 },
    nrNet: { value: 0 },
    nrTip: { value: new Vector3() },
    nrSkull: { value: new Matrix3() },
    nrLid: { value: 0 },
    nrLookDown: { value: 0 },
    nrLookSide: { value: 0 },
    nrMouth: { value: 0 },
    nrSmile: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      surface +
      skyVisibility +
      `
      attribute vec3 nrAxis;
      attribute vec4 nrZones;
      attribute vec3 nrRest;
      attribute vec4 nrDiffuse;
      attribute vec4 nrBind;
      attribute vec2 nrLining;
      ` +
      shader.vertexShader
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          nrBlocked=vec4(0.);
          if(nrForm<.5 && nrNet<.5) nrBlocked=nrObstruction(mvPosition.xyz,nrSoft.xyz);`,
        )
        // The CPU already accumulated these directions from posed triangles.
        .replace(
          "#include <skinnormal_vertex>",
          "nrSoft=vec4(normalize(normalMatrix*nrDiffuse.xyz),nrDiffuse.w);",
        )
        .replace(
          "#include <begin_vertex>",
          `
          #include <begin_vertex>
          nrTravel=1000.*length(position-nrRest);
          nrBody=nrBind;
          nrCut=nrLining;
          nrBlend=nrAxis;
          nrZonesV=nrZones;
          nrSurface=position*1000.;
          ` + relief,
        );
    shader.fragmentShader =
      surface +
      `
      uniform vec3 nrFabric;
      uniform float nrStyle;
      uniform vec3 nrTip;
      uniform float nrLid;
      uniform float nrSmile;
      ` +
      skinFunctions +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        #include <map_fragment>
        float a = abs(nrBody.x);
        float h = nrBody.y;
        float f = nrBody.z;
        float trunk = smoothstep(.1,.43,nrBody.w);
        float skin=0.;
        float rib=1.+.012*sin(h*2.)+.025*cos((nrBody.x+f)*1.7);
        float coverage=0.;
        float tape = 0.;
        float nrWetness=0., nrRoughness=.6,nrHead=0.,nrRelief=0.,nrFuzz=1.;
        vec3 nrSlope=vec3(0.);
        vec3 nrFinishParams=vec3(.26,.25,0.);
        float occlusion=0., groove=0., nrWater=0.;
        vec4 nrEye=vec4(0.);
        vec3 dye = nrFabric;
        if(nrForm>.5) {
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
          if(f>72. && trunk>.5 && nrForm<1.5) {
            vec2 patchUV=vec2((atan(a,f+8.)-nrTip.x)*nrTip.z,h-nrTip.y);
            float d = length(patchUV*vec2(1.,1.04));
            float fired = (1.-smoothstep(15.5,18.,d))*.67 + (1.-smoothstep(4.,6.,d))*.31;
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.31,.083,.062),fired);
          } else if(f>72. && trunk>.5) {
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
        } else {
          bool sports=nrStyle<.5;
          bool satin=abs(nrStyle-2.)<.5;
          // The dress is a separate, double-sided sheet. Never paint
          // a second neckline or a tape patch onto the torso underneath.
          if(!satin){
            float collar=nrCut.x-3.;
            float bodice=smoothstep(nrCut.y,nrCut.y+1.5,h)*(1.-smoothstep(collar-1.,collar+1.,h));
            coverage=bodice*smoothstep(.72,.95,nrBody.w)*smoothstep(948.,954.,h);
          }
          vec3 cloth=nrFabric*rib;
          if(sports) cloth*=1.-.32*(1.-smoothstep(1112.,1121.,h));
          ${skinColour}
        }
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        ${skinLight}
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
          if(nrNet>2.5){
            // Invert (A - A0) / (A + A0) to display relative area
            // change. A rotated, undeformed patch must remain neutral.
            float ratio=2.*nrSoft.w/max(1.-nrSoft.w,.00001);
            vec3 tip=ratio<0.?vec3(.014,.565,.956):vec3(.999,.216,.08);
            vec3 area=mix(vec3(.059,.095,.175),tip,clamp(abs(ratio)/.30,0.,1.));
            outgoingLight=area*(.62+.46*sky)+.027*grid+.089*edge;
          }else if(nrNet>1.5){
            // Measured before skeletal rotation, in millimetres.
            float d=nrTravel;
            vec3 heat=mix(vec3(.012,.054,.112),vec3(.01,.52,.62),clamp(d/4.,0.,1.));
            heat=mix(heat,vec3(.99,.72,.15),clamp((d-4.)/8.,0.,1.));
            heat=mix(heat,vec3(.98,.1,.046),clamp((d-12.)/20.,0.,1.));
            outgoingLight=heat*(.52+.58*sky)+.036*grid+.15*edge;
          }
        }
        ${contactLight("nrNet", "4.")}
        #include <opaque_fragment>
      `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        vec3 baseNormal=normal;
        ${skinNormal}
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        #include <metalnessmap_fragment>
        metalnessFactor=0.;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        roughnessFactor=nrForm>.5 ? .68 : mix(mix(.76,nrRoughness,skin),nrStyle>1.5 ? .39:.65,coverage);
      `,
        );
  };
  return uniforms;
}
