import * as T from 'three'

// Integrate light in linear space. A small pyramid of radiance buffers captures
// everything from the halos on individual axons to the diffuse glow of a whole sphere.
export function illumination(renderer: T.WebGLRenderer) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  const buffers = Array.from(
    { length: 7 },
    () =>
      new T.WebGLRenderTarget(1, 1, {
        type: hdr ? T.HalfFloatType : T.UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
      }),
  )
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const vertexShader = `
    varying vec2 vUV;
    void main() {
      vUV=uv;
      gl_Position=vec4(position.xy,0.,1.);
    }`
  const quad = new T.PlaneGeometry(2, 2)
  const pixel = new T.Vector2()
  const down = new T.ShaderMaterial({
    uniforms: { source: { value: buffers[0].texture }, pixel: { value: pixel } },
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `
      varying vec2 vUV;
      uniform sampler2D source;
      uniform vec2 pixel;
      void main() {
        vec2 p=pixel*.85;
        vec4 s=texture2D(source,vUV)*4.;
        s+=texture2D(source,vUV+p)+texture2D(source,vUV-p);
        s+=texture2D(source,vUV+vec2(p.x,-p.y))+texture2D(source,vUV+vec2(-p.x,p.y));
        gl_FragColor=s*.125;
      }`,
  })
  const final = new T.ShaderMaterial({
    uniforms: Object.fromEntries(buffers.map((b, i) => ['tex' + i, { value: b.texture }])),
    depthTest: false,
    depthWrite: false,
    vertexShader,
    fragmentShader: `
      varying vec2 vUV;
      uniform sampler2D tex0, tex1, tex2, tex3, tex4, tex5, tex6;
      void main(){
        vec2 p=vUV;
        vec4 sharp=texture2D(tex0,p);
        vec4 near=texture2D(tex1,p)*.48+texture2D(tex2,p)*.48+texture2D(tex3,p)*.44;
        vec4 glow=texture2D(tex4,p)*.48+texture2D(tex5,p)*.57+texture2D(tex6,p)*.62;
        vec4 radiance=sharp+near*.53+glow*.32;
        vec3 light=radiance.rgb;
        light=1.-exp(-light*1.03);
        vec3 film=pow(light,vec3(.79));
        vec2 offset=p-.5;
        vec3 background=mix(vec3(.025,.057,.094),vec3(.018,.034,.059),smoothstep(.06,.6,length(offset)));
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.005837))));
        film+=(grain-.5)*.014+background;
        float signal=sharp.a+near.a*.81+glow.a*.38;
        vec3 ember=mix(vec3(1.,.29,.022),vec3(1.,.96,.67),1.-exp(-max(0.,signal-.64)*.19));
        film=mix(film,ember,pow(1.-exp(-signal*1.57),.86));
        gl_FragColor=vec4(film,1.);
      }`,
  })
  const screen = new T.Mesh(quad, down)
  screen.frustumCulled = false
  return {
    resize(w: number, h: number) {
      for (const [i, b] of buffers.entries()) b.setSize(Math.max(1, w >> i), Math.max(1, h >> i))
    },
    render(scene: T.Scene, view: T.Camera) {
      renderer.setRenderTarget(buffers[0])
      renderer.render(scene, view)
      screen.material = down
      for (let i = 1; i < buffers.length; i++) {
        const b = buffers[i - 1]
        pixel.set(1 / b.width, 1 / b.height)
        down.uniforms.source.value = b.texture
        renderer.setRenderTarget(buffers[i])
        renderer.render(screen, camera)
      }
      screen.material = final
      renderer.setRenderTarget(null)
      renderer.render(screen, camera)
    },
    dispose() {
      for (const b of buffers) b.dispose()
      quad.dispose()
      down.dispose()
      final.dispose()
    },
  }
}
