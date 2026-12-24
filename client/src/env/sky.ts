import * as THREE from 'three';
import { CLOUDS, clouds, NOISE, SKY, skyUniforms } from './shared.ts';

/** 天空球：地平线渐变、太阳、受光的云、夜里的星星。始终以镜头为中心。 */
export function createSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...skyUniforms(), clouds },
    vertexShader: 'varying vec3 dir; void main() { dir = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 dir; ${SKY} ${NOISE} ${CLOUDS}
/* 云的厚度。边缘用细一级的噪声侵蚀出絮状 */
float cloud(vec2 p, float lod) {
  vec2 q = p + time * vec2(7.0, 3.0);
  float n = cloudAt(p) + (textureLod(clouds, q / 1150.0 + 0.4, lod).g - 0.5) * 0.10 + (textureLod(clouds, q.yx / 370.0, lod).g - 0.5) * 0.06 + (textureLod(clouds, q / 110.0, lod).g - 0.5) * 0.025;
  return max(n, 0.0);
}
void main() {
  vec3 d = normalize(dir), c = skyBase(d);
  float s = dot(d, sunDir);
  if (d.y > 0.0) {
    vec2 g = d.xz / (d.y + 0.12) * 90.0; float star = hash1(floor(g));
    c += night * step(0.9965, star) * smoothstep(0.5, 0.1, length(fract(g) - 0.5)) * smoothstep(0.02, 0.3, d.y) * (0.5 + 0.5 * sin(time * 2.0 + star * 900.0)) * vec3(0.9, 0.95, 1.0);
    c += sunColor * smoothstep(0.99965, 0.9998, s) * mix(14.0, 1.4, night);
  }
  if (d.y > 0.02) {
    float t = CLOUD_BASE / d.y, lod = clamp(log2(t / 1400.0), 0.0, 5.0); vec2 p = d.xz * t, toSun = sunDir.xz / max(sunDir.y, 0.25);
    float n = cloud(p, lod);
    if (n > 0.0) {
      // 朝太阳的方向还有多厚的云，就有多暗
      float block = n * 0.7 + cloud(p + toSun * 45.0, lod) + cloud(p + toSun * 110.0, lod) + cloud(p + toSun * 210.0, lod);
      vec3 lit = sunColor * mix(1.05, 0.10, night), shade = mix(horizon, zenith, 0.4) * 0.72;
      vec3 white = lit * (exp(-block * 7.0) + 0.35 * exp(-block * 1.6)) * (0.75 + 1.4 * pow(max(s, 0.0), 12.0)) + shade;
      c = mix(c, white, (1.0 - exp(-n * 26.0)) * exp(-t / 9000.0)); // 天边的云没入空气
    }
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
