import * as THREE from 'three';
import { NOISE, SKY, skyUniforms } from './shared.ts';

/** 天空球：地平线渐变、太阳、缓慢移动的云、夜里的星星。始终以镜头为中心。 */
export function createSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: skyUniforms(),
    vertexShader: 'varying vec3 dir; void main() { dir = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 dir; ${SKY} ${NOISE}
void main() {
  vec3 d = normalize(dir), c = skyBase(d);
  float s = dot(d, sunDir);
  if (d.y > 0.0) {
    vec2 g = d.xz / (d.y + 0.12);
    vec2 cell = floor(g * 90.0); float star = hash1(cell);
    c += night * step(0.9965, star) * smoothstep(0.5, 0.1, length(fract(g * 90.0) - 0.5)) * smoothstep(0.02, 0.3, d.y) * (0.5 + 0.5 * sin(time * 2.0 + star * 900.0)) * vec3(0.9, 0.95, 1.0);
    c += sunColor * smoothstep(0.99965, 0.9998, s) * mix(9.0, 1.4, night);
    // 云：同一片噪声朝太阳方向再采一次，得到受光面和背光面
    vec2 p = g * 1.15 + time * vec2(0.004, 0.0016);
    vec2 warp = vec2(vnoise(p * 1.7), vnoise(p * 1.7 + 5.0)) * 0.55;
    float a = fbm(p + warp), b = fbm(p + warp + sunDir.xz * 0.13);
    float cover = smoothstep(0.47, 0.72, a) * smoothstep(0.015, 0.22, d.y);
    float lit = clamp(0.62 + (a - b) * 3.2, 0.0, 1.0) * mix(1.0, 0.72, smoothstep(0.55, 0.85, a));
    vec3 shade = mix(horizon, zenith, 0.35) * 0.78, bright = sunColor * 0.42 + horizon * 0.38;
    c = mix(c, mix(shade, bright, lit) + sunColor * pow(max(s, 0.0), 24.0) * 0.3 * (1.0 - cover), cover * 0.9);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}
