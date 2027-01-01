import { transport } from "./diffusion.js";
import { palmFunctions } from "./palm.js";
import { features } from "./features.js";

export const keyDepthRange = 4000; // millimetres between the shadow planes

// All skin details live in millimetres on the rest surface. A single
// material spans the original mesh and the replacement torso.
export const relief = `
  // Low-amplitude relief in object space. The smaller grain is added
  // to the normal below, only at resolutions that can display it.
  if(nrForm<.5 && nrNet<.5) {
    float lift=sin(dot(nrBind.xyz,vec3(.53,.86,-.47)))*sin(dot(nrBind.xyz,vec3(.84,-.25,.51)));
    transformed+=nrAxis*(.000037*lift);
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
${palmFunctions}
${transport}
// Sample the same material on every chart, with the fitted rest normal
// choosing the projections. Hardware mipmaps integrate subpixel features.
uniform sampler2D nrField;
vec4 nrTexel(vec3 p,vec3 w){
  return texture2D(nrField,p.yz)*w.x+texture2D(nrField,p.zx)*w.y+texture2D(nrField,p.xy)*w.z;
}
// The coarse collar profile is part of the mesh (shapeCollar). Keep the
// finer ridges and grooves in the material frame so joint rotation changes
// the reflected light. No fixed highlights or shadows are painted here.
float nrContour(vec3 p,float pressure,float taut,inout float rough) {
  float a=abs(p.x-2.5);
  float h=p.y;
  float front=smoothstep(-15.,32.,p.z);
  float neck=a-13.-.312*(h-1320.);
  float muscle=nrBell((h-1376.)/50.)*front;
  float shape=(1.17*nrBell(neck/7.1)-.61*nrBell((neck-11.3)/8.1))*muscle;
  float collar=h-(1319.+.153*a-3.65*sin(.045*a));
  float bone=smoothstep(5.,24.,a)*(1.-smoothstep(116.,155.,a))*front;
  shape+=(1.28*nrBell(collar/6.2)-.96*nrBell((collar-8.)/7.5))*bone;
  float shoulder=nrBell((a-157.)/36.)*nrBell((h-1315.)/36.);
  float underarm=a-140.+.22*(h-1288.);
  shape-=front*nrBell(underarm/7.1)*nrBell((h-1286.)/36.)*(.62+.72*pressure);
  float kneecap=(a-111.)+.062*(h-497.);
  float patella=nrBell((h-496.)/30.)*nrBell(kneecap/25.)*front;
  float tendon=nrBell((h-457.)/41.)*front;
  shape+=1.53*patella+tendon*(.88*nrBell(kneecap/9.6)-.7*nrBell((abs(kneecap)-17.)/6.4));
  float shin=nrBell((a-126.+.082*(h-327.))/11.)*nrBell((h-333.)/97.)*front;
  shape+=.96*shin;
  rough-=(.067+.027*taut)*(shoulder+bone*nrBell(collar/18.)+.79*patella+.64*shin);
  return shape;
}
// Isotropic GGX with correlated Smith visibility. The area-light variance
// softens the reflected source, retaining its total energy. Incident light
// already includes 1/pi so the distribution below omits the same factor.
float nrGGX(float nh,float nv,float nl,float variance) {
  float d=nh*nh*(variance-1.)+1.;
  float gv=nl*sqrt(nv*nv*(1.-variance)+variance);
  float gl=nv*sqrt(nl*nl*(1.-variance)+variance);
  return variance*.5/max(.000001,d*d*(gv+gl));
}
// The cornea resolves the shape of the studio lights even when the
// surrounding skin only shows their broad footprint.
float nrCatchlight(vec3 ray,vec3 source,vec2 extent) {
  vec3 up=abs(source.y)<.99?vec3(0.,1.,0.):vec3(0.,0.,1.);
  vec3 right=normalize(cross(up,source));
  vec2 p=vec2(dot(ray,right),dot(ray,cross(source,right)));
  float depth=dot(ray,source);
  vec2 soft=1.-smoothstep(extent-.053,extent+.053,abs(p));
  return soft.x*soft.y*smoothstep(.9,.98,depth);
}
vec3 nrFinish(inout vec3 surface,vec3 diffuse,vec3 N,vec3 broadN,vec3 V,vec3 direction,vec3 energy,
    float wet,float r,float lightSize) {
  float cosine=dot(N,direction);
  float nl=max(cosine,0.);
  float nv=clamp(dot(N,V),.018,1.);
  vec3 H=normalize(direction+V);
  float nh=clamp(dot(N,H),0.,1.);
  float vh=clamp(dot(V,H),0.,1.);
  float edge=pow(1.-nv,3.);
  float width=r*r;
  float alpha=width*width;
  float broad=nrGGX(nh,nv,nl,alpha+lightSize);
  float coat=nrGGX(nh,nv,nl,max(.002,.26*alpha)+lightSize*.53);
  float reflectance=.027+.012*wet;
  float fresnel=reflectance+(1.-reflectance)*pow(1.-vh,5.);
  float shine=fresnel*nl*mix(broad,coat,.13+.41*wet);
  float sheen=edge*(.028+.029*nrZonesV.z)*smoothstep(-.52,.25,cosine);
  surface+=energy*(shine+sheen);
  // Broad fields carry the red component further across the terminator.
  vec3 n=mix(vec3(cosine),vec3(dot(broadN,direction)),vec3(.94,.66,.46));
  vec3 radius=vec3(.31,.167,.092);
  vec3 wrap=clamp((n+radius)/(1.+radius),0.,1.);
  float through=pow(max(0.,dot(-direction,V)),3.)*max(0.,-cosine);
  vec3 back=vec3(.45,.108,.046)*(edge*.48+nrZonesV.w)*through;
  return diffuse*(wrap+back)*energy;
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
  float fp=max(length(dFdx(p)),length(dFdy(p)));
  float fine=1.-smoothstep(.72,2.6,fp);
  vec3 axes=nrBlend*nrBlend;
  axes*=axes;
  axes/=max(dot(axes,vec3(1.)),.0001);
  float scatter=nrNoise(p*.036);
  float blood=nrNoise(p*.017+19.)+.51*nrNoise(p*.105);
  vec3 uvw=p*.0217+vec3(.15*scatter,.14*blood,.11*scatter);
  vec4 pore=nrTexel(uvw,axes);
  vec4 macula=nrTexel(p.zxy*.00632+vec3(.829,.37,.65),axes.zxy);
  float exposed=nrZonesV.x,warm=nrZonesV.y,dry=nrZonesV.z;
  float tone=.061*scatter+.068*nrNoise(p*.143)+.046*fine*nrNoise(p*.66);
  float melanin=.166*(macula.g-.337)+(.321+.48*exposed)*(pore.g-.34);
  float blush=warm+.22*(macula.b-.31)+.25*(pore.b-.31)+.41*blood;
  vec3 complexion=vec3(.706,.438,.354);
  complexion+=vec3(.029,.016,.01)*(1.-exposed);
  complexion+=vec3(1.,.86,.76)*tone+vec3(.048,-.058,-.041)*blush;
  complexion*=1.-vec3(.47,.79,.92)*(.153*exposed+melanin);
  float spot=smoothstep(.395,.486,nrNoise(p*.32))*smoothstep(.14,.34,scatter);
  complexion*=1.-vec3(.19,.33,.36)*spot*fine;
  // Broad low-contrast vessels under the skin of the inner arm, neck,
  // clavicle and ankle. Break up the paths in the unposed frame, not UVs.
  float track=3.7*scatter+7.5*blood+1.4*sin(.066*h+p.x*.027);
  float vein=nrBell((a-368.+.61*(h-912.)+track)/2.11)*arm*nrBell((h-983.)/113.);
  vein+=.61*nrBell((a-54.+.27*(h-1312.)+track)/2.7)*nrBell((h-1289.)/85.)*trunk;
  vein+=.63*nrBell((a-153.+.075*(h-130.)+track)/2.36)*nrBell((h-99.)/94.);
  complexion*=1.-vec3(.061,.018,.006)*vein;
  float furrow=sin(p.y*1.04+.39*p.x+.27*p.z+3.4*nrNoise(p*.096));
  float relief=.258*(pore.r-.49)+.145*(macula.r-.49)+.069*nrNoise(p*.71)*fine+.132*vein;
  relief+=.013*furrow*fine;
  nrRoughness=clamp(.458+.148*dry+.148*(.49-pore.a)+.196*(.49-macula.a)+.108*scatter,.38,.74);
  // Compression deepens transverse creases. The wavelength stays in
  // resting millimetres. Tension smooths the same microrelief.
  float pressure=smoothstep(.025,.275,-nrSoft.w);
  float taut=smoothstep(.023,.29,nrSoft.w);
  relief+=nrContour(p,pressure,taut,nrRoughness);
  float insideArm=arm*smoothstep(-28.,9.,f);
  float elbow=h-1097.-.44*(a-249.)-1.7*scatter;
  float wrist=h-916.-.73*(a-380.)-1.25*scatter;
  float knee=h-495.-.08*(a-111.)-1.63*scatter;
  float elbowLine=nrBell(elbow/2.22)+.48*nrBell((elbow-6.35)/1.52);
  float wristLine=nrBell(wrist/1.39)+.56*nrBell((wrist+4.5)/1.09);
  float kneeLine=nrBell(knee/3.2)+.39*nrBell((knee-8.9)/2.1);
  float foldLine=insideArm*(elbowLine+.51*wristLine)+kneeLine*(1.-smoothstep(-39.,-7.,f));
  foldLine*=.17+.83*pressure;
  float valleys=nrBell((abs(furrow)-.24)/.37)*fine;
  relief*=1.+.51*pressure-.52*taut;
  relief-=(.33+.64*fine)*foldLine+pressure*.091*valleys;
  complexion*=1.-vec3(.126,.168,.165)*foldLine;
  complexion+=vec3(.034,.029,.022)*taut-vec3(.012,.027,.023)*pressure;
  nrRoughness+=.05*pressure-.045*taut;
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
  float hollow=nrBell((h-1325.)/10.8)*nrBell((p.x-2.5)/18.)*smoothstep(-14.,28.,f);
  complexion*=1.-.107*hollow;
  float throatLine=h-1379.+.0018*a*a+1.35*scatter;
  float rings=nrBell((throatLine-7.)/1.68)+.67*nrBell((throatLine+12.)/1.18);
  nrRelief-=.187*rings*nrBell(a/46.)*smoothstep(-18.,16.,f);
  float throat=nrBell(a/86.)*smoothstep(1295.,1376.,h)*smoothstep(-18.,42.,f);
  float shadow=satin?.22*(1.-smoothstep(1144.,1238.,h))*smoothstep(32.,88.,f)*trunk:0.;
  complexion*=(1.-.61*groove)*(1.-occlusion)*(1.-shadow)-.058*throat;
  float fold=nrBell((a-133.)/28.)*nrBell((h-1210.)/50.)*smoothstep(12.,48.,f);
  float upper=nrBell((h-1253.)/45.)*nrBell((a-72.)/63.)*trunk;
  float axilla=nrBell((a-142.)/34.)*nrBell((h-1290.)/42.)*smoothstep(-16.,41.,f);
  complexion*=1.-.14*fold+.045*upper-.129*axilla;
  complexion+=vec3(.016,-.005,.002)*nrBell((h-1274.)/93.)*trunk;
  if(arm>.7 && h<929.)nrHand(p,nrSurface,complexion,nrWetness,nrRelief);
  if(h<148.)nrFoot(p,complexion,nrWetness,nrRelief);
  vec3 pigment=complexion;
  if(h>1400.) {
    float faceSkin;
    pigment=nrFeatures(p,complexion,diffuseColor.rgb,vViewPosition,faceSkin,nrWetness,nrRelief,nrEye);
    skin=faceSkin;
    nrHead=1.;
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,pigment,max(skin,nrHead));
  diffuseColor.rgb=mix(diffuseColor.rgb,cloth,coverage);
  skin*=1.-coverage;
  nrRelief+=relief*(.75+.48*dry)*(1.-.94*nrWetness);
  nrFuzz=1.+.53*(pore.a-.54)*(1.-nrWetness)*fine;
  nrRoughness=clamp(nrRoughness-.236*nrWetness,.225,.78);
  nrRoughness=mix(nrRoughness,max(.51,nrRoughness),smoothstep(.48,2.2,fp)*.56);
`;

