// Thread pitch belongs to the cut, not the current pose or the camera.
// Integrate detail out as the footprint widens. In particular the weave
// must tend to its mean, not turn dark as it disappears into a wide shot.
import { Float32BufferAttribute } from "three";

export function tracePattern(geometry, bindings, rest, stride) {
  const points = new Float32Array(3 * bindings.length);
  const mm = new Float32Array(2 * bindings.length);
  for (let i = 0; i < bindings.length; i++) {
    const [a, b, c, l, m, n] = bindings[i].hit;
    for (let d = 0; d < 3; d++)
      points[3 * i + d] = 1000 * (rest[a + d] * l + rest[b + d] * m + rest[c + d] * n);
  }
  const distance = (a, b) =>
    Math.hypot(
      points[a * 3] - points[b * 3],
      points[a * 3 + 1] - points[b * 3 + 1],
      points[a * 3 + 2] - points[b * 3 + 2],
    );
  let length = 0;
  for (let start = 0; start < bindings.length; start += stride) {
    // Average the length across several rows. The same yarn runs from
    // the drawstring to the waist even where the pattern gathers.
    if (start) {
      for (let k = 0; k < stride; k++) length += distance(start + k, start + k - stride) / stride;
    }
    for (let i = start; i < start + stride; i++) {
      mm[i * 2] = length;
      if (i > start) mm[i * 2 + 1] = mm[i * 2 - 1] + distance(i, i - 1);
    }
  }
  geometry.setAttribute("nrPattern", new Float32BufferAttribute(mm, 2));
}

