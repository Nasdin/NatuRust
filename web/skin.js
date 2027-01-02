import { transport } from "./diffusion.js";
import { palmFunctions } from "./palm.js";
import { features } from "./features.js";

export const keyDepthRange = 4000; // millimetres between the shadow planes

// All skin details live in millimetres on the rest surface. A single
// material spans the original mesh and the replacement torso.
export const relief = `
  // Displace welded vertices along the rest normal, before skinning.
  // Filter the material to mesh scale. The pores below this scale are
  // carried by the two optical normals, not by the geometric silhouette.
  if(nrNet<.5 && nrDetail>0.) {
    vec3 p=nrBind.xyz*.00632+vec3(.31,.81,.49);
    vec3 w=nrAxis*nrAxis;
    vec3 relief=vec3(textureLod(nrField,p.yz,3.).b, textureLod(nrField,p.zx,3.).b,
                     textureLod(nrField,p.xy,3.).b);
    float lift=clamp((dot(relief,w)-.326)*.39,-.066,.093);
    transformed+=nrAxis*(.001*nrDetail*lift);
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
uniform sampler2D nrSlopes;
uniform float nrScatter;
uniform float nrSourceSize;
uniform vec3 nrCeiling;
uniform vec3 nrFloor;
vec4 nrTexel(vec3 p,vec3 w){
  return texture2D(nrField,p.yz)*w.x+texture2D(nrField,p.zx)*w.y+texture2D(nrField,p.xy)*w.z;
}
// Rotate the 2D derivatives from all three charts into resting body space.
// The tile encodes signed texel differences around 128. A pore height
// range of .047 mm over 2 x .09 mm gives slopes of up to .26.
vec3 nrGrain(vec3 p, vec3 w, out float variance, out float oil){
  vec4 sx=texture2D(nrSlopes,p.yz);
  vec4 sy=texture2D(nrSlopes,p.zx);
  vec4 sz=texture2D(nrSlopes,p.xy);
  vec2 zero=vec2(128./255.);
  vec3 dx=vec3(0.,sx.rg-zero);
  vec3 dy=vec3(sy.g-zero.y,0.,sy.r-zero.x);
  vec3 dz=vec3(sz.rg-zero,0.);
  vec3 slope=dx*w.x+dy*w.y+dz*w.z;
  float second=dot(vec3(sx.b,sy.b,sz.b),w)*(64./255.);
  variance=max(0.,second-dot(slope,slope));
  oil=dot(vec3(sx.a,sy.a,sz.a),w);
  return slope*.261;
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
vec3 nrFinish(inout vec3 surface,vec3 diffuse,vec3 N,vec3 filmN,vec3 broadN,vec3 V,vec3 direction,vec3 energy,
    vec3 finish,float r,float lightSize) {
  float cosine=dot(N,direction);
  float nl=max(cosine,0.);
  float nv=clamp(dot(N,V),.018,1.);
  float edge=pow(1.-nv,3.);
  // The transport buffer carries diffuse light only.
  if(nrPass!=1.) {
    vec3 H=normalize(direction+V);
    float nh=clamp(dot(N,H),0.,1.);
    float vh=clamp(dot(V,H),0.,1.);
    float width=r*r;
    float alpha=width*width+finish.z*.44;
    float broad=nrGGX(nh,nv,nl,alpha+lightSize);
    // A thin oily film reflects a different normal distribution from the
    // broader stratum below it. Split the reflected energy between the two.
    float coatNL=max(0.,dot(filmN,direction));
    float coatR=finish.x*finish.x;
    float coat=nrGGX(clamp(dot(filmN,H),0.,1.),clamp(dot(filmN,V),.018,1.),
      coatNL,coatR*coatR+lightSize*.64+finish.z);
    float grazing=pow(1.-vh,5.);
    float shine=mix(mix(.024,1.,grazing)*nl*broad,mix(.032,1.,grazing)*coatNL*coat,finish.y);
    float sheen=edge*(.033+.048*nrZonesV.z)*smoothstep(-.52,.25,cosine);
    surface+=energy*(shine+vec3(1.,.86,.77)*sheen);
  }
  // Broad fields carry the red component further across the terminator.
  vec3 n=mix(vec3(cosine),vec3(dot(broadN,direction)),vec3(.94,.66,.46)*min(1.,nrScatter));
  vec3 radius=vec3(.26,.128,.062)*nrScatter;
  vec3 wrap=clamp((n+radius)/(1.+radius),0.,1.);
  float through=pow(max(0.,dot(-direction,V)),3.)*max(0.,-cosine);
  vec3 back=vec3(.45,.108,.046)*(edge*.48+nrZonesV.w)*through;
  // Reflection at the two air interfaces removes some diffuse energy.
  float transmission=(1.-.027-.46*edge)*(1.-.027-.55*pow(1.-nl,5.));
  return diffuse*(wrap*transmission+back*nrScatter)*energy;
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
  vec3 uvw=p*.0217+vec3(.069*scatter,.052*blood,.06*scatter);
  vec4 pore=nrTexel(uvw,axes);
  vec4 macula=nrTexel(p.zxy*.00632+vec3(.829,.37,.65),axes.zxy);
  float variance,oil;
  nrSlope=nrGrain(uvw,axes,variance,oil);
  float exposed=nrZonesV.x,warm=nrZonesV.y,dry=nrZonesV.z;
  float tone=.034*scatter+.045*nrNoise(p*.143)+.037*fine*nrNoise(p*.66);
  float melanin=.174*(macula.g-.337)+(.34+.54*exposed)*(pore.g-.34);
  float blush=warm+.27*(macula.b-.31)+.19*(pore.b-.31)+.32*blood;
  vec3 complexion=vec3(.695,.426,.329);
  complexion+=vec3(.029,.016,.01)*(1.-exposed);
  complexion+=vec3(1.,.86,.76)*tone+vec3(.048,-.058,-.041)*blush;
  complexion*=1.-vec3(.47,.79,.92)*(.153*exposed+melanin);
  float spot=smoothstep(.395,.486,nrNoise(p*.32))*smoothstep(.14,.34,scatter);
  complexion*=1.-vec3(.22,.31,.346)*spot*fine;
  // Broad low-contrast vessels under the skin of the inner arm, neck,
  // clavicle and ankle. Break up the paths in the unposed frame, not UVs.
  float track=3.7*scatter+7.5*blood+1.4*sin(.066*h+p.x*.027);
  float vein=nrBell((a-368.+.61*(h-912.)+track)/2.11)*arm*nrBell((h-983.)/113.);
  vein+=.61*nrBell((a-54.+.27*(h-1312.)+track)/2.7)*nrBell((h-1289.)/85.)*trunk;
  vein+=.63*nrBell((a-153.+.075*(h-130.)+track)/2.36)*nrBell((h-99.)/94.);
  complexion*=1.-vec3(.061,.018,.006)*vein;
  float furrow=sin(p.y*1.04+.39*p.x+.27*p.z+3.4*nrNoise(p*.096));
  float relief=.132*(macula.r-.49)+.021*nrNoise(p*.71)*fine+.114*vein;
  relief+=.011*furrow*fine;
  nrRoughness=clamp(.448+.213*dry+.09*(.49-pore.a)+.189*(.49-macula.a)+.111*scatter,.39,.75);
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
  // Primary creases sit across the bend. Short, interrupted secondary
  // folds form on the compressed side of the joint and fade at rest.
  float transverse=sin(.97*(h-.21*a)+1.91*scatter+.64*furrow);
  float joint=insideArm*(nrBell(elbow/11.)+.68*nrBell(wrist/8.))+
    nrBell(knee/18.)*(1.-smoothstep(-32.,12.,f));
  float valleys=nrBell((abs(furrow)-.24)/.37)*fine;
  float wrinkles=nrBell((transverse+.74)/.39)*joint*pressure*(.58+.42*fine);
  float tension=1.+.48*pressure-.49*taut;
  relief*=tension;
  relief-=(.25+.47*fine)*foldLine+pressure*.045*valleys+.18*wrinkles;
  nrSlope*=nrDetail*tension*(1.18+.52*dry);
  // Cavity darkening at a resolved pore, fading to the integrated
  // roughness below a pixel. Remove no extra energy in the distance.
  float cavity=max(0.,.52-pore.r)*(1.-smoothstep(.18,.8,fp));
  complexion*=1.-vec3(.27,.41,.46)*cavity*nrDetail;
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
    pigment=nrFeatures(p,complexion,diffuseColor.rgb,vViewPosition,faceSkin,nrWetness,nrRelief,nrEye,nrWater);
    skin=faceSkin;
    nrHead=1.;
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,pigment,max(skin,nrHead));
  diffuseColor.rgb=mix(diffuseColor.rgb,cloth,coverage);
  skin*=1.-coverage;
  nrRelief+=nrDetail*relief*(.72+.44*dry)*(1.-.94*nrWetness);
  nrSlope*=1.-.91*nrWetness;
  nrFuzz=1.+.26*(pore.a-.54)*(1.-nrWetness)*fine;
  nrRoughness=clamp(nrRoughness-.163*nrWetness,.31,.78);
  float midface=nrBell((h-1546.)/63.)*nrBell((a-3.)/26.)*smoothstep(38.,81.,f);
  float sheen=clamp(.296-.27*dry+.42*nrWetness+.097*midface
    +.235*(oil-.51)+.20*(macula.a-.54)-.11*scatter+.052*taut,.05,.77);
  float coat=clamp(.266+.12*dry-.135*nrWetness-.092*midface
    -.12*(macula.a-.54)-.234*(oil-.5)+.068*blood,.128,.56);
  float unresolved=variance*.19*nrDetail*nrDetail*tension*tension;
  nrFinishParams=vec3(coat,sheen,min(.033,unresolved));
`;

