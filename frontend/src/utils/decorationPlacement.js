import { Box3, Matrix3, Plane, Raycaster, Vector2, Vector3, Sphere } from "three";
import { getCherryLedgePlanes } from "./toppingDragPlacement.js";

const up = new Vector3(0, 1, 0);
const gap = 0.002;

// Every decoration is normalized once to a bottom-center pivot in cake coordinates.
// Only this pivot rotates. The imported node keeps the rotation baked by the artist.
export function createDecorationPlacement(current, store, invalidate) {
    const entries = new Map();
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const plane = new Plane();
    const isDragging = { current: false };
    let surface, group, drag;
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
    function contactHit(item, origin, angle, tier) {
        const down = new Vector3(0, -1, 0);
        if (item.cherry || !item.contacts?.length) return cast(origin, down, tier === surface);
        const point = origin.clone().setY(-Infinity);
        for (const contact of item.contacts) {
            const probe = contact.clone().applyAxisAngle(up, angle).add(origin);
            const hit = cast(probe, down, tier === surface);
            if (!hit || hit.normalY < 0.65 || Math.abs(hit.point.y - tier.topY) > 0.08) return null;
            point.y = Math.max(point.y, hit.point.y - contact.y);
        }
        return { point, normal: up };
    }

    function topHit(requested, item, angle, searching) {
        const { margin } = item;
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
        if (searching && blocked(item, point.clone().setY(surface.topY), angle)) return null;
        // The heart's cleft is inside its convex hull. Check the actual cap too.
        for (let i = 0; i < 14; i++) {
            const hit = contactHit(item, point, angle, surface);
            if (hit && (current().customization.form !== 3 || !margin ||
                [0, 1, 2, 3, 4, 5, 6, 7].every((step) => {
                    const angle = step * Math.PI / 4;
                    const edge = point.clone().add(new Vector3(Math.cos(angle) * margin, 0, Math.sin(angle) * margin));
                    return cast(edge, down, true);
                }))) return hit;
            point.lerp(center, 0.2).setY(surface.topY + 1);
        }
        return null;
    }

    function surfaceHit(item, point, angle, searching = false) {
        const tiers = surface.ledges?.tiers;
        if (item.topOnly || !tiers || insideTop(point, 0)) return topHit(point, item, angle, searching);

        // Project the rotated Box3 footprint onto each rim normal. The entire
        // footprint must fit inside the outer edge and clear the upper wall.
        const direction = point.clone().sub(center).setY(0);
        const distance = direction.length();
        direction.normalize();
        const cos = Math.cos(angle), sin = Math.sin(angle);
        function rim(tier, side, scale = 1) {
            let limit = Infinity;
            for (const { x, z, wall } of getCherryLedgePlanes(tier)) {
                const speed = x * direction.x + z * direction.z;
                if (speed <= 0) continue;
                const radius = item.cherry ? item.margin * scale :
                    Math.abs(x * cos - z * sin) * item.halfX + Math.abs(x * sin + z * cos) * item.halfZ;
                const edge = wall - x * center.x - z * center.z - side * (radius + gap);
                limit = Math.min(limit, edge / speed);
            }
            return limit;
        }
        const index = tiers.findIndex((tier, i) => i > 0 && (distance <= rim(tier, 0) || i === tiers.length - 1));
        const tier = tiers[index], upper = tier.upperWall ?? tiers[index - 1];
        const fits = scale => rim(upper, -1, scale) <= rim(tier, 1, scale);
        let scale = 1;
        if (!fits(scale)) {
            // Only cherries resize on narrow ledges. Keep rigid pieces on the cap.
            if (!item.cherry) return topHit(point, item, angle, searching);
            let low = 0, high = 1;
            for (let i = 0; i < 9; i++) {
                const mid = (low + high) / 2;
                if (fits(mid)) low = mid;
                else high = mid;
            }
            if (!low) return null;
            scale = low;
        }
        const clamped = Math.max(rim(upper, -1, scale), Math.min(distance, rim(tier, 1, scale)));
        const origin = center.clone().addScaledVector(direction, clamped).setY(surface.topY + 1);
        if (searching && blocked(item, origin.clone().setY(tier.topY), angle, scale)) return null;
        const hit = contactHit(item, origin, angle, tier);
        if (!hit || hit.normal.y < 0.65 || Math.abs(hit.point.y - tier.topY) > 0.08) {
            return topHit(point, item, angle, searching);
        }
        return { ...hit, normal: up, scale };
    }

    // Test horizontal projections on both boxes' axes. A stem's height
    // affects vertical clearance, never the spacing between adjacent flowers.
    function overlaps(item, point, angle, other, scale = 1) {
        if (other === item || !other.hit) return false;
        const { point: p, scale: s = 1 } = other.hit;
        if (point.y > p.y + other.height * s + gap || p.y > point.y + item.height * scale + gap) return false;
        const dx = point.x - p.x, dz = point.z - p.z;
        const reach = item.margin * scale + other.margin * s + gap;
        if (dx * dx + dz * dz >= reach * reach) return false;
        if (item.cherry || other.cherry || item.topOnly || other.topOnly) return true;
        const c = Math.abs(Math.cos(angle - other.angle)), t = Math.abs(Math.sin(angle - other.angle));
        function separated(a, b, yaw) {
            const cos = Math.cos(yaw), sin = Math.sin(yaw);
            return Math.abs(dx * cos - dz * sin) >= a.halfX + b.halfX * c + b.halfZ * t + gap ||
                Math.abs(dx * sin + dz * cos) >= a.halfZ + b.halfX * t + b.halfZ * c + gap;
        }
        return !separated(item, other, angle) && !separated(other, item, other.angle);
    }

    function blocked(item, point, angle, scale = 1) {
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
        if (item.cherry) root.scale.setScalar(scale);
        root.position.copy(point).addScaledVector(normal, offset);
        root.rotation.set(0, angle, 0);
        root.updateWorldMatrix(true, true);
        item.sphere.center.copy(point);
        item.sphere.radius = item.margin * scale;
        item.angle = angle;
        item.hit = hit;
        root.visible = true;
        invalidate();
        return true;
    }

    function place(item, hit, angle, spawning = false) {
        if (!hit) return false;
        if (trySeat(item, hit, angle)) return true;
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
                if ((item.topOnly || !surface.ledges.tiers) && !insideTop(target, item.margin)) continue;
                const next = surfaceHit(item, target, angle, true);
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

    function coordinates({ hit: { point }, cherry }) {
        const pct = (x, min, max) => Math.max(0, Math.min(100, 100 * (x - min) / (max - min)));
        const board = cherry ? surface.ledges : surface;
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

    function pointFromBoard(x, y, cherry) {
        const board = cherry ? surface.ledges : surface;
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
        store?.clear(item.id);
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
            group = current().cakeGroupRef.current;
            group.updateWorldMatrix(true, true);
            center.set((surface.minX + surface.maxX) / 2, surface.topY, (surface.minZ + surface.maxZ) / 2);
            entries.clear();
        },
        obstacles() {
            return [...entries.values()].filter(item => item.hit).map(item => {
                const box = item.sphere.getBoundingBox(new Box3());
                box.min.y = item.root.position.y;
                box.max.y = box.min.y + item.height * item.root.scale.y;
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
            const point = new Vector3().setFromMatrixPosition(local);
            const angle = Math.atan2(local.elements[8], local.elements[10]);
            // Ignore scale and vertical/tilt input. The actual cake cap owns Y.
            const hit = surfaceHit(drag.item, point, angle);
            if (hit) place(drag.item, hit, angle);
        },
        register(id, root, bounds, topOnly, layout, contacts) {
            const { customization } = current();
            const saved = customization.decorationTransforms[id];
            const preferred = saved?.contact || layout?.position || saved?.position;
            const cherry = id.startsWith("cherry-");
            const point = preferred ? new Vector3(...preferred) : layout ? pointFromBoard(layout.x, layout.y, cherry) : center.clone();
            const size = bounds.getSize(new Vector3());
            const item = { id, root, topOnly, layout, contacts, cherry, sphere: new Sphere(),
                height: size.y, halfX: size.x / 2, halfZ: size.z / 2,
                margin: cherry ? Math.max(size.x, size.z) / 2 + gap : Math.hypot(size.x, size.z) / 2 };
            entries.set(id, item);
            root.visible = false;
            const angle = saved?.spin || 0;
            const hit = surfaceHit(item, point, angle);
            if (place(item, hit, angle, true) || makeRoomForTopper(item, hit, angle)) save(item);
            else current().onNoSpace(id);
            return () => {
                if (drag?.item === item) finish(true);
                if (entries.get(id) === item) entries.delete(id);
                store?.clear(id);
            };
        },
        pointerDown(id, event) {
            if (event.isPrimary === false || (event.button !== 0 && event.pointerType !== "touch")) return;
            const item = entries.get(id);
            if (!begin(item, event)) return;
            event.stopPropagation();
            current().customization.setActiveDecoration(id);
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
            place(item, surfaceHit(item, hit.point, angle), angle);
            if (item.layout) store?.publish(item.id, coordinates(item));
        },
        pointerUp(event) {
            if (drag && !drag.gizmo && drag.pointerId === event.pointerId) finish(false);
        },
        moveMarker(id, x, y) {
            const item = entries.get(id);
            if (!item || (!drag && !begin(item)) || drag.item !== item) return false;
            place(item, surfaceHit(item, pointFromBoard(x, y, item.cherry), drag.angle), drag.angle);
            store?.publish(id, coordinates(item));
            return true;
        },
        end: () => finish(false),
        cancel: () => finish(true),
    };
}
