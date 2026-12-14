// Static inventory preview for vanilla-style JSON elements. The importer
// never runs Java renderers or executes mod code. Fit the rotated model to a
// square, skipping any faces whose texture belongs to a custom renderer.
const faces = {
  south: [4, 5, 6],
  north: [1, 0, 3],
  east: [5, 1, 7],
  west: [0, 4, 2],
  up: [6, 7, 2],
  down: [0, 1, 4],
};
const rotate = (p, axis, degrees, origin) => {
  if (!degrees) return;
  const a = (axis + 1) % 3,
    b = (axis + 2) % 3;
  const x = p[a] - origin[a],
    y = p[b] - origin[b];
  const rad = (degrees * Math.PI) / 180;
  p[a] = origin[a] + x * Math.cos(rad) - y * Math.sin(rad);
  p[b] = origin[b] + x * Math.sin(rad) + y * Math.cos(rad);
};

function corners(element, rotation) {
  const local = element.rotation;
  return Array.from({ length: 8 }, (_, i) => {
    const point = [0, 1, 2].map(a => ((i >> a) & 1 ? element.to : element.from)[a]);
    if (local?.angle) rotate(point, 'xyz'.indexOf(local.axis), local.angle, local.origin ?? [8, 8, 8]);
    for (const axis of [2, 1, 0]) rotate(point, axis, rotation[axis], [8, 8, 8]);
    return point;
  });
}

export async function renderElements(model, size, textureFor) {
  if (!model.elements?.length || model.elements.length > 1500) return null;
  const rotation = model.display?.gui?.rotation || [30, 225, 0];
  const projected = [];
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const element of model.elements) {
    const points = corners(element, rotation);
    for (const [dir, face] of Object.entries(element.faces || {})) {
      if (!faces[dir] || !face.texture) continue;
      const tex = await textureFor(face.texture);
      if (!tex) continue;
      const [a, b, c] = faces[dir].map(i => points[i]);
      const u = b.map((v, i) => v - a[i]),
        v = c.map((w, i) => w - a[i]);
      const det = u[0] * v[1] - v[0] * u[1];
      if (Math.abs(det) < 1e-5) continue;
      for (const [x, y] of [a, b, c, b.map((z, i) => z + v[i])]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      projected.push({ a, u, v, det, face, tex });
    }
  }
  if (!projected.length) return null;
  const dst = Buffer.alloc(size * size * 4),
    depths = new Float32Array(size * size).fill(-Infinity);
  const step = Math.max(x1 - x0, y1 - y0) / (size - 1);
  if (!Number.isFinite(step) || step <= 0) return null;
  for (const { a, u, v, det, face, tex } of projected) {
    const [left, top, right, bottom] = face.uv ?? [0, 0, 16, 16];
    const nx = u[1] * v[2] - u[2] * v[1],
      ny = u[2] * v[0] - u[0] * v[2];
    const light = 0.88 + (0.25 * Math.sign(det) * (ny - nx * 0.42)) / Math.hypot(nx, ny, det);
    const dx = (x0 + x1) / 2 - a[0],
      dy = (y0 + y1) / 2 - a[1];
    const coord = n => Math.max(0, Math.min(size - 1, Math.floor((n * size) / 16)));
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const px = dx + (x + 0.5 - size / 2) * step,
          py = dy - (y + 0.5 - size / 2) * step;
        const s = (px * v[1] - py * v[0]) / det,
          t = (py * u[0] - px * u[1]) / det;
        if (s < 0 || s > 1 || t < 0 || t > 1) continue;
        const z = a[2] + s * u[2] + t * v[2],
          index = y * size + x;
        if (depths[index] > z) continue;
        let tx = s,
          ty = 1 - t;
        for (let turn = 0; turn < Math.min(3, (face.rotation || 0) / 90); turn++) [tx, ty] = [ty, 1 - tx];
        const offset = (coord(top + (bottom - top) * ty) * size + coord(left + (right - left) * tx)) * 4;
        if (tex[offset + 3] < 30) continue;
        depths[index] = z;
        for (let i = 0; i < 3; i++) dst[4 * index + i] = Math.min(255, tex[offset + i] * light);
        dst[4 * index + 3] = tex[offset + 3];
      }
  }
  return dst;
}
