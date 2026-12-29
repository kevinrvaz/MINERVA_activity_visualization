import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { neutral, solve, transform, type Pose } from './kinematics'
import rig from './rig.json' with { type: 'json' }

const loader = new STLLoader()
const geometryCache = new Map<string, Promise<THREE.BufferGeometry>>()
function loadGeometry(file: string) {
  if (!geometryCache.has(file)) {
    const url = import.meta.env.BASE_URL + 'reachy/assets/' + file
    geometryCache.set(
      file,
      loader
        .loadAsync(url)
        .then((geometry) => {
          if (!/^(body_(down|top)|head_(front|back)|big_lens|small_lens)/.test(file)) return geometry
          geometry.deleteAttribute('normal')
          geometry.deleteAttribute('color')
          const smooth = mergeVertices(geometry, 1e-6)
          smooth.computeVertexNormals()
          geometry.dispose()
          return smooth
        })
        .catch((error) => {
          geometryCache.delete(file)
          throw error
        }),
    )
  }
  return geometryCache.get(file)!
}

// Skip enclosed hardware at overview scale. Each repeated STL is one instanced draw.
const internal =
  /^(5w_|bearing|dc15_a01_case|dc15_a01_led|phs_|b3b_|bts2_|arducam|pp01102|stewart_main|stewart_tricap)/
export async function makeRobot(detail: boolean) {
  const files = Object.entries(rig.visuals).filter(([name]) => detail || !internal.test(name))
  const meshes = await Promise.all(files.map(([file]) => loadGeometry(file)))
  const model = new THREE.Group()
  // SDK +X forward, +Y left, +Z up to Three.js +Z forward, +X right, +Y up.
  model.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
    ),
  )
  const parts = files.map(([name, visuals], index) => {
    const lens = /^(big_lens|small_lens|m12_)/.test(name)
    const shell = /^(body_(down|top)|head_(back|front|mic)|antenna_body)/.test(name)
    const material = new THREE.MeshStandardMaterial({
      roughness: lens ? 0.13 : shell ? 0.58 : 0.42,
      metalness: lens ? 0.38 : 0.09,
    })
    if (lens) {
      // Reflections of two soft studio lights on the dark lens surfaces.
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 r = reflect(normalize(-vViewPosition), normal);
          vec3 highlight = vec3(0.50,0.77,1.0) * pow(max(0.0,dot(r,normalize(vec3(-0.52,0.68,1.0)))),20.);
          highlight += vec3(0.75,0.90,1.) * pow(max(0.0,dot(r,normalize(vec3(0.54,0.23,1.)))),72.);
          outgoingLight += highlight * 0.68;
          #include <opaque_fragment>
        `,
        )
      }
    }
    const instances = new THREE.InstancedMesh(meshes[index], material, visuals.length)
    instances.frustumCulled = false
    instances.name = name
    const pieces = visuals.map(({ link, origin, rgb }, i) => {
      const color = new THREE.Color().fromArray(rgb).convertSRGBToLinear()
      if (lens) color.set('#182536')
      else if (shell) color.set('#e6ebf1')
      else if (name === 'antenna.stl') color.set('#5de0c7')
      else if (name.startsWith('glasses')) color.set('#253144')
      instances.setColorAt(i, color)
      return { link, local: transform(origin) }
    })
    model.add(instances)
    return { instances, pieces, shell }
  })
  function pose(p: Pose, measured?: number[]) {
    const { frames } = solve(p, measured)
    for (const { instances, pieces } of parts) {
      for (const [i, piece] of pieces.entries()) {
        instances.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(frames[piece.link], piece.local))
      }
      instances.instanceMatrix.needsUpdate = true
      instances.boundingSphere = null
    }
  }
  function cutaway(on: boolean) {
    for (const part of parts) if (part.shell) part.instances.visible = !on
  }
  pose(neutral)
  return {
    model,
    pose,
    cutaway,
    dispose() {
      for (const { instances } of parts) {
        instances.material.dispose()
        instances.dispose()
        // Three can upload the cached CPU arrays again when another view opens.
        instances.geometry.dispose()
      }
    },
  }
}
