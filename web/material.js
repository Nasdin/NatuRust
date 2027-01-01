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
    nrLid: { value: 0 },
    nrSmile: { value: 0 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "attribute vec4 nrBind; attribute vec2 nrLining; varying vec2 nrCut; varying vec4 nrBody;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nnrBody=nrBind; nrCut=nrLining;",
      );
    shader.fragmentShader =
      "varying vec2 nrCut; varying vec4 nrBody; uniform vec3 nrFabric; uniform float nrStyle; uniform float nrForm; uniform float nrNet; uniform vec3 nrTip; uniform float nrLid; uniform float nrSmile;\n" +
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
            coverage=bodice*smoothstep(.72,.95,nrBody.w);
          }
          vec3 cloth=nrFabric*rib;
          if(sports) cloth*=1.-.32*(1.-smoothstep(1112.,1121.,h));
          vec3 porcelain=vec3(.71,.404,.313);
          float groove=exp(-.0025*a*a)*smoothstep(1110.,1159.,h)*(1.-smoothstep(1205.,1264.,h))*smoothstep(42.,70.,f);
          porcelain*=1.-.62*groove;
          if(satin) porcelain*=1.-.24*(1.-smoothstep(1183.,1244.,h))*smoothstep(30.,86.,f);
          float throat=exp(-.00013*a*a)*smoothstep(1305.,1365.,h)*smoothstep(-15.,28.,f);
          porcelain*=1.-.19*throat;
          diffuseColor.rgb=mix(diffuseColor.rgb,porcelain,skin);
          diffuseColor.rgb=mix(diffuseColor.rgb,cloth,coverage);
          if(h>1400.) {
            float u=abs(nrBody.x-3.);
            float face=smoothstep(35.,75.,f)*(1.-smoothstep(1566.,1605.,h));
            float hair=smoothstep(1500.,1595.,h)*(1.-smoothstep(.10,.32,diffuseColor.r));
            hair=max(hair,smoothstep(1470.,1538.,h)*(1.-smoothstep(-43.,-1.,f)));
            diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.18,.24,.36)+vec3(.005,.007,.012),hair);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.79,.47,.395),face*.22*smoothstep(.13,.43,diffuseColor.r));
            vec2 cheek=vec2((u-45.)/24.,(h-1508.)/16.);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.275,.27),face*exp(-dot(cheek,cheek))*(.20+.07*nrSmile));
            float brow=exp(-pow(abs((h-1553.)/5.6),2.))*smoothstep(9.,19.,u)*(1.-smoothstep(43.,56.,u));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.395,.30),face*brow*.27);
            float eye=(u-31.)/17.;
            float arch=clamp(1.-eye*eye,0.,1.);
            float y=h-1536.-eye*1.85;
            float lid=(1.-smoothstep(1.05,1.38,abs(eye)))*(1.-smoothstep(7.,13.,abs(y)))*face;
            // A continuous lid opening keeps the iris occluded as the
            // character looks down. The lash follows the same expression.
            float shut=smoothstep(.08,.82,nrLid);
            float lash=mix(4.7,-3.4,shut)*arch;
            float low=-3.9*arch;
            float opening=smoothstep(low-.5,low+.8,y)*(1.-smoothstep(lash-.6,lash+.6,y));
            opening*=1.-smoothstep(.87,1.,abs(eye));
            vec2 pupil=vec2((eye+.055)*17.,y+1.5+2.*shut);
            float iris=length(pupil);
            vec3 sclera=vec3(.77,.65,.62)*(.59+.37*arch);
            vec3 brown=mix(vec3(.115,.05,.027),vec3(.023,.01,.012),smoothstep(3.4,5.1,iris));
            brown=mix(vec3(.006,.007,.012),brown,smoothstep(2.6,3.35,iris));
            brown+=vec3(.59,.61,.65)*exp(-1.25*pow(length(pupil-vec2(-1.3,1.2)),2.));
            vec3 eyeColor=mix(brown,sclera,smoothstep(5.35,6.,iris));
            vec3 shadow=mix(vec3(.76,.44,.37),vec3(.54,.232,.192),exp(-.031*(y-lash-2.)*(y-lash-2.)));
            diffuseColor.rgb=mix(diffuseColor.rgb,mix(shadow,eyeColor,opening),lid);
            float thick=1.1+.46*eye;
            float liner=1.-smoothstep(thick,thick+1.3,abs(y-lash));
            liner*=smoothstep(-1.01,-.61,eye)*(1.-smoothstep(.97,1.23,eye));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014,.009,.014),liner*lid*.97);
            float cupid=1.-smoothstep(16.,25.,u);
            float top=1467.+cupid*(5.3+2.5*exp(-.048*(u-5.)*(u-5.)));
            float bottom=1467.-cupid*(8.-.015*u*u);
            float lips=smoothstep(bottom-1.3,bottom+1.,h)*(1.-smoothstep(top-.5,top+1.6,h));
            vec3 rose=vec3(.62,.123,.147)*(.32+.88*diffuseColor.r);
            rose+=vec3(.19,.075,.07)*exp(-.24*(h-1463.)*(h-1463.)-.008*u*u);
            diffuseColor.rgb=mix(diffuseColor.rgb,rose,lips*face*(1.-smoothstep(14.,23.,u))*.84);
          }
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
