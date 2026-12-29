import * as T from 'three'
import { light, type Clock, type Spectrum } from './light'
import { hearingWave, type WispUniforms } from './wisps'

export type GlassShape = 'core' | 'ring' | 'sector'

// Bend a shallow box along the same track as the stage markers. Offsetting
// both faces along the local normal keeps the walls a constant depth even
// where the track tilts. The exposed sides also receive pointer hits.
export function band(
  track: (angle: number, radius: number) => T.Vector3,
  inner: number,
  outer: number,
  depth: number,
  angle = 0,
  span = Math.PI * 2,
) {
  const ring = span === Math.PI * 2
  const geometry = new T.BoxGeometry(1, 1, 1, Math.ceil(span * 54), ring ? 1 : 10, 1)
  if (ring) {
    // A closed track has no end caps. Skip the two X faces of the box.
    const start = geometry.groups[2].start
    geometry.setDrawRange(start, geometry.index!.count - start)
  }
  const positions = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const faces = geometry.getAttribute('normal')
  for (let i = 0; i < positions.count; i++) {
    const u = 0.5 - positions.getX(i)
    const v = 0.5 + positions.getY(i)
    const z = positions.getZ(i)
    const a = angle + span * (u - 0.5)
    const radial = track(a, 1)
    const tangent = track(a + 0.001, 1).sub(track(a - 0.001, 1))
    const normal = new T.Vector3().crossVectors(radial, tangent).normalize()
    const p = radial.multiplyScalar(T.MathUtils.lerp(inner, outer, v)).addScaledVector(normal, z * depth)
    positions.setXYZ(i, p.x, p.y, p.z)
    uv.setXY(i, faces.getX(i) ? v : u, faces.getZ(i) ? v : z + 0.5)
  }
  // Preserve which side each vertex belongs to for the engraving.
  geometry.setAttribute('facet', faces)
  geometry.deleteAttribute('normal')
  return geometry
}

// Engrave the outward faces only. The open gaps reveal the interior without
// doubling the strokes on the far wall of each arc.
export function engravedArc(tint: Spectrum, power: Clock, gain: number, time: Clock, speech: Clock) {
  return new T.ShaderMaterial({
    ...light,
    uniforms: { tint: { value: new T.Vector3(...tint).multiplyScalar(gain) }, power, time, speech },
    vertexShader: `
      uniform float time,speech;
      attribute float panel;
      varying vec2 grid;
      varying float depth,lift;
      void main() {
        vec3 pos=position;
        lift=-1.;
        if(panel>=0.){
          if(speech==0.){
            gl_Position=vec4(2.,2.,2.,1.);
            return;
          }
          // Stagger the response along the arc in short groups. The slower
          // counter-wave varies which neighbours rise on each syllable.
          float phase=panel*1.16+.7*sin(panel*3.7)+1.2*sin(5.2*time+panel*.61);
          float beat=.5+.5*sin(31.*time+phase);
          float echo=.5+.5*sin(22.3*time-panel*1.49);
          lift=speech*(.06+.94*beat*beat)*(.54+.46*echo);
          pos.xy+=normalize(pos.xy)*(.205*lift);
        }
        vec4 p=modelViewMatrix*vec4(pos,1.);
        grid=uv;
        depth=(p.z-modelViewMatrix[3].z)/length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float power;
      varying vec2 grid;
      varying float depth,lift;
      // Filter a narrow stroke over one pixel as the orbit turns edge-on.
      float stroke(float x,float halfWidth,float px) {
        float a=max(-halfWidth,x-.5*px);
        float b=min(halfWidth,x+.5*px);
        return max(0.,b-a)/px;
      }
      void main() {
        float u=grid.x,v=fract(grid.y);
        vec2 px=max(fwidth(grid),vec2(.00001));
        float block=fract(u*11.);
        float joint=stroke(block-.5,.012,11.*px.x);
        float fine=stroke(fract(u*99.)-.5,.057,99.*px.x);
        float ends=stroke(min(u,1.-u),.003,px.x);
        float glow=.68+.28*sin(27.*u+v*5.)+.13*sin(117.*u);
        float ink=stroke(min(v,1.-v),.061,px.y);
        ink+=stroke(v-.16,.027,px.y)*(.42+.59*step(.29,block));
        ink+=stroke(v-.49,.044,px.y)*glow;
        ink+=stroke(v-.83,.032,px.y)*(.72+.33*step(.28,fract(u*5.)));
        ink+=joint*.64+ends*.91+fine*.47*smoothstep(.24,.85,v);
        ink*=.83+.25*sin(u*55.+v*3.);
        float exposure=.44+.43*smoothstep(-.8,.55,depth);
        vec3 color=tint;
        if(lift>=0.){
          float cap=stroke(abs(block-.5)-.03,.023,11.*px.x);
          ink=(.24+ink*.85+cap*.72)*smoothstep(.045,.36,lift);
          color+=vec3(.23,.13,.1)*lift;
        }
        gl_FragColor=vec4(color*power*ink*exposure,0.);
      }`,
  })
}

