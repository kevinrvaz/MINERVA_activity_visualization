import * as T from 'three'
import { rng } from '../engine/math'
import { type Clock, light } from './light'

const V = T.Vector3
const tau = Math.PI * 2
export type Random = () => number
export function axis(random: Random) {
  const z = random() * 2 - 1,
    r = Math.sqrt(1 - z * z),
    a = random() * tau
  return new V(Math.cos(a) * r, Math.sin(a) * r, z)
}
export function basis(n: T.Vector3) {
  const a = new V().crossVectors(n, Math.abs(n.y) < 0.96 ? new V(0, 1, 0) : new V(1, 0, 0)).normalize()
  return [a, new V().crossVectors(n, a).normalize()]
}
export function distort(p: T.Vector3, amount = 1) {
  const { x, y, z } = p
  const f = Math.sin(x * 4.2 + Math.sin(y * 5 + z * 2)) * Math.sin(z * 4 + y * 4 + x)
  const g = Math.cos(z * 7 + y * 3.9 + Math.sin(x * 10)) * Math.cos(x * 6 - y * 8)
  const h = Math.sin(x * 15 + z * 10 + Math.sin(y * 12)) * Math.cos(x * 13 + y * 11)
  return p.multiplyScalar(1 + amount * (0.098 * f + 0.061 * g + 0.022 * h))
}

export function noiseField() {
  const random = rng(2571)
  const texels = Uint8Array.from({ length: 256 * 256 }, () => Math.floor(random() * 256))
  const t = new T.DataTexture(texels, 256, 256, T.RedFormat)
  t.minFilter = T.LinearFilter
  t.magFilter = T.LinearFilter
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.needsUpdate = true
  return t
}
const shader = `
  uniform float time, strength;
  uniform sampler2D field;
  varying vec3 coord;
  varying float edge;
  varying vec2 grid;
  float noise(vec3 p){
    vec3 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    vec2 uv=i.xy+f.xy+vec2(37.,17.)*i.z+.5;
    float a=texture2D(field,uv/256.).x;
    float b=texture2D(field,(uv+vec2(37.,17.))/256.).x;
    return mix(a,b,f.z);
  }
  float fbm(vec3 p){
    return .55*noise(p)+.27*noise(p*2.15+3.)+.13*noise(p*4.6)+.05*noise(p*10.8);
  }
  float wire(float x,float width){
    return 1.-smoothstep(width,width+max(.001,fwidth(x)),abs(x));
  }
  void main(){
    vec3 p=coord;
    float t=time*.063;
    float wind=fbm(p*3.+t);
    float n=fbm(p*6.+2.8*wind-t);
    float grain=noise(p*240.+t*2.);
    float ridge=wire(n-.49,.009)+.42*wire(n-.56,.003);
    float rim=pow(1.-min(1.,abs(edge)),2.);
    vec3 base=vec3(.006,.036,.24);
    vec3 neon=vec3(.012,.78,1.);
    vec3 hot=vec3(.26,1.,.72);
    #ifdef FRAGMENTS
      float u=grid.x,v=grid.y;
      float fade=smoothstep(.32,.69,wind+.11*(grain-.5));
      float border=wire(min(u,1.-u),.002)+wire(min(v,1.-v),.004);
      float crossline=wire(fract(u*20.)-.5,.025);
      float lengthwise=wire(fract(v*17.)-.5,.04);
      float mark=smoothstep(.47,.64,noise(vec3(floor(u*120.)*.55,floor(v*25.),floor(wind*5.))));
      vec3 panel=base*(.22+n*.18)+neon*(lengthwise*.105+crossline*.042+mark*.125);
      panel+=hot*(border*.64+lengthwise*mark*.25)*(grain+.22);
      vec3 color=panel*fade*(.25+rim*1.25);
    #else
      float mask=smoothstep(.37,.69,wind+grain*.08);
      vec3 color=base*(.04+mask*.16+rim*.32);
      color+=neon*mask*(.016+.075*rim+.065*ridge);
      color+=hot*ridge*mask*rim*(.06+grain*.45);
      color+=neon*pow(max(0.,grain-.65)*2.8,4.)*mask*.11;
    #endif
    gl_FragColor=vec4(color*strength,0.);
  }`
function material(time: Clock, field: T.Texture, fragmented = false) {
  return new T.ShaderMaterial({
    ...light,
    side: fragmented ? T.DoubleSide : T.FrontSide,
    forceSinglePass: true,
    uniforms: { time, field: { value: field }, strength: { value: 1 } },
    defines: fragmented ? { FRAGMENTS: 1 } : {},
    vertexShader: `
      uniform float time;
      varying vec3 coord;
      varying float edge;
      varying vec2 grid;
      void main(){
        grid=uv;
        coord=position;
        vec3 p=position;
        p+=.024*sin(p.yzx*5.+p.zxy*2.+time*.31);
        vec4 v=modelViewMatrix*vec4(p,1.);
        edge=dot(normalize(normalMatrix*normal),normalize(-v.xyz));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader: shader,
  })
}
export function shell(time: Clock, field: T.Texture) {
  const geom = new T.SphereGeometry(0.84, 104, 72)
  const pos = geom.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const v = distort(new V().fromBufferAttribute(pos, i), 1)
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geom.computeVertexNormals()
  return new T.Mesh(geom, material(time, field))
}

// Discontinuous curved strips give the larger field its torn, layered silhouette.
// Each tile has independent coordinates so its etched circuitry follows the bend.
export function panels(time: Clock, field: T.Texture) {
  const random = rng(207)
  const pts: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const add = (center: T.Vector3, rotate: number, w: number, h: number, radius: number, bend: number) => {
    const [x, y] = basis(center)
    x.applyAxisAngle(center, rotate)
    y.applyAxisAngle(center, rotate)
    const cols = Math.ceil(24 * w) + 3,
      rows = Math.ceil(26 * h) + 2
    const start = pts.length / 3
    const phase = random() * tau
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows
        const x1 = (u - 0.5) * w
        const y1 = (v - 0.5) * h + bend * Math.sin(u * 4 + phase)
        const n = center.clone().addScaledVector(x, x1).addScaledVector(y, y1).normalize()
        const p = distort(n, 1.13).multiplyScalar(radius + bend * x1 * 0.57)
        pts.push(...p.toArray())
        uv.push(u, v)
        const a = start + j * (cols + 1) + i,
          b = a + cols + 1
        if (i < cols && j < rows) indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
  }
  for (let i = 0; i < 116; i++) {
    const center = axis(random)
    const size = 0.24 + 0.89 * random() ** 2
    const h = (0.02 + random() ** 2 * 0.31) * size
    const detached = random() > 0.71
    add(
      center,
      random() * tau,
      size,
      h,
      detached ? 1.07 + 0.31 * random() : 0.79 + 0.22 * random(),
      random() * 0.15,
    )
  }
  add(new V(-0.85, 0.08, 0.55).normalize(), -0.36, 0.64, 0.22, 0.94, 0.14)
  add(new V(0.72, -0.31, 0.63).normalize(), 0.97, 0.96, 0.24, 0.88, 0.19)
  add(new V(-0.47, 0.77, -0.43).normalize(), 1.1, 0.9, 0.38, 1.25, 0.27)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  return new T.Mesh(g, material(time, field, true))
}
