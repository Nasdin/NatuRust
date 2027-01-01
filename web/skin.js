import { transport } from "./diffusion.js";
import { features } from "./features.js";

// All skin details live in millimetres on the rest surface. A single
// material spans the original mesh and the replacement torso.
export const relief = `
  // Low-amplitude relief in object space. The smaller grain is added
  // to the normal below, only at resolutions that can display it.
  if(nrForm<.5 && nrNet<.5 && nrBind.y>1010.) {
    float lift=sin(dot(nrBind.xyz,vec3(.53,.86,-.47)))*sin(dot(nrBind.xyz,vec3(.84,-.25,.51)));
    transformed+=normalize(objectNormal)*(.000042*lift);
  }
`;

export const skinFunctions = `
uniform float nrPlane;
uniform float nrLookDown;
uniform float nrLookSide;
uniform float nrMouth;

float nrBell(float t) { return exp(-t*t); }
float nrNoise(vec3 p) {
  vec3 i=floor(p), u=fract(p);
  u=u*u*(3.-2.*u);
  // Hash the eight corners of a cell. Interpolate in rest space so
  // pores do not slide when the arm or the light moves.
  vec4 base=dot(i,vec3(1.,59.,113.))+vec4(0.,1.,59.,60.);
  vec4 a=fract((base+19.)*.1031);
  vec4 b=fract((base+132.)*.1031);
  a*=a+33.33;
  b*=b+33.33;
  vec4 v=mix(fract(a*(a+a)),fract(b*(b+b)),u.z);
  return mix(mix(v.x,v.y,u.x),mix(v.z,v.w,u.x),u.y)-.5;
}
${features}
${transport}
// An inexpensive screen-footprint filter suppresses aliasing as the
// camera pulls back. The physical size of each layer is independent of zoom.
float nrHeight(vec3 p, float footprint) {
  float fine=1.-smoothstep(.27,.92,footprint);
  float coarse=1.-smoothstep(.64,2.4,footprint);
  float ridge=sin(p.y*2.3+p.x*.72+sin(.81*p.z)+nrNoise(p*.14)*4.);
  float h=(nrNoise(p*.82)*.056+.007*ridge)*coarse;
  if(fine>0.) h+=.063*fine*nrNoise(p*2.75);
  return h;
}
vec3 nrFinish(inout vec3 surface,vec3 diffuse,vec3 N,vec3 broadN,vec3 V,vec3 direction,vec3 energy,float wet,float r) {
  float NL=dot(N,direction);
  float VN=clamp(dot(N,V),0.,1.);
  // Approximate short-range diffusion with three wavelength-dependent
  // wrap radii, plus warm transmitted light at grazing angles.
  vec3 nl=mix(vec3(NL),vec3(dot(broadN,direction)),vec3(.94,.62,.36));
  vec3 radius=vec3(.46,.252,.177);
  vec3 wrap=clamp((nl+radius)/(1.+radius),0.,1.);
  vec3 scattering=diffuse*wrap;
  vec3 H=normalize(direction+V);
  float NH=clamp(dot(N,H),0.,1.);
  float edge=pow(1.-VN,3.);
  float broad=.092*pow(NH,mix(56.,19.,r));
  float glint=(.159+.54*wet)*pow(NH,mix(230.,68.,r));
  vec3 spec=vec3(broad+glint)*(.82+.95*edge)*smoothstep(-.1,.24,NL);
  vec3 back=diffuse*vec3(.29,.065,.043)*edge*max(-NL,0.);
  surface+=spec*energy;
  return (scattering+back)*energy;
}
`;

