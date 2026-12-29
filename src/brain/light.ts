import * as T from 'three'
import { hearingWave, type WispUniforms } from './wisps'

export type Clock = { value: number }
export type Spectrum = [number, number, number]
export const aqua: Spectrum = [0.014, 0.82, 1]
export const ice: Spectrum = [0.55, 1, 0.93]
export const blue: Spectrum = [0.018, 0.153, 0.93]
export const green: Spectrum = [0.031, 1, 0.61]
export const between = (a: Spectrum, b: Spectrum, t: number): Spectrum => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
export const light = {
  transparent: true,
  // Sum the sphere in RGB and the active route in a separate intensity
  // channel. Their colours are combined after the glow pass.
  blending: T.CustomBlending,
  blendSrc: T.OneFactor,
  blendDst: T.OneFactor,
  depthTest: false,
  depthWrite: false,
}
const threadVertex = `
  uniform float time, warp, scale, glow;
  uniform float weights[32], hot[32];
  #ifdef OFFSET_COUNT
    uniform vec3 startOffset[OFFSET_COUNT], endOffset[OFFSET_COUNT];
  #endif
  #ifdef HEARING_PULSE
    ${hearingWave}
  #endif
  #ifdef WISPS
    uniform float movement;
  #endif
  attribute vec3 flux;
  attribute vec4 phase;
  attribute float slot;
  varying vec3 energy; varying float signal;
  void main(){
    vec3 p=position;
    #ifdef OFFSET_COUNT
      // phase.x is distance along a connection. Interpolate its two
      // displacements so both ends stay attached while the sections slide.
      p+=mix(startOffset[int(slot)],endOffset[int(slot)],phase.x);
    #endif
    float age=time*.35;
    if(warp>0.){
      vec3 shift=sin(p.yzx*4.+p.zxy*2.+vec3(age,age*.73,-age));
      p+=warp*(shift+.36*sin(shift*3.+p.zxy*9.-age));
    }
    float radius=max(.1,length(modelViewMatrix[0].xyz));
    #ifdef HEARING_PULSE
      float wave=hearingWave(p,radius);
    #endif
    #ifdef WISPS
      float outer=smoothstep(.64,1.14,length(p));
      float beat=wave*outer;
      p*=1.+.041*beat;
    #endif
    vec4 v=modelViewMatrix*vec4(p,1.);
    float d=clamp((v.z-modelViewMatrix[3].z)/radius,-1.,1.);
    float depth=smoothstep(-1.55,1.,d);
    float t=phase.x+phase.y-time*phase.z;
    float pulse=1.-abs(fract(t)-.5)*2.;
    float blink=sin(time*1.37+phase.y*32.+phase.x*50.);
    float strength=weights[int(slot)]*glow*clamp(scale,.38,1.5);
    float intensity=(.17+.95*depth)*(.64+pow(pulse,18.)*5.4+.09*blink)*strength;
    energy=flux*intensity; signal=hot[int(slot)];
    #ifdef WISPS
      float peak=max(energy.g,energy.b);
      // Lift the faint strands more than the sparks already in bloom.
      float gain=1.+2.4/(1.+120.*peak);
      vec3 sound=vec3(.08,.71,1.);
      vec3 jade=vec3(.045,1.,.25);
      energy=mix(energy,peak*sound,beat*.78)*(1.+4.3*beat*gain);
      energy=mix(energy,peak*jade*(1.+4.2*outer*gain),movement);
    #elif defined(HEARING_PULSE)
      // Bring out dim fibres in their own colours. Taper off at the shell
      // and leave bright firing points close to their usual intensity.
      float inner=1.-smoothstep(.8,1.,length(p));
      float peak=max(energy.g,energy.b);
      energy*=1.+2.7*wave*inner/(1.+8.*peak);
    #endif
    gl_Position=projectionMatrix*v;
    #ifdef SPARKS
      gl_PointSize=clamp(phase.w*scale*(.9+.22*blink+.55*pow(pulse,9.))*(.8+depth*.35),1.,85.);
    #endif
  }`
const threadFragment = `
  varying vec3 energy; varying float signal;
  void main(){
    vec3 e=energy;
    #ifdef SPARKS
      float d=length(gl_PointCoord-.5)*2.;
      float k=max(0.,1.-d);
      e*=k*k*(.64+1.35*k*k*k);
    #endif
    gl_FragColor=vec4(e*(1.-signal),max(e.b,e.g)*signal);
  }`

