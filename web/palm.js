// The CC0 character has a single bone per hand. The fingers are already
// curled, with different fingertip locations on each side. Measure each
// nail bed in the same palm-down frame as the table and push-up poses.
import { Matrix3, Matrix4, Vector3 } from "three";
import { palmDown } from "./exercise.js";

export function palmFrame(mesh) {
  function wrist(side) {
    const { skeleton } = mesh;
    const i = skeleton.bones.indexOf(skeleton.getBoneByName(side + "Hand"));
    const m = mesh.bindMatrix.clone().invert().multiply(skeleton.boneInverses[i].clone().invert());
    return new Vector3().setFromMatrixPosition(m).multiplyScalar(1000);
  }
  return {
    nrPalmLoad: { value: 0 },
    nrPalm: {
      value: new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(palmDown(1))),
    },
    nrWristL: { value: wrist("Left") },
    nrWristR: { value: wrist("Right") },
  };
}

export const palmFunctions = `
uniform mat3 nrPalm;
uniform float nrPalmLoad;
uniform vec3 nrWristL;
uniform vec3 nrWristR;
// Return distance to a round-cornered nail plate and the position along it.
vec2 nrNail(vec3 offset,vec2 radii,float slope) {
  vec2 p=vec2(offset.x+slope*offset.y, -.80*offset.y+.60*offset.z);
  vec2 q=abs(p/radii);
  float depth=dot(offset.yz,vec2(.6,.8));
  float shape=length(q*q);
  return vec2(max(sqrt(shape),-depth/4.6),p.y/radii.y);
}
void nrPlate(vec2 plate,inout vec3 color,inout float wet,inout float relief){
  float nail=1.-smoothstep(.86,1.11,plate.x);
  float margin=nrBell((plate.x-1.086)/.19);
  float free=smoothstep(.62,.87,plate.y);
  float base=nrBell((plate.y+.76)/.24);
  vec3 lacquer=mix(vec3(.683,.312,.277),vec3(.884,.691,.61),free+.42*base);
  color=mix(color*(1.-.145*margin),lacquer,.87*nail);
  wet=nail*.695;
  relief+=.51*nail-.178*margin;
}
// The toes have separate shapes in this rig. The two feet are offset
// in bind space and the smaller nails slope towards the outer edge.
void nrFoot(vec3 p,inout vec3 color,inout float wet,inout float relief) {
  float x=abs(p.x)+(p.x>0.?7.6:0.);
  float top=smoothstep(13.,24.,p.y);
  float heel=nrBell((p.z+63.)/41.)*(1.-smoothstep(21.,67.,p.y));
  float tips=smoothstep(80.,136.,p.z+.62*max(0.,x-141.));
  color+=vec3(.028,-.052,-.046)*(heel+.7*tips);
  float h=p.y+.35*p.z;
  float crease=nrBell((h-91.-.004*(x-156.)*(x-156.))/2.3)
                +.52*nrBell((h-98.)/1.6);
  float dorsal=smoothstep(3.,47.,p.z)*top;
  float ridge=nrBell((x-139.+.062*p.z)/5.4)+.72*nrBell((x-157.+.024*p.z)/3.6)
             +.51*nrBell((x-163.-.065*p.z)/3.5);
  relief+=dorsal*(.71*ridge*nrBell((p.z-72.)/39.)-.33*crease);
  color*=1.-.11*dorsal*crease;
  if(p.z<91.||top<.02)return;
  vec2 plate=vec2(8.,0.);
  for(int i=0;i<5;i++){
    vec4 cut=i==0?vec4(138.,141.,8.87,6.9):i==1?vec4(159.2,135.1,5.15,5.43):
      i==2?vec4(174.3,128.,4.9,4.61):i==3?vec4(187.8,116.7,4.45,4.07):vec4(200.,106.9,3.78,3.36);
    float dx=x-cut.x;
    float dy=p.z-cut.y+.139*dx;
    vec2 st=vec2(dx-.081*dy,dy)/cut.zw;
    float d=sqrt(length(st*st));
    if(d<plate.x)plate=vec2(d,st.y);
    float creaseLine=nrBell((dy+cut.w*2.73+.017*dx*dx)/1.38)*nrBell(dx/cut.z)*top;
    color*=1.-.117*creaseLine;
    relief-=.245*creaseLine;
  }
  plate.x=max(plate.x,2.*(1.-top));
  nrPlate(plate,color,wet,relief);
}

void nrHand(vec3 p,vec3 posed,inout vec3 color,inout float wet,inout float relief) {
  bool left=p.x>0.;
  vec3 hand=p-(left?nrWristL:nrWristR);
  hand.x*=sign(p.x);
  vec3 local=nrPalm*hand;
  // Bring the two rows of knuckles into the same chart. The curled
  // fingertips are far from the palmar surface along its normal.
  if(!left)local+=vec3(-3.3,10.25,11.1);
  float l=local.z,x=local.x;
  float arch=local.y+.006*x*x;
  float back=smoothstep(3.,19.,arch);
  float root=l-103.+.0055*x*x+1.71*nrNoise(p*.163);
  float tendon=sin(.292*x+.013*l+.25*nrNoise(p*.088));
  float ridge=back*nrBell((l-62.)/47.)*nrBell(x/34.);
  relief+=.31*ridge*tendon;
  color*=1.+.032*ridge*tendon;
  float creases=(nrBell(root/1.86)+.53*nrBell((root-5.1)/1.33))*back;
  creases+=.61*nrBell((root-39.)/1.46)*back;
  color+=vec3(.029,-.044,-.029)*nrBell(root/15.)*back;
  relief-=.22*creases;
  color*=1.-.086*creases;
  if(nrPalmLoad>0.){
    vec3 d=posed-(left?nrWristL:nrWristR);
    d.x*=sign(p.x);
    float gap=(nrPalm*d).y+(left?19.:28.);
    color+=vec3(.025,-.068,-.054)*nrBell((gap-5.)/3.9);
    color*=1.-.39*(1.-smoothstep(.2,6.6,gap));
  }
  if(l<119.)return;
  vec2 plate=nrNail(local-(left?vec3(-32.,2.7,155.):vec3(-34.,4.,155.)),vec2(5.85,7.4),.097);
  vec2 indexNail=nrNail(local-(left?vec3(-7.,2.,184.2):vec3(-4.,2.6,184.)),vec2(5.5,7.9),.26);
  vec2 middle=nrNail(local-vec3(18.2,1.,187.1),vec2(5.48,8.17),.156);
  vec2 ring=nrNail(local-vec3(33.,.68,175.4),vec2(4.86,7.45),-.09);
  vec2 small=nrNail(local-(left?vec3(45.,.6,153.5):vec3(43.,.1,153.5)),vec2(4.5,6.49),-.24);
  if(indexNail.x<plate.x)plate=indexNail;
  if(middle.x<plate.x)plate=middle;
  if(ring.x<plate.x)plate=ring;
  if(small.x<plate.x)plate=small;
  nrPlate(plate,color,wet,relief);
}
`;
