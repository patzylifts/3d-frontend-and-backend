import { Box3, Matrix3, Matrix4, Quaternion, Plane, Ray, Raycaster, Vector2, Vector3, Sphere } from "three";
import { getCherryLedgePlanes } from "./toppingDragPlacement.js";
import { clampStake, measureStake, rimTarget, signCollision, signGap } from "./celebrationTopper.js";
import { clearSide, clearTop, topMessage } from "./cakeMessageCollision.js";

const up = new Vector3(0, 1, 0);
const gap = 0.002;
const fitToLedge = new Set(["ginko_leaf", "cute_flower", "giftbox", "hershey_kisses", "ribbon",
    "oreo", "flower1", "ball1", "balls", "flower2", "butterfly"]);
const sizeScale = (size, asset) => (size ?? (asset === "butterfly" || asset === "ball1" ? "medium" : "small")) === "small" ? 0.8 : 1;

function dimensions(bounds, contacts, round = false) {
    const size = bounds.getSize(new Vector3());
    return { contacts, height: size.y, halfX: size.x / 2, halfZ: size.z / 2,
        margin: round ? Math.max(size.x, size.z) / 2 + gap : Math.hypot(size.x, size.z) / 2 };
}

// Every decoration is normalized once to a bottom-center pivot in cake coordinates.
// Only this pivot rotates. The imported node keeps the rotation baked by the artist.
export function createDecorationPlacement(current, store, invalidate) {
    const entries = new Map();
    const reservations = new Map();
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const plane = new Plane();
    const isDragging = { current: false };
    let surface, group, drag, tiers, rings;
    let floral = [];
    let cap, message, lastMessage, messageBlocked = false;
    const center = new Vector3();
    const normalMatrix = new Matrix3();

    // Compass reset looks from +Z. Convert the current orbit into cake-local XZ.
    function cameraFront() {
        const camera = current().camera;
        const front = camera && group.worldToLocal(camera.getWorldPosition(new Vector3())).sub(center).setY(0);
        return front?.lengthSq() > 1e-8 ? front.normalize() : new Vector3(0, 0, 1);
    }

    function frontDepth(point, front) {
        const x = point.x - center.x, z = point.z - center.z;
        const side = Math.abs(x * front.z - z * front.x);
        return x * front.x + z * front.z - (surface.round ? side * Math.tan(Math.PI / 18) : 0);
    }

    function bodyAt(item, y) {
        return item.upright && (item.stand || y < surface.topY - 0.08) ? item.upright : item;
    }

    function cast(origin, direction, topOnly = false) {
        group.updateWorldMatrix(true, false);
        raycaster.set(group.localToWorld(origin.clone()), direction.clone().transformDirection(group.matrixWorld));
        return hitSurface(topOnly);
    }

    function hitSurface(topOnly) {
        const hits = raycaster.intersectObjects(surface.meshes, false);
        for (const hit of hits) {
            if (!hit.face) continue;
            const point = group.worldToLocal(hit.point);
            if (point.y > surface.topY + 0.01 || (topOnly && point.y < surface.topY - 0.08)) continue;
            const normal = hit.face.normal.clone().applyMatrix3(normalMatrix.getNormalMatrix(hit.object.matrixWorld))
                .applyMatrix3(normalMatrix.getNormalMatrix(group.matrixWorld).invert()).normalize();
            if (normal.y < -0.1 || (topOnly && normal.y < 0.65)) continue;
            return { point, normal: topOnly ? up : normal, normalY: normal.y };
        }
        return null;
    }

    function insideTop(point, margin) {
        const { x, z } = point;
        if (x < surface.minX + margin || x > surface.maxX - margin ||
            z < surface.minZ + margin || z > surface.maxZ - margin) return false;
        const outline = surface.outline;
        for (let i = 0; i < outline.length; i++) {
            const a = outline[i], b = outline[(i + 1) % outline.length];
            const dx = b.x - a.x, dz = b.z - a.z;
            if (dx * (z - a.z) - dz * (x - a.x) < margin * Math.hypot(dx, dz)) return false;
        }
        return true;
    }

    // An angled bar or paired bloom can touch the frosting far from its pivot.
    // Seat the rigid model at the highest required contact without tilting it.
    function contactHit(item, origin, angle, tier, scale, ledge = false) {
        const down = new Vector3(0, -1, 0);
        if (item.cherry || !item.contacts?.length) return cast(origin, down, tier === surface);
        const point = origin.clone().setY(-Infinity);
        // A mesh's lowest vertex may land on the rounded lip. Support its Box3 at the center too.
        if (ledge) {
            const support = cast(origin, down);
            if (!support || support.normalY < 0.65 || Math.abs(support.point.y - tier.topY) > 0.08) return null;
            point.y = support.point.y;
        }
        for (const contact of item.contacts) {
            const probe = contact.clone().multiplyScalar(scale).applyAxisAngle(up, angle).add(origin);
            const hit = cast(probe, down, tier === surface);
            if (!hit || (!ledge && hit.normalY < 0.65) || Math.abs(hit.point.y - tier.topY) > 0.08) return null;
            point.y = Math.max(point.y, hit.point.y - contact.y * scale);
        }
        return { point, normal: up };
    }

    function stakeHit(item, point, angle) {
        const probe = point.clone().setY(surface.topY + 1);
        const offsets = item.stake.contacts?.map(p => p.clone().applyAxisAngle(up, angle));
        const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
        const intersection = new Vector3();
        function support() {
            if (!offsets || !surface.stakeFaces) return contactHit(item.stake, probe, angle, surface, 1);
            let height = -Infinity;
            for (const offset of offsets) {
                const { x, z } = ray.origin.copy(probe).add(offset);
                let y = -Infinity;
                for (const { a, b, c } of surface.stakeFaces) {
                    if (x < Math.min(a.x, b.x, c.x) || x > Math.max(a.x, b.x, c.x) ||
                        z < Math.min(a.z, b.z, c.z) || z > Math.max(a.z, b.z, c.z)) continue;
                    if (ray.intersectTriangle(a, b, c, false, intersection) && intersection.y <= surface.topY + 0.01)
                        y = Math.max(y, intersection.y);
                }
                if (y < surface.topY - 0.08) return null;
                height = Math.max(height, y - offset.y);
            }
            return { point: probe.clone().setY(height), normal: up };
        }
        let hit = support();
        if (hit) return hit;
        // A beveled rim or the heart's cleft can end before the projected outline.
        let low = 0, high = 1;
        for (let i = 0; i < 10; i++) {
            const mid = (low + high) / 2;
            probe.lerpVectors(center, point, mid).setY(surface.topY + 1);
            const next = support();
            if (next) {
                hit = next;
                low = mid;
            } else high = mid;
        }
        return hit;
    }

    function spawnSign(item, preferred, angle) {
        if (preferred) {
            const point = clampStake(surface, center, item.stake, new Vector3(...preferred), angle);
            if (trySeat(item, stakeHit(item, point, angle), angle)) return true;
        }
        // Search outwards in both directions, never displacing a neighboring decoration.
        const origin = center.clone().sub(item.stake.offset.clone().applyAxisAngle(up, angle));
        for (let i = 0; i < 360; i++) {
            const fraction = (i % 2 ? 1 : -1) * Math.ceil(i / 2) / 360;
            const target = rimTarget(surface, fraction).add(origin);
            const point = clampStake(surface, center, item.stake, target, angle, true);
            if (!blocked(item, point, angle) && trySeat(item, stakeHit(item, point, angle), angle)) return true;
        }
        return false;
    }

    function move(item, target, angle, wall) {
        const hit = wall || (item.stake
            ? stakeHit(item, clampStake(surface, center, item.stake, target, angle), angle)
            : surfaceHit(item, target, angle));
        if (!hit) return false;
        preview(item, hit, angle);
        return true;
    }

    function preview(item, hit, angle) {
        const invalid = blocked(item, hit.point, angle, hit.scale, hit.wall && hit.normal);
        if (!invalid) drag.lastValid = { hit, angle };
        showOverlap(invalid);
        applyPose(item, hit, angle);
        if (typeof requestAnimationFrame === "function") {
            drag.frame ??= requestAnimationFrame(() => {
                drag.frame = null;
                publish(item);
            });
        } else publish(item);
    }

    function showOverlap(invalid) {
        if (invalid === drag.invalid) return;
        drag.invalid = invalid;
        if (!drag.materials) {
            drag.materials = [];
            const fade = original => {
                const copy = original.clone();
                copy.transparent = true;
                copy.opacity *= 0.65;
                copy.depthWrite = false;
                return copy;
            };
            drag.item.root.traverse(mesh => {
                if (!mesh.isMesh) return;
                const original = mesh.material;
                const faded = Array.isArray(original) ? original.map(fade) : fade(original);
                drag.materials.push({ mesh, original, faded });
            });
        }
        for (const { mesh, original, faded } of drag.materials) mesh.material = invalid ? faded : original;
    }

    function resolveDrop(item) {
        const { hit, angle } = item;
        if (message?.(itemBox(item, hit.point, angle, hit.scale, hit.wall && hit.normal))) {
            current().onNoSpace(item.id);
            return drag.lastValid;
        }
        if (!blocked(item, hit.point, angle, hit.scale, hit.wall && hit.normal)) return { hit, angle };
        const origin = hit.point;
        const step = Math.max(0.015, item.sphere.radius / 6);
        function candidate(direction, distance) {
            const target = origin.clone().addScaledVector(direction, distance);
            if (blocked(item, target, angle, hit.scale)) return null;
            let next;
            if (hit.wall) {
                const ray = current().customization.form === 1 ? target.clone().sub(center).setY(0).normalize() : hit.normal.clone();
                next = roseWallHit(item, cast(target.addScaledVector(ray, step * 2), ray.negate()));
                if (!next || tiers.findIndex(t => next.point.y > t.topY) !== tiers.findIndex(t => origin.y > t.topY)) return null;
            } else if (item.stake) {
                next = stakeHit(item, clampStake(surface, center, item.stake, target, angle), angle);
            } else {
                next = hit.tier ? surfaceHit(item, target, angle, true, hit.tier) : topHit(target, item, angle, true);
            }
            return next && next.tier === hit.tier && !blocked(item, next.point, angle, next.scale, next.wall && next.normal) ? next : null;
        }

        // Find the nearest open ring, then close the gap along its best spoke.
        let best, spoke, limit;
        for (let ring = 1; ring <= 16 && !best; ring++) {
            for (let i = 0; i < 24; i++) {
                const a = angle + i * Math.PI / 12;
                const direction = new Vector3(Math.cos(a), 0, -Math.sin(a));
                const next = candidate(direction, step * ring);
                if (next && (!best || next.point.distanceToSquared(origin) < best.point.distanceToSquared(origin))) {
                    best = next;
                    spoke = direction;
                    limit = step * ring;
                }
            }
        }
        if (!best) return drag.lastValid;
        let low = limit - step;
        for (let i = 0; i < 5; i++) {
            const mid = (low + limit) / 2;
            const next = candidate(spoke, mid);
            if (next) {
                limit = mid;
                best = next;
            } else low = mid;
        }
        return { hit: best, angle };
    }

    function topHit(requested, item, angle, searching) {
        const scale = item.sizeScale;
        const body = bodyAt(item, surface.topY);
        const margin = body.margin * scale;
        const point = requested.clone().setY(surface.topY + 1);
        const down = new Vector3(0, -1, 0);
        if (!insideTop(point, margin)) {
            let low = 0, high = 1;
            const probe = new Vector3();
            for (let i = 0; i < 12; i++) {
                const mid = (low + high) / 2;
                if (insideTop(probe.lerpVectors(center, point, mid), margin)) low = mid;
                else high = mid;
            }
            point.lerp(center, 1 - low).setY(surface.topY + 1);
        }
        if (searching && blocked(item, point.clone().setY(surface.topY), angle, scale)) return null;
        // The heart's cleft is inside its convex hull. Check the actual cap too.
        for (let i = 0; i < 14; i++) {
            const hit = contactHit(body, point, angle, surface, scale);
            if (hit && (current().customization.form !== 3 || !margin ||
                [0, 1, 2, 3, 4, 5, 6, 7].every((step) => {
                    const angle = step * Math.PI / 4;
                    const edge = point.clone().add(new Vector3(Math.cos(angle) * margin, 0, Math.sin(angle) * margin));
                    return cast(edge, down, true);
                }))) return { ...hit, scale, upright: body !== item };
            point.lerp(center, 0.2).setY(surface.topY + 1);
        }
        return null;
    }

    function roseWallHit(item, hit) {
        if (!item.rose || !hit || Math.abs(hit.normal.y) > 0.25) return null;
        return { ...hit, wall: true, scale: item.sizeScale };
    }

    function surfaceHit(item, point, angle, searching = false, targetTier, band) {
        if (item.front) {
            const depth = frontDepth(point, item.front);
            if (depth < 0) point = point.clone().addScaledVector(item.front, -depth);
        }
        const tiers = surface.ledges?.tiers;
        if (item.topOnly || !tiers || (!targetTier && insideTop(point, 0))) return topHit(point, item, angle, searching);

        // Project the rotated Box3 footprint onto each rim normal at the chosen size.
        const direction = point.clone().sub(center).setY(0);
        const distance = direction.length();
        if (!distance) return null;
        direction.normalize();
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const body = item.upright || item;
        const scale = item.sizeScale;
        function rim(tier, side) {
            let limit = Infinity;
            for (const { x, z, wall } of getCherryLedgePlanes(tier)) {
                const speed = x * direction.x + z * direction.z;
                if (speed <= 0) continue;
                const radius = body.round ? body.margin * scale : scale * (
                    Math.abs(x * cos - z * sin) * body.halfX + Math.abs(x * sin + z * cos) * body.halfZ);
                const edge = wall - x * center.x - z * center.z - side * (radius + gap);
                limit = Math.min(limit, edge / speed);
            }
            return limit;
        }
        const index = targetTier ? tiers.indexOf(targetTier)
            : tiers.findIndex((tier, i) => i > 0 && (distance <= rim(tier, 0) || i === tiers.length - 1));
        const tier = tiers[index], upper = tier.upperWall ?? tiers[index - 1];
        const inner = rim(upper, -1), outer = rim(tier, 1);
        const overhang = inner > outer;
        if (band !== undefined && overhang) return null;
        if (overhang && item.id === "numberCandle" && drag?.item === item) return null;
        if (overhang && !item.cherry && !item.fitLedge) return topHit(point, item, angle, searching);
        // Let the outside edge overhang, keeping the bottom center on the flat part of the ledge.
        const clamped = band !== undefined ? inner + (outer - inner) * band
            : overhang ? Math.min(inner, rim(tier, 0) - 0.03) : Math.max(inner, Math.min(distance, outer));
        const origin = center.clone().addScaledVector(direction, clamped).setY(surface.topY + 1);
        if (searching && blocked(item, origin.clone().setY(tier.topY), angle, scale)) return null;
        // The stick can be offset from the head's center. Probe its actual foot on narrow ledges.
        const hit = item.shapeTopper ? contactHit(body, origin, angle, tier, scale)
            : overhang ? cast(origin, new Vector3(0, -1, 0))
            : contactHit(body, origin, angle, tier, scale, item.fitLedge || item.id === "numberCandle");
        if (!hit || hit.normal.y < 0.65 || Math.abs(hit.point.y - tier.topY) > 0.08) {
            if (band !== undefined) return null;
            if (item.id === "numberCandle" && drag?.item === item) return null;
            return topHit(point, item, angle, searching);
        }
        return { ...hit, normal: up, scale, tier, upright: !!item.upright };
    }

    // Box3 dimensions stay local to the pivot. Only yaw and the upright ledge pose change.
    function overlaps(item, point, angle, other, scale = 1) {
        if (other === item || !other.hit) return false;
        const { point: p, scale: s = 1 } = other.hit;
        const first = bodyAt(item, point.y);
        const second = other.hit.upright ? other.upright : other;
        if (point.y > p.y + second.height * s + gap || p.y > point.y + first.height * scale + gap) return false;
        if (first.round && second.round)
            return Math.hypot(point.x - p.x, point.z - p.z) < first.margin * scale + second.margin * s + signGap;
        // A flat cookie is a disc. Measure to the nearest edge of the rotated box.
        if ((first.round && item.asset === "oreo") || (second.round && other.asset === "oreo")) {
            const [radius, box, yaw, k] = first.round
                ? [first.margin * scale, second, other.angle, s] : [second.margin * s, first, angle, scale];
            const dx = point.x - p.x, dz = point.z - p.z;
            const x = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
            const z = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw));
            return Math.hypot(Math.max(0, x - box.halfX * k), Math.max(0, z - box.halfZ * k)) < radius + signGap;
        }
        return signCollision(first, point, angle, second, p, other.angle, scale, s);
    }

    // Each flower and sprig has its own bounds, including its vertical interval.
    function itemBox(item, point, angle, scale, wallNormal) {
        const body = bodyAt(item, point.y);
        const box = new Box3(new Vector3(-body.halfX, 0, -body.halfZ),
            new Vector3(body.halfX, body.height, body.halfZ));
        const rotation = new Quaternion().setFromAxisAngle(up, angle);
        if (wallNormal) rotation.premultiply(new Quaternion().setFromUnitVectors(up, wallNormal));
        box.applyMatrix4(new Matrix4().compose(point, rotation, new Vector3().setScalar(scale ?? 1)));
        return box.expandByScalar(gap);
    }

    function blocked(item, point, angle, scale = 1, wallNormal) {
        if (message || floral.length) {
            const box = itemBox(item, point, angle, scale, wallNormal);
            if (message?.(box) || floral.some(other => other.intersectsBox(box))) return true;
        }
        if (item.front && frontDepth(point, item.front) < -1e-8) return true;
        if (surface.fruit && Math.abs(point.y - surface.topY) < 0.08) {
            const radius = item.stake ? Math.hypot(item.stake.halfX, item.stake.halfZ) : item.margin * scale;
            if (surface.fruit.some(f => Math.hypot(point.x - f.position.x, point.z - f.position.z) < f.radius + radius)) return true;
        }
        for (const other of drag?.item === item ? drag.neighbors : entries.values()) {
            if (overlaps(item, point, angle, other, scale)) return true;
        }
        return false;
    }

    function trySeat(item, hit, angle) {
        if (!hit || blocked(item, hit.point, angle, hit.scale, hit.wall && hit.normal)) return false;
        if (item.trial) {
            item.hit = hit;
            item.angle = angle;
        } else {
            applyPose(item, hit, angle);
            publish(item);
        }
        return true;
    }

    function applyPose(item, hit, angle) {
        const { point, normal, scale = 1 } = hit;
        const offset = item.cherry ? gap + item.margin * scale * (1 / hit.normalY - 1) : gap;
        const { root } = item;
        if (item.resizable) root.scale.setScalar(scale);
        if (item.upright) {
            const { holder, offset } = item.upright;
            holder.rotation.x = hit.upright ? Math.PI / 2 : 0;
            if (hit.upright) holder.position.copy(offset);
            else holder.position.set(0, 0, 0);
        }
        root.position.copy(point).addScaledVector(normal, offset);
        if (hit.wall) {
            root.quaternion.setFromUnitVectors(up, normal);
            root.rotateY(angle);
        } else root.rotation.set(0, angle, 0);
        root.updateWorldMatrix(true, true);
        item.sphere.center.copy(point);
        item.sphere.radius = (hit.upright ? item.upright : item).margin * scale;
        item.angle = angle;
        item.hit = hit;
        root.visible = true;
        invalidate();
    }

    function publish(item) {
        const { hit } = item;
        if (store && !current().readOnlyToppings) {
            const tier = hit.wall ? tiers.findLastIndex(level => hit.point.y < level.topY) : tiers.indexOf(hit.tier);
            store.publish(item.id, { ...coordinates(item, surface.ledges), tier: Math.max(0, tier), wall: !!hit.wall, rings });
        }
    }

    function place(item, hit, angle, spawning = false) {
        if (!hit) return false;
        if (trySeat(item, hit, angle)) return true;
        if (hit.wall) return false;
        const { point } = hit;
        const a = item.hit ? item.hit.point.clone().sub(point).setY(0) : new Vector3();
        if (a.lengthSq() < 1e-8) a.set(1, 0, 0);
        a.normalize();
        const b = new Vector3().crossVectors(up, a);
        const step = Math.max(0.025, item.margin * 0.5 + gap);
        // Only spawning, restoring and resizing may search for a different free spot.
        for (let ring = 1; ring <= (spawning ? 28 : 9); ring++) {
            const distance = ring * step;
            for (let i = 0; i < 12; i++) {
                const theta = i * Math.PI / 6;
                const target = point.clone().addScaledVector(a, Math.cos(theta) * distance)
                    .addScaledVector(b, Math.sin(theta) * distance);
                if ((item.topOnly || !surface.ledges.tiers) && !insideTop(target, item.margin * item.sizeScale)) continue;
                // Search along this ledge when full-size neighbors block the drop point.
                if (item.front && !hit.tier && !insideTop(target, 0)) continue;
                const next = surfaceHit(item, target, angle, true, item.fitLedge && !spawning && hit.tier);
                if (item.fitLedge && !spawning && next?.tier !== hit.tier) continue;
                if (trySeat(item, next, angle)) return true;
            }
        }
        return false;
    }

    function findSeat({ id, root, bounds, topOnly, layout, contacts, upright }, trial) {
        const { customization } = current();
        const saved = customization.decorationTransforms[id];
        const preferred = saved?.contact || layout?.position || saved?.position;
        const cherry = id.startsWith("cherry-");
        const point = preferred ? new Vector3(...preferred) : layout ? pointFromBoard(layout.x, layout.y, placementBoard(id)) : center.clone();
        const asset = id.split("-")[0];
        const rose = asset === "flower1" || asset === "flower2";
        const shapeTopper = asset === "heart_topper" || asset === "star_topper";
        const resizable = rose || shapeTopper || asset === "butterfly" || asset === "ball1";
        const round = cherry || asset === "ball1" || asset === "oreo";
        const item = { id, root, topOnly, layout, cherry, round, rose, shapeTopper, sphere: new Sphere(),
            stand: !!upright && saved?.orientation === "upright",
            ...dimensions(bounds, contacts, round), fitLedge: shapeTopper || fitToLedge.has(asset),
            upright: upright && { ...upright, ...dimensions(upright.bounds, upright.contacts) },
            asset, resizable, sizeScale: resizable ? sizeScale(saved?.size, asset) : 1 };
        item.stake = measureStake(item);
        item.trial = trial;
        root.visible = false;
        if (id === "numberCandle") {
            item.front = cameraFront();
            if (!preferred) point.copy(center).addScaledVector(item.front, 0.22 * Math.min(
                surface.maxX - surface.minX, surface.maxZ - surface.minZ));
        }
        const reserved = reservations.get(id);
        if (reserved && !trial) {
            reservations.delete(id);
            if (trySeat(item, reserved.hit, reserved.angle)) return item;
        }
        const angle = saved?.spin ?? (item.front ? Math.atan2(item.front.x, item.front.z) : 0);
        let hit;
        if (!trial && rose && saved?.contact && Math.abs(saved.surfaceNormal?.[1]) <= 0.25) {
            // At a cylinder seam the saved triangle normal can miss the shared edge.
            const normal = customization.form === 1 ? point.clone().sub(center).setY(0).normalize()
                : new Vector3(...saved.surfaceNormal);
            hit = roseWallHit(item, cast(point.clone().addScaledVector(normal, 0.05), normal.negate()));
        }
        if (item.stake && spawnSign(item, preferred, angle)) return item;
        if (!hit && preferred && !item.stake && !trial) hit = surfaceHit(item, point, angle);
        if (trySeat(item, hit, angle)) return item;
        if (item.front) point.addScaledVector(item.front, Math.max(0, -frontDepth(point, item.front)));
        if (!item.stake && trySeat(item, topHit(point, item, angle, true), angle)) return item;
        searchTiers(item, angle);
        return item;
    }

    // Try the cap before any ledge. A trial never publishes a marker or saves a transform.
    function searchTiers(item, angle) {
        const margin = item.stake?.inset ?? bodyAt(item, surface.topY).margin * item.sizeScale;
        const span = Math.hypot(surface.maxX - surface.minX, surface.maxZ - surface.minZ) / 2;
        const step = Math.max(span / 40, Math.min(span / 14, margin / 2));
        for (let r = 0; r <= span; r += step) {
            const count = Math.max(1, Math.ceil(2 * Math.PI * r / step));
            for (let i = 0; i < count; i++) {
                const t = i * 2 * Math.PI / count;
                const p = center.clone().add(new Vector3(Math.sin(t) * r, 0, Math.cos(t) * r));
                if (!insideTop(p, margin) || blocked(item, p, angle, item.sizeScale)) continue;
                const hit = item.stake ? stakeHit(item, clampStake(surface, center, item.stake, p, angle), angle)
                    : topHit(p, item, angle, true);
                if (trySeat(item, hit, angle)) return;
            }
        }
        if (item.topOnly) return;
        for (const tier of tiers.slice(1)) {
            for (const band of [0.5, 0, 1]) {
                for (let i = 0; i < 180; i++) {
                    const t = i * Math.PI / 90;
                    const p = center.clone().add(new Vector3(Math.sin(t) * span, 0, Math.cos(t) * span));
                    if (item.front && frontDepth(p, item.front) < 0) continue;
                    const hit = surfaceHit(item, p, angle, true, tier, band);
                    if (trySeat(item, hit, angle)) return;
                }
            }
        }
    }

    function placementBoard(id) {
        return id.startsWith("cherry-") || id === "numberCandle" || id === "balls" || id.startsWith("balls-") ? surface.ledges : surface;
    }

    function coordinates({ hit: { point }, id }, board = placementBoard(id)) {
        const pct = (x, min, max) => Math.max(0, Math.min(100, 100 * (x - min) / (max - min)));
        return { x: pct(point.x, board.minX, board.maxX), y: pct(point.z, board.minZ, board.maxZ) };
    }

    function save(item) {
        const { customization, readOnlyToppings } = current();
        if (readOnlyToppings || !item.hit) return;
        const { point, normal } = item.hit;
        const previous = customization.decorationTransforms[item.id];
        if (previous?.contact && point.distanceToSquared(new Vector3(...previous.contact)) < 1e-10 &&
            previous.spin === item.angle && normal.distanceToSquared(new Vector3(...previous.surfaceNormal)) < 1e-10) return;
        customization.setDecorationTransform(item.id, {
            contact: point.toArray(), surfaceNormal: normal.toArray(), spin: item.angle,
            onTop: point.y > surface.topY - 0.08 && normal.y > 0.65,
        });
        if (item.layout) {
            const { x, y } = coordinates(item);
            customization.setToppingPosition(item.id, x, y, point.toArray());
        }
    }

    function pointFromBoard(x, y, board) {
        return new Vector3(board.minX + x * (board.maxX - board.minX) / 100,
            surface.topY, board.minZ + y * (board.maxZ - board.minZ) / 100);
    }

    function pointerHit(event) {
        const { camera, gl } = current();
        const rect = gl.domElement.getBoundingClientRect();
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
        raycaster.setFromCamera(pointer, camera);

        const point = raycaster.ray.intersectPlane(plane, new Vector3());
        return point && group.worldToLocal(point);
    }

    function begin(item, event) {
        const { controlsRef, readOnlyToppings } = current();
        if (readOnlyToppings || drag || !item?.hit) return false;
        const controls = controlsRef?.current;
        if (item.front) {
            item.front = cameraFront();
            // After an orbit the old position may no longer be a valid fallback.
            if (frontDepth(item.hit.point, item.front) < -1e-8) {
                const hit = surfaceHit(item, item.hit.point, item.angle);
                if (!place(item, hit, item.angle, true)) return false;
            }
        }
        // Keep the cached footprints fixed throughout the gesture, including any in-progress resize.
        const neighbors = [...entries.values()].filter(other => other !== item && other.hit);
        if (item.settle) {
            item.settle = null;
            applyPose(item, item.hit, item.angle);
        }
        const start = { hit: item.hit, angle: item.angle };
        drag = { item, neighbors, controls, enabled: controls?.enabled, start, lastValid: start,
            invalid: false, angle: item.angle, pointerId: event?.pointerId };
        if (controls) controls.enabled = false;
        isDragging.current = true;
        return true;
    }

    function finish(cancelled) {
        if (!drag) return;
        const { item, controls, enabled, start } = drag;
        const result = cancelled ? start : resolveDrop(item);
        const from = item.root.position.clone();
        showOverlap(false);
        for (const { faded } of drag.materials ?? []) {
            for (const material of [faded].flat()) material.dispose();
        }
        if (drag.frame != null) cancelAnimationFrame(drag.frame);
        drag = null;
        isDragging.current = false;
        if (controls) controls.enabled = enabled;
        applyPose(item, result.hit, result.angle);
        if (!cancelled) {
            save(item);
            if (from.distanceToSquared(item.root.position) > 1e-8 && typeof requestAnimationFrame === "function"
                && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                item.settle = { from, to: item.root.position.clone(), elapsed: 0 };
                item.root.position.copy(from);
                item.root.updateMatrixWorld(true);
            }
        }
        publish(item);
    }

    function fruitBox({ position, radius }) {
        return new Box3(position.clone(), position.clone()).expandByScalar(radius);
    }

    function obstacles() {
        const boxes = [...floral, ...(surface.fruit || []).map(fruitBox)];
        for (const item of entries.values()) {
            const hit = item.hit;
            if (hit) boxes.push(itemBox(item, hit.point, item.angle, hit.scale, hit.wall && hit.normal));
        }
        return boxes;
    }

    function acceptMessage(test, layout) {
        message = test;
        messageBlocked = false;
        const { inscriptionText, textFont, inscriptionLayout } = current().customization;
        lastMessage = { inscriptionText, textFont, layout: { ...inscriptionLayout, ...layout } };
    }

    return {
        entries, isDragging, obstacles,
        get surface() { return cap; },
        get enabled() { return !current().readOnlyToppings; },
        setMessageFootprint(box, position, layout) {
            if (box) acceptMessage(topMessage(box, position), layout);
            else {
                message = null;
                messageBlocked = false;
                if (!current().customization.inscriptionText?.trim()) lastMessage = null;
            }
        },
        placeMessage(box, point, bounds, { fallback } = {}) {
            const clear = clearTop(box, point, bounds, obstacles());
            if (!clear && fallback) current().onNoSpace("inscription");
            return clear || fallback;
        },
        placeSideMessage(wall, box, settings, fallback) {
            const solids = obstacles();
            const clear = clearSide(wall, box, settings, solids);
            if (clear || !fallback) return clear;
            current().onNoSpace("inscription");
            return clearSide(wall, box, fallback, solids);
        },
        acceptMessage,
        rejectMessage() {
            if (current().readOnlyToppings || messageBlocked) return;
            messageBlocked = true;
            current().onNoSpace("inscription");
            if (!lastMessage) return;
            const state = current().customization;
            state.setInscriptionText(lastMessage.inscriptionText);
            state.setTextFont(lastMessage.textFont);
            state.setInscriptionLayout({ surface: "top", ...lastMessage.layout });
        },
        findAvailablePlacement(candidates) {
            if (drag || !surface) return false;
            reservations.clear();
            const reserved = [];
            try {
                for (const candidate of candidates) {
                    if (entries.has(candidate.id)) return false;
                    const item = findSeat(candidate, true);
                    if (!item.hit) return false;
                    entries.set(item.id, item);
                    reserved.push(item.id);
                }
                for (const id of reserved) {
                    const { hit, angle } = entries.get(id);
                    reservations.set(id, { hit, angle });
                }
                return true;
            } finally {
                for (const id of reserved) entries.delete(id);
            }
        },
        canPlaceFloral(boxes) {
            if (drag || (message && boxes.some(message))) return false;
            for (const item of entries.values()) {
                const hit = item.hit;
                if (!hit) return false;
                const bounds = itemBox(item, hit.point, item.angle, hit.scale, hit.wall && hit.normal);
                if (boxes.some(box => box.intersectsBox(bounds))) return false;
            }
            return !surface.fruit?.some(({ position, radius }) =>
                boxes.some(box => box.distanceToPoint(position) <= radius));
        },
        canPlaceFruit(fruit) {
            if (drag) return false;
            for (const { position, radius } of fruit) {
                if (message?.(fruitBox({ position, radius }))) return false;
                if (floral.some(box => box.distanceToPoint(position) <= radius)) return false;
                for (const item of entries.values()) {
                    if (!item.hit || item.hit.tier || item.hit.wall) continue;
                    const p = item.hit.point;
                    const margin = item.stake ? Math.hypot(item.stake.halfX, item.stake.halfZ) : item.sphere.radius;
                    if (Math.hypot(p.x - position.x, p.z - position.z) < margin + radius) return false;
                }
            }
            return true;
        },
        setFloral(boxes, side) {
            reservations.clear();
            floral = boxes;
            if (!store || current().readOnlyToppings) return;
            if (side) store.publish("floral", { x: side === "Left" ? 7 : 93, y: 65, tier: 0, rings });
            else store.clear("floral");
        },
        get hasUnplacedToppings() {
            return messageBlocked || !!current().customization.pendingPlacement || current().customization.loadingDecorations.length > 0 || [...entries.values()].some(item => !item.hit);
        },
        setSurface(next, base = next) {
            if (surface === next) return;
            finish(true);
            surface = next;
            cap = base;
            message = null;
            messageBlocked = false;
            tiers = surface.ledges.tiers || [surface];
            // Project all markers and rings onto the same full cake footprint.
            const board = surface.ledges;
            rings = tiers.map(level => ({
                width: 100 * (level.maxX - level.minX) / (board.maxX - board.minX),
                height: 100 * (level.maxZ - level.minZ) / (board.maxZ - board.minZ),
            }));
            group = current().cakeGroupRef.current;
            group.updateWorldMatrix(true, true);
            center.set((surface.minX + surface.maxX) / 2, surface.topY, (surface.minZ + surface.maxZ) / 2);
            entries.clear();
            reservations.clear();
        },
        beginGizmo(id) {
            if (!begin(entries.get(id))) return false;
            drag.gizmo = true;
            return true;
        },
        dragGizmo(id, worldMatrix) {
            if (!drag?.gizmo || drag.item.id !== id) return;
            group.updateWorldMatrix(true, false);
            const local = group.matrixWorld.clone().invert().multiply(worldMatrix);
            if (drag.start.hit.wall && current().customization.transformMode === "rotate") {
                // Apply the gizmo's world yaw as spin about the rose's wall normal.
                const { normal } = drag.start.hit;
                const turn = Math.atan2(local.elements[4], local.elements[6]) - Math.atan2(normal.x, normal.z);
                const spin = drag.angle + Math.atan2(Math.sin(turn), Math.cos(turn));
                preview(drag.item, drag.start.hit, spin);
                return;
            }
            const point = new Vector3().setFromMatrixPosition(local);
            const angle = Math.atan2(local.elements[8], local.elements[10]);
            // Ignore scale and vertical/tilt input. The actual cake cap owns Y.
            // TransformControls has already written its candidate onto the root.
            if (!move(drag.item, point, angle)) applyPose(drag.item, drag.item.hit, drag.item.angle);
        },
        register(id, root, bounds, topOnly, layout, contacts, upright) {
            const item = findSeat({ id, root, bounds, topOnly, layout, contacts, upright }, false);
            entries.set(id, item);
            if (item.hit) save(item);
            else current().onNoSpace(id);
            return () => {
                if (drag?.item === item) finish(true);
                if (entries.get(id) === item) entries.delete(id);
                store?.clear(id);
            };
        },
        updateSizes(delta) {
            const { customization, onResizeBlocked } = current();
            for (const item of entries.values()) {
                if (item.settle) {
                    const tween = item.settle;
                    tween.elapsed += delta;
                    const t = Math.min(1, tween.elapsed / 0.14);
                    item.root.position.lerpVectors(tween.from, tween.to, 1 - (1 - t) ** 3);
                    item.root.updateMatrixWorld(true);
                    if (t === 1) item.settle = null;
                    invalidate();
                    continue;
                }
                if (drag || !item.hit) continue;
                if (item.upright) {
                    const stand = customization.decorationTransforms[item.id]?.orientation === "upright";
                    if (item.stand === stand) continue;
                    item.stand = stand;
                    if (item.hit.tier) continue;
                    const hit = topHit(item.hit.point, item, item.angle, false);
                    if (place(item, hit, item.angle)) save(item);
                    else {
                        item.stand = !stand;
                        customization.setDecorationTransform(item.id, { orientation: item.stand ? "upright" : "flat" });
                        onResizeBlocked?.();
                    }
                    continue;
                }
                if (!item.resizable) continue;
                const target = sizeScale(customization.decorationTransforms[item.id]?.size, item.asset);
                if (item.sizeScale === target) continue;
                const previous = item.sizeScale;
                const next = target + (previous - target) * Math.exp(-22 * delta);
                item.sizeScale = Math.abs(next - target) < 0.002 ? target : next;
                const hit = roseWallHit(item, item.hit) || surfaceHit(item, item.hit.point, item.angle);
                if (hit?.tier !== item.hit.tier || !place(item, hit, item.angle)) {
                    // Keep the piece on its ledge and stop retrying a blocked resize every frame.
                    item.sizeScale = previous;
                    customization.setDecorationTransform(item.id, { size: target === 1 ? "small" : "medium" });
                    onResizeBlocked?.();
                } else if (item.sizeScale === target) save(item);
            }
        },
        pointerDown(id, event) {
            if (event.isPrimary === false || (event.button !== 0 && event.pointerType !== "touch")) return;
            const item = entries.get(id);
            if (!begin(item, event)) return;
            plane.setFromNormalAndCoplanarPoint(up, group.localToWorld(item.hit.point.clone()));
            const origin = pointerHit(event);
            drag.offset = origin ? item.hit.point.clone().sub(origin) : new Vector3();
        },
        pointerMove(event) {
            if (!drag || drag.gizmo || drag.pointerId !== event.pointerId) return;
            const { item, angle, offset } = drag;
            const point = pointerHit(event);
            if (!point) return;
            // Only roses can leave the horizontal plane for the cake wall.
            const wall = item.rose && roseWallHit(item, hitSurface(false));
            move(item, wall ? wall.point : point.add(offset), angle, wall);
        },
        pointerUp(event) {
            if (drag && !drag.gizmo && drag.pointerId === event.pointerId) finish(false);
        },
        moveMarker(id, x, y) {
            const item = entries.get(id);
            if (!item || (!drag && !begin(item)) || drag.item !== item) return false;
            const point = pointFromBoard(x, y, surface.ledges);
            move(item, point, drag.angle);
            return true;
        },
        end: () => finish(false),
        cancel: () => finish(true),
    };
}
