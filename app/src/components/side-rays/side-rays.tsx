'use client'

/**
 * Side Rays backdrop (WebGL via ogl), adapted from React Bits to typed TSX. An
 * animated corner-origin light-ray shader used as the app-wide background so the
 * glass Materials refract it. Heavy shader, so it is always mounted through
 * <SideRaysBackdrop>, which owns the desktop / reduced-motion gate and the
 * pause-when-hidden guard (see ADR-018/020/024).
 *
 * Faithful to the React Bits source: same fragment shader, same prop defaults
 * (rayColor1 #EAB308, rayColor2 #96c8ff, origin top-right). Only difference from
 * the reference is the wrapper z-index (this is a background, so negative z).
 */

import { useEffect, useRef } from 'react'
import { Renderer, Program, Triangle, Mesh } from 'ogl'

export type RayOrigin = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface SideRaysProps {
  speed?: number
  rayColor1?: string
  rayColor2?: string
  intensity?: number
  spread?: number
  origin?: RayOrigin
  tilt?: number
  saturation?: number
  blend?: number
  falloff?: number
  opacity?: number
  className?: string
}

interface RayUniforms {
  iTime: { value: number }
  iResolution: { value: [number, number] }
  iSpeed: { value: number }
  iRayColor1: { value: [number, number, number] }
  iRayColor2: { value: [number, number, number] }
  iIntensity: { value: number }
  iSpread: { value: number }
  iFlipX: { value: number }
  iFlipY: { value: number }
  iTilt: { value: number }
  iSaturation: { value: number }
  iBlend: { value: number }
  iFalloff: { value: number }
  iOpacity: { value: number }
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return m
    ? [parseInt(m[1]!, 16) / 255, parseInt(m[2]!, 16) / 255, parseInt(m[3]!, 16) / 255]
    : [1, 1, 1]
}

function originToFlip(origin: RayOrigin): [number, number] {
  switch (origin) {
    case 'top-left':
      return [1, 0]
    case 'bottom-right':
      return [0, 1]
    case 'bottom-left':
      return [1, 1]
    default:
      return [0, 0]
  }
}

const VERT = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}`

const FRAG = `precision highp float;

uniform float iTime;
uniform vec2 iResolution;
uniform float iSpeed;
uniform vec3 iRayColor1;
uniform vec3 iRayColor2;
uniform float iIntensity;
uniform float iSpread;
uniform float iFlipX;
uniform float iFlipY;
uniform float iTilt;
uniform float iSaturation;
uniform float iBlend;
uniform float iFalloff;
uniform float iOpacity;

float rayStrength(vec2 raySource, vec2 rayRefDirection, vec2 coord, float seedA, float seedB, float speed) {
  vec2 sourceToCoord = coord - raySource;
  float cosAngle = dot(normalize(sourceToCoord), rayRefDirection);
  return clamp(
    (0.45 + 0.15 * sin(cosAngle * seedA + iTime * speed)) +
    (0.3 + 0.2 * cos(-cosAngle * seedB + iTime * speed)),
    0.0, 1.0) *
    clamp((iResolution.x - length(sourceToCoord)) / iResolution.x, 0.5, 1.0);
}