export function textile(shader) {
  shader.vertexShader =
    `
    #ifdef NR_PATTERN
    attribute vec2 nrPattern;
    #endif
    varying vec2 nrMM;
  ` +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      `
    #include <begin_vertex>
    #ifdef NR_PATTERN
      nrMM=nrPattern;
    #elif defined(NR_SLEEVE)
      nrMM=uv*vec2(408.,163.);
    #else
      nrMM=uv*vec2(892.,243.);
    #endif
  `,
    );
  shader.fragmentShader =
    `
    varying vec2 nrMM;
    // Smooth the thread height separately from the spacing between ribs.
    vec2 nrThreads(vec2 coord){
      vec2 footprint=fwidth(coord);
      return sin(6.2831853*coord)*(1.-smoothstep(vec2(.11),vec2(.57),footprint));
    }
    float nrStitch(float q,float halfWidth) {
      float px=max(.02,fwidth(q)*.6);
      return (1.-smoothstep(halfWidth-px,halfWidth+px,abs(q)))*min(1.,halfWidth/px);
    }
  ` +
    shader.fragmentShader
      .replace(
        "#include <normal_fragment_maps>",
        `
    #include <normal_fragment_maps>
    vec2 nrThread=nrThreads(nrMM/vec2(.87,1.16));
    vec2 nrSlub=nrThreads(nrMM/vec2(3.7,7.3));
    vec3 nrWarp=dFdx(-vViewPosition)*dFdy(nrMM.y)-dFdy(-vViewPosition)*dFdx(nrMM.y);
    nrWarp=normalize(nrWarp-dot(nrWarp,normal)*normal+vec3(1.e-8));
    vec3 nrWeft=cross(normal,nrWarp);
    float nrHeight=.026;
    #ifdef NR_JERSEY
      // Wale ridges are measured in the original cut. The threads
      // widen under a pull. Filter both scales before they shimmer.
      vec2 nrKnit=nrThreads(vec2(nrMM.x/3.9,nrMM.x/1.95));
      float nrBand=smoothstep(.835,.868,nrUV.y);
      float nrKnitSlope=.113*nrKnit.x+.041*nrKnit.y;
      if(nrGrid<.5)normal=normalize(normal+nrWarp*nrKnitSlope*(1.+.5*nrBand));
    #endif
    #if defined(NR_BLOUSE) || defined(NR_SLEEVE)
      nrHeight=.057;
      // Short creases grow out of a compressed edge and soften as the
      // sheet opens. Work in the material frame, so the fine structure
      // follows the same thread through a bend or a change of viewpoint.
      float nrRow=nrUV.y*32.;
      float nrHem=abs(nrRow-3.6);
      #ifdef NR_SLEEVE
        nrHem=min(nrHem,abs(nrRow-27.5));
      #else
        nrHem=min(nrHem,abs(nrRow-20.7));
      #endif
      float nrFold=exp(-nrHem*.30);
      float nrWale=nrMM.x+.05*nrMM.y+2.8*sin(.086*nrMM.x+.053*nrMM.y)+2.1*sin(.148*nrMM.x-.041*nrMM.y);
      float nrTwist=.24*nrRow+2.7*sin(.057*nrMM.x+.047*nrMM.y);
      vec2 nrPucker=nrThreads(vec2(nrWale*.075+.119*nrTwist,nrWale*.121-.083*nrTwist));
      float nrRelief=(.048+.32*nrFold)*(nrPucker.x+.6*nrPucker.y);
      if(nrGrid<.5)normal=normalize(normal+nrWarp*nrRelief+nrWeft*(.063*nrPucker.y+nrRelief*.12));
    #endif
    if(nrGrid<.5) normal=normalize(normal+nrHeight*(nrWarp*(nrThread.x+.19*nrSlub.x)+nrWeft*(nrThread.y+.09*nrSlub.y)));
  `,
      )
      .replace(
        "#include <opaque_fragment>",
        `
    if(nrGrid<.5){
      float fibre=clamp(dot(normal,isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition)),0.,1.);
      float tiny=(nrThread.x+.7*nrThread.y)*.035+dot(nrSlub,vec2(.011,.006));
      outgoingLight*=1.+tiny;
      #if defined(NR_BLOUSE) || defined(NR_SLEEVE)
        // A double channel of smocking pulls the fabric together just
        // inside the turned edge. The seams follow material coordinates.
        float row=nrUV.y*32.;
        float band=row;
        #ifdef NR_SLEEVE
          if(row>16.)band=32.-row;
        #endif
        float channel=smoothstep(1.2,1.65,band)*(1.-smoothstep(3.2,3.72,band));
        float edge=nrStitch(band-1.52,.15)+nrStitch(band-3.35,.16);
        float trough=nrStitch(band-3.92,.62)+.5*nrStitch(band-.82,.42);
        float rib=nrThreads(vec2(nrMM.x/3.85,nrMM.x/5.1)).x;
        float pucker=.5+.5*sin(3.5*band+rib*.74);
        float foldshadow=1.-.21*channel-.18*trough;
        float nap=pow(1.-fibre,3.);
        outgoingLight*=(foldshadow+channel*(.066*rib+.18*pucker))*(.965-.15*nrFold-.1*abs(nrRelief));
        outgoingLight+=sqrt(diffuseColor.rgb)*(.058*edge*(1.+.46*rib)+.085*nap);
        #ifdef NR_BLOUSE
          outgoingLight*=1.-.21*smoothstep(18.,21.,row);
        #endif
      #elif defined(NR_CORSET)
        vec2 twill=nrThreads(vec2((nrMM.x-nrMM.y)*.57,(nrMM.x+nrMM.y)*.27));
        outgoingLight*=1.+.075*twill.x+.028*twill.y;
        outgoingLight+=vec3(.065,.056,.052)*pow(1.-fibre,3.);
      #elif !defined(NR_SATIN)
        #ifdef NR_JERSEY
          float hem=nrStitch(nrUV.y-.867,.005)+nrStitch(nrUV.y-.889,.004);
          float tuck=nrThreads(vec2(nrMM.x/3.9+.25,nrMM.y/1.63)).x;
          outgoingLight*=1.+.035*tuck-.105*nrBand-.16*hem;
        #endif
        // Two fine rows of topstitching around fitted jersey.
        float sew=nrStitch(nrMM.y-3.2,.31)+nrStitch(nrMM.y-5.,.26);
        float rib=nrThreads(vec2(nrMM.x*.45,nrMM.x*.24)).x;
        outgoingLight*=1.+sew*(.18*rib-.14);
        outgoingLight+=sqrt(diffuseColor.rgb)*.064*pow(1.-fibre,3.);
      #endif
    }
    #include <opaque_fragment>
  `,
      );
}