export const skinNormal = `
  vec3 broadNormal=normalize(nrSoft.xyz)*(gl_FrontFacing ? 1. : -1.);
  normal=normalize(mix(baseNormal,broadNormal,.41));
  if(nrForm<.5 && nrNet<.5) {
    vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
    float bh=nrRelief;
    vec3 rx=cross(dy,normal),ry=cross(normal,dx);
    float det=dot(dx,rx);
    vec3 grad=sign(det)*(dFdx(bh)*rx+dFdy(bh)*ry);
    normal=normalize(max(abs(det),.000001)*normal-skin*grad);
  }
`;
export const skinLight = `
  #if NUM_DIR_LIGHTS >= 3
  if(nrForm<.5 && nrNet<.5 && skin>.001){
    vec3 view=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
    float wet=nrWetness;
    vec3 pigment=sqrt(max(diffuseColor.rgb,0.));
    vec3 color=pigment;
    vec3 surface=vec3(0.);
    float up=dot(broadNormal,viewMatrix[1].xyz)*.5+.5;
    vec3 access=exp(-nrBlocked.w*vec3(.93,1.14,1.21));
    vec3 ambient=mix(vec3(.144,.103,.097),vec3(.214,.245,.292),up)*access;
    vec3 light=color*ambient;
    vec3 keyFilter=vec3(1.);
    vec3 behind=vec3(0.);
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow key=directionalLightShadows[0];
      float lit=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius,vDirectionalShadowCoord[0]);
      float broad=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius*2.2,vDirectionalShadowCoord[0]);
      keyFilter=mix(vec3(lit),vec3(broad),vec3(.64,.35,.19));
      keyFilter+=vec3(.18,.08,.05)*(1.-keyFilter);
      #ifdef SHADOWMAP_TYPE_PCF
        // On this double-sided mesh the shadow map stores the light entry
        // surface. Probe towards the source along the orthographic ray.
        // Only a short optical path can transmit light at the far surface.
        float back=max(0.,-dot(broadNormal,directionalLights[0].direction));
        if(back>0. && nrZonesV.w>.09) {
          vec3 entry=vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w;
          vec3 stepZ=vec3(0.,0.,1./${keyDepthRange}.);
          #ifdef USE_REVERSED_DEPTH_BUFFER
            stepZ=-stepZ;
          #endif
          float buried=1.-texture(directionalShadowMap[0],entry-stepZ*.48);
          float fine=texture(directionalShadowMap[0],entry-stepZ*3.3);
          float mid=texture(directionalShadowMap[0],entry-stepZ*7.8);
          float deep=texture(directionalShadowMap[0],entry-stepZ*16.);
          behind=vec3(.45,.157,.06)*fine+vec3(.33,.053,.023)*mid+vec3(.15,.012,.005)*deep;
          behind*=buried*back*nrZonesV.w;
        }
      #endif
    #endif
    float rimAccess=exp(-1.4*max(0.,dot(nrBlocked.xyz,directionalLights[1].direction)));
    float fillAccess=exp(-1.6*max(0.,dot(nrBlocked.xyz,directionalLights[2].direction)));
    light+=color*behind*directionalLights[0].color*.56;
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[0].direction,
      directionalLights[0].color*.386*keyFilter,wet,nrRoughness,.009);
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[1].direction,
      directionalLights[1].color*.181*rimAccess,wet,nrRoughness,.015);
    light+=nrFinish(surface,color,normal,broadNormal,view,directionalLights[2].direction,
      directionalLights[2].color*.28*fillAccess,wet,nrRoughness,.027);
    if(nrPass==1.) {
      // Other opaque surfaces have alpha one. An empty background has
      // far-plane depth, so neither contributes to the diffusion profile.
      gl_FragColor=vec4(light,1.-skin*(1.-smoothstep(.32,.86,wet)));
      return;
    }
    if(nrPass==2.) {
      float amount=smoothstep(.06,.4,pigment.r)*(1.-smoothstep(.35,.91,wet));
      light=mix(light,nrDiffuseLight(light,vViewPosition.z,broadNormal,nrHead),amount);
    }
    // Roughen glancing highlights with the skin's fine grain. Suppress
    // reflected light in the deepest folds.
    light=(light*pigment+surface*nrFuzz*(1.-clamp(.83*groove+occlusion,0.,.97)))*1.045;
    if(nrEye.w>.001){
      vec3 ray=reflect(-view,nrEye.xyz);
      float keyLight=max(dot(ray,directionalLights[0].direction),0.);
      float mainBox=nrCatchlight(ray,directionalLights[0].direction,vec2(.104,.071));
      float panel=nrCatchlight(ray,directionalLights[2].direction,vec2(.075,.148));
      vec3 reflections=keyFilter*directionalLights[0].color*(.49*mainBox+.065*pow(keyLight,31.));
      reflections+=directionalLights[2].color*.39*panel;
      vec3 sclera=diffuseColor.rgb*(vec3(.225,.24,.26)+keyFilter*directionalLights[0].color*.267*max(.16,dot(broadNormal,directionalLights[0].direction)));
      light=mix(light,sclera+reflections,nrEye.w);
    }
    light*=1.-.51*occlusion;
    light/=1.+.29*max(light-.52,0.);
    outgoingLight=mix(outgoingLight,light,skin);
  }
  if(nrForm<.5 && nrNet<.5 && nrHead>0.){
    float lock=nrHead*(1.-skin)*(1.-smoothstep(.032,.145,diffuseColor.r));
    vec3 gaze=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
    float glancing=pow(1.-clamp(dot(normal,gaze),0.,1.),3.);
    float rim=max(dot(normal,directionalLights[1].direction),0.);
    float broad=dot(broadNormal,directionalLights[0].direction);
    vec3 hair=diffuseColor.rgb*(.59+.45*max(.0,broad));
    float theta=atan(nrBody.x-3.,h-1544.+.26*nrBody.z);
    float comb=nrNoise(vec3(theta*78.+.031*nrBody.z,h*.029,nrBody.z*.044));
    vec3 tangent=normalize(mat3(viewMatrix)*nrSkull*vec3(.44*sin(theta),.62*cos(theta),-1.));
    vec3 halfway=normalize(gaze+directionalLights[0].direction);
    float strand=nrBell((dot(halfway,tangent)+.23+.089*comb)/.205);
    hair+=vec3(.011,.010,.011)*strand*(.54+.85*comb)*smoothstep(-.14,.65,broad);
    hair+=vec3(.033,.039,.058)*rim*(.34+glancing)*(1.+comb*.65);
    hair+=vec3(.032,.029,.025)*nrBell((broad-.85)/.134)*(.5+comb);
    outgoingLight=mix(outgoingLight,hair,lock*.92);
  }
  #endif
`;
