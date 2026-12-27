'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import {
  RUNWAY_START_M,
  RUNWAY_END_M,
  RUNWAY_HALF_WIDTH_M,
  WIND_MAX_MPS,
  FORWARD_SPEED_MPS,
  createInitialState,
  startGame,
  setInput,
  tick,
  type Axis,
  type CrashKind,
  type LandingState,
} from './logic'

// --- Constants (scene units = meters, matching the logic module) ---
const SKY_COLOR = 0x87b8e8
const FOG_NEAR = 120
const FOG_FAR = 950
const PIXEL_RATIO_MAX = 2
const GROUND_SIZE = 6000
const GROUND_COLOR = 0x4d7a3a
const ASPHALT_COLOR = 0x3a3f4a
const ASPHALT_DARK = 0x333842
const MARKING_COLOR = 0xf2f2ea
const CAMERA_BACK = 30
const CAMERA_UP = 3
const CAMERA_LOOK_AHEAD = 55
const CAMERA_LOOK_DOWN = 6
const PLANE_BODY_COLOR = 0xf5f7fa
const PLANE_ACCENT_COLOR = 0x1d4ed8
const PLANE_DARK_COLOR = 0x1f2937
const ENGINE_COLOR = 0x9aa4b2
const FAN_COLOR = 0x475569
const FAN_SPIN_SPEED = 22 // rad/s while flying
const TAXI_FAN_SPEED = 6
const PARTICLE_COUNT = 140
const TOUCHDOWN_PUFFS = 14
const CRASH_PUFFS = 22
/** Continuous engine-fire emission intervals (ms per puff). */
const ENGINE_FIRE_PUFF_MS = 70
const BOTH_FIRE_PUFF_MS = 40
/** Cockpit cam: reusable scratch vectors (eye position / look target, plane-local). */
const COCKPIT_LOCAL = new THREE.Vector3()
const COCKPIT_LOOK_LOCAL = new THREE.Vector3()

export type ViewMode = 'chase' | 'cockpit'

export interface EmergencyLandingViewportHandle {
  start(): void
  pause(): void
  resume(): void
  input(axis: Axis, pressed: boolean): void
  setView(mode: ViewMode): void
}

export interface HudSnapshot {
  phase: LandingState['phase']
  x: number
  y: number
  z: number
  speed: number
  vspeed: number
  windX: number
  score: number
  elapsedMs: number
  outcome: LandingState['outcome']
  crashKind: CrashKind | null
  touchdownOffset: number | null
  touchdownRate: number | null
  engineFire: 'left' | 'both' | null
  failing: boolean
}

interface ViewportProps {
  onHud(update: HudSnapshot): void
  onGameOver(summary: HudSnapshot): void
  onAutoPause(): void
  handleRef?: MutableRefObject<EmergencyLandingViewportHandle | null>
}

interface Particle {
  mesh: THREE.Mesh
  life: number
  maxLife: number
  velocity: THREE.Vector3
  growth: number
  isFire: boolean
}

// Fixed scenery layout (no RNG → deterministic, hydration-safe).
const BUILDINGS: Array<[x: number, zFromStart: number, w: number, h: number, d: number]> = [
  [70, 950, 24, 14, 30],
  [-85, 1050, 30, 10, 24],
  [95, 1150, 18, 20, 18],
  [-70, 1250, 26, 8, 40],
  [120, 1350, 22, 12, 22],
  [-110, 1450, 28, 16, 28],
  [60, 600, 16, 8, 16],
  [-65, 500, 14, 10, 14],
]

const CLOUDS: Array<[x: number, y: number, zFromStart: number, r: number]> = [
  [90, 90, 250, 18],
  [-120, 120, 400, 24],
  [60, 110, 700, 15],
  [-70, 80, 900, 20],
  [150, 100, 1100, 26],
  [-160, 130, 1250, 18],
  [30, 140, 1500, 22],
]