export const skinNormal = `
  vec3 broadNormal=normalize(nrSoft.xyz)*(gl_FrontFacing ? 1. : -1.);
  normal=normalize(mix(baseNormal,broadNormal,.32));
  vec3 filmNormal=normal;
  if(nrNet<.5) {
    vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
    float bh=nrRelief;
    vec3 rx=cross(dy,normal),ry=cross(normal,dx);
    float det=dot(dx,rx);
    vec2 micro=vec2(dot(dFdx(nrBody.xyz),nrSlope),dot(dFdy(nrBody.xyz),nrSlope));
    vec2 slope=vec2(dFdx(bh),dFdy(bh));
    float inv=skin*sign(det)/max(abs(det),.000001);
    vec3 grad=inv*(slope.x*rx+slope.y*ry);
    vec3 fineGrad=inv*(micro.x*rx+micro.y*ry);
    filmNormal=normalize(normal-grad-fineGrad);
    normal=normalize(normal-grad-.56*fineGrad);
  }
`;
export const skinLight = `
  #if NUM_DIR_LIGHTS >= 3
  if(nrNet<.5 && skin>.001){
    vec3 view=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
    float wet=nrWetness;
    vec3 pigment=sqrt(max(diffuseColor.rgb,0.));
    vec3 color=pigment;
    vec3 surface=vec3(0.);
    float up=dot(broadNormal,viewMatrix[1].xyz)*.5+.5;
    // Occlusion can only attenuate the sky. Negative extrapolation on a
    // subpixel edge would otherwise amplify it exponentially before bloom.
    vec3 access=exp(-max(0.,nrBlocked.w)*vec3(.93,1.14,1.21));
    vec3 ambient=mix(nrFloor,nrCeiling,up)*access;
    vec3 light=color*ambient;
    vec3 keyFilter=vec3(1.);
    vec3 behind=vec3(0.);
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow key=directionalLightShadows[0];
      float lit=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius,vDirectionalShadowCoord[0]);
      float broad=getShadow(directionalShadowMap[0],key.shadowMapSize,key.shadowIntensity,key.shadowBias,key.shadowRadius*2.2,vDirectionalShadowCoord[0]);
      float softness=min(1.,nrScatter);
      keyFilter=mix(vec3(lit),vec3(broad),vec3(.64,.35,.19)*softness);
      keyFilter+=vec3(.18,.08,.05)*(1.-keyFilter)*softness;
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
    light+=color*behind*directionalLights[0].color*.57*nrScatter;
    light+=nrFinish(surface,color,normal,filmNormal,broadNormal,view,directionalLights[0].direction,
      directionalLights[0].color*.386*keyFilter,nrFinishParams,nrRoughness,nrSourceSize);
    light+=nrFinish(surface,color,normal,filmNormal,broadNormal,view,directionalLights[1].direction,
      directionalLights[1].color*.19*rimAccess,nrFinishParams,nrRoughness,.014);
    light+=nrFinish(surface,color,normal,filmNormal,broadNormal,view,directionalLights[2].direction,
      directionalLights[2].color*.28*fillAccess,nrFinishParams,nrRoughness,.031);
    if(nrPass==1.) {
      // Other opaque surfaces have alpha one. An empty background has
      // far-plane depth, so neither contributes to the diffusion profile.
      gl_FragColor=vec4(light,1.-skin*(1.-smoothstep(.32,.86,wet)));
      return;
    }
    if(nrPass==2.) {
      float amount=smoothstep(.06,.4,pigment.r)*(1.-smoothstep(.35,.91,wet));
      float distanceScale=nrScatter*(1.03-.29*nrZonesV.z+.32*nrZonesV.w+.13*nrZonesV.y);
      vec3 flux=nrDiffuseLight(light,vViewPosition.z,broadNormal,nrHead,distanceScale);
      light=mix(light,flux,amount*smoothstep(0.,.41,nrScatter));
    }
    // Roughen glancing highlights with the skin's fine grain. Suppress
    // reflected light in the deepest folds.
    light=light*pigment*1.109+surface*nrFuzz*(1.-clamp(.83*groove+occlusion,0.,.97));
    if(nrEye.w>.001){
      vec3 ray=reflect(-view,nrEye.xyz);
      float keyLight=max(dot(ray,directionalLights[0].direction),0.);
      vec2 extent=vec2(.124,.093)*sqrt(nrSourceSize/.014);
      float mainBox=nrCatchlight(ray,directionalLights[0].direction,extent);
      float panel=nrCatchlight(ray,directionalLights[2].direction,vec2(.075,.148));
      vec3 reflections=keyFilter*directionalLights[0].color*(.49*mainBox+.073*pow(keyLight,27.));
      reflections+=directionalLights[2].color*.28*panel;
      // The lower half of the curved surface sees the opposite wall.
      float horizon=dot(ray,viewMatrix[1].xyz);
      reflections+=mix(nrFloor,nrCeiling,smoothstep(-.56,.18,horizon))*(.033+.063*nrBell((horizon-.24)/.39));
      vec3 globe=normalize(mix(broadNormal,nrEye.xyz,.36));
      float facing=max(.14,dot(globe,directionalLights[0].direction));
      vec3 sclera=diffuseColor.rgb*(ambient+directionalLights[2].color*.124+keyFilter*directionalLights[0].color*.285*facing);
      light=mix(light,sclera+reflections,nrEye.w);
    }
    if (nrWater>.001) {
      // The narrow cylinder along the lower rim catches a sliver of
      // the key. Its position follows the camera and the eyelid.
      vec3 lateral=mat3(viewMatrix)*nrSkull[0];
      vec3 halfKey=normalize(directionalLights[0].direction+view);
      float along=dot(nrEye.xyz-halfKey,lateral);
      light+=nrWater*(keyFilter*directionalLights[0].color*(.023+.15*nrBell(along/.18))
        +nrCeiling*.39);
    }
    light*=1.-.51*occlusion;
    outgoingLight=mix(outgoingLight,light,skin);
  }
  if(nrNet<.5 && nrHead>0.){
    float lock=nrHead*(1.-skin)*(1.-smoothstep(.032,.145,diffuseColor.r));
    vec3 gaze=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
    float glancing=pow(1.-clamp(dot(normal,gaze),0.,1.),3.);
    float rim=max(dot(normal,directionalLights[1].direction),0.);
    float broad=dot(broadNormal,directionalLights[0].direction);
    vec3 keyTint=directionalLights[0].color*.39;
    vec3 rimTint=directionalLights[1].color*.365;
    vec3 hair=diffuseColor.rgb*(2.7*nrCeiling+.52*keyTint*max(.0,broad));
    float theta=atan(nrBody.x-3.,h-1544.+.26*nrBody.z);
    float comb=nrNoise(vec3(theta*78.+.031*nrBody.z,h*.029,nrBody.z*.044));
    vec3 tangent=normalize(mat3(viewMatrix)*nrSkull*vec3(.44*sin(theta),.62*cos(theta),-1.));
    vec3 halfway=normalize(gaze+directionalLights[0].direction);
    float strand=nrBell((dot(halfway,tangent)+.23+.089*comb)/.205);
    hair+=keyTint*.018*strand*(.54+.85*comb)*smoothstep(-.14,.65,broad);
    hair+=rimTint*.054*rim*(.34+glancing)*(1.+comb*.65);
    hair+=keyTint*.028*nrBell((broad-.85)/.134)*(.5+comb);
    outgoingLight=mix(outgoingLight,hair,lock*.92);
  }
  #endif
`;
