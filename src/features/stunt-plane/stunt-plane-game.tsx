'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import * as THREE from 'three'
import {
  GAME_DURATION_MS,
  GATE_RADIUS,
  GROUND_LEVEL,
  COURSE_LENGTH,
  BOOST_DURATION_MS,
  BOOST_COOLDOWN_MS,
  MAX_COMBO,
  tick,
  startGame,
  setControl,
  createInitialState,
  getNextGate,
  type GameState,
  type ControlState,
} from './logic'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
import { useSound } from '@/lib/sound/sound-context'
import { Button } from '@/components/ui/button'

const TICK_MS = 16 // ~60fps

type SaveState = 'saving' | 'saved' | 'error' | 'guest' | null
type CameraMode = 'third' | 'first'

export function StuntPlaneGame() {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<{
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    renderer: THREE.WebGLRenderer
    plane: THREE.Group
    propeller: THREE.Mesh
    gates: THREE.Group[]
    groundPlane: THREE.Mesh
    gateArrow: THREE.Group
    sceneryGroup: THREE.Group
  } | null>(null)
  const stateRef = useRef<GameState>(createInitialState())
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const animationRef = useRef<number | null>(null)
  const submittedRef = useRef(false)
  const cameraModeRef = useRef<CameraMode>('third')
  const fpvArrowRef = useRef<HTMLDivElement>(null)

  const [state, setState] = useState<GameState>(createInitialState)
  const [best, setBest] = useState<number | null>(null)
  const [saveState, setSaveState] = useState<SaveState>(null)
  const [comboFlash, setComboFlash] = useState(false)
  const [stuntFlash, setStuntFlash] = useState<string | null>(null)
  const [cameraMode, setCameraMode] = useState<CameraMode>('third')

  const { player } = useAuth()
  const { startRun, submitScore } = useScoreSubmit()
  const { play } = useSound()

  // Fetch personal best
  useEffect(() => {
    if (!player) {
      setBest(null)
      return
    }
    fetch('/api/scores/personal-best?game=stunt-plane')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.personalBest) setBest(json.data.personalBest.score)
      })
      .catch(() => {})
  }, [player])

  // Initialize Three.js scene
  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const width = container.clientWidth
    const height = container.clientHeight

    // Scene
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x87ceeb)
    scene.fog = new THREE.Fog(0x87ceeb, 100, 1500)

    // Camera
    const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 2000)
    camera.position.set(0, 55, -15)
    camera.lookAt(0, 50, 50)

    // Renderer
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true

    // Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6)
    scene.add(ambientLight)

    const sunLight = new THREE.DirectionalLight(0xffffff, 1)
    sunLight.position.set(100, 200, 50)
    sunLight.castShadow = true
    scene.add(sunLight)

    // Ground - large enough to cover the full course
    const groundGeom = new THREE.PlaneGeometry(4000, 6000)
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x228b22 })
    const groundPlane = new THREE.Mesh(groundGeom, groundMat)
    groundPlane.rotation.x = -Math.PI / 2
    groundPlane.position.set(0, 0, COURSE_LENGTH / 2) // Center along the course
    groundPlane.receiveShadow = true
    scene.add(groundPlane)

    // Runway strip (visual reference)
    const runwayGeom = new THREE.PlaneGeometry(30, COURSE_LENGTH + 200)
    const runwayMat = new THREE.MeshLambertMaterial({ color: 0x444444 })
    const runway = new THREE.Mesh(runwayGeom, runwayMat)
    runway.rotation.x = -Math.PI / 2
    runway.position.set(0, 0.1, COURSE_LENGTH / 2)
    scene.add(runway)

    // Ground scenery (trees, buildings, etc.)
    // Lowest ring: center y=20, radius 12 → ring bottom reaches y=8.
    // Everything under the flight corridor (|x| <= 200) stays <= 7 tall so
    // rings never intersect scenery. Tall items (wind turbines) are pushed
    // far outside the corridor (|x| >= 250; rings max out around |x| = 162).
    const sceneryGroup = new THREE.Group()
    const SCENERY_MAX_HEIGHT = 7

    // Helper to create a simple tree
    const createTree = (x: number, z: number, scale: number = 1) => {
      const tree = new THREE.Group()
      // Trunk
      const trunkGeom = new THREE.CylinderGeometry(0.3 * scale, 0.5 * scale, 3 * scale, 6)
      const trunkMat = new THREE.MeshLambertMaterial({ color: 0x8b4513 })
      const trunk = new THREE.Mesh(trunkGeom, trunkMat)
      trunk.position.y = 1.5 * scale
      trunk.castShadow = true
      tree.add(trunk)
      // Foliage (cone shape)
      const foliageGeom = new THREE.ConeGeometry(2.5 * scale, 5 * scale, 6)
      const foliageMat = new THREE.MeshLambertMaterial({ color: 0x228b22 })
      const foliage = new THREE.Mesh(foliageGeom, foliageMat)
      foliage.position.y = 5 * scale
      foliage.castShadow = true
      tree.add(foliage)
      tree.position.set(x, 0, z)
      return tree
    }

    // Helper to create a building
    const createBuilding = (x: number, z: number, w: number, d: number, h: number, color: number) => {
      const height = Math.min(h, SCENERY_MAX_HEIGHT) // Cap height
      const geom = new THREE.BoxGeometry(w, height, d)
      const mat = new THREE.MeshLambertMaterial({ color })
      const building = new THREE.Mesh(geom, mat)
      building.position.set(x, height / 2, z)
      building.castShadow = true
      building.receiveShadow = true
      return building
    }

    // Helper to create a wind turbine
    const createWindTurbine = (x: number, z: number) => {
      const turbine = new THREE.Group()
      // Tower
      const towerGeom = new THREE.CylinderGeometry(0.3, 0.6, 10, 8)
      const towerMat = new THREE.MeshLambertMaterial({ color: 0xeeeeee })
      const tower = new THREE.Mesh(towerGeom, towerMat)
      tower.position.y = 5
      turbine.add(tower)
      // Hub
      const hubGeom = new THREE.SphereGeometry(0.5, 8, 8)
      const hub = new THREE.Mesh(hubGeom, towerMat)
      hub.position.y = 10
      turbine.add(hub)
      // Blades
      for (let i = 0; i < 3; i++) {
        const bladeGeom = new THREE.BoxGeometry(0.3, 4, 0.1)
        const blade = new THREE.Mesh(bladeGeom, towerMat)
        blade.position.y = 10
        blade.rotation.z = (i * Math.PI * 2) / 3
        blade.position.x = Math.sin(blade.rotation.z) * 2
        blade.position.y = 10 + Math.cos(blade.rotation.z) * 2
        turbine.add(blade)
      }
      turbine.position.set(x, 0, z)
      return turbine
    }

    // Scatter trees along the course (avoid runway area: |x| > 25)
    // Max scale 0.8 → tree tops at ~6, safely below ring bottoms (y=8)
    for (let z = 50; z < COURSE_LENGTH; z += 80) {
      // Left side trees
      for (let i = 0; i < 4; i++) {
        const x = -40 - Math.random() * 150
        const zOffset = (Math.random() - 0.5) * 60
        const scale = 0.5 + Math.random() * 0.3
        sceneryGroup.add(createTree(x, z + zOffset, scale))
      }
      // Right side trees
      for (let i = 0; i < 4; i++) {
        const x = 40 + Math.random() * 150
        const zOffset = (Math.random() - 0.5) * 60
        const scale = 0.5 + Math.random() * 0.3
        sceneryGroup.add(createTree(x, z + zOffset, scale))
      }
    }

    // Add some building clusters
    const buildingPositions = [
      { x: -120, z: 300 },
      { x: 150, z: 600 },
      { x: -180, z: 1000 },
      { x: 200, z: 1400 },
      { x: -100, z: 1800 },
      { x: 160, z: 2200 },
    ]
    const buildingColors = [0x888888, 0x999999, 0x777777, 0xaaaaaa, 0x666666]
    for (const pos of buildingPositions) {
      // Create a small cluster of 2-4 buildings
      const count = 2 + Math.floor(Math.random() * 3)
      for (let i = 0; i < count; i++) {
        const x = pos.x + (Math.random() - 0.5) * 40
        const z = pos.z + (Math.random() - 0.5) * 40
        const w = 8 + Math.random() * 12
        const d = 8 + Math.random() * 12
        const h = 4 + Math.random() * 3 // 4-7 tall, below ring bottoms (y=8)
        const color = buildingColors[Math.floor(Math.random() * buildingColors.length)]
        sceneryGroup.add(createBuilding(x, z, w, d, h, color))
      }
    }

    // Add wind turbines along the sides
    const turbinePositions = [
      { x: -250, z: 400 },
      { x: 280, z: 800 },
      { x: -300, z: 1200 },
      { x: 320, z: 1600 },
      { x: -270, z: 2000 },
    ]
    for (const pos of turbinePositions) {
      sceneryGroup.add(createWindTurbine(pos.x, pos.z))
    }

    // Add some haystacks/farm elements
    const hayGeom = new THREE.CylinderGeometry(2, 2.5, 2, 8)
    const hayMat = new THREE.MeshLambertMaterial({ color: 0xdaa520 })
    for (let i = 0; i < 20; i++) {
      const side = Math.random() > 0.5 ? 1 : -1
      const x = side * (60 + Math.random() * 100)
      const z = 100 + Math.random() * (COURSE_LENGTH - 200)
      const hay = new THREE.Mesh(hayGeom, hayMat)
      hay.position.set(x, 1, z)
      hay.castShadow = true
      sceneryGroup.add(hay)
    }

    scene.add(sceneryGroup)

    // Build plane model
    const plane = new THREE.Group()

    // Fuselage
    const fuselageGeom = new THREE.CylinderGeometry(0.8, 0.5, 6, 8)
    const fuselageMat = new THREE.MeshLambertMaterial({ color: 0xff4444 })
    const fuselage = new THREE.Mesh(fuselageGeom, fuselageMat)
    fuselage.rotation.x = Math.PI / 2
    fuselage.castShadow = true
    plane.add(fuselage)

    // Nose cone
    const noseGeom = new THREE.ConeGeometry(0.5, 1.5, 8)
    const noseMat = new THREE.MeshLambertMaterial({ color: 0xffcc00 })
    const nose = new THREE.Mesh(noseGeom, noseMat)
    nose.rotation.x = -Math.PI / 2
    nose.position.z = 3.5
    nose.castShadow = true
    plane.add(nose)

    // Wings
    const wingGeom = new THREE.BoxGeometry(10, 0.2, 2)
    const wingMat = new THREE.MeshLambertMaterial({ color: 0xffffff })
    const wings = new THREE.Mesh(wingGeom, wingMat)
    wings.position.z = -0.5
    wings.castShadow = true
    plane.add(wings)

    // Tail
    const tailGeom = new THREE.BoxGeometry(3, 0.15, 1)
    const tail = new THREE.Mesh(tailGeom, wingMat)
    tail.position.z = -2.8
    plane.add(tail)

    // Vertical stabilizer
    const finGeom = new THREE.BoxGeometry(0.15, 1.5, 1)
    const fin = new THREE.Mesh(finGeom, new THREE.MeshLambertMaterial({ color: 0xff4444 }))
    fin.position.set(0, 0.7, -2.8)
    plane.add(fin)

    // Propeller
    const propGeom = new THREE.BoxGeometry(0.1, 2.5, 0.3)
    const propMat = new THREE.MeshLambertMaterial({ color: 0x333333 })
    const propeller = new THREE.Mesh(propGeom, propMat)
    propeller.position.z = 4.2
    plane.add(propeller)

    plane.position.set(0, 50, 0)
    scene.add(plane)

    // Gate arrow indicator
    const gateArrow = new THREE.Group()
    const arrowGeom = new THREE.ConeGeometry(0.5, 2, 4)
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 })
    const arrowMesh = new THREE.Mesh(arrowGeom, arrowMat)
    arrowMesh.rotation.x = Math.PI / 2
    gateArrow.add(arrowMesh)
    gateArrow.visible = false
    scene.add(gateArrow)

    // Create gates (rings)
    const gates: THREE.Group[] = []
    const gateState = stateRef.current.gates
    for (const gate of gateState) {
      const gateGroup = new THREE.Group()

      // Torus ring - default orientation: lies in XY plane, hole faces Z (forward)
      const torusGeom = new THREE.TorusGeometry(GATE_RADIUS, 0.8, 8, 24)
      const torusMat = new THREE.MeshLambertMaterial({ color: 0xffaa00 })
      const torus = new THREE.Mesh(torusGeom, torusMat)
      // No rotation needed - hole already faces Z direction
      gateGroup.add(torus)

      // Inner glow ring
      const innerGeom = new THREE.TorusGeometry(GATE_RADIUS - 1, 0.3, 8, 24)
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.5,
      })
      const inner = new THREE.Mesh(innerGeom, innerMat)
      // No rotation needed
      gateGroup.add(inner)

      gateGroup.position.set(gate.position.x, gate.position.y, gate.position.z)
      gateGroup.rotation.y = gate.heading
      scene.add(gateGroup)
      gates.push(gateGroup)
    }

    sceneRef.current = {
      scene,
      camera,
      renderer,
      plane,
      propeller,
      gates,
      groundPlane,
      gateArrow,
      sceneryGroup,
    }

    // Handle resize
    const handleResize = () => {
      if (!container || !sceneRef.current) return
      const w = container.clientWidth
      const h = container.clientHeight
      sceneRef.current.camera.aspect = w / h
      sceneRef.current.camera.updateProjectionMatrix()
      sceneRef.current.renderer.setSize(w, h)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      renderer.dispose()
    }
  }, [])

  // Render loop
  const renderScene = useCallback(() => {
    const sceneData = sceneRef.current
    if (!sceneData) return

    const { scene, camera, renderer, plane, propeller, gates, gateArrow } = sceneData
    const s = stateRef.current

    // Update plane position and rotation
    // Negate pitch for correct visual: positive pitch = nose up
    plane.position.set(s.plane.position.x, s.plane.position.y, s.plane.position.z)
    plane.rotation.set(-s.plane.pitch, s.plane.yaw, s.plane.roll, 'YXZ')

    // Spin propeller
    propeller.rotation.z += 0.5

    // Update gate colors (passed = green, next = pulsing, others = orange)
    gates.forEach((gateGroup, i) => {
      const torusMesh = gateGroup.children[0] as THREE.Mesh
      const innerMesh = gateGroup.children[1] as THREE.Mesh
      const mat = torusMesh.material as THREE.MeshLambertMaterial
      const innerMat = innerMesh.material as THREE.MeshBasicMaterial

      if (s.gates[i].passed) {
        mat.color.setHex(0x00ff00)
        innerMat.opacity = 0.2
      } else if (i === s.currentGateIndex) {
        // Pulsing effect for next gate
        const pulse = 0.5 + Math.sin(Date.now() * 0.005) * 0.5
        mat.color.setHex(0x00ffff)
        innerMat.opacity = 0.3 + pulse * 0.4
      } else {
        mat.color.setHex(0xffaa00)
        innerMat.opacity = 0.3
      }
    })

    // Update gate arrow (third-person only — FPV uses the HUD compass instead)
    const nextGate = getNextGate(s)
    const mode = cameraModeRef.current

    if (mode === 'third' && nextGate && s.phase === 'playing') {
      gateArrow.visible = true
      gateArrow.position.copy(plane.position)
      gateArrow.position.y += 3

      // Point toward next gate
      const dir = new THREE.Vector3(
        nextGate.position.x - s.plane.position.x,
        nextGate.position.y - s.plane.position.y,
        nextGate.position.z - s.plane.position.z
      ).normalize()
      gateArrow.lookAt(
        gateArrow.position.x + dir.x,
        gateArrow.position.y + dir.y,
        gateArrow.position.z + dir.z
      )
    } else {
      gateArrow.visible = false
    }

    // Camera follows plane based on mode

    if (mode === 'first') {
      // First-person: camera inside cockpit, looking forward along plane's heading
      // Position slightly behind center and up for pilot's eye level
      const cockpitOffset = new THREE.Vector3(0, 1.2, 1.5) // Up and slightly forward in cockpit
      cockpitOffset.applyEuler(new THREE.Euler(-s.plane.pitch, s.plane.yaw, s.plane.roll, 'YXZ'))
      camera.position.set(
        s.plane.position.x + cockpitOffset.x,
        s.plane.position.y + cockpitOffset.y,
        s.plane.position.z + cockpitOffset.z
      )
      // Look direction: forward along plane's heading
      const lookDir = new THREE.Vector3(0, 0, 50)
      lookDir.applyEuler(new THREE.Euler(-s.plane.pitch, s.plane.yaw, s.plane.roll, 'YXZ'))
      camera.lookAt(
        s.plane.position.x + lookDir.x,
        s.plane.position.y + lookDir.y,
        s.plane.position.z + lookDir.z
      )
      camera.up.set(0, 1, 0).applyEuler(new THREE.Euler(0, 0, s.plane.roll, 'XYZ'))
      // Hide the plane model in first-person
      plane.visible = false
    } else {
      // Third-person: camera behind and above
      plane.visible = true
      const camOffset = new THREE.Vector3(0, 8, -20)
      camOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), s.plane.yaw)
      const targetCamPos = new THREE.Vector3(
        s.plane.position.x + camOffset.x,
        s.plane.position.y + camOffset.y,
        s.plane.position.z + camOffset.z
      )
      camera.position.lerp(targetCamPos, 0.1)

      const lookTarget = new THREE.Vector3(
        s.plane.position.x,
        s.plane.position.y,
        s.plane.position.z
      )
      camera.lookAt(lookTarget)
      camera.up.set(0, 1, 0)
    }

    // FPV HUD arrow: point toward the next gate in screen space
    if (fpvArrowRef.current) {
      const arrowEl = fpvArrowRef.current
      if (mode === 'first' && nextGate && s.phase === 'playing') {
        // Direction to gate in world space
        const worldDir = new THREE.Vector3(
          nextGate.position.x - s.plane.position.x,
          nextGate.position.y - s.plane.position.y,
          nextGate.position.z - s.plane.position.z
        )
        // Transform into plane-local space using the plane's orientation
        const invQuat = plane.quaternion.clone().invert()
        worldDir.applyQuaternion(invQuat)
        // Screen-space angle: 0 = straight ahead (arrow points up), positive = clockwise (right)
        const screenAngle = Math.atan2(worldDir.x, worldDir.y)
        // Off-screen amount: how far off the forward axis (behind = |angle| > PI/2ish)
        const offAxis = Math.abs(screenAngle)
        const isBehind = worldDir.z < 0
        arrowEl.style.opacity = isBehind ? '0.5' : String(Math.max(0.35, 1 - offAxis * 0.3))
        // Orbit the arrow around screen center: rotate by angle, push out by radius.
        // The up-pointing chevron then always points toward the ring.
        arrowEl.style.transform = `rotate(${screenAngle}rad) translateY(-130px)`
        arrowEl.style.visibility = 'visible'
      } else {
        arrowEl.style.visibility = 'hidden'
      }
    }

    renderer.render(scene, camera)
    animationRef.current = requestAnimationFrame(renderScene)
  }, [])

  // Start render loop
  useEffect(() => {
    animationRef.current = requestAnimationFrame(renderScene)
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current)
    }
  }, [renderScene])

  const stopAll = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    intervalRef.current = null
  }, [])

  useEffect(() => stopAll, [stopAll])

  // Game start
  const startGameCb = useCallback(() => {
    stopAll()
    const newState = startGame()
    stateRef.current = newState
    setState(newState)
    setSaveState(null)
    setComboFlash(false)
    setStuntFlash(null)
    submittedRef.current = false
    startRun('stunt-plane')
    play('start')

    // Regenerate gates in scene
    if (sceneRef.current) {
      const { scene, gates } = sceneRef.current
      // Remove old gates
      gates.forEach((g) => scene.remove(g))
      gates.length = 0

      // Add new gates
      for (const gate of newState.gates) {
        const gateGroup = new THREE.Group()
        const torusGeom = new THREE.TorusGeometry(GATE_RADIUS, 0.8, 8, 24)
        const torusMat = new THREE.MeshLambertMaterial({ color: 0xffaa00 })
        const torus = new THREE.Mesh(torusGeom, torusMat)
        // No rotation needed - hole already faces Z direction
        gateGroup.add(torus)

        const innerGeom = new THREE.TorusGeometry(GATE_RADIUS - 1, 0.3, 8, 24)
        const innerMat = new THREE.MeshBasicMaterial({
          color: 0x00ffff,
          transparent: true,
          opacity: 0.5,
        })
        const inner = new THREE.Mesh(innerGeom, innerMat)
        // No rotation needed
        gateGroup.add(inner)

        gateGroup.position.set(gate.position.x, gate.position.y, gate.position.z)
        gateGroup.rotation.y = gate.heading
        scene.add(gateGroup)
        gates.push(gateGroup)
      }
    }

    intervalRef.current = setInterval(() => {
      const prev = stateRef.current
      if (prev.phase !== 'playing') return

      const next = tick(prev, TICK_MS)
      stateRef.current = next
      setState(next)

      if (next.justPassedGate) {
        play('score')
        setComboFlash(true)
        setTimeout(() => setComboFlash(false), 300)
      }

      if (next.justDidStunt && next.lastStuntName) {
        play('combo')
        setStuntFlash(next.lastStuntName)
        setTimeout(() => setStuntFlash(null), 1000)
      }

      if (next.phase === 'over') {
        stopAll()
        play('gameOver')
      }
    }, TICK_MS)
  }, [stopAll, play, startRun])

  // Score submission
  useEffect(() => {
    if (state.phase === 'over' && !submittedRef.current) {
      submittedRef.current = true
      const finalScore = state.score

      if (player) {
        setSaveState('saving')
        submitScore({
          gameKey: 'stunt-plane',
          score: finalScore,
          durationMs: Math.round(state.elapsedMs),
          // Course finish time (all rings cleared) — null if time ran out
          completionTime:
            state.finishedAtMs !== null ? Math.round(state.finishedAtMs) : null,
        }).then((result) => {
          if (result.ok) {
            setSaveState('saved')
            setBest((b) => (b === null || finalScore > b ? finalScore : b))
          } else {
            setSaveState('error')
          }
        })
      } else {
        setSaveState('guest')
        setBest((b) => (b === null || finalScore > b ? finalScore : b))
      }
    }
  }, [state.phase, state.score, state.elapsedMs, state.finishedAtMs, player, submitScore])

  // Keyboard controls
  useEffect(() => {
    const keyMap: Record<string, keyof ControlState> = {
      KeyW: 'pitchUp',
      ArrowUp: 'pitchUp',
      KeyS: 'pitchDown',
      ArrowDown: 'pitchDown',
      KeyA: 'rollLeft',
      ArrowLeft: 'rollLeft',
      KeyD: 'rollRight',
      ArrowRight: 'rollRight',
      Space: 'boost',
    }

    const onKeyDown = (e: KeyboardEvent) => {
      // Camera toggle: V key
      if (e.code === 'KeyV') {
        e.preventDefault()
        const newMode = cameraModeRef.current === 'third' ? 'first' : 'third'
        cameraModeRef.current = newMode
        setCameraMode(newMode)
        return
      }

      const control = keyMap[e.code]
      if (control) {
        e.preventDefault()
        stateRef.current = setControl(stateRef.current, control, true)
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      const control = keyMap[e.code]
      if (control) {
        stateRef.current = setControl(stateRef.current, control, false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  // Mobile touch controls
  const handleTouchControl = useCallback(
    (control: keyof ControlState, pressed: boolean) => {
      stateRef.current = setControl(stateRef.current, control, pressed)
    },
    []
  )

  const remainingSeconds = Math.ceil((GAME_DURATION_MS - state.elapsedMs) / 1000)
  const boostReady = state.boostTimer === 0 && state.boostCooldown === 0
  const boostActive = state.boostTimer > 0
  const boostPercent = boostActive
    ? (state.boostTimer / BOOST_DURATION_MS) * 100
    : state.boostCooldown > 0
      ? 0
      : 100

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between">
        <Link href="/games" className="text-sm text-dark-400 hover:text-white">
          ← All games
        </Link>
        <h1 className="text-2xl font-bold text-white">✈️ Stunt Plane</h1>
        <div className="text-right text-sm">
          {best !== null ? (
            <span className="text-dark-400">
              Best: <span className="font-bold text-primary-400">{best.toLocaleString()}</span>
            </span>
          ) : (
            <span className="text-dark-500">No best yet</span>
          )}
        </div>
      </div>

      {/* HUD */}
      <div className="mt-4 flex items-center justify-between rounded-xl border border-dark-800 bg-dark-900 px-5 py-3">
        <div className="flex items-center gap-4">
          <span className="text-sm text-dark-400">
            Score:{' '}
            <span className="text-xl font-bold text-white">
              {state.score.toLocaleString()}
            </span>
          </span>
          <span
            className={`text-sm font-bold transition-all duration-200 ${
              state.combo > 1 ? 'text-yellow-400' : 'text-dark-500'
            } ${comboFlash ? 'scale-125' : ''}`}
          >
            x{state.combo}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-dark-400">
            Gates:{' '}
            <span className="font-bold text-cyan-400">
              {state.currentGateIndex}/{state.gates.length}
            </span>
          </span>
          <span className="text-sm text-dark-400">
            Time:{' '}
            <span className="font-mono text-xl font-bold text-red-400">
              {remainingSeconds}s
            </span>
          </span>
        </div>
      </div>

      {/* Boost bar + camera toggle */}
      <div className="mt-2 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-dark-800">
          <div
            className={`h-full transition-all duration-100 ${
              boostActive ? 'bg-orange-500' : boostReady ? 'bg-green-500' : 'bg-dark-600'
            }`}
            style={{ width: `${boostPercent}%` }}
          />
        </div>
        <button
          onClick={() => {
            const newMode = cameraMode === 'third' ? 'first' : 'third'
            cameraModeRef.current = newMode
            setCameraMode(newMode)
          }}
          className={`rounded px-2 py-1 text-xs font-semibold transition ${
            cameraMode === 'first'
              ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50'
              : 'bg-dark-800 text-dark-400 hover:bg-dark-700'
          }`}
          title="Toggle camera view (V)"
        >
          {cameraMode === 'first' ? '👁 FPV' : '🎥 3rd'}
        </button>
      </div>
      <p className="mt-1 text-center text-xs text-dark-500">
        {boostActive ? 'BOOST!' : boostReady ? 'Boost Ready (Space)' : 'Boost Recharging...'} · Press V for {cameraMode === 'first' ? '3rd person' : 'cockpit view'}
      </p>

      {/* Stunt flash */}
      {stuntFlash && (
        <div className="pointer-events-none fixed left-1/2 top-1/3 z-50 -translate-x-1/2 -translate-y-1/2 animate-pulse">
          <span className="text-4xl font-black text-yellow-400 drop-shadow-lg">
            {stuntFlash}!
          </span>
        </div>
      )}

      {/* Game area */}
      <div
        ref={containerRef}
        className="relative mt-4 aspect-video w-full overflow-hidden rounded-xl border border-dark-700 bg-dark-950"
      >
        <canvas
          ref={canvasRef}
          className="block h-full w-full"
        />

        {/* Cockpit overlay (first-person mode) */}
        {cameraMode === 'first' && state.phase === 'playing' && (
          <div className="pointer-events-none absolute inset-0 z-10">
            {/* Cockpit frame */}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
              {/* Windshield frame - darker edges */}
              <defs>
                <linearGradient id="cockpit-edge" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="rgba(30,30,30,0.9)" />
                  <stop offset="15%" stopColor="rgba(30,30,30,0)" />
                  <stop offset="85%" stopColor="rgba(30,30,30,0)" />
                  <stop offset="100%" stopColor="rgba(30,30,30,0.9)" />
                </linearGradient>
                <linearGradient id="cockpit-top" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="rgba(30,30,30,0.85)" />
                  <stop offset="30%" stopColor="rgba(30,30,30,0)" />
                </linearGradient>
              </defs>
              {/* Side vignette */}
              <rect x="0" y="0" width="100" height="100" fill="url(#cockpit-edge)" />
              {/* Top frame */}
              <rect x="0" y="0" width="100" height="25" fill="url(#cockpit-top)" />
            </svg>

            {/* Dashboard panel at bottom */}
            <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-zinc-900/95 via-zinc-800/80 to-transparent">
              {/* Instrument cluster */}
              <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-end gap-6">
                {/* Speed indicator */}
                <div className="flex flex-col items-center">
                  <div className="rounded border border-green-500/50 bg-black/70 px-3 py-1">
                    <span className="font-mono text-lg font-bold text-green-400">
                      {Math.round(state.plane.speed * 10)}
                    </span>
                    <span className="ml-1 text-xs text-green-400/70">KTS</span>
                  </div>
                  <span className="mt-0.5 text-[10px] text-zinc-500">SPEED</span>
                </div>

                {/* Altitude indicator */}
                <div className="flex flex-col items-center">
                  <div className="rounded border border-cyan-500/50 bg-black/70 px-3 py-1">
                    <span className="font-mono text-lg font-bold text-cyan-400">
                      {Math.round(state.plane.position.y)}
                    </span>
                    <span className="ml-1 text-xs text-cyan-400/70">FT</span>
                  </div>
                  <span className="mt-0.5 text-[10px] text-zinc-500">ALT</span>
                </div>

                {/* Heading indicator */}
                <div className="flex flex-col items-center">
                  <div className="rounded border border-amber-500/50 bg-black/70 px-3 py-1">
                    <span className="font-mono text-lg font-bold text-amber-400">
                      {String(Math.round(((state.plane.yaw * 180) / Math.PI + 360) % 360)).padStart(3, '0')}°
                    </span>
                  </div>
                  <span className="mt-0.5 text-[10px] text-zinc-500">HDG</span>
                </div>
              </div>

              {/* Yoke/stick visual at center-bottom */}
              <div className="absolute bottom-0 left-1/2 h-8 w-16 -translate-x-1/2 rounded-t-full border-t-2 border-l-2 border-r-2 border-zinc-600 bg-zinc-800/90" />
            </div>

            {/* Artificial horizon indicator (top-center) */}
            <div className="absolute left-1/2 top-4 -translate-x-1/2">
              <div className="relative h-16 w-16 overflow-hidden rounded-full border-2 border-zinc-600 bg-gradient-to-b from-sky-400 to-amber-700">
                {/* Horizon line that tilts with roll */}
                <div
                  className="absolute left-1/2 top-1/2 h-0.5 w-20 -translate-x-1/2 -translate-y-1/2 bg-white"
                  style={{
                    transform: `translateX(-50%) translateY(-50%) rotate(${(-state.plane.roll * 180) / Math.PI}deg) translateY(${(state.plane.pitch * 20)}px)`,
                  }}
                />
                {/* Center marker */}
                <div className="absolute left-1/2 top-1/2 h-1 w-6 -translate-x-1/2 -translate-y-1/2 rounded bg-orange-500" />
                <div className="absolute left-1/2 top-1/2 h-3 w-0.5 -translate-x-1/2 translate-y-0 bg-orange-500" />
              </div>
            </div>

            {/* Next-gate direction arrow (updated via ref in render loop) */}
            <div
              ref={fpvArrowRef}
              className="absolute left-1/2 top-1/2"
              style={{ visibility: 'hidden' }}
            >
              <div className="flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-cyan-400/80 bg-cyan-400/15 backdrop-blur-[1px]">
                {/* Up-pointing chevron arrow */}
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 4L4 14H9V20H15V14H20L12 4Z"
                    fill="#22d3ee"
                    stroke="#0e7490"
                    strokeWidth="1"
                  />
                </svg>
              </div>
            </div>

            {/* Windshield struts */}
            <div className="absolute left-[20%] top-0 h-full w-1 bg-gradient-to-b from-zinc-700 via-zinc-600/30 to-zinc-800/80" />
            <div className="absolute right-[20%] top-0 h-full w-1 bg-gradient-to-b from-zinc-700 via-zinc-600/30 to-zinc-800/80" />
          </div>
        )}

        {/* Overlay */}
        {state.phase !== 'playing' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-dark-950/85 px-4 backdrop-blur-sm">
            {state.phase === 'idle' && (
              <>
                <p className="text-xl font-bold text-white">Stunt Plane Challenge!</p>
                <p className="mt-2 max-w-md text-center text-sm text-dark-400">
                  Fly through the rings, perform stunts (barrel rolls, loops, dives) and
                  build combos. WASD or arrow keys control pitch and roll, Space for boost.
                  <br />
                  <span className="text-cyan-400">Press V for cockpit view!</span>
                </p>
                <Button onClick={startGameCb} size="lg" className="mt-5">
                  Start Flight
                </Button>
              </>
            )}
            {state.phase === 'over' && (
              <>
                <p className="text-xl font-bold text-cyan-400">Flight Complete!</p>
                <p className="mt-2 text-3xl font-bold text-white">
                  {state.score.toLocaleString()} pts
                </p>
                {state.finishedAtMs !== null ? (
                  <p className="mt-1 text-sm text-green-400">
                    🏁 All 25 rings cleared in{' '}
                    <span className="font-bold">
                      {(state.finishedAtMs / 1000).toFixed(1)}s
                    </span>{' '}
                    (time bonus included)
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-dark-400">
                    Time up — {state.currentGateIndex}/{state.gates.length} rings cleared
                  </p>
                )}
                {saveState === 'saved' && (
                  <p className="mt-1 text-sm text-primary-400">Score saved ✓</p>
                )}
                {saveState === 'error' && (
                  <p className="mt-1 text-sm text-red-400">Failed to save score</p>
                )}
                {saveState === 'guest' && (
                  <p className="mt-1 text-sm text-dark-400">
                    <Link href="/login" className="text-primary-400 hover:text-primary-300">
                      Log in
                    </Link>{' '}
                    to save your score
                  </p>
                )}
                <Button onClick={startGameCb} className="mt-5">
                  Fly Again
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Mobile touch controls */}
      <div className="mt-4 flex justify-center gap-8 sm:hidden">
        {/* Left side: pitch */}
        <div className="flex flex-col items-center gap-2">
          <TouchButton
            label="↑"
            onPress={() => handleTouchControl('pitchUp', true)}
            onRelease={() => handleTouchControl('pitchUp', false)}
          />
          <TouchButton
            label="↓"
            onPress={() => handleTouchControl('pitchDown', true)}
            onRelease={() => handleTouchControl('pitchDown', false)}
          />
        </div>

        {/* Center: boost */}
        <div className="flex items-center">
          <TouchButton
            label="🚀"
            onPress={() => handleTouchControl('boost', true)}
            onRelease={() => handleTouchControl('boost', false)}
            large
          />
        </div>

        {/* Right side: roll */}
        <div className="flex items-center gap-2">
          <TouchButton
            label="↰"
            onPress={() => handleTouchControl('rollLeft', true)}
            onRelease={() => handleTouchControl('rollLeft', false)}
          />
          <TouchButton
            label="↱"
            onPress={() => handleTouchControl('rollRight', true)}
            onRelease={() => handleTouchControl('rollRight', false)}
          />
        </div>
      </div>

      <p className="mt-4 text-center text-sm text-dark-500">
        90 seconds · Fly through rings · Perform stunts for bonus points · Build combos
        up to x{MAX_COMBO}
      </p>
    </div>
  )
}

function TouchButton({
  label,
  onPress,
  onRelease,
  large = false,
}: {
  label: string
  onPress: () => void
  onRelease: () => void
  large?: boolean
}) {
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault()
        onPress()
      }}
      onPointerUp={onRelease}
      onPointerLeave={onRelease}
      onPointerCancel={onRelease}
      className={`flex items-center justify-center rounded-lg border border-dark-700 bg-dark-800 text-white active:bg-dark-700 ${
        large ? 'h-20 w-20 text-2xl' : 'h-14 w-14 text-xl'
      }`}
      aria-label={label}
    >
      {label}
    </button>
  )
}
