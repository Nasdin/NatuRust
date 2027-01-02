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
  // A thin triangle can cover an MSAA sample but miss the pixel centre.
  // Interpolate visibility at a covered point on the surface.
  centroid varying vec4 nrBlocked;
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
          if(nrNet<.5) nrBlocked=nrObstruction(mvPosition.xyz,nrSoft.xyz);`,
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
        bool sports=nrStyle<.5;
        bool satin=abs(nrStyle-2.)<.5;
        vec3 cloth=nrFabric*rib;
        // All outfits shade the same skin. In study views only the
        // small opaque covers use different material coordinates.
        if(nrForm>.5) {
          vec2 uv=vec2((atan(a,f+8.)-nrTip.x)*nrTip.z,h-nrTip.y);
          vec2 p=abs(vec2(uv.x+uv.y,uv.x-uv.y))*.7071;
          bool crossed=nrForm>1.5;
          float ribbon=max(max(p.x,p.y)-36.,min(p.x,p.y)-13.);
          float border=crossed ? ribbon : length(uv*vec2(.95,1.04))-27.;
          float aa=max(fwidth(border)*.6,.45);
          float edge=smoothstep(-2.1,-.6,border);
          float overlap=crossed ? 1.-smoothstep(.2,1.4,abs(p.x-13.)) : 0.;
          coverage=(1.-smoothstep(-aa,aa,border))*smoothstep(.56,.85,nrBody.w)*smoothstep(0.,36.,f);
          cloth=(crossed ? nrFabric*rib : vec3(.58,.49,.41))*(1.08-.21*overlap-.25*edge);
          float dark=1.-smoothstep(.055,.12,max(max(nrFabric.r,nrFabric.g),nrFabric.b));
          dye=cloth+dark*vec3(.14,.20,.31)*smoothstep(-3.,-1.,border);
          tape=coverage;
        } else if(!satin) {
          // The cowl is a separate sheet with no lining on the skin.
          float collar=nrCut.x-3.;
          float bodice=smoothstep(nrCut.y,nrCut.y+1.5,h)*(1.-smoothstep(collar-1.,collar+1.,h));
          coverage=bodice*smoothstep(.72,.95,nrBody.w)*smoothstep(948.,954.,h);
          if(sports) cloth*=1.-.32*(1.-smoothstep(1112.,1121.,h));
        }
        { ${skinColour} }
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
        roughnessFactor=mix(mix(.76,nrRoughness,skin),nrStyle>1.5 ? .39:.65,coverage);
      `,
        );
  };
  return uniforms;
}
