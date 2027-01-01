// Surface pigments follow the same local coordinates as the eyelid, cheek
// and mouth deformations in portrait.js. No image is projected onto the face.
// Only the scalp uses the hair colour in the character's original UV atlas.
export const features = `
vec3 nrFeatures(vec3 p, vec3 pigment, vec3 atlas, out float area, out float wet, out float relief) {
  float x=p.x-3., a=abs(x), h=p.y;
  float front=smoothstep(39.,86.,p.z);
  float mask=front * (1.-smoothstep(59.,78.,a));
  float hair=smoothstep(1530.,1590.,h)*(1.-smoothstep(.072,.28,atlas.r));
  hair=max(hair,smoothstep(1480.,1547.,h)*(1.-smoothstep(-34.,6.,p.z)));
  hair=max(hair,smoothstep(1470.,1525.,h)*smoothstep(52.,73.,a)*(1.-smoothstep(.061,.165,atlas.r)));
  float baby=nrNoise(p*vec3(.52,.11,.41));
  float root=h-1634.+.0057*a*a+2.1*baby;
  hair=max(hair,smoothstep(-14.,4.,root)*front);
  area=1.-hair;
  vec3 fibre=atlas*vec3(.14,.19,.26)+vec3(.004,.006,.012);
  float temple=nrBell((a-76.)/14.)*nrBell((h-1517.)/29.);
  pigment+=vec3(.039,-.06,-.04)*temple;
  vec3 color=pigment;
  color*=1.-.23*nrBell((root+9.)/12.)-.055*nrBell((a-65.)/12.);
  float flush=nrBell((h-1513.)/19.)*nrBell((a-43.)/23.);
  float nose=nrBell((h-1501.)/14.)*nrBell(a/12.);
  color+=vec3(.071,-.047,-.021)*(flush*(.86+.42*nrSmile)+nose*.54);
  float nostril=nrBell((a-7.6)/3.65)*nrBell((h-1493.-1.3*sin(a*.53))/1.93);
  color*=1.-.82*nostril;
  float philtrum=nrBell((h-1484.)/8.)*nrBell(a/4.7);
  color*=1.-.16*philtrum-.073*nrBell((a-15.)/4.3)*nrBell((h-1510.)/18.1);
  color+=vec3(.046,.041,.038)*nrBell((a-6.1)/1.83)*nrBell((h-1485.)/6.);
  color*=1.-.18*nrBell((a-14.)/2.9)*nrBell((h-1498.)/7.);
  // Measured on the rest surface, in mm. The moving lid occludes the
  // cornea and eyelashes travel with the lid as the actor looks down.
  float q=(a-32.)/17.3;
  float arch=max(0.,1.-q*q);
  float v=h-1536.-q*.63;
  float lid=smoothstep(.23,.918,nrLid);
  float lower=-(4.55+.39*nrLookDown)*arch;
  float upper=mix((5.64-4.44*nrLookDown)*arch,lower+.42*sin(q*3.14159),lid);
  float rim=1.-smoothstep(.81,1.07,abs(q));
  float pixel=max(.36,.55*fwidth(v));
  float opening=smoothstep(lower-pixel,lower+pixel,v)*(1.-smoothstep(upper-pixel,upper+pixel,v));
  opening*=rim*(1.-smoothstep(.83,.995,lid));
  vec2 iris=vec2((q+.052-sign(x)*nrLookSide)*17.3,v+.06+3.36*nrLookDown);
  float r=length(iris);
  vec3 irisDye=mix(vec3(.087,.038,.023),vec3(.014,.009,.012),smoothstep(3.1,5.65,r));
  irisDye*=.85+.31*nrNoise(vec3(iris/max(1.,r)*17.,17.));
  irisDye=mix(vec3(.005,.004,.008),irisDye,smoothstep(2.31,3.,r));
  vec3 globe=mix(irisDye,vec3(.69,.52,.485)*(.29+.55*arch)*(1.-.35*nrLookDown),smoothstep(5.97,6.77,r));
  globe*=.46+.54*smoothstep(0.,4.1,upper-v);
  globe+=vec3(.57,.65,.7)*nrBell(length(iris-vec2(-1.8*sign(x),2.15))/.69);
  globe+=vec3(.14,.18,.24)*nrBell(length(iris-vec2(2.63*sign(x),2.3))/1.1);
  float orbital=nrBell(q*.74)*nrBell((v-1.7)/12.2);
  float crease=nrBell((v-upper-3.9)/1.15)*rim;
  color*=1.-vec3(.23,.397,.407)*orbital-.096*crease-.14*rim*nrBell((v-lower+1.)/1.35);
  color*=1.-.36*rim*nrBell((v-upper-.6)/2.53);
  float lidFold=nrBell((v-upper-5.3)/4.61)*rim*lid;
  color+=vec3(.09,.045,.033)*lidFold;
  color+=vec3(.037,.021,.019)*rim*nrBell((v-lower+3.2)/1.65);
  color=mix(color,globe,opening);
  float flick=smoothstep(.72,1.28,q);
  float edge=v-upper-1.3*flick;
  float fringe=smoothstep(-1.13,-.57,q)*(1.-smoothstep(.94,1.31,q));
  float line=(.87+.39*q+lid*.29+.13*nrLookDown)*fringe;
  float lashes=(1.-smoothstep(line-pixel*.47,line+pixel,abs(edge)))*fringe;
  float strands=nrBell((edge+.76+1.46*lid)/2.71)*fringe*smoothstep(-.86,.38,q);
  lashes+=strands*(.55+.27*sin(121.*q-2.16*edge+sin(q*63.))+.49*nrNoise(p*.96));
  color=mix(color,vec3(.025,.014,.019),clamp(lashes,0.,.96));
  float brow=1557.9+2.15*sin((a-22.)*.087)-max(0.,a-44.)*.27+.39*sign(x);
  float pluck=smoothstep(8.,22.,a)*(1.-smoothstep(45.,61.,a));
  float wisps=nrNoise(vec3(a*.91-h*.39,h*.28,p.z*.14));
  float shape=nrBell((h-brow+wisps*.8)/(2.71+1.51*pluck-.58*smoothstep(32.,54.,a)));
  color=mix(color,vec3(.066,.038,.042),shape*pluck*(.89+.22*wisps));

  float width=1.-smoothstep(11.,23.25,a);
  float bow=nrBell((a-5.3)/3.65);
  float curve=1467.9+.38*bow-.54*nrBell((a-12.)/5.);
  float lipY=h-curve;
  float part=smoothstep(.035,.78,nrMouth);
  float gap=3.79*part*nrBell(a/12.);
  float top=(6.7+1.75*bow)*width;
  float bottom=-9.88*width;
  float lipstick=smoothstep(bottom-1.4,bottom+1.25,lipY)*(1.-smoothstep(top-1.2,top+1.4,lipY));
  lipstick*=1.-smoothstep(17.8,24.6,a);
  float middle=nrBell((lipY+gap*.35)/(.92+gap))*(1.-smoothstep(12.,22.7,a));
  vec3 lips=mix(vec3(.547,.141,.177),vec3(.759,.247,.283),smoothstep(-.2,4.2,-lipY));
  lips*=.93+.13*nrNoise(p*vec3(.91,.24,.65));
  color=mix(color,lips,.95*lipstick);
  color+=vec3(.17,.094,.097)*nrBell((lipY+5.7)/1.26)*nrBell((x+2.)/8.2)*lipstick;
  color=mix(color,vec3(.094,.014,.036),middle*(.64+.32*part));
  float teeth=nrBell((lipY-.85)/.89)*nrBell(a/10.2)*smoothstep(.4,.93,part);
  color=mix(color,vec3(.57,.404,.343),teeth*.82);
  color*=1.-.115*nrBell((lipY+10.)/3.15)*nrBell(a/15.);
  wet=mask*clamp(1.12*opening+.83*lipstick*(1.-middle)+.51*nose+.24*nrBell(a/24.)*nrBell((h-1562.)/36.),0.,1.);
  // Small relief, in mm. Meso-scale skin texture is shared with the neck,
  // arms and torso. These folds add only the local lid and vermilion detail.
  relief=mask*(.76*rim*nrBell((v-upper-1.69)/3.25)-.29*crease+.83*opening*nrBell(r/5.7)+
    .72*lipstick-.51*middle-.27*nostril+.56*nrBell((lipY+4.)/3.)*nrBell(a/10.)+.38*rim*nrBell((v-lower+1.65)/2.1));
  return mix(mix(pigment,color,mask),fibre,hair);
}
`;