const EmergencyLandingViewport = ({ onHud, onGameOver, onAutoPause, handleRef }: ViewportProps) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rafRef = useRef<number | null>(null)
  const runningRef = useRef(false)
  const stateRef = useRef<LandingState>(createInitialState())
  const lastTimeRef = useRef(0)
  const accRef = useRef(0)
  const lastHudRef = useRef(0)
  const fanAngleRef = useRef(0)
  const cameraShakeRef = useRef(0)
  const prevPhaseRef = useRef<LandingState['phase']>('idle')
  const engineFireAccRef = useRef(0)
  const viewModeRef = useRef<ViewMode>('chase')
  const [webglFailed, setWebglFailed] = useState(false)

  // Tracked disposables
  const geometriesRef = useRef<THREE.BufferGeometry[]>([])
  const materialsRef = useRef<THREE.Material[]>([])
  const groupsRef = useRef<THREE.Group[]>([])
  const particlesRef = useRef<Particle[]>([])

  // Model part refs for per-frame animation
  const planeGroupRef = useRef<THREE.Group | null>(null)
  const fanLeftRef = useRef<THREE.Mesh | null>(null)
  const fanRightRef = useRef<THREE.Mesh | null>(null)
  const blobShadowRef = useRef<THREE.Mesh | null>(null)
  const windsockRef = useRef<THREE.Group | null>(null)

  function trackGeometry(g: THREE.BufferGeometry) {
    geometriesRef.current.push(g)
    return g
  }
  function trackMaterial<T extends THREE.Material>(m: T): T {
    materialsRef.current.push(m)
    return m
  }

  function initScene() {
    if (!containerRef.current) return
    if (rendererRef.current) return // strict-mode double-mount guard
    const container = containerRef.current
    const w = container.clientWidth
    const h = container.clientHeight

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    } catch {
      // Hardware/WebGL context unavailable — retry with a minimal config before giving up.
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false })
      } catch {
        setWebglFailed(true)
        return
      }
    }
    renderer.setSize(w, h, true)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, PIXEL_RATIO_MAX))
    renderer.setClearColor(SKY_COLOR, 1)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(SKY_COLOR)
    scene.fog = new THREE.Fog(SKY_COLOR, FOG_NEAR, FOG_FAR)
    sceneRef.current = scene

    const camera = new THREE.PerspectiveCamera(60, w / h, 0.5, 2200)
    scene.add(camera)
    cameraRef.current = camera

    scene.add(new THREE.HemisphereLight(0xcfe4f7, 0x3d5228, 1.1))
    const sun = new THREE.DirectionalLight(0xfff3d6, 1.4)
    sun.position.set(-120, 180, 60)
    scene.add(sun)

    // --- Ground ---
    const groundGeom = trackGeometry(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE))
    const groundMat = trackMaterial(new THREE.MeshLambertMaterial({ color: GROUND_COLOR }))
    const ground = new THREE.Mesh(groundGeom, groundMat)
    ground.rotation.x = -Math.PI / 2
    ground.position.set(0, -0.15, -1000)
    scene.add(ground)

    // --- Runway slab ---
    const runwayLength = RUNWAY_END_M - RUNWAY_START_M
    const runwayGeom = trackGeometry(new THREE.BoxGeometry(RUNWAY_HALF_WIDTH_M * 2, 0.3, runwayLength))
    const runwayMat = trackMaterial(new THREE.MeshLambertMaterial({ color: ASPHALT_COLOR }))
    const runway = new THREE.Mesh(runwayGeom, runwayMat)
    runway.position.set(0, 0, -(RUNWAY_START_M + runwayLength / 2))
    scene.add(runway)
    const groups = new THREE.Group()
    scene.add(groups)
    groupsRef.current.push(groups)

    // Centerline dashes + threshold stripes + edge lights into `groups`
    const dashGeom = trackGeometry(new THREE.BoxGeometry(1.2, 0.05, 12))
    const markMat = trackMaterial(new THREE.MeshLambertMaterial({ color: MARKING_COLOR }))
    for (let z = RUNWAY_START_M + 40; z < RUNWAY_END_M - 30; z += 60) {
      const dash = new THREE.Mesh(dashGeom, markMat)
      dash.position.set(0, 0.18, -z)
      groups.add(dash)
    }
    const stripeGeom = trackGeometry(new THREE.BoxGeometry(2.2, 0.05, 16))
    for (let i = -3; i <= 3; i++) {
      const stripe = new THREE.Mesh(stripeGeom, markMat)
      stripe.position.set(i * 4, 0.18, -(RUNWAY_START_M + 12))
      groups.add(stripe)
    }
    const lightGeom = trackGeometry(new THREE.SphereGeometry(0.35, 6, 6))
    const lightMat = trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xfff0a0 })
    )
    for (let z = RUNWAY_START_M; z <= RUNWAY_END_M; z += 75) {
      for (const side of [-1, 1]) {
        const light = new THREE.Mesh(lightGeom, lightMat)
        light.position.set(side * (RUNWAY_HALF_WIDTH_M + 1), 0.4, -z)
        groups.add(light)
      }
    }

    // Approach lights before the threshold
    const approachMat = trackMaterial(new THREE.MeshBasicMaterial({ color: 0xff6b6b }))
    for (let i = 1; i <= 6; i++) {
      const light = new THREE.Mesh(lightGeom, approachMat)
      light.position.set(0, 0.6, -(RUNWAY_START_M - i * 60))
      groups.add(light)
    }

    // --- Windsock at the threshold ---
    const sockGroup = new THREE.Group()
    const poleGeom = trackGeometry(new THREE.CylinderGeometry(0.15, 0.15, 8, 6))
    const poleMat = trackMaterial(new THREE.MeshLambertMaterial({ color: 0xd1d5db }))
    const pole = new THREE.Mesh(poleGeom, poleMat)
    pole.position.y = 4
    sockGroup.add(pole)
    const sockGeom = trackGeometry(new THREE.CylinderGeometry(0.3, 0.9, 4, 8, 1, true))
    const sockMat = trackMaterial(
      new THREE.MeshLambertMaterial({ color: 0xff8c42, side: THREE.DoubleSide })
    )
    const sock = new THREE.Mesh(sockGeom, sockMat)
    sock.rotation.z = Math.PI / 2
    sock.position.set(2, 7.6, 0)
    sockGroup.add(sock)
    sockGroup.position.set(RUNWAY_HALF_WIDTH_M + 12, 0, -RUNWAY_START_M)
    scene.add(sockGroup)
    windsockRef.current = sockGroup

    // --- Scenery: buildings + clouds ---
    const bldgMat = trackMaterial(new THREE.MeshLambertMaterial({ color: 0x8a94a6 }))
    const bldgGeom = trackGeometry(new THREE.BoxGeometry(1, 1, 1))
    for (const [bx, bz, bw, bh, bd] of BUILDINGS) {
      const b = new THREE.Mesh(bldgGeom, bldgMat)
      b.position.set(bx, bh / 2, -bz)
      b.scale.set(bw, bh, bd)
      groups.add(b)
    }
    const cloudMat = trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
    )
    const cloudGeom = trackGeometry(new THREE.SphereGeometry(1, 8, 6))
    for (const [cx, cy, cz, r] of CLOUDS) {
      const c = new THREE.Mesh(cloudGeom, cloudMat)
      c.position.set(cx, cy, -cz)
      c.scale.set(r, r * 0.4, r * 0.7)
      groups.add(c)
    }

    // --- Plane (twin-engine airliner) ---
    const plane = buildPlane()
    planeGroupRef.current = plane
    scene.add(plane)

    // --- Blob shadow ---
    const shadowGeom = trackGeometry(new THREE.CircleGeometry(7, 20))
    const shadowMat = trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0x1e2b1a, transparent: true, opacity: 0.3, depthWrite: false })
    )
    const blob = new THREE.Mesh(shadowGeom, shadowMat)
    blob.rotation.x = -Math.PI / 2
    blob.position.y = 0.05
    blob.renderOrder = 1
    scene.add(blob)
    blobShadowRef.current = blob

    // --- Particle pool (smoke/fire) ---
    const puffGeom = trackGeometry(new THREE.SphereGeometry(1, 8, 6))
    const puffMat = trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0, depthWrite: false })
    )
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const mesh = new THREE.Mesh(puffGeom, puffMat.clone())
      mesh.visible = false
      scene.add(mesh)
      particlesRef.current.push({
        mesh,
        life: 0,
        maxLife: 1,
        velocity: new THREE.Vector3(),
        growth: 1,
        isFire: false,
      })
    }
    ;(scene as any).__groups = groups
  }

  /** Build the plane model. Returns the group; refs for fans are set here. */
  function buildPlane(): THREE.Group {
    const plane = new THREE.Group()

    const bodyMat = trackMaterial(new THREE.MeshLambertMaterial({ color: PLANE_BODY_COLOR }))
    const accentMat = trackMaterial(new THREE.MeshLambertMaterial({ color: PLANE_ACCENT_COLOR }))
    const darkMat = trackMaterial(new THREE.MeshLambertMaterial({ color: PLANE_DARK_COLOR }))
    const engineMat = trackMaterial(new THREE.MeshLambertMaterial({ color: ENGINE_COLOR }))
    const fanMat = trackMaterial(new THREE.MeshLambertMaterial({ color: FAN_COLOR }))

    // Fuselage — a cylinder lying along z, nose toward -z
    const fuselageGeom = trackGeometry(new THREE.CylinderGeometry(1.1, 1.1, 11, 10))
    const fuselage = new THREE.Mesh(fuselageGeom, bodyMat)
    fuselage.rotation.x = Math.PI / 2
    plane.add(fuselage)

    // Nose cone
    const noseGeom = trackGeometry(new THREE.ConeGeometry(1.1, 2.6, 10))
    const nose = new THREE.Mesh(noseGeom, darkMat)
    nose.rotation.x = -Math.PI / 2
    nose.position.z = -6.8
    plane.add(nose)

    // Cockpit windows
    const cockpitGeom = trackGeometry(new THREE.BoxGeometry(1.5, 0.5, 0.15))
    const cockpit = new THREE.Mesh(cockpitGeom, accentMat)
    cockpit.position.set(0, 0.55, -5.6)
    plane.add(cockpit)

    // Tail cone
    const tailGeom = trackGeometry(new THREE.ConeGeometry(1.1, 3, 10))
    const tail = new THREE.Mesh(tailGeom, bodyMat)
    tail.rotation.x = Math.PI / 2
    tail.position.z = 7
    plane.add(tail)

    // Wings
    const wingGeom = trackGeometry(new THREE.BoxGeometry(18, 0.25, 3))
    const wing = new THREE.Mesh(wingGeom, accentMat)
    wing.position.set(0, 0.4, 0.8)
    plane.add(wing)
    // Wingtips
    const tipGeom = trackGeometry(new THREE.BoxGeometry(0.3, 1, 2))
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(tipGeom, accentMat)
      tip.position.set(side * 9, 0.9, 0.8)
      plane.add(tip)
    }

    // --- ENGINES: nacelle + intake fan under each wing ---
    const nacelleGeom = trackGeometry(new THREE.CylinderGeometry(0.95, 0.8, 3.4, 10))
    const nacelleCapGeom = trackGeometry(new THREE.SphereGeometry(0.95, 10, 6))
    const pylonGeom = trackGeometry(new THREE.BoxGeometry(0.35, 1.1, 1.6))
    const fanGeom = trackGeometry(new THREE.CircleGeometry(0.8, 10))
    for (const side of [-1, 1]) {
      const nacelle = new THREE.Mesh(nacelleGeom, engineMat)
      nacelle.rotation.x = Math.PI / 2
      nacelle.position.set(side * 5.2, -0.5, -0.4)
      plane.add(nacelle)
      const cap = new THREE.Mesh(nacelleCapGeom, engineMat)
      cap.position.set(side * 5.2, -0.5, 1.2)
      plane.add(cap)
      const pylon = new THREE.Mesh(pylonGeom, engineMat)
      pylon.position.set(side * 5.2, 0.25, -0.2)
      plane.add(pylon)
      // Spinning intake fan
      const fan = new THREE.Mesh(fanGeom, fanMat)
      fan.position.set(side * 5.2, -0.5, -2.15)
      plane.add(fan)
      if (side < 0) fanLeftRef.current = fan
      else fanRightRef.current = fan
    }

    // Tail stabilizers
    const vstabGeom = trackGeometry(new THREE.BoxGeometry(0.3, 4.5, 3))
    const vstab = new THREE.Mesh(vstabGeom, accentMat)
    vstab.position.set(0, 2.8, 7)
    plane.add(vstab)
    const hstabGeom = trackGeometry(new THREE.BoxGeometry(7, 0.2, 2))
    const hstab = new THREE.Mesh(hstabGeom, accentMat)
    hstab.position.set(0, 1, 7)
    plane.add(hstab)

    // Landing gear (3 wheels) — always down for landing
    const gearGeom = trackGeometry(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 6))
    const wheelGeom = trackGeometry(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 8))
    const gearMat = trackMaterial(new THREE.MeshLambertMaterial({ color: 0x6b7280 }))
    const wheels: Array<[number, number, number]> = [
      [0, -2.2, -4.6], // nose gear
      [-2.6, -2.4, 1.2], // left main
      [2.6, -2.4, 1.2], // right main
    ]
    for (const [gx, gy, gz] of wheels) {
      const strut = new THREE.Mesh(gearGeom, gearMat)
      strut.position.set(gx, gy + 0.7, gz)
      plane.add(strut)
      const wheel = new THREE.Mesh(wheelGeom, darkMat)
      wheel.rotation.z = Math.PI / 2
      wheel.position.set(gx, gy, gz)
      plane.add(wheel)
    }

    return plane
  }

  /** Spawn puffs of smoke (isFire=false) or fire+smoke (isFire=true); scale shrinks them. */
  function spawnPuffs(
    worldPos: THREE.Vector3,
    count: number,
    isFire: boolean,
    forwardSpeed: number,
    scale = 1
  ) {
    let spawned = 0
    for (const p of particlesRef.current) {
      if (spawned >= count) break
      if (p.life > 0) continue
      const fireRoll = isFire && spawned % 3 === 0
      p.isFire = fireRoll
      p.maxLife = fireRoll ? 0.7 + Math.random() * 0.4 : 1.4 + Math.random() * 0.8
      p.life = p.maxLife
      p.growth = (fireRoll ? 9 : 4 + Math.random() * 3) * scale
      p.mesh.position.copy(worldPos).add(
        new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 0.8, (Math.random() - 0.5) * 3)
      )
      p.velocity.set(
        (Math.random() - 0.5) * 3,
        fireRoll ? 4 + Math.random() * 4 : 1.5 + Math.random() * 2,
        forwardSpeed * 0.25 + (Math.random() - 0.5) * 4
      )
      p.mesh.scale.setScalar((fireRoll ? 1.6 : 1) * Math.max(0.2, scale))
      const mat = p.mesh.material as THREE.MeshBasicMaterial
      mat.color.setHex(fireRoll ? 0xff7722 : isFire ? 0x333333 : 0xe8e8e8)
      mat.opacity = fireRoll ? 0.95 : 0.55
      p.mesh.visible = true
      spawned++
    }
  }

  function updateParticles(dt: number) {
    for (const p of particlesRef.current) {
      if (p.life <= 0) continue
      p.life -= dt
      if (p.life <= 0) {
        p.mesh.visible = false
        continue
      }
      const t = p.life / p.maxLife // 1 → 0
      p.mesh.position.addScaledVector(p.velocity, dt)
      p.velocity.multiplyScalar(1 - 1.2 * dt)
      p.mesh.scale.addScalar(p.growth * dt)
      const mat = p.mesh.material as THREE.MeshBasicMaterial
      mat.opacity = t * (p.isFire ? 0.95 : 0.55)
    }
  }

  function cleanup() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    const renderer = rendererRef.current
    const scene = sceneRef.current
    if (scene) {
      scene.remove(planeGroupRef.current!)
      scene.remove(blobShadowRef.current!)
      scene.remove(windsockRef.current!)
      const groups = (scene as any).__groups
      if (groups) scene.remove(groups)
      particlesRef.current.forEach((p) => scene.remove(p.mesh))
      particlesRef.current = []
    }
    if (renderer) {
      renderer.dispose()
      renderer.forceContextLoss()
      const canvas = renderer.domElement
      if (canvas && canvas.parentElement) canvas.parentElement.removeChild(canvas)
    }
    rendererRef.current = null
    sceneRef.current = null
    cameraRef.current = null
    planeGroupRef.current = null
    fanLeftRef.current = null
    fanRightRef.current = null
    blobShadowRef.current = null
    windsockRef.current = null
    geometriesRef.current.forEach((g) => g.dispose())
    geometriesRef.current = []
    materialsRef.current.forEach((m) => m.dispose())
    materialsRef.current = []
  }

  function onResize() {
    const renderer = rendererRef.current
    const camera = cameraRef.current
    const container = containerRef.current
    if (!renderer || !camera || !container) return
    const w = container.clientWidth
    const h = container.clientHeight
    if (w === 0 || h === 0) return
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, true)
  }

  function onVisibilityChange() {
    if (document.hidden && runningRef.current) {
      runningRef.current = false
      onAutoPause()
    }
  }

  function snapshot(s: LandingState): HudSnapshot {
    return {
      phase: s.phase,
      x: s.x,
      y: s.y,
      z: s.z,
      speed: s.speed,
      vspeed: s.vspeed,
      windX: s.windX,
      score: s.score,
      elapsedMs: s.elapsedMs,
      outcome: s.outcome,
      crashKind: s.crashKind,
      touchdownOffset: s.touchdownOffset,
      touchdownRate: s.touchdownRate,
      engineFire: s.engineFire,
      failing: s.failing,
    }
  }

  function loop(now: number) {
    rafRef.current = requestAnimationFrame(loop)
    const dtMs = Math.min(100, now - lastTimeRef.current)
    lastTimeRef.current = now
    const dt = dtMs / 1000

    if (runningRef.current) {
      accRef.current += dtMs
      const STEP_MS = 1000 / 60
      let steps = 0
      while (accRef.current >= STEP_MS && steps < 5) {
        stateRef.current = tick(stateRef.current, STEP_MS)
        accRef.current -= STEP_MS
        steps++
      }
      if (steps === 5) accRef.current = 0

      const s = stateRef.current

      // Phase-transition effects
      if (s.phase !== prevPhaseRef.current) {
        if (s.phase === 'taxiing') {
          spawnPuffs(new THREE.Vector3(s.x, 0.6, -s.z), TOUCHDOWN_PUFFS, false, s.speed)
          cameraShakeRef.current = 0.25
        } else if (s.phase === 'crashing') {
          spawnPuffs(new THREE.Vector3(s.x, 1.2, -s.z), CRASH_PUFFS, true, s.speed)
          cameraShakeRef.current = 1
        }
        prevPhaseRef.current = s.phase
        onHud(snapshot(s)) // emit immediately on transitions
        if (s.phase === 'over') {
          runningRef.current = false
          onGameOver(snapshot(s))
        }
      }

      if (runningRef.current && now - lastHudRef.current > 100) {
        lastHudRef.current = now
        onHud(snapshot(s))
      }

      // --- Engine-fire particle emission (keeps burning through the rollout) ---
      if ((s.phase === 'flying' || s.phase === 'taxiing') && s.engineFire) {
        engineFireAccRef.current += dtMs
        // Fire dies down as the plane slows and settles on the ground.
        const firePower = Math.max(
          0.25,
          Math.min(1, (s.speed / FORWARD_SPEED_MPS) * 0.7 + (s.y / 50) * 0.3)
        )
        const interval =
          (s.engineFire === 'both' ? BOTH_FIRE_PUFF_MS : ENGINE_FIRE_PUFF_MS) / firePower
        const plane = planeGroupRef.current
        while (engineFireAccRef.current >= interval) {
          engineFireAccRef.current -= interval
          if (!plane) break
          if (s.engineFire === 'both') {
            // Death dive: twin fireballs streaming behind both nacelles.
            spawnPuffs(plane.localToWorld(new THREE.Vector3(-5.2, -0.3, -0.6)), 1, true, s.speed, firePower)
            spawnPuffs(plane.localToWorld(new THREE.Vector3(5.2, -0.3, -0.6)), 1, true, s.speed, firePower)
          } else {
            spawnPuffs(plane.localToWorld(new THREE.Vector3(-5.2, -0.3, -0.6)), 2, true, s.speed, firePower)
          }
        }
      } else {
        engineFireAccRef.current = 0
      }
    }

    syncScene(dt)
    updateParticles(dt)
    rendererRef.current?.render(sceneRef.current!, cameraRef.current!)
  }

  function syncScene(dt: number) {
    const s = stateRef.current
    const camera = cameraRef.current
    const plane = planeGroupRef.current
    const blob = blobShadowRef.current
    if (!camera || !plane || !blob) return

    // Plane transform: logic z grows toward the runway; the scene flies toward -z.
    plane.position.set(s.x, s.y + 1.2, -s.z)

    // Orientation
    if (s.phase === 'crashing') {
      // Tumble as it skids to a stop
      const t = Math.min(1, s.animMs / 900)
      plane.rotation.z = t * 0.9
      plane.rotation.x = t * 0.35
      plane.rotation.y = t * 0.25
    } else {
      plane.rotation.set(0, 0, 0)
      plane.rotation.z = THREE.MathUtils.degToRad(s.roll * -28) // bank
      // Nose up with pitch input; extra nose-down attitude in the death dive.
      plane.rotation.x = THREE.MathUtils.degToRad(s.pitch * 10 + (s.failing ? -12 : 0))
    }

    // Fans (dead once both engines are gone)
    const fanSpeed =
      s.failing || (s.phase !== 'flying' && s.phase !== 'taxiing')
        ? 0
        : s.phase === 'flying'
          ? FAN_SPIN_SPEED
          : TAXI_FAN_SPEED
    fanAngleRef.current += fanSpeed * dt
    if (fanLeftRef.current) fanLeftRef.current.rotation.z = fanAngleRef.current
    if (fanRightRef.current) fanRightRef.current.rotation.z = -fanAngleRef.current

    // Blob shadow follows beneath the plane, fading with altitude
    blob.position.set(s.x, 0.05, -s.z)
    const altFactor = Math.max(0, 1 - s.y / 120)
    const shadowMat = blob.material as THREE.MeshBasicMaterial
    shadowMat.opacity = 0.08 + 0.25 * altFactor
    blob.scale.setScalar(0.6 + altFactor * 0.5)

    // Windsock leans with the crosswind
    const sock = windsockRef.current
    if (sock) {
      const windNorm = s.windX / WIND_MAX_MPS // -1..1
      sock.scale.x = 0.4 + 0.6 * Math.abs(windNorm)
      sock.scale.y = 1 - 0.25 * Math.abs(windNorm)
      // Point downwind (wind>0 pushes the plane right → sock points right, +x)
      sock.rotation.y = -Math.PI / 2 + (windNorm > 0 ? 0 : Math.PI)
    }

    // Camera: chase cam eases along behind the plane; cockpit cam rides at the
    // windshield, tilted by the plane's own bank and pitch.
    if (viewModeRef.current === 'cockpit') {
      plane.visible = false
      const ease = 1 - Math.exp(-10 * dt)
      const target = plane.localToWorld(COCKPIT_LOCAL.set(0, 2.1, -3.2))
      camera.position.lerp(target, ease)
      if (cameraShakeRef.current > 0.001) {
        cameraShakeRef.current *= Math.exp(-3 * dt)
        const amp = cameraShakeRef.current
        camera.position.x += (Math.random() - 0.5) * amp * 1.6
        camera.position.y += (Math.random() - 0.5) * amp * 1.2
      }
      camera.lookAt(plane.localToWorld(COCKPIT_LOOK_LOCAL.set(0, 1.4, -90)))
    } else {
      plane.visible = true
      const camTargetX = s.x * 0.85
      const camTargetY = Math.max(4, s.y + CAMERA_UP)
      const camTargetZ = -s.z + CAMERA_BACK + Math.min(18, s.y * 0.12)
      const ease = 1 - Math.exp(-4 * dt)
      camera.position.x += (camTargetX - camera.position.x) * ease
      camera.position.y += (camTargetY - camera.position.y) * ease
      camera.position.z += (camTargetZ - camera.position.z) * ease

      // Crash/touchdown shake
      if (cameraShakeRef.current > 0.001) {
        cameraShakeRef.current *= Math.exp(-3 * dt)
        const amp = cameraShakeRef.current
        camera.position.x += (Math.random() - 0.5) * amp * 1.6
        camera.position.y += (Math.random() - 0.5) * amp * 1.2
      }

      camera.lookAt(s.x * 0.5, Math.max(1, s.y - CAMERA_LOOK_DOWN), -s.z - CAMERA_LOOK_AHEAD)
    }
  }

  // --- Public handle ---
  useEffect(() => {
    if (!handleRef) return
    handleRef.current = {
      start() {
        if (!rendererRef.current) return
        if (runningRef.current) return
        stateRef.current = startGame()
        prevPhaseRef.current = 'flying'
        particlesRef.current.forEach((p) => {
          p.life = 0
          p.mesh.visible = false
        })
        runningRef.current = true
        lastTimeRef.current = performance.now()
        accRef.current = 0
        lastHudRef.current = 0
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(loop)
        }
      },
      pause() {
        runningRef.current = false
      },
      resume() {
        if (!rendererRef.current) return
        if (runningRef.current) return
        runningRef.current = true
        lastTimeRef.current = performance.now()
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(loop)
        }
      },
      input(axis: Axis, pressed: boolean) {
        stateRef.current = setInput(stateRef.current, axis, pressed)
      },
      setView(mode: ViewMode) {
        viewModeRef.current = mode
      },
    }
    return () => {
      handleRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleRef])

  // --- Lifecycle ---
  useEffect(() => {
    initScene()
    onResize()
    // Place the camera at a sensible idle spot before the first run.
    const camera = cameraRef.current
    if (camera) {
      camera.position.set(0, 22, 45)
      camera.lookAt(0, 6, -80)
    }
    const state = stateRef.current
    const plane = planeGroupRef.current
    if (plane) plane.position.set(state.x, state.y + 1.2, -state.z)
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl border border-dark-700 bg-dark-950 touch-none select-none"
      style={{ aspectRatio: '4 / 3' }}
      aria-label="Emergency Landing 3D viewport"
    >
      {webglFailed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
          <span className="text-3xl" aria-hidden>
            🛬
          </span>
          <p className="text-sm font-semibold text-white">3D rendering unavailable</p>
          <p className="max-w-xs text-xs text-gray-400">
            Your browser or GPU driver blocked WebGL. Enable hardware acceleration in the browser
            settings, update your graphics driver, or try another browser.
          </p>
        </div>
      )}
    </div>
  )
}

export default EmergencyLandingViewport