// Fine etching makes it possible to follow a translucent layer through the
// structure. Keep the alpha buffer free for the separate orange signal pass.
export function glass(
  tint: Spectrum,
  time: Clock,
  power: Clock,
  shape: GlassShape,
  response: WispUniforms,
) {
  return new T.ShaderMaterial({
    ...light,
    defines: { CORE: shape === 'core', RING: shape === 'ring' },
    blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneFactor,
    uniforms: { tint: { value: new T.Vector3(...tint) }, time, power, ...response },
    vertexShader: `
      ${hearingWave}
      varying float sound;
      varying vec2 grid;
      #ifdef CORE
        varying float facing;
      #else
        attribute vec3 facet;
        varying vec3 face;
      #endif
      void main() {
        vec4 v=modelViewMatrix*vec4(position,1.);
        sound=hearingWave(position,length(modelViewMatrix[0].xyz));
        grid=uv;
        #ifdef CORE
          facing=dot(normalize(normalMatrix*normal),normalize(-v.xyz));
        #else
          face=facet;
        #endif
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float time,power;
      varying float sound;
      varying vec2 grid;
      #ifdef CORE
        varying float facing;
      #else
        varying vec3 face;
      #endif
      float mark(float x,float width) {
        float d=max(.0001,fwidth(x));
        return (1.-smoothstep(width,width+d,abs(x)))*min(1.,width*2./d);
      }
      float strand(float x,float width) {
        return mark(fract(x)-.5,width);
      }
      float random(vec2 p) {
        return fract(52.982*fract(dot(p,vec2(.0671,.005837))));
      }
      // One luminous lip with fine transverse cuts. The same profile
      // continues down a side when the glass turns away from the camera.
      float bevel(float d,float u) {
        float fade=1.-smoothstep(.68,1.,d);
        float shine=.15+.1*smoothstep(.82,.92,fract(u*11.));
        float cuts=strand(u*44.,.055)*.32+strand(u*11.,.037)*.48;
        return (.86*mark(d-.12,.069)+shine+cuts*smoothstep(.08,.42,d))*fade;
      }
      void main() {
        float u=grid.x,v=grid.y;
        float wave=.5+.5*sin(7.*u-1.12*time+v*.4);
        float grain=random(floor(grid*vec2(104.,21.)));
        float ends=min(u,1.-u);
        float edge=min(v,1.-v);
        float flow=pow(wave,6.)*.031;
        float lead=strand(u*20.,.012)*step(.55,grain);
        float beam=.012+.02*grain+flow+lead*.125+strand(v*19.,.014)*.074;
        beam*=smoothstep(0.,.095,ends)*smoothstep(0.,.17,edge);
        float lip;
        #ifdef CORE
          // Distance inside the spherical silhouette, independent of orbit.
          float d=1.-sqrt(max(0.,1.-facing*facing));
          lip=2.08*bevel(d/.115,u);
          beam*=1.67;
        #elif defined(RING)
          lip=bevel(edge*1.85,u*2.)*.8+.063;
        #else
          if(abs(face.z)>.5) {
            lip=bevel((1.-v)/.091,u)*1.3+bevel(v/.06,u)*.78;
          } else if(abs(face.y)>.5) {
            lip=(bevel(edge*1.8,u)+.1)*(face.y>0.?1.35:.76);
          } else {
            lip=(bevel(edge*1.85,u*.5)+.04)*.44;
          }
        #endif
        float absorb=.68*min(1.,beam*11.);
        // Pulse the dim coloured interior, keeping the bright bevels and
        // the opacity of each section steady.
        beam*=1.+.75*sound*(1.-smoothstep(.4,1.3,power));
        beam+=lip;
        gl_FragColor=vec4(tint*beam*power,absorb*min(1.,power));
      }`,
  })
}
