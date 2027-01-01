import { rootProfile } from "./hair.js";

// Surface pigments follow the same local coordinates as the eyelid, cheek
// and mouth deformations in portrait.js. No image is projected onto the face.
// Only the scalp uses the hair colour in the character's original UV atlas.
export const features = `
uniform mat3 nrSkull;
${rootProfile}
// A folded rim, two branches of the antihelix and a recessed ear canal.
// Use a chart tilted with each ear. A cut in atlas colour alone included
// the hair behind it, giving the skin a rectangular halo from the side.
float nrEar(vec3 p, float side, inout float hair, inout vec3 colour) {
  float depth=abs(p.x-3.)-(side<0.?0.:4.);
  float y=p.y-1525.3;
  float u=p.z+.187*y-.14*(depth-78.)+4.6;
  float r=length(vec2(u/max(9.,13.72+.074*y),y/23.51));
  float local=smoothstep(59.,66.,depth);
  float shell=local*(1.-smoothstep(.925,1.102,r));
  float behind=local*(1.-smoothstep(-11.,5.,p.z))*smoothstep(1484.,1515.,p.y);
  hair=max(hair,behind)*(1.-shell);
  // Separate the front of the ear from the lock at the temple even on
  // the triangles which share both colours in the source atlas.
  float temple=local*smoothstep(1.,6.,u)*smoothstep(-22.,-7.,y);
  temple*=(1.-smoothstep(17.,28.,y))*(1.-smoothstep(13.,17.5,p.z));
  float edge=p.z+.54*max(-2.,y)+1.4*nrNoise(p*vec3(.36,.11,.59));
  hair=mix(hair,smoothstep(10.,14.5,edge),temple);
  if(shell<=0.) return 0.;
  float rim=nrBell((r-.802)/.123)*smoothstep(-18.,-4.,y)*(1.-smoothstep(4.,12.,u-.3*y));
  float groove=nrBell((r-.596)/.116)*smoothstep(-12.,0.,y)*(1.-smoothstep(1.,9.,u-.22*y));
  float fork=nrBell((u+5.1-.026*y*y)/2.07)*nrBell((y-2.)/9.1);
  fork+=nrBell((u+3.7-.033*(y-5.)*(y-5.))/1.82)*nrBell((y-11.)/6.4);
  float crus=nrBell((y-2.23-.25*u)/1.44)*nrBell((u-2.7)/5.58);
  float canal=nrBell((u-4.17)/3.85)*nrBell((y+2.5)/5.27);
  float bowl=nrBell((u-1.1)/5.4)*nrBell((y+2.4)/7.66);
  float tragus=nrBell((u-7.51)/2.17)*nrBell((y+2.3)/4.45);
  float fold=1.22*rim+1.32*fork+.88*crus+1.28*tragus-.86*groove-1.1*bowl-1.62*canal;
  colour*=1.+shell*(vec3(.09,.154,.133)*fold-vec3(.27,.31,.28)*canal);
  return shell*fold;
}
vec3 nrFeatures(vec3 p, vec3 pigment, vec3 atlas, vec3 toCamera, out float area, out float wet,
    out float relief, out vec4 eye, out float meniscus) {
  float x=p.x-3., a=abs(x), h=p.y;
  float front=smoothstep(39.,86.,p.z);
  float mask=front * (1.-smoothstep(59.,78.,a));
  float dark=1.-smoothstep(.13,.34,atlas.r);
  float hair=smoothstep(1530.,1582.,h)*dark;
  float wispy=nrNoise(p*vec3(.84,.095,.33));
  float napeEdge=h-1423.-.0156*a*a+3.45*wispy;
  float nape=(1.-smoothstep(-42.,-16.,p.z))*smoothstep(-7.,4.,napeEdge);
  hair=max(hair,nape*(.24+.76*dark));
  hair=max(hair,smoothstep(-1.,11.,napeEdge)*(1.-smoothstep(-52.,-26.,p.z)));
  hair=max(hair,smoothstep(1450.,1506.,h)*(1.-smoothstep(-42.,-17.,p.z)));
  float side=smoothstep(51.,67.,a)*smoothstep(1470.,1515.,h);
  hair=max(hair,side*dark);
  // Two sculpted locks run in front of the ears. Their ends fall below
  // the main hairline, into skin-coloured charts in the source atlas.
  float t=smoothstep(1482.,1536.,h);
  float curl=abs(p.z-19.-.254*clamp(h-1496.,-16.,38.)-1.27*wispy);
  float crest=a-(x<0.?62.7:66.6)-6.6*t;
  float lock=smoothstep(.2,3.6,crest)*(1.-smoothstep(2.86+2.72*t,5.67+4.62*t,curl));
  hair=max(hair,lock*smoothstep(x<0.?1475.:1493.,x<0.?1483.:1503.,h));
  float baby=nrNoise(p*vec3(.52,.11,.41));
  float root=h-1634.+.0057*a*a+2.1*baby;
  hair=max(hair,smoothstep(-14.,4.,root)*front);
  hair=nrHairline(x,h,p.z,hair);
  // The hair mass at the crown and nape has no skin layer. Stray
  // bright atlas texels on grazing triangles can otherwise sparkle.
  float crown=h-1607.+.0061*a*a-1.03*wispy;
  hair=max(hair,smoothstep(1.,12.,crown)*(1.-smoothstep(57.,106.,p.z)));
  float back=h-1438.+.71*(-p.z-79.)-.0098*a*a+3.2*wispy;
  hair=max(hair,smoothstep(-6.,6.,back)*(1.-smoothstep(-66.,-25.,p.z)));
  float folds=nrEar(p,x,hair,pigment);
  area=1.-hair;
  // Bundles sweep back towards the bun. Vary the spacing along each
  // strand and filter the narrower lines when they become subpixel.
  float streak=atan(x,h-1544.+.26*p.z)*81.+.041*p.z+.58*nrNoise(p*.055);
  float comb=nrNoise(vec3(streak*.83,p.z*.026,h*.021));
  float detail=1.-smoothstep(.15,1.3,fwidth(streak));
  float fibreNoise=nrNoise(vec3(streak*3.79,p.z*.041,h*.028));
  // Keep axial detail at the nape, where the direction of the part reverses.
  float roots=mix(nrNoise(vec3(x*.48,h*.035,p.z*.058)),comb+.83*fibreNoise*detail,
     smoothstep(1490.,1545.,h));
  vec3 fibre=min(atlas,vec3(.058,.051,.048))*vec3(.148,.142,.131)+vec3(.005,.004,.007);
  fibre*=1.+.636*roots;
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
  // Shape both lid margins independently. The opening masks a curved
  // cornea, which has its own optical normal in the moving head frame.
  float q=(a-32.)/16.75;
  float arch=pow(max(0.,1.-q*q),.862);
  float v=h-1536.4-q*1.47-.21*sign(x);
  float lid=smoothstep(.16,.941,nrLid);
  float lower=-(4.05+.47*nrLookDown)*arch*(1.+.12*q);
  float upper=mix((5.21-4.28*nrLookDown)*arch*(1.-.19*q),lower+.32*sin(q*3.14159),lid);
  float rim=1.-smoothstep(.86,1.04,abs(q));
  float pixel=clamp(.63*fwidth(v),.31,2.1);
  float opening=smoothstep(lower-pixel,lower+pixel,v)*(1.-smoothstep(upper-pixel,upper+pixel,v));
  opening*=rim*(1.-smoothstep(.79,.986,lid))*(1.-smoothstep(.816,.982,abs(q)));
  // Parallax through the cornea. The iris is behind the moving surface
  // of the lid, and shifts with view direction even when gaze is fixed.
  vec3 towards=isOrthographic?vec3(0.,0.,1.):normalize(toCamera);
  vec3 local=towards*mat3(viewMatrix)*nrSkull;
  vec2 shift=vec2(sign(x)*local.x,local.y)*(2.6-.9*local.z);
  vec2 iris=vec2((q+.068-sign(x)*nrLookSide)*16.75,v-.77+3.54*nrLookDown)-shift;
  iris*=.942;
  float r=length(iris);
  vec2 uv=iris/max(.01,r);
  float ray=nrNoise(vec3(uv*14.1,r*.52+sign(x)))+.45*nrNoise(vec3(uv*31.,r*.89));
  float ring=nrBell((r-3.77+.51*ray)/.64);
  vec3 tea=vec3(.084,.041,.025)*(.8+.94*ray)+vec3(.046,.023,.004)*ring;
  tea*=1.-.46*smoothstep(-.61,.51,uv.y);
  vec3 irisDye=mix(tea,vec3(.017,.012,.014),smoothstep(4.27,5.81,r));
  irisDye=mix(vec3(.004,.003,.005),irisDye,smoothstep(2.19,2.79,r+.111*ray));
  // A shallow tear lake at the inner corner and capillaries at the two
  // margins sit under the clear meniscus. The lid occludes the upper arc.
  float lake=nrBell((q+.835)/.153)*nrBell((v+.21)/1.55)*(1.-lid);
  vec3 sclera=mix(vec3(.561,.305,.246),vec3(.692,.649,.626),arch);
  float capillary=v-2.4*nrNoise(vec3(q*7.,sign(x),0.))+.9*q;
  float branch=nrBell((capillary+.55+.94*sin(4.7*q))/max(.16,pixel*.61));
  float vessels=(nrBell(capillary/max(.21,pixel*.52))+.48*branch)*smoothstep(.32,.82,abs(q));
  sclera*=1.-vec3(.026,.217,.196)*vessels;
  float limbus=smoothstep(5.51-pixel,6.41+pixel,r+.082*ray);
  vec3 globe=mix(irisDye,sclera*(.52+.47*arch),limbus);
  globe=mix(globe,vec3(.43,.109,.104),.92*lake);
  globe*=.31+.69*smoothstep(-.18,5.13,upper-v);
  globe*=.81+.19*smoothstep(.04,1.58,v-lower);
  float water=nrBell((v-lower+.19+.096*wispy)/max(.31,pixel))*rim*(1.-lid);
  meniscus=mask*min(1.,water*(.71+.43*wispy)+.61*lake);
  vec2 radial=vec2((iris.x+shift.x)*sign(x),iris.y+shift.y)/9.72;
  vec3 axis=vec3(radial,sqrt(max(.07,1.-dot(radial,radial))));
  axis.xy+=vec2(.13*nrLookSide,-.28*nrLookDown);
  eye=vec4(normalize(mat3(viewMatrix)*nrSkull*axis),opening*mask);
  float orbital=nrBell(q*.74)*nrBell((v-1.7)/12.2);
  float crease=nrBell((v-upper-3.13-.89*arch+.33*q-.18*wispy)/.77)*rim;
  float socket=nrBell((v-7.-3.*arch)/5.)*nrBell(q);
  float lowerLine=nrBell((v-lower+1.76)/1.17)*rim;
  float trough=nrBell((v-lower+6.8)/2.4)*nrBell((q+.32)/.71);
  float crease2=nrBell((v-lower+4.53+1.08*q+.62*wispy)/.53)*nrBell((q-.52)/.497);
  color*=1.-vec3(.149,.263,.241)*orbital-.18*crease-.113*lowerLine-.112*socket-.093*trough;
  color*=1.-.26*rim*nrBell((v-upper-.6)/1.98);
  float lidFold=nrBell((v-upper-3.1)/3.5)*rim*lid;
  color+=vec3(.104,.074,.066)*lidFold;
  color+=vec3(.061,.046,.04)*rim*nrBell((v-lower+3.88)/1.64);
  color=mix(color,globe,opening);
  color=mix(color,vec3(.553,.233,.204),.47*water+.37*lake);
  color*=1.-vec3(.073,.121,.103)*crease2;
  float flick=smoothstep(.64,1.23,q);
  float edge=v-upper-1.26*flick;
  float fringe=smoothstep(-1.16,-.68,q)*(1.-smoothstep(.91,1.27,q));
  float line=(.528+.215*q+lid*.17+.12*nrLookDown+.106*wispy)*fringe;
  float lashes=(1.-smoothstep(line-pixel*.47,line+pixel,abs(edge)))*fringe;
  // Pigment at the lash roots stays on the lid. Only the actual fibres
  // can project over the cornea when seen from above.
  float strands=nrBell((edge-.75+1.25*lid)/2.43)*fringe*smoothstep(-.91,.23,q)*(1.-opening);
  float visible=1.-smoothstep(.49,1.36,pixel);
  float hairlets=sin(121.*q+edge*(lid-.5)*3.3+sin(q*63.)+nrNoise(p*.39));
  lashes+=strands*(.5+visible*(.31*hairlets+.42*nrNoise(p*.96)));
  lashes+=.25*lowerLine*smoothstep(-.73,.84,q);
  color=mix(color,vec3(.023,.012,.014),clamp(lashes,0.,.94));
  float brow=1556.3+3.11*sin((a-22.)*.081)-max(0.,a-46.)*.303+.46*sign(x);
  float pluck=smoothstep(9.,22.,a)*(1.-smoothstep(45.,61.,a));
  float slope=.37+.76*smoothstep(16.,36.,a);
  float wisps=nrNoise(vec3(a*1.85-(h-brow)*slope,h*.47,p.z*.26));
  float shape=nrBell((h-brow+wisps*.96)/(2.15+2.06*pluck-1.61*smoothstep(32.,54.,a)));
  float filaments=nrBell((h-brow)/5.03)*smoothstep(.07,.36,wisps)*visible;
  color=mix(color,vec3(.054,.029,.026),clamp(pluck*(shape*(.904+wisps*.26)+.179*filaments),0.,.974));
  float width=pow(max(.0,1.-pow(a/22.2,2.)),.92);
  float bow=nrBell((a-5.3)/3.65);
  float curve=1467.6+.54*bow-.58*nrBell((a-12.)/5.)+.27*sign(x)*smoothstep(0.,23.,a);
  float lipY=h-curve;
  float fold=nrBell((a-21.7+.31*(h-1479.)+1.6*nrNoise(p*.084))/1.97)*nrBell((h-1482.)/17.);
  float cheekLine=nrBell((q-1.13)/.35)*nrBell((v+1.+5.*(q-1.)+nrNoise(p*.37))/.63);
  float smileLine=nrBell((q-1.14)/.35)*nrBell((v+4.7+6.3*(q-1.)+.804*wispy)/.61);
  float frontalis=h-1579.-2.1*sin(.117*x)-1.8*nrNoise(p*.049);
  float forehead=nrBell(x/36.)*(.42*nrBell(frontalis/.87)+.32*nrBell((frontalis-8.2+sin(.13*x))/.67));
  float fineLines=fold*(.46+.68*nrSmile)+(cheekLine+.64*smileLine)*(.26+.84*nrSmile)+forehead;
  color*=1.-vec3(.075,.109,.116)*fineLines;
  float part=smoothstep(.035,.78,nrMouth);
  float gap=3.79*part*nrBell(a/12.);
  float top=(6.24+2.03*bow)*width;
  float bottom=-9.35*width;
  float lipstick=smoothstep(bottom-1.4,bottom+1.25,lipY)*(1.-smoothstep(top-1.2,top+1.4,lipY));
  lipstick*=1.-smoothstep(17.8,24.6,a);
  float middle=nrBell((lipY+gap*.35)/(.92+gap))*(1.-smoothstep(12.,22.7,a));
  vec3 lips=mix(vec3(.447,.098,.112),vec3(.733,.191,.196),smoothstep(-1.,4.2,-lipY));
  float furrows=nrNoise(vec3(p.x*1.17-.02*x*lipY,lipY*.19,p.z*.34));
  furrows+=.41*nrNoise(vec3(2.57*x+.03*x*lipY,lipY*.34,p.z*.21))*visible;
  lips*=.94+.164*furrows-.17*smoothstep(13.,22.,a);
  color=mix(color,lips,.95*lipstick);
  color=mix(color,vec3(.094,.014,.036),middle*(.64+.32*part));
  float teeth=nrBell((lipY-.85)/.89)*nrBell(a/10.2)*smoothstep(.4,.93,part);
  color=mix(color,vec3(.57,.404,.343),teeth*.82);
  color*=1.-.115*nrBell((lipY+10.)/3.15)*nrBell(a/15.);
  float gloss=lipstick*(1.-middle)*(.56+.21*nrBell((lipY+4.6)/4.76)+.11*furrows);
  wet=mask*clamp(1.12*opening+.68*water+gloss+.31*nose+.14*nrBell(a/24.)*nrBell((h-1562.)/36.),0.,1.);
  // Small relief, in mm. Meso-scale skin texture is shared with the neck,
  // arms and torso. These folds add only the local lid and vermilion detail.
  relief=mask*(.76*rim*nrBell((v-upper-1.69)/3.25)-.29*crease+.83*opening*nrBell(r/5.7)+
    (.68+.26*furrows*nrDetail)*lipstick-.63*middle-.31*nostril+.85*nrBell((lipY+4.54)/3.31)*nrBell(a/13.)+.28*rim*nrBell((v-lower+3.25)/2.1)-.12*lowerLine-.15*trough);
  relief+=folds-mask*nrDetail*(.21*fineLines+.108*crease2);
  return mix(mix(pigment,color,mask),fibre,hair);
}
`;
