import { Vector3 } from "three";
import { clampCakeMessagePosition } from "./cakeMessagePlacement.js";
import { placeCakeSideMessage } from "./cakeMessageSide.js";
import { clampHeart, heartLimits } from "./heartCap.js";

const gap = 0.012;

export function topMessage(box, position) {
    const bounds = box.clone().translate(position).expandByScalar(gap);
    // A raised bloom can obscure the lettering without touching the icing.
    bounds.max.y = Infinity;
    return obstacle => bounds.intersectsBox(obstacle);
}

export function sideMessage(wall, box, seated) {
    const { position, angle, maxHeight } = seated;
    const halfHeight = Math.min(box.max.y, maxHeight / 2);
    const halfWidth = box.max.x * (halfHeight / box.max.y) + gap;
    const y = halfHeight < box.max.y ? wall.minY + halfHeight : position.y;
    const nx = Math.sin(angle), nz = Math.cos(angle);
    const radius = Math.hypot(position.x - wall.center.x, position.z - wall.center.z);
    const sweep = halfWidth / radius;
    return ({ min, max }) => {
        if (min.y > y + halfHeight + gap || max.y < y - halfHeight - gap) return false;
        if (!wall.round) {
            const dx = (min.x + max.x) / 2 - position.x, dz = (min.z + max.z) / 2 - position.z;
            const w = (max.x - min.x) / 2, d = (max.z - min.z) / 2;
            return dx * nx + dz * nz + w * Math.abs(nx) + d * Math.abs(nz) >= -gap - 0.02 &&
                Math.abs(dx * nz - dz * nx) <= halfWidth + w * Math.abs(nz) + d * Math.abs(nx);
        }
        // Unwrap each box about its own center so crossing +/-pi stays continuous.
        const cx = (min.x + max.x) / 2 - wall.center.x, cz = (min.z + max.z) / 2 - wall.center.z;
        const delta = Math.atan2(cx * nz - cz * nx, cx * nx + cz * nz);
        let left = Infinity, right = -Infinity, far = 0;
        for (const x of [min.x - wall.center.x, max.x - wall.center.x]) {
            for (const z of [min.z - wall.center.z, max.z - wall.center.z]) {
                const a = Math.atan2(x * cz - z * cx, x * cx + z * cz);
                left = Math.min(left, a);
                right = Math.max(right, a);
                far = Math.max(far, x * x + z * z);
            }
        }
        return far >= (wall.radius - gap) ** 2 && delta + left <= sweep && delta + right >= -sweep;
    };
}

// Search only on release or reflow. Refine the nearest clear spoke to the contact edge.
function nearest(span, candidate) {
    const initial = candidate(0, 0);
    if (initial) return initial;
    const step = span / 64;
    for (let ring = 1; ring <= 64; ring++) {
        let best = null, distance = Infinity;
        for (let i = 0; i < 32; i++) {
            const x = Math.cos(i * Math.PI / 16), y = Math.sin(i * Math.PI / 16);
            let high = ring * step, low = high - step;
            let result = candidate(high * x, high * y);
            if (!result) continue;
            for (let j = 0; j < 7; j++) {
                const mid = (high + low) / 2;
                const closer = candidate(mid * x, mid * y);
                if (closer) { high = mid; result = closer; }
                else low = mid;
            }
            if (high < distance) { best = result; distance = high; }
        }
        if (best) return best;
    }
    return null;
}

export function clearTop(box, point, surface, obstacles) {
    const near = obstacles.filter(b => b.max.y >= point.y + box.min.y - gap);
    if (surface.heart) {
        if (!near.some(topMessage(box, point))) return point;
        // Narrow slots between lobes can fall between radial search samples.
        // Subtract each expanded obstacle from the allowed cap intervals.
        const pad = gap + 0.00001;
        const half = surface.heart.step / 2;
        let slots = heartLimits(box, surface);
        for (const { min, max } of near) {
            const start = min.z - box.max.z - pad, end = max.z - box.min.z + pad;
            const free = [];
            for (const slot of slots) {
                if (slot.x + box.max.x + half + pad < min.x || slot.x + box.min.x - half - pad > max.x ||
                    slot.max < start || slot.min > end) free.push(slot);
                else {
                    if (slot.min <= start) free.push({ ...slot, max: start });
                    if (slot.max >= end) free.push({ ...slot, min: end });
                }
            }
            slots = free;
        }
        return clampHeart(point.clone(), box, surface, slots);
    }
    const span = Math.hypot(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
    return nearest(span, (dx, dz) => {
        const p = dx || dz ? clampCakeMessagePosition(new Vector3(point.x + dx, 0, point.z + dz), box, surface) : point;
        return near.some(topMessage(box, p)) ? null : p;
    });
}

export function clearSide(wall, box, settings, obstacles) {
    const near = obstacles.filter(b => b.max.y >= wall.minY - gap && b.min.y <= wall.maxY + gap);
    const start = placeCakeSideMessage(wall, box, settings);
    const sideFace = settings.face === "left" || settings.face === "right";
    const width = sideFace ? wall.maxZ - wall.minZ : wall.maxX - wall.minX;
    const span = Math.hypot(wall.round ? Math.PI * wall.radius : width, wall.maxY - wall.minY);
    return nearest(span, (dx, dy) => {
        const next = dx || dy ? { ...settings, sideY: start.position.y + dy,
            ...(wall.round ? { angle: start.angle + dx / wall.radius } : { sideX: start.horizontal + dx }) } : settings;
        const seat = next === settings ? start : placeCakeSideMessage(wall, box, next);
        const test = sideMessage(wall, box, seat);
        return near.some(test) ? null : { next, test };
    });
}