void main() {
  vec2 fragCoord = gl_FragCoord.xy;
  if (iFlipX > 0.5) fragCoord.x = iResolution.x - fragCoord.x;
  if (iFlipY > 0.5) fragCoord.y = iResolution.y - fragCoord.y;

  vec2 coord = vec2(fragCoord.x, iResolution.y - fragCoord.y);
  vec2 rayPos = vec2(iResolution.x * 1.1, -0.5 * iResolution.y);

  float tiltRad = iTilt * 3.14159265 / 180.0;
  float cs = cos(tiltRad);
  float sn = sin(tiltRad);
  vec2 rel = coord - rayPos;
  vec2 tiltedCoord = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs) + rayPos;

  float halfSpread = iSpread * 0.275;
  vec2 rayRefDir1 = normalize(vec2(cos(0.785398 + halfSpread), sin(0.785398 + halfSpread)));
  vec2 rayRefDir2 = normalize(vec2(cos(0.785398 - halfSpread), sin(0.785398 - halfSpread)));

  vec4 rays1 = vec4(iRayColor1, 1.0) * rayStrength(rayPos, rayRefDir1, tiltedCoord, 36.2214, 21.11349, iSpeed);
  vec4 rays2 = vec4(iRayColor2, 1.0) * rayStrength(rayPos, rayRefDir2, tiltedCoord, 22.3991, 18.0234, iSpeed * 0.2);

  vec4 color = rays1 * (1.0 - iBlend) * 0.9 + rays2 * iBlend * 0.9;

  float distanceToLight = length(fragCoord.xy - vec2(rayPos.x, iResolution.y - rayPos.y)) / iResolution.y;
  float brightness = iIntensity * 0.4 / pow(max(distanceToLight, 0.001), iFalloff);
  color.rgb *= brightness;

  float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  color.rgb = mix(vec3(gray), color.rgb, iSaturation);

  color.a = max(color.r, max(color.g, color.b)) * iOpacity;
  gl_FragColor = color;
}`

export function SideRays({
  speed = 2.5,
  rayColor1 = '#EAB308',
  rayColor2 = '#96c8ff',
  intensity = 2,
  spread = 2,
  origin = 'top-right',
  tilt = 0,
  saturation = 1.5,
  blend = 0.75,
  falloff = 1.6,
  opacity = 1.0,
  className = '',
}: SideRaysProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const uniformsRef = useRef<RayUniforms | null>(null)
  const rendererRef = useRef<Renderer | null>(null)
  const rafRef = useRef<number | null>(null)
  const meshRef = useRef<Mesh | null>(null)

  // Full WebGL lifecycle. Re-inits only on true structural changes (the shader
  // and geometry never change); colour/number props are pushed to uniforms live
  // by the second effect below.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    const start = window.setTimeout(() => {
      if (disposed || !containerRef.current) return
      const host = containerRef.current

      let renderer: Renderer
      try {
        renderer = new Renderer({ dpr: Math.min(window.devicePixelRatio, 2), alpha: true })
      } catch {
        return
      }
      rendererRef.current = renderer

      const gl = renderer.gl
      gl.canvas.style.width = '100%'
      gl.canvas.style.height = '100%'
      while (host.firstChild) host.removeChild(host.firstChild)
      host.appendChild(gl.canvas)

      const [flipX, flipY] = originToFlip(origin)
      const uniforms: RayUniforms = {
        iTime: { value: 0 },
        iResolution: { value: [1, 1] },
        iSpeed: { value: speed },
        iRayColor1: { value: hexToRgb(rayColor1) },
        iRayColor2: { value: hexToRgb(rayColor2) },
        iIntensity: { value: intensity },
        iSpread: { value: spread },
        iFlipX: { value: flipX },
        iFlipY: { value: flipY },
        iTilt: { value: tilt },
        iSaturation: { value: saturation },
        iBlend: { value: blend },
        iFalloff: { value: falloff },
        iOpacity: { value: opacity },
      }
      uniformsRef.current = uniforms

      const geometry = new Triangle(gl)
      const program = new Program(gl, { vertex: VERT, fragment: FRAG, uniforms })
      const mesh = new Mesh(gl, { geometry, program })
      meshRef.current = mesh

      const updateSize = (): void => {
        const rnd = rendererRef.current
        const ctn = containerRef.current
        if (!rnd || !ctn) return
        rnd.dpr = Math.min(window.devicePixelRatio, 2)
        rnd.setSize(ctn.clientWidth, ctn.clientHeight)
        uniforms.iResolution.value = [ctn.clientWidth * rnd.dpr, ctn.clientHeight * rnd.dpr]
      }

      const loop = (t: number): void => {
        if (!rendererRef.current || !uniformsRef.current || !meshRef.current) return
        uniforms.iTime.value = t * 0.001
        try {
          renderer.render({ scene: mesh })
          rafRef.current = requestAnimationFrame(loop)
        } catch {
          /* context lost — stop the loop */
        }
      }

      window.addEventListener('resize', updateSize, { passive: true })
      updateSize()
      rafRef.current = requestAnimationFrame(loop)

      // Store the resize remover on the container so cleanup can reach it.
      ;(host as HTMLDivElement & { _rmResize?: () => void })._rmResize = () =>
        window.removeEventListener('resize', updateSize)
    }, 10)

    return () => {
      disposed = true
      window.clearTimeout(start)
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      const host = containerRef.current as
        | (HTMLDivElement & { _rmResize?: () => void })
        | null
      host?._rmResize?.()
      const rnd = rendererRef.current
      if (rnd) {
        try {
          const loseCtx = rnd.gl.getExtension('WEBGL_lose_context')
          if (loseCtx) loseCtx.loseContext()
          const canvas = rnd.gl.canvas
          if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas)
        } catch {
          /* ignore */
        }
      }
      rendererRef.current = null
      uniformsRef.current = null
      meshRef.current = null
    }
  }, [origin])

  // Live-update numeric / colour uniforms without a full re-init.
  useEffect(() => {
    const u = uniformsRef.current
    if (!u) return
    u.iSpeed.value = speed
    u.iRayColor1.value = hexToRgb(rayColor1)
    u.iRayColor2.value = hexToRgb(rayColor2)
    u.iIntensity.value = intensity
    u.iSpread.value = spread
    const [flipX, flipY] = originToFlip(origin)
    u.iFlipX.value = flipX
    u.iFlipY.value = flipY
    u.iTilt.value = tilt
    u.iSaturation.value = saturation
    u.iBlend.value = blend
    u.iFalloff.value = falloff
    u.iOpacity.value = opacity
  }, [speed, rayColor1, rayColor2, intensity, spread, origin, tilt, saturation, blend, falloff, opacity])

  return <div ref={containerRef} className={`absolute inset-0 h-full w-full ${className}`.trim()} />
}

export default SideRays
