import { useEffect, useRef, useState, type CSSProperties } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

function createCar(teamColor: string, materials: THREE.MeshStandardMaterial[]): THREE.Group {
  const car = new THREE.Group()
  const body = new THREE.MeshStandardMaterial({ color: teamColor, metalness: 0.42, roughness: 0.28 })
  const trim = new THREE.MeshStandardMaterial({ color: teamColor, metalness: 0.5, roughness: 0.32 })
  const carbon = new THREE.MeshStandardMaterial({ color: '#17191d', metalness: 0.38, roughness: 0.5 })
  const tire = new THREE.MeshStandardMaterial({ color: '#090a0c', roughness: 0.88 })
  const hub = new THREE.MeshStandardMaterial({ color: '#aeb6c0', metalness: 0.8, roughness: 0.24 })
  const highlight = new THREE.MeshStandardMaterial({ color: '#d8dce2', metalness: 0.65, roughness: 0.3 })
  const helmet = new THREE.MeshStandardMaterial({ color: '#e2e4e7', metalness: 0.18, roughness: 0.27 })
  const visor = new THREE.MeshStandardMaterial({ color: '#10171d', metalness: 0.7, roughness: 0.16 })
  materials.push(body, trim)

  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, position: [number, number, number], scale?: [number, number, number]) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(...position)
    if (scale) mesh.scale.set(...scale)
    mesh.castShadow = true
    mesh.receiveShadow = true
    car.add(mesh)
    return mesh
  }

  const sections = [
    { z: -1.9, width: 0.11, low: 0.51, high: 0.6 },
    { z: -1.65, width: 0.22, low: 0.49, high: 0.73 },
    { z: -1.3, width: 0.35, low: 0.47, high: 0.79 },
    { z: -0.95, width: 0.52, low: 0.46, high: 0.86 },
    { z: -0.55, width: 0.66, low: 0.47, high: 0.82 },
    { z: -0.1, width: 0.69, low: 0.48, high: 0.77 },
    { z: 0.35, width: 0.57, low: 0.49, high: 0.75 },
    { z: 0.75, width: 0.4, low: 0.51, high: 0.72 },
    { z: 1.15, width: 0.28, low: 0.52, high: 0.68 },
    { z: 1.55, width: 0.16, low: 0.53, high: 0.63 },
    { z: 1.9, width: 0.09, low: 0.54, high: 0.59 },
  ]
  const crossSection = (width: number, low: number, high: number): [number, number][] => [
    [-width * 0.55, high],
    [width * 0.55, high],
    [width, high - 0.07],
    [width, low + 0.08],
    [width * 0.62, low],
    [-width * 0.62, low],
    [-width, low + 0.08],
    [-width, high - 0.07],
  ]
  const vertices: number[] = []
  for (const section of sections) {
    for (const [x, y] of crossSection(section.width, section.low, section.high)) {
      vertices.push(x, y, section.z)
    }
  }
  const indices: number[] = []
  const ringSize = 8
  for (let index = 0; index < sections.length - 1; index += 1) {
    const start = index * ringSize
    const next = start + ringSize
    for (let point = 0; point < ringSize; point += 1) {
      const followingPoint = (point + 1) % ringSize
      indices.push(
        start + point, next + point, start + followingPoint,
        start + followingPoint, next + point, next + followingPoint,
      )
    }
  }
  const shell = new THREE.BufferGeometry()
  shell.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  shell.setIndex(indices)
  shell.computeVertexNormals()
  addMesh(shell, body, [0, 0, 0])

  addMesh(new THREE.CylinderGeometry(0.035, 0.24, 1.12, 12), body, [0, 0.57, 1.47]).rotation.x = Math.PI / 2
  addMesh(new THREE.CapsuleGeometry(0.29, 0.95, 5, 16), body, [0, 0.67, -0.5], [1.5, 0.72, 1])
  addMesh(new THREE.BoxGeometry(2.26, 0.08, 0.34), carbon, [0, 0.36, 2.02])
  addMesh(new THREE.BoxGeometry(2.02, 0.055, 0.18), trim, [0, 0.43, 2.04])
  addMesh(new THREE.BoxGeometry(1.65, 0.1, 0.34), carbon, [0, 1.25, -1.75])
  addMesh(new THREE.BoxGeometry(1.5, 0.07, 0.22), trim, [0, 1.34, -1.73])
  addMesh(new THREE.BoxGeometry(0.09, 0.62, 0.1), carbon, [-0.43, 0.96, -1.55])
  addMesh(new THREE.BoxGeometry(0.09, 0.62, 0.1), carbon, [0.43, 0.96, -1.55])
  addMesh(new THREE.BoxGeometry(0.035, 0.025, 1.08), highlight, [0, 0.82, 0.48])
  addMesh(new THREE.BoxGeometry(0.9, 0.085, 0.42), carbon, [0, 0.29, -1.37])
  addMesh(new THREE.BoxGeometry(0.06, 0.18, 0.36), carbon, [-0.28, 0.29, -1.42])
  addMesh(new THREE.BoxGeometry(0.06, 0.18, 0.36), carbon, [0.28, 0.29, -1.42])
  addMesh(new THREE.CylinderGeometry(0.15, 0.22, 0.34, 12), carbon, [0, 1.04, -0.73])

  for (const side of [-1, 1]) {
    const pod = addMesh(new THREE.CapsuleGeometry(0.24, 0.58, 5, 12), body, [side * 0.58, 0.65, -0.15])
    pod.rotation.x = Math.PI / 2
    addMesh(new THREE.BoxGeometry(0.12, 0.17, 0.42), carbon, [side * 0.61, 0.8, -0.2])
    addMesh(new THREE.BoxGeometry(0.06, 0.16, 0.31), carbon, [side * 0.7, 0.71, -0.23])
    addMesh(new THREE.BoxGeometry(0.055, 0.34, 0.44), trim, [side * 1.12, 0.5, 2.0])
    addMesh(new THREE.BoxGeometry(0.045, 0.34, 0.22), trim, [side * 0.83, 1.27, -1.74])

    for (const z of [-1.12, 1.03]) {
      const wheel = addMesh(new THREE.CylinderGeometry(0.4, 0.4, 0.31, 32), tire, [side * 0.99, 0.43, z])
      wheel.rotation.z = Math.PI / 2
      const rim = addMesh(new THREE.CylinderGeometry(0.205, 0.205, 0.326, 24), hub, [side * 0.99, 0.43, z])
      rim.rotation.z = Math.PI / 2
      const center = addMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 16), carbon, [side * 0.99, 0.43, z])
      center.rotation.z = Math.PI / 2

      const spokeGeometry = new THREE.BoxGeometry(0.025, 0.33, 0.025)
      for (let spoke = 0; spoke < 6; spoke += 1) {
        const angle = (spoke / 6) * Math.PI
        const spokeMesh = addMesh(spokeGeometry, carbon, [side * 1.165, 0.43, z])
        spokeMesh.rotation.x = angle
      }
      const sidewallRing = addMesh(new THREE.TorusGeometry(0.32, 0.012, 8, 32), highlight, [side * 1.16, 0.43, z])
      sidewallRing.rotation.y = Math.PI / 2
    }
  }

  const addRod = (from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material) => {
    const delta = new THREE.Vector3().subVectors(to, from)
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), 8), material)
    rod.position.copy(from).add(to).multiplyScalar(0.5)
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize())
    rod.castShadow = true
    car.add(rod)
  }

  for (const side of [-1, 1]) {
    for (const z of [-1.12, 1.03]) {
      const wheelAnchor = new THREE.Vector3(side * 0.82, 0.44, z)
      addRod(wheelAnchor, new THREE.Vector3(side * 0.34, 0.65, z + (z > 0 ? -0.18 : 0.18)), 0.022, hub)
      addRod(wheelAnchor, new THREE.Vector3(side * 0.36, 0.55, z + (z > 0 ? 0.22 : -0.22)), 0.018, carbon)
    }
  }

  addMesh(new THREE.CapsuleGeometry(0.25, 0.56, 5, 12), carbon, [0, 0.83, 0.04], [1.1, 0.4, 1])
  addMesh(new THREE.SphereGeometry(0.225, 20, 16), helmet, [0, 1.08, -0.03])
  addMesh(new THREE.SphereGeometry(0.17, 16, 12), visor, [0, 1.09, 0.13], [1, 0.65, 0.35])

  const haloPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.82, 0.17),
    new THREE.Vector3(-0.44, 1.36, 0.17),
    new THREE.Vector3(-0.24, 1.52, 0.17),
    new THREE.Vector3(0, 1.55, 0.17),
    new THREE.Vector3(0.24, 1.52, 0.17),
    new THREE.Vector3(0.44, 1.36, 0.17),
    new THREE.Vector3(0.46, 0.82, 0.17),
  ])
  addMesh(new THREE.TubeGeometry(haloPath, 32, 0.035, 8, false), hub, [0, 0, 0])

  for (const side of [-1, 1]) {
    addMesh(new THREE.BoxGeometry(0.22, 0.09, 0.13), trim, [side * 0.55, 0.91, 0.55])
    addMesh(new THREE.CylinderGeometry(0.025, 0.04, 0.24, 8), carbon, [side * 0.55, 0.82, 0.55])
  }

  car.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  return car
}