export const skinColour = `
  vec3 p=nrBody.xyz;
  float arm=1.-smoothstep(.12,.91,nrBody.w);
  // Keep the hands in the skin layer even when they sit beside a hip.
  // The shorts have a single fabric cut line all around the original rig.
  float waist=997.+.00129*min(a*a,25800.)+12.*(1.-smoothstep(-55.,50.,f));
  float leg=687.+.00071*(a-93.)*(a-93.);
  float shorts=(1.-arm)*smoothstep(leg-.65,leg+.65,h)*(1.-smoothstep(waist-.6,waist+.6,h));
  skin=1.-shorts;
  float seam=nrBell((h-waist+28.)/1.25)+nrBell((h-leg-10.)/1.3);
  vec3 knit=vec3(.021,.027,.043)*(1.-.36*seam+.18*smoothstep(waist-28.,waist-26.,h));
  diffuseColor.rgb=mix(diffuseColor.rgb,knit,shorts);
  float fine=1.-smoothstep(1.3,3.6,max(length(dFdx(p)),length(dFdy(p))));
  float grain=nrNoise(p*.66);
  float freckles=smoothstep(.292,.433,grain)*smoothstep(.111,.35,nrNoise(p*.19));
  float tone=nrNoise(p*.044)*.043+nrNoise(p*.171)*.034+fine*grain*.038;
  float blood=nrNoise(p*.023)+.41*nrNoise(p*.099);
  vec3 complexion=vec3(.713,.445,.385)+vec3(tone,tone*.884,tone*.823)+vec3(.032,-.018,-.019)*blood;
  complexion*=1.-vec3(.209,.34,.38)*fine*freckles;
  float navel=nrBell((h-1014.)/6.8)*nrBell(p.x/5.3)*smoothstep(78.,108.,f);
  complexion*=1.-.45*navel;
  nrRelief=-2.7*navel;
  float centre=abs(nrSurface.x-nrPlane);
  float facing=smoothstep(90.,152.,nrSurface.z);
  float medial=nrBell(centre/7.)+.32*nrBell(centre/19.);
  groove=medial*smoothstep(1081.,1141.,h)*(1.-smoothstep(1221.,1265.,h))*facing*trunk;
  // Light entering the concavity falls off with the depth behind the
  // free surface. Include the abdomen visible through an oblique fold.
  float depth=1.-smoothstep(117.,204.,nrSurface.z);
  float recess=depth*trunk*smoothstep(54.,96.,f)*(1.-smoothstep(1175.,1247.,h));
  occlusion=recess*nrBell(centre/29.)*(satin?.78:.31);
  float collar=h-1306.-.143*a-5.2*sin((a-64.)*.032);
  float bone=(nrBell((collar-4.)/6.4)-nrBell((collar+7.)/10.5))*smoothstep(11.,39.,a)*(1.-smoothstep(104.,147.,a));
  nrRelief+=1.78*bone*smoothstep(-16.,26.,f);
  float throat=nrBell(a/86.)*smoothstep(1295.,1376.,h)*smoothstep(-18.,42.,f);
  float shadow=satin?.22*(1.-smoothstep(1144.,1238.,h))*smoothstep(32.,88.,f)*trunk:0.;
  complexion*=(1.-.61*groove)*(1.-occlusion)*(1.-shadow)-.052*throat+.106*bone*smoothstep(-16.,26.,f);
  float fold=nrBell((a-133.)/28.)*nrBell((h-1210.)/50.)*smoothstep(12.,48.,f);
  float upper=nrBell((h-1253.)/45.)*nrBell((a-72.)/63.)*trunk;
  float axilla=nrBell((a-142.)/34.)*nrBell((h-1290.)/42.)*smoothstep(-16.,41.,f);
  complexion*=1.-.14*fold+.045*upper-.19*axilla;
  complexion+=vec3(.029,-.008,.004)*nrBell((h-1274.)/93.)*trunk;
  vec3 pigment=complexion;
  if(h>1425.) {
    float faceSkin;
    pigment=nrFeatures(p,complexion,diffuseColor.rgb,faceSkin,nrWetness,nrRelief);
    skin=faceSkin;
    nrHead=1.;
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,pigment,max(skin,nrHead));
  diffuseColor.rgb=mix(diffuseColor.rgb,cloth,coverage);
  skin*=1.-coverage;
  nrRoughness=clamp(.45+.26*nrNoise(p*.24)+.28*nrNoise(p*.081)-.34*nrWetness,.13,.84);
`;

export const skinNormal = `
  vec3 broadNormal=normalize(nrSoft)*(gl_FrontFacing ? 1. : -1.);
  normal=normalize(mix(baseNormal,broadNormal,.78));
  if(nrForm<.5 && nrNet<.5) {
    vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
    float fp=max(length(dFdx(nrBody.xyz)),length(dFdy(nrBody.xyz)));
    float bh=nrHeight(nrBody.xyz,fp)+nrRelief;
    vec3 rx=cross(dy,normal),ry=cross(normal,dx);
    float det=dot(dx,rx);
    vec3 grad=sign(det)*(dFdx(bh)*rx+dFdy(bh)*ry);
    normal=normalize(max(abs(det),.000001)*normal-skin*grad);
  }
`;
export const skinLight = `
  #if NUM_DIR_LIGHTS >= 3
  if(nrForm<.5 && nrNet<.5 && skin>.001){
    vec3 view=normalize(vViewPosition);
    float wet=nrWetness;
    vec3 pigment=sqrt(max(diffuseColor.rgb,0.));
    vec3 color=pigment;
    vec3 surface=vec3(0.);
    vec3 light=color*vec3(.224,.232,.275);
    vec3 keyFilter=vec3(1.);
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow key=directionalLightShadows[0];
      float lit=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius,vDirectionalShadowCoord[0]);
      float broad=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius*2.2,vDirectionalShadowCoord[0]);
      keyFilter=mix(vec3(lit),vec3(broad),vec3(.64,.35,.19));
      keyFilter+=vec3(.18,.08,.05)*(1.-keyFilter);
    #endif
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[0].direction,
      directionalLights[0].color*.34*keyFilter,wet,nrRoughness);
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[1].direction,
      directionalLights[1].color*.156,wet,nrRoughness);
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[2].direction,
      directionalLights[2].color*.37,wet,nrRoughness);
    if(nrPass==1.) {
      // Other opaque surfaces have alpha one. An empty background has
      // far-plane depth, so neither contributes to the diffusion profile.
      gl_FragColor=vec4(light,1.-skin*(1.-smoothstep(.32,.86,wet)));
      return;
    }
    if(nrPass==2.) {
      float amount=smoothstep(.06,.4,pigment.r)*(1.-smoothstep(.35,.91,wet));
      light=mix(light,nrDiffuseLight(light,vViewPosition.z,broadNormal),amount);
    }
    light=(light*pigment+surface*(1.-clamp(.83*groove+occlusion,0.,.97)))*1.067;
    light*=1.-.51*occlusion;
    light/=1.+.13*max(light-.55,0.);
    outgoingLight=mix(outgoingLight,light,skin);
  }
  if(nrForm<.5 && nrNet<.5 && nrHead>0.){
    float lock=nrHead*(1.-skin)*(1.-smoothstep(.032,.145,diffuseColor.r));
    float glancing=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
    float rim=max(dot(normal,directionalLights[1].direction),0.);
    vec3 hair=vec3(.003,.008,.018)+diffuseColor.rgb*vec3(.65,.76,.96);
    hair+=vec3(.031,.05,.082)*rim*(.25+glancing);
    outgoingLight=mix(outgoingLight,hair,lock*.81);
  }
  #endif
`;
