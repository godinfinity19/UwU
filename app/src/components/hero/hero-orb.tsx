'use client'

/**
 * WebGL "content orb" — a faceted, self-luminous icosahedron that represents the
 * global content/reels factory. Rendered by react-three-fiber. This module is
 * intentionally heavy (pulls in three.js), so it is ONLY ever imported through
 * `hero-orb-lazy.tsx` via `next/dynamic({ ssr:false })` and mounted after LCP on
 * desktop — never in the initial bundle.
 *
 * Self-contained on purpose: no drei, no shared three helpers. All geometry,
 * colors and motion live here so the lazy chunk has a single, predictable cost.
 */

import { Canvas, useFrame, type RootState } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CHART } from '@/components/charts/theme'

// three.js needs literal colours, not CSS variables — which is exactly why
// charts/theme.ts exists, so the orb reads from there instead of carrying its
// own palette. «Vision UI» runs an accent PAIR, so the body is lit and shaded
// across it: primary violet at the bottom, the cyan end of the info gradient at
// the top, with the lavender `primary.focus` as the halo.
const VIOLET = CHART.violet // primary.main — bottom key + vertex low
const CYAN = CHART.brandLight // info gradient end — top key + vertex high
const INFO = CHART.brand // info.main — the emissive core
const HALO = CHART.sky // primary.focus — lavender halo particles

// Motion constants — one place to tune the whole scene's feel.
const SPIN_Y = 0.18 // rad/s — slow continuous yaw
const SPIN_X = 0.05 // rad/s — barely-there wobble so it never looks flat
const HALO_SPIN = 0.06 // rad/s — particle halo drifts the opposite way (parallax)
const TILT_MAX_X = 0.35 // rad — how far the orb leans toward the pointer (pitch)
const TILT_MAX_Y = 0.5 // rad — …and yaw
const TILT_EASE = 0.06 // lerp factor toward the pointer target each frame

/**
 * Read `prefers-reduced-motion` into a ref (not state) so `useFrame` can consult
 * it every frame without triggering React re-renders.
 */
function useReducedMotionRef() {
  const ref = useRef(false)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    ref.current = query.matches
    const onChange = (): void => {
      ref.current = query.matches
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return ref
}

/** Build a low-poly icosahedron with a per-vertex violet→cyan vertical gradient. */
function useOrbGeometry(): THREE.IcosahedronGeometry {
  const geometry = useMemo(() => {
    // detail:1 keeps the tri count modest (80 faces) while reading as faceted.
    const geo = new THREE.IcosahedronGeometry(1, 1)
    const position = geo.attributes.position as THREE.BufferAttribute
    const colors = new Float32Array(position.count * 3)
    const bottom = new THREE.Color(VIOLET)
    const top = new THREE.Color(CYAN)
    const mixed = new THREE.Color()
    for (let i = 0; i < position.count; i += 1) {
      // radius is 1, so y ∈ [-1, 1] → t ∈ [0, 1] from bottom (violet) to top (cyan).
      const t = (position.getY(i) + 1) / 2
      mixed.copy(bottom).lerp(top, t)
      colors[i * 3] = mixed.r
      colors[i * 3 + 1] = mixed.g
      colors[i * 3 + 2] = mixed.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geo
  }, [])

  // Geometry created imperatively is not auto-disposed by r3f — release the GPU
  // buffers when the scene unmounts (mobile resize, route change, reduced-motion).
  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

/** A thin spherical shell of points that orbits the orb as a soft halo. */
function useHaloGeometry(): THREE.BufferGeometry {
  const geometry = useMemo(() => {
    const count = 120
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      // Uniform-ish distribution on a shell of radius 1.75–2.35.
      const radius = 1.75 + Math.random() * 0.6
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta)
      positions[i * 3 + 2] = radius * Math.cos(phi)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return geo
  }, [])

  useEffect(() => () => geometry.dispose(), [geometry])
  return geometry
}

/** The animated contents of the canvas. Must live inside <Canvas> to use hooks. */
function OrbScene(): JSX.Element {
  const reducedRef = useReducedMotionRef()
  const orbGeometry = useOrbGeometry()
  const haloGeometry = useHaloGeometry()

  // Two nested groups so the two motions compose instead of fighting:
  // `tilt` eases toward the pointer, `spin` auto-rotates continuously inside it.
  const tiltRef = useRef<THREE.Group>(null)
  const spinRef = useRef<THREE.Group>(null)
  const haloRef = useRef<THREE.Points>(null)

  useFrame((state: RootState, delta: number) => {
    const reduced = reducedRef.current
    const spin = spinRef.current
    const halo = haloRef.current
    const tilt = tiltRef.current

    if (spin && !reduced) {
      spin.rotation.y += delta * SPIN_Y
      spin.rotation.x += delta * SPIN_X
    }
    if (halo && !reduced) {
      halo.rotation.y -= delta * HALO_SPIN
    }
    if (tilt) {
      // Pointer is normalized to [-1, 1]; freeze the target at 0 when reduced.
      const targetX = reduced ? 0 : state.pointer.y * TILT_MAX_X
      const targetY = reduced ? 0 : state.pointer.x * TILT_MAX_Y
      const ease = reduced ? 1 : TILT_EASE
      tilt.rotation.x += (targetX - tilt.rotation.x) * ease
      tilt.rotation.y += (targetY - tilt.rotation.y) * ease
    }
  })

  return (
    <>
      {/* Ambient fill + the violet/cyan key pair give the self-luminous read. */}
      <ambientLight intensity={0.6} />
      <directionalLight color={VIOLET} position={[-3, 2, 3]} intensity={2.2} />
      <directionalLight color={CYAN} position={[3, -1, 2]} intensity={1.8} />

      <group ref={tiltRef}>
        <group ref={spinRef}>
          {/* Solid faceted body — vertex-colored gradient + self-lit emissive. */}
          <mesh geometry={orbGeometry}>
            <meshStandardMaterial
              vertexColors
              flatShading
              metalness={0.15}
              roughness={0.35}
              emissive={INFO}
              emissiveIntensity={0.5}
            />
          </mesh>

          {/* Wireframe overlay, nudged out slightly to avoid z-fighting. */}
          <mesh geometry={orbGeometry} scale={1.015}>
            <meshBasicMaterial
              wireframe
              color={CYAN}
              transparent
              opacity={0.22}
              depthWrite={false}
            />
          </mesh>
        </group>

        {/* Orbiting particle halo — additive so it glows over the body. */}
        <points ref={haloRef} geometry={haloGeometry}>
          <pointsMaterial
            size={0.03}
            color={HALO}
            transparent
            opacity={0.8}
            sizeAttenuation
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      </group>
    </>
  )
}

/**
 * Default export (consumed by `dynamic(() => import('./hero-orb'))`). Renders a
 * transparent-background canvas sized to its parent; the parent owns the box.
 */
export default function HeroOrb(): JSX.Element {
  return (
    <Canvas
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      camera={{ position: [0, 0, 4.4], fov: 42 }}
      style={{ width: '100%', height: '100%' }}
    >
      <OrbScene />
    </Canvas>
  )
}