export function CarViewer({ teamName, teamColor, driverNumber, driverName }: {
  teamName: string
  teamColor: string
  driverNumber: number
  driverName: string
}) {
  const modelColor = driverNumber === 3 && driverName.toLowerCase().includes('verstappen') ? '#e10600' : teamColor
  const hostRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null)
  const bodyMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([])
  const [autoRotate, setAutoRotate] = useState(true)
  const [renderError, setRenderError] = useState<string | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let renderer: THREE.WebGLRenderer | null = null
    let animationFrame = 0
    let disposed = false
    let resizeObserver: ResizeObserver | undefined
    try {
      const width = Math.max(host.clientWidth, 1)
      const height = Math.max(host.clientHeight, 1)
      const scene = new THREE.Scene()
      scene.background = new THREE.Color('#111214')
      const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100)
      camera.position.set(4.6, 3.1, 5.35)
      cameraRef.current = camera

      const webgl = new THREE.WebGLRenderer({ antialias: true, alpha: false })
      renderer = webgl
      webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      webgl.setSize(width, height)
      webgl.shadowMap.enabled = true
      webgl.shadowMap.type = THREE.PCFShadowMap
      webgl.outputColorSpace = THREE.SRGBColorSpace
      webgl.toneMapping = THREE.ACESFilmicToneMapping
      webgl.toneMappingExposure = 1.15
      host.prepend(webgl.domElement)

      scene.add(new THREE.HemisphereLight('#dbe6ff', '#1a1a1c', 2.1))
      const keyLight = new THREE.DirectionalLight('#ffffff', 3.1)
      keyLight.position.set(4, 8, 5)
      keyLight.castShadow = true
      keyLight.shadow.mapSize.set(1024, 1024)
      scene.add(keyLight)
      const rimLight = new THREE.DirectionalLight('#ffffff', 2.2)
      rimLight.position.set(-5, 3, -4)
      scene.add(rimLight)
      rimLightRef.current = rimLight

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(200, 200),
        new THREE.MeshStandardMaterial({ color: '#151619', roughness: 0.92, metalness: 0.08 }),
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.y = 0.015
      floor.receiveShadow = true
      scene.add(floor)

      const grid = new THREE.GridHelper(24, 48, '#383a3f', '#24262a')
      grid.position.y = 0.02
      const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material]
      for (const material of gridMaterials) {
        material.transparent = true
        material.opacity = 0.24
      }
      scene.add(grid)

      const bodyMaterials: THREE.MeshStandardMaterial[] = []
      const car = createCar('#d3ff5a', bodyMaterials)
      scene.add(car)
      bodyMaterialsRef.current = bodyMaterials

      const controls = new OrbitControls(camera, webgl.domElement)
      controls.target.set(0, 0.68, 0)
      controls.enableDamping = true
      controls.dampingFactor = 0.07
      controls.minDistance = 2.8
      controls.maxDistance = 14
      controls.minPolarAngle = 0.02
      controls.maxPolarAngle = Math.PI - 0.02
      controls.autoRotate = true
      controls.autoRotateSpeed = 0.8
      controlsRef.current = controls

      const resize = () => {
        if (disposed) return
        const nextWidth = Math.max(host.clientWidth, 1)
        const nextHeight = Math.max(host.clientHeight, 1)
        camera.aspect = nextWidth / nextHeight
        camera.updateProjectionMatrix()
        webgl.setSize(nextWidth, nextHeight)
      }
      resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(host)

      const render = () => {
        if (disposed) return
        controls.update()
        webgl.render(scene, camera)
        animationFrame = window.requestAnimationFrame(render)
      }
      render()

      return () => {
        disposed = true
        window.cancelAnimationFrame(animationFrame)
        resizeObserver?.disconnect()
        controls.dispose()
        scene.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose()
            const materials = Array.isArray(object.material) ? object.material : [object.material]
            materials.forEach((material) => material.dispose())
          }
        })
        webgl.dispose()
        webgl.domElement.remove()
        controlsRef.current = null
        cameraRef.current = null
        rimLightRef.current = null
        bodyMaterialsRef.current = []
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'WebGL could not initialize.'
      window.setTimeout(() => setRenderError(`3D viewer unavailable: ${message}`), 0)
      return () => {
        resizeObserver?.disconnect()
        renderer?.dispose()
        renderer?.domElement.remove()
      }
    }
  }, [])

  useEffect(() => {
    for (const material of bodyMaterialsRef.current) material.color.set(modelColor)
    rimLightRef.current?.color.set(modelColor)
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate
  }, [modelColor, autoRotate])

  function resetView() {
    controlsRef.current?.reset()
  }

  function zoom(factor: number) {
    const camera = cameraRef.current
    const controls = controlsRef.current
    if (!camera || !controls) return
    camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
    camera.updateProjectionMatrix()
  }

  return <div className="car-viewer" ref={hostRef} style={{ '--driver-color': modelColor } as CSSProperties} aria-label={`Interactive 3D concept car for ${teamName}`}>
    {renderError && <div className="car-viewer-error" role="alert">{renderError}</div>}
    <div className="car-viewer-label"><span>INTERACTIVE 3D CONCEPT</span><strong>{teamName}</strong></div>
    <div className="car-viewer-number">#{driverNumber}<small>{driverName}</small></div>
    <div className="car-viewer-controls" aria-label="3D car controls">
      <button type="button" onClick={() => zoom(0.82)} aria-label="Zoom in">+</button>
      <button type="button" onClick={() => zoom(1.22)} aria-label="Zoom out">−</button>
      <button type="button" onClick={resetView} aria-label="Reset 3D view">Reset</button>
      <button type="button" className={autoRotate ? 'viewer-control-active' : ''} onClick={() => setAutoRotate((value) => !value)}>{autoRotate ? 'Pause spin' : 'Auto spin'}</button>
    </div>
    <div className="car-viewer-hint">DRAG FOR 360° VIEW <span>·</span> SCROLL TO ZOOM</div>
  </div>
}
