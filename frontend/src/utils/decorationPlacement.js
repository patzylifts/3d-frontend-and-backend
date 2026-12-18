import { Box3, Matrix3, Plane, Ray, Raycaster, Vector2, Vector3, Sphere } from "three";
import { getCherryLedgePlanes } from "./toppingDragPlacement.js";
import { clampStake, measureStake, rimTarget, signCollision, signGap } from "./celebrationTopper.js";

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
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const plane = new Plane();
    const isDragging = { current: false };
    let surface, group, drag, tiers, rings;
    const center = new Vector3();
    const normalMatrix = new Matrix3();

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

    function moveSign(item, target, angle) {
        const start = item.hit.point;
        const turn = Math.atan2(Math.sin(angle - item.angle), Math.cos(angle - item.angle));
        // Bound the arc traveled by the outermost letter between rotation checks.
        const steps = Math.ceil(Math.abs(turn) * item.margin / signGap);
        for (let i = 1; i < steps; i++) {
            const yaw = item.angle + turn * i / steps;
            if (blocked(item, clampStake(surface, center, item.stake, start, yaw), yaw)) return false;
        }
        const point = start.clone();
        let hit = stakeHit(item, clampStake(surface, center, item.stake, target, angle), angle);
        // Stop at first contact and slide the remaining movement along the obstacle.
        for (let pass = 0; hit && pass < 4; pass++) {
            const goal = hit.point;
            const motion = goal.clone().sub(point).setY(0);
            let first = null;
            for (const other of entries.values()) {
                const collision = overlaps(item, point, angle, other, 1, motion);
                if (collision && (!first || collision.entry < first.entry)) first = collision;
            }
            if (!first) return trySeat(item, hit, angle);
            if (!first.normal) return false;
            point.addScaledVector(motion, Math.max(0, first.entry - 1e-6));
            goal.addScaledVector(first.normal, -goal.clone().sub(point).dot(first.normal));
            hit = stakeHit(item, clampStake(surface, center, item.stake, goal, angle), angle);
        }
        return trySeat(item, stakeHit(item, point, angle), angle);
    }

    function topHit(requested, item, angle, searching) {
        const scale = item.sizeScale;
        const margin = item.margin * scale;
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
            const hit = contactHit(item, point, angle, surface, scale);
            if (hit && (current().customization.form !== 3 || !margin ||
                [0, 1, 2, 3, 4, 5, 6, 7].every((step) => {
                    const angle = step * Math.PI / 4;
                    const edge = point.clone().add(new Vector3(Math.cos(angle) * margin, 0, Math.sin(angle) * margin));
                    return cast(edge, down, true);
                }))) return { ...hit, scale };
            point.lerp(center, 0.2).setY(surface.topY + 1);
        }
        return null;
    }

    function roseWallHit(item, hit) {
        if (!item.rose || !hit || Math.abs(hit.normal.y) > 0.25) return null;
        return { ...hit, wall: true, scale: item.sizeScale };
    }

    function surfaceHit(item, point, angle, searching = false, targetTier) {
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
                const radius = item.round ? item.margin * scale : scale * (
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
        if (overhang && !item.cherry && !item.fitLedge) return topHit(point, item, angle, searching);
        // Let the outside edge overhang, keeping the bottom center on the flat part of the ledge.
        const clamped = overhang ? Math.min(inner, rim(tier, 0) - 0.03) : Math.max(inner, Math.min(distance, outer));
        const origin = center.clone().addScaledVector(direction, clamped).setY(surface.topY + 1);
        if (searching && blocked(item, origin.clone().setY(tier.topY), angle, scale)) return null;
        // The stick can be offset from the head's center. Probe its actual foot on narrow ledges.
        const hit = item.shapeTopper ? contactHit(body, origin, angle, tier, scale)
            : overhang ? cast(origin, new Vector3(0, -1, 0))
            : contactHit(body, origin, angle, tier, scale, item.fitLedge);
        if (!hit || hit.normal.y < 0.65 || Math.abs(hit.point.y - tier.topY) > 0.08) {
            return topHit(point, item, angle, searching);
        }
        return { ...hit, normal: up, scale, tier, upright: !!item.upright };
    }

    // Test horizontal projections on both boxes' axes. A stem's height
    // affects vertical clearance, never the spacing between adjacent flowers.
    function overlaps(item, point, angle, other, scale = 1, motion) {
        if (other === item || !other.hit) return false;
        const { point: p, scale: s = 1 } = other.hit;
        const first = item.upright && point.y < surface.topY - 0.08 ? item.upright : item;
        const second = other.hit.upright ? other.upright : other;
        if (point.y > p.y + second.height * s + gap || p.y > point.y + first.height * scale + gap) return false;
        if (item.stake || other.stake?.contacts?.length) {
            return signCollision(first, point, angle, second, p, other.angle, motion, scale, s);
        }
        const dx = point.x - p.x, dz = point.z - p.z;
        const reach = first.margin * scale + second.margin * s + gap;
        if (dx * dx + dz * dz >= reach * reach) return false;
        if (item.cherry || other.cherry || item.topOnly || other.topOnly) return true;
        const c = Math.abs(Math.cos(angle - other.angle)), t = Math.abs(Math.sin(angle - other.angle));
        function separated(a, b, yaw, scaleA, scaleB) {
            const cos = Math.cos(yaw), sin = Math.sin(yaw);
            return Math.abs(dx * cos - dz * sin) >= a.halfX * scaleA + (b.halfX * c + b.halfZ * t) * scaleB + gap ||
                Math.abs(dx * sin + dz * cos) >= a.halfZ * scaleA + (b.halfX * t + b.halfZ * c) * scaleB + gap;
        }
        return !separated(first, second, angle, scale, s) && !separated(second, first, other.angle, s, scale);
    }

    function blocked(item, point, angle, scale = 1) {
        if (surface.fruit && Math.abs(point.y - surface.topY) < 0.08) {
            const radius = item.stake ? Math.hypot(item.stake.halfX, item.stake.halfZ) : item.margin * scale;
            if (surface.fruit.some(f => Math.hypot(point.x - f.position.x, point.z - f.position.z) < f.radius + radius)) return true;
        }
        for (const other of entries.values()) {
            if (overlaps(item, point, angle, other, scale)) return true;
        }
        return false;
    }

    function trySeat(item, hit, angle) {
        if (!hit) return false;
        const { point, normal, scale = 1 } = hit;
        if (blocked(item, point, angle, scale)) return false;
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
        if (store && !current().readOnlyToppings) {
            const tier = hit.wall ? tiers.findLastIndex(level => point.y < level.topY) : tiers.indexOf(hit.tier);
            store.publish(item.id, { ...coordinates(item, surface.ledges), tier: Math.max(0, tier), wall: !!hit.wall, rings });
        }
        invalidate();
        return true;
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
        // Spawn, drag and restore all use the same horizontal surfaces.
        for (let ring = 1; ring <= (spawning ? 28 : 9); ring++) {
            const distance = ring * step;
            for (let i = 0; i < 12; i++) {
                const theta = i * Math.PI / 6;
                const target = point.clone().addScaledVector(a, Math.cos(theta) * distance)
                    .addScaledVector(b, Math.sin(theta) * distance);
                if ((item.topOnly || !surface.ledges.tiers) && !insideTop(target, item.margin * item.sizeScale)) continue;
                // Search along this ledge when full-size neighbors block the drop point.
                const next = surfaceHit(item, target, angle, true, item.fitLedge && !spawning && hit.tier);
                if (item.fitLedge && !spawning && next?.tier !== hit.tier) continue;
                if (trySeat(item, next, angle)) return true;
            }
        }
        return false;
    }

    // Only a new topper can require moving a surface decoration off the cap.
    // Commit the new positions together, or keep the original arrangement.
    function makeRoomForTopper(item, hit, angle) {
        if (!item.topOnly || !hit) return false;
        const blockers = [...entries.values()].filter(other => overlaps(item, hit.point, angle, other));
        if (blockers.some(other => other.topOnly || drag?.item === other)) return false;
        const original = blockers.map(other => other.hit);
        blockers.forEach(other => { other.hit = null; });
        if (trySeat(item, hit, angle) && blockers.every((other, i) => place(other, original[i], other.angle, true))) {
            blockers.forEach(save);
            return true;
        }
        item.hit = null;
        item.root.visible = false;
        blockers.forEach(other => { other.hit = null; });
        blockers.forEach((other, i) => trySeat(other, original[i], other.angle));
        return false;
    }

    function placementBoard(id) {
        return id.startsWith("cherry-") || id === "balls" || id.startsWith("balls-") ? surface.ledges : surface;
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

    function pointerHit(event, topOnly) {
        const { camera, gl } = current();
        const rect = gl.domElement.getBoundingClientRect();
        pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
        raycaster.setFromCamera(pointer, camera);
        if (!topOnly) return hitSurface(false);
        plane.setFromNormalAndCoplanarPoint(up, group.localToWorld(center.clone()));
        const point = raycaster.ray.intersectPlane(plane, new Vector3());
        return point && { point: group.worldToLocal(point), normal: up };
    }

    function begin(item, event) {
        const { controlsRef, readOnlyToppings } = current();
        if (readOnlyToppings || drag || !item?.hit) return false;
        const controls = controlsRef?.current;
        drag = { item, controls, enabled: controls?.enabled, start: item.hit, angle: item.angle,
            pointerId: event?.pointerId };
        if (controls) controls.enabled = false;
        isDragging.current = true;
        return true;
    }

    function finish(cancelled) {
        if (!drag) return;
        const { item, controls, enabled, start, angle } = drag;
        drag = null;
        isDragging.current = false;
        if (controls) controls.enabled = enabled;
        if (cancelled) trySeat(item, start, angle);
        else save(item);
    }

    return {
        entries, isDragging,
        get hasUnplacedToppings() {
            return current().customization.loadingDecorations.length > 0 || [...entries.values()].some(item => !item.hit);
        },
        setSurface(next) {
            if (surface === next) return;
            finish(true);
            surface = next;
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
        },
        obstacles() {
            return [...entries.values()].filter(item => item.hit).map(item => {
                const box = item.sphere.getBoundingBox(new Box3());
                box.min.y = item.root.position.y;
                box.max.y = box.min.y + (item.hit.upright ? item.upright : item).height * item.root.scale.y;
                return box;
            });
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
            if (drag.start.wall && current().customization.transformMode === "rotate") {
                // Apply the gizmo's world yaw as spin about the rose's wall normal.
                const { normal } = drag.start;
                const turn = Math.atan2(local.elements[4], local.elements[6]) - Math.atan2(normal.x, normal.z);
                const spin = drag.angle + Math.atan2(Math.sin(turn), Math.cos(turn));
                if (!trySeat(drag.item, drag.start, spin)) trySeat(drag.item, drag.start, drag.item.angle);
                return;
            }
            const point = new Vector3().setFromMatrixPosition(local);
            const angle = Math.atan2(local.elements[8], local.elements[10]);
            // Ignore scale and vertical/tilt input. The actual cake cap owns Y.
            const moved = drag.item.stake ? moveSign(drag.item, point, angle)
                : place(drag.item, surfaceHit(drag.item, point, angle), angle);
            // TransformControls mutates the attached root before validation.
            if (!moved) trySeat(drag.item, drag.item.hit, drag.item.angle);
        },
        register(id, root, bounds, topOnly, layout, contacts, upright) {
            const { customization } = current();
            const saved = customization.decorationTransforms[id];
            const preferred = saved?.contact || layout?.position || saved?.position;
            const cherry = id.startsWith("cherry-");
            const point = preferred ? new Vector3(...preferred) : layout ? pointFromBoard(layout.x, layout.y, placementBoard(id)) : center.clone();
            const asset = id.split("-")[0];
            const rose = asset === "flower1" || asset === "flower2";
            const shapeTopper = asset === "heart_topper" || asset === "star_topper";
            const resizable = rose || shapeTopper || asset === "butterfly" || asset === "ball1";
            const round = cherry || asset === "ball1";
            const item = { id, root, topOnly, layout, cherry, round, rose, shapeTopper, sphere: new Sphere(),
                ...dimensions(bounds, contacts, round), fitLedge: shapeTopper || fitToLedge.has(asset),
                upright: upright && { ...upright, ...dimensions(upright.bounds, upright.contacts) },
                asset, resizable, sizeScale: resizable ? sizeScale(saved?.size, asset) : 1 };
            item.stake = measureStake(item);
            entries.set(id, item);
            root.visible = false;
            const angle = saved?.spin || 0;
            let hit;
            if (rose && saved?.contact && Math.abs(saved.surfaceNormal?.[1]) <= 0.25) {
                // At a cylinder seam the saved triangle normal can miss the shared edge.
                const normal = customization.form === 1 ? point.clone().sub(center).setY(0).normalize()
                    : new Vector3(...saved.surfaceNormal);
                hit = roseWallHit(item, cast(point.clone().addScaledVector(normal, 0.05), normal.negate()));
            }
            if (!item.stake && !hit) hit = surfaceHit(item, point, angle);
            const placed = item.stake ? spawnSign(item, preferred, angle)
                : place(item, hit, angle, true) || makeRoomForTopper(item, hit, angle);
            if (placed) save(item);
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
                if (!item.resizable || !item.hit || drag?.item === item) continue;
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
            event.stopPropagation();
            current().customization.setActiveDecoration(id, { source: "3d" });
            if (item.topOnly) {
                const origin = pointerHit(event, true)?.point;
                drag.offset = origin ? item.hit.point.clone().sub(origin) : new Vector3();
            }
        },
        pointerMove(event) {
            if (!drag || drag.gizmo || drag.pointerId !== event.pointerId) return;
            const { item, angle, offset } = drag;
            const hit = pointerHit(event, item.topOnly);
            if (!hit) return;
            if (offset) hit.point.add(offset);
            if (item.stake) moveSign(item, hit.point, angle);
            else place(item, roseWallHit(item, hit) || surfaceHit(item, hit.point, angle), angle);
        },
        pointerUp(event) {
            if (drag && !drag.gizmo && drag.pointerId === event.pointerId) finish(false);
        },
        moveMarker(id, x, y) {
            const item = entries.get(id);
            if (!item || (!drag && !begin(item)) || drag.item !== item) return false;
            const point = pointFromBoard(x, y, surface.ledges);
            if (item.stake) moveSign(item, point, drag.angle);
            else place(item, surfaceHit(item, point, drag.angle), drag.angle);
            return true;
        },
        end: () => finish(false),
        cancel: () => finish(true),
    };
}