// Fibres and their travelling points share position, time and phase, so a
// moving thread stays registered with its light even under camera rotation.
class Particles {
  position: number[] = []
  flux: number[] = []
  phase: number[] = []
  slot: number[] = []
  push(
    p: T.Vector3,
    c: Spectrum,
    amount: number,
    t: number,
    offset: number,
    speed: number,
    size: number,
    index: number,
  ) {
    this.position.push(p.x, p.y, p.z)
    this.flux.push(c[0] * amount, c[1] * amount, c[2] * amount)
    this.phase.push(t, offset, speed, size)
    this.slot.push(index)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.position, 3))
    g.setAttribute('flux', new T.Float32BufferAttribute(this.flux, 3))
    g.setAttribute('phase', new T.Float32BufferAttribute(this.phase, 4))
    g.setAttribute('slot', new T.Float32BufferAttribute(this.slot, 1))
    return g
  }
}
export class Filaments {
  constructor(
    private readonly response?: WispUniforms,
    private readonly layer: 'wisps' | 'tissue' = 'wisps',
  ) {}
  private lines = new Particles()
  private dust = new Particles()
  slot = 0
  weights = new Float32Array(32).fill(1)
  hot = new Float32Array(32)
  strength = { value: 1 }
  point(p: T.Vector3, c: Spectrum, amount: number, size: number, offset: number, t = 0, speed = 0.24) {
    this.dust.push(p, c, amount, t, offset, speed, size, this.slot)
  }
  line(
    p: T.Vector3,
    q: T.Vector3,
    c: Spectrum,
    amount: number,
    t = 0,
    u = 0,
    offset = 0,
    speed = 0,
    end = c,
  ) {
    this.lines.push(p, c, amount, t, offset, speed, 1, this.slot)
    this.lines.push(q, end, amount, u, offset, speed, 1, this.slot)
  }
  build(time: Clock, scale: Clock, warp = 0, start?: T.Vector3[], end = start) {
    const group = new T.Group()
    const uniforms = {
      ...this.response,
      time,
      scale,
      warp: { value: warp },
      glow: this.strength,
      weights: { value: this.weights },
      hot: { value: this.hot },
      startOffset: { value: start },
      endOffset: { value: end },
    }
    const material = (sparks: boolean) =>
      new T.ShaderMaterial({
        ...light,
        uniforms,
        defines: {
          SPARKS: sparks,
          OFFSET_COUNT: start?.length || false,
          HEARING_PULSE: !!this.response,
          WISPS: !!this.response && this.layer === 'wisps',
        },
        vertexShader: threadVertex,
        fragmentShader: threadFragment,
      })
    if (this.lines.slot.length) group.add(new T.LineSegments(this.lines.geometry(), material(false)))
    if (this.dust.slot.length) group.add(new T.Points(this.dust.geometry(), material(true)))
    this.lines = new Particles()
    this.dust = new Particles()
    return group
  }
}

// Holographic light sources have a hot point, a broad aureole and an
// anamorphic streak. They are billboards with real depth in the field.
export function flare(color: Spectrum, size: number, power: number, time: Clock, streak = 1) {
  const material = new T.ShaderMaterial({
    ...light,
    uniforms: {
      tint: { value: new T.Vector3(...color) },
      power: { value: power },
      hot: { value: 0 },
      time,
      streak: { value: streak },
    },
    vertexShader: `
      varying vec2 p;
      void main(){
        p=uv*2.-1.;
        vec4 v=modelViewMatrix*vec4(0.,0.,0.,1.);
        v.xy+=position.xy*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float power,time,streak,hot;
      varying vec2 p;
      void main(){
        float r=length(p);
        float glow=pow(max(0.,1.-r),4.);
        float pulse=.87+.09*sin(time*2.)+.05*sin(time*4.4);
        float halo=glow*(.084+.0036/(r*r+.002));
        float gleam=exp(-abs(p.y)*247.)*pow(max(0.,1.-abs(p.x)),3.);
        float ray=exp(-abs(p.x*.38+p.y)*69.)*glow*glow;
        vec3 e=tint*(halo+(gleam*.28+ray*.24)*streak)+vec3(exp(-r*90.)*5.);
        gl_FragColor=vec4(e*(1.-hot),max(e.g,e.b)*hot)*power*pulse;
      }`,
  })
  const o = new T.Mesh(new T.PlaneGeometry(size, size), material)
  o.frustumCulled = false
  return o
}
