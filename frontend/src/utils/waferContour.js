import { Matrix4 } from "three";

// Rasterize the visible surface in unrolled wall coordinates. Dragging then
// costs four array reads per vertex, independent of the number of pleats.
export function waferContour(paper, wall) {
    const { radius, center, minY, maxY, round } = wall;
    const step = 0.006;
    const extent = round ? Math.PI * radius : (wall.maxX - wall.minX) / 2;
    const w = Math.ceil(2 * extent / step) + 1;
    const h = Math.ceil((maxY - minY) / step) + 1;
    const depths = new Float32Array(w * h);
    function project(x, y, z) {
        const dx = x - center.x, dz = z - center.z;
        const u = round ? radius * Math.atan2(dx, dz) : dx;
        return { x: (u + extent) / step, y: (y - minY) / step,
            depth: round ? Math.hypot(dx, dz) - radius : z - wall.maxZ };
    }
    function draw(x0, y0, x1, y1, sample) {
        const right = Math.min(w - 1, x1), top = Math.min(h - 1, y1);
        for (let y = Math.max(0, Math.ceil(y0)); y <= top; y++) {
            for (let x = Math.max(0, Math.ceil(x0)); x <= right; x++) {
                const i = y * w + x;
                depths[i] = Math.max(depths[i], sample(x, y));
            }
        }
    }
    const matrix = new Matrix4();
    for (const mesh of paper.children) {
        if (mesh.isInstancedMesh) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, matrix);
                const m = matrix.elements, p = project(m[12], m[13], m[14]);
                const r = matrix.getMaxScaleOnAxis() / step;
                draw(p.x - r, p.y - r, p.x + r, p.y + r, (x, y) => {
                    const d = r * r - (x - p.x) ** 2 - (y - p.y) ** 2;
                    return d < 0 ? 0 : p.depth + step * Math.sqrt(d);
                });
            }
            continue;
        }
        const { attributes: { position }, index } = mesh.geometry;
        const points = Array.from({ length: position.count }, (_, i) =>
            project(position.getX(i), position.getY(i), position.getZ(i)));
        for (let i = 0; i < index.count; i += 3) {
            const a = points[index.getX(i)], b = points[index.getX(i + 1)], c = points[index.getX(i + 2)];
            const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
            const det = bx * cy - by * cx;
            if (Math.abs(det) < 1e-9) continue;
            draw(Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y),
                Math.max(a.x, b.x, c.x), Math.max(a.y, b.y, c.y), (x, y) => {
                    const u = ((x - a.x) * cy - (y - a.y) * cx) / det;
                    const v = (bx * (y - a.y) - by * (x - a.x)) / det;
                    return u < 0 || v < 0 || u + v > 1 ? 0 : a.depth + u * (b.depth - a.depth) + v * (c.depth - a.depth);
                });
        }
    }
    // Extend peaks with a bounded slope before smoothing. A stroke crossing a
    // pearl eases down onto frosting without cutting through the pearl.
    for (const stride of [1, w]) {
        for (let i = stride; i < depths.length; i++)
            depths[i] = Math.max(depths[i], depths[i - stride] - step * 0.85);
        for (let i = depths.length - stride - 1; i >= 0; i--)
            depths[i] = Math.max(depths[i], depths[i + stride] - step * 0.85);
        const source = depths.slice();
        for (let i = stride; i < depths.length - stride; i++)
            depths[i] = (source[i - stride] + 2 * source[i] + source[i + stride]) / 4;
    }
    return (u, height) => {
        const x = (u + extent) / step, y = (height - minY) / step;
        const col = Math.floor(x), row = Math.floor(y);
        if (col < 0 || col >= w - 1 || row < 0 || row >= h - 1) return 0;
        const i = row * w + col, tx = x - col, ty = y - row;
        return (1 - ty) * (depths[i] * (1 - tx) + depths[i + 1] * tx)
            + ty * (depths[i + w] * (1 - tx) + depths[i + w + 1] * tx);
    };
}
