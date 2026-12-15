import { Box3, Matrix3, Plane, Quaternion, Raycaster, Vector2, Vector3, Sphere, Triangle } from "three";
import { getCherryLedgePlanes } from "./toppingDragPlacement.js";

const up = new Vector3(0, 1, 0);
const gap = 0.002;
const align = new Quaternion();
const spin = new Quaternion();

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

    function topHit(requested, margin = 0) {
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
        // The heart's cleft is inside its convex hull. Check the actual cap too.
        for (let i = 0; i < 14; i++) {
            const hit = cast(point, down, true);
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

    function surfaceHit(item, point) {
        const tiers = surface.ledges?.tiers;
        if (!item.cherry || !tiers || insideTop(point, 0)) return topHit(point, item.margin);

        // Along this heading, inset the outer rim and expand the tier above it
        // by the fruit radius. Narrow ledges can fit a smaller upright cherry.
        const direction = point.clone().sub(center).setY(0);
        const distance = direction.length();
        direction.normalize();
        function rim(tier, inset) {
            let limit = Infinity;
            for (const { x, z, wall } of getCherryLedgePlanes(tier)) {
                const speed = x * direction.x + z * direction.z;
                if (speed > 0) limit = Math.min(limit, (wall - x * center.x - z * center.z - inset) / speed);
            }
            return limit;
        }
        const index = tiers.findIndex((tier, i) => i > 0 && (distance <= rim(tier, 0) || i === tiers.length - 1));
        const tier = tiers[index], upper = tier.upperWall ?? tiers[index - 1];
        let radius = item.margin;
        const fits = r => rim(upper, -r - gap) <= rim(tier, r + gap);
        if (!fits(radius)) {
            let low = 0, high = radius;
            for (let i = 0; i < 9; i++) {
                const mid = (low + high) / 2;
                if (fits(mid)) low = mid;
                else high = mid;
            }
            if (!low) return null;
            radius = low;
        }
        const clamped = Math.max(rim(upper, -radius - gap), Math.min(distance, rim(tier, radius + gap)));
        const origin = center.clone().addScaledVector(direction, clamped).setY(surface.topY + 1);
        const hit = cast(origin, new Vector3(0, -1, 0));
        if (!hit || hit.normal.y < 0.65 || Math.abs(hit.point.y - tier.topY) > 0.08) return null;
        return { ...hit, normal: up, scale: radius / item.margin };
    }

    function nearestHit(point) {
        const triangle = new Triangle();
        const probe = new Vector3(), normal = new Vector3();
        const inverse = group.matrixWorld.clone().invert();
        let closest = Infinity, best = null;
        for (const mesh of surface.meshes) {
            const matrix = inverse.clone().multiply(mesh.matrixWorld);
            const index = mesh.geometry.index;
            const read = (i, v) => mesh.getVertexPosition(index ? index.getX(i) : i, v).applyMatrix4(matrix);
            const count = index?.count ?? mesh.geometry.attributes.position.count;
            for (let i = 0; i < count; i += 3) {
                read(i, triangle.a);
                read(i + 1, triangle.b);
                read(i + 2, triangle.c);
                triangle.closestPointToPoint(point, probe);
                const distance = probe.distanceToSquared(point);
                if (distance >= closest || probe.y > surface.topY + 0.01) continue;
                triangle.getNormal(normal);
                if (normal.y < -0.1 || normal.lengthSq() < 0.9) continue;
                closest = distance;
                best = { point: probe.clone(), normal: normal.clone() };
            }
        }
        if (!best) return null;
        // A cap between stacked layers (or inside the cake) is not exposed.
        // Reproject from outside along the chosen face normal.
        return cast(best.point.clone().addScaledVector(best.normal, 4), best.normal.clone().negate());
    }

    function sphereCenter(item, hit, offset = gap) {
        return hit.point.clone().addScaledVector(hit.normal, item.height * (hit.scale ?? 1) / 2 + offset);
    }

    function overlaps(item, candidate, other, scale = 1) {
        if (other === item || !other.hit) return false;
        // Adjacent fruit can sit closer than the full stem height.
        const required = item.cherry && other.cherry
            ? item.margin * scale + other.margin * (other.hit.scale ?? 1) + gap
            : item.radius * scale + other.sphere.radius + gap;
        return other.sphere.center.distanceToSquared(candidate) < required * required;
    }

    function trySeat(item, hit, angle) {
        if (!hit) return false;
        const { point, normal, scale = 1 } = hit;
        // Keep the stem upright while the round fruit rests tangent to sloped icing.
        const offset = item.cherry ? gap + item.margin * scale * (1 / hit.normalY - 1) : gap;
        const candidate = sphereCenter(item, hit, offset);
        for (const other of entries.values()) {
            if (overlaps(item, candidate, other, scale)) return false;
        }
        const { root } = item;
        if (item.cherry) root.scale.setScalar(scale);
        root.position.copy(point).addScaledVector(normal, offset);
        root.quaternion.copy(align.setFromUnitVectors(up, normal)).multiply(spin.setFromAxisAngle(up, angle));
        root.updateWorldMatrix(true, true);
        item.sphere.center.copy(candidate);
        item.sphere.radius = item.radius * scale;
        item.angle = angle;
        item.hit = hit;
        root.visible = true;
        invalidate();
        return true;
    }

    function place(item, hit, angle, spawning = false) {
        if (!hit) return false;
        if (trySeat(item, hit, angle)) return true;
        const { point, normal } = hit;
        const axis = Math.abs(normal.y) > 0.9 ? new Vector3(0, 0, 1) : up;
        const a = item.hit ? item.hit.point.clone().sub(point).projectOnPlane(normal) : new Vector3();
        if (a.lengthSq() < 1e-8) a.crossVectors(normal, axis);
        a.normalize();
        const b = new Vector3().crossVectors(normal, a);
        const step = Math.max(0.025, item.sphere.radius * 0.42);
        // Search outwards from the requested contact. Project every candidate
        // back onto the frosting, including around the curved walls.
        for (let ring = 1; ring <= (spawning ? 28 : 9); ring++) {
            const distance = ring * step;
            for (let i = 0; i < 12; i++) {
                const theta = i * Math.PI / 6;
                const target = point.clone().addScaledVector(a, Math.cos(theta) * distance)
                    .addScaledVector(b, Math.sin(theta) * distance);
                if (item.topOnly && !insideTop(target, item.margin)) continue;
                const hit = item.topOnly || item.cherry ? surfaceHit(item, target)
                    : cast(target.addScaledVector(normal, 0.35), normal.clone().negate());
                if (hit && trySeat(item, hit, angle)) return true;
            }
        }
        if (!item.topOnly && !item.cherry && spawning) {
            for (const level of surface.ledges.tiers || [surface]) {
                for (let i = 0; i < 20; i++) {
                    const normal = new Vector3(Math.sin(i * Math.PI / 10), 0, Math.cos(i * Math.PI / 10));
                    const origin = center.clone().setY(level.topY - 0.22).addScaledVector(normal, 2);
                    if (trySeat(item, cast(origin, normal.negate()), angle)) return true;
                }
            }
        }
        return false;
    }

    // Only a new topper can require moving a surface decoration off the cap.
    // Commit the new positions together, or keep the original arrangement.
    function makeRoomForTopper(item, hit, angle) {
        if (!item.topOnly || !hit) return false;
        const candidate = sphereCenter(item, hit);
        const blockers = [...entries.values()].filter(other => overlaps(item, candidate, other));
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
            return [...entries.values()].filter(item => item.hit).map(item => item.sphere.getBoundingBox(new Box3()));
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
            const hit = surfaceHit(drag.item, point);
            if (hit) place(drag.item, hit, angle);
        },
        register(id, root, bounds, topOnly, layout) {
            const { customization } = current();
            const saved = customization.decorationTransforms[id];
            const preferred = saved?.contact || layout?.position || saved?.position;
            const cherry = id.startsWith("cherry-");
            const point = preferred ? new Vector3(...preferred) : layout ? pointFromBoard(layout.x, layout.y, cherry) : center.clone();
            const size = bounds.getSize(new Vector3());
            const sphere = bounds.getBoundingSphere(new Sphere());
            const item = { id, root, topOnly, layout, cherry, sphere, radius: sphere.radius,
                height: size.y, margin: cherry ? Math.max(size.x, size.z) / 2 + gap : Math.hypot(size.x, size.z) / 2 };
            entries.set(id, item);
            root.visible = false;
            const preserveSide = !topOnly && !cherry && saved?.contact && !saved.onTop;
            const hit = (preserveSide && nearestHit(point)) || surfaceHit(item, point);
            const angle = saved?.spin || 0;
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
            place(item, item.topOnly ? topHit(hit.point.add(offset), item.margin) : item.cherry ? surfaceHit(item, hit.point) : hit, angle);
            if (item.layout) store?.publish(item.id, coordinates(item));
        },
        pointerUp(event) {
            if (drag && !drag.gizmo && drag.pointerId === event.pointerId) finish(false);
        },
        moveMarker(id, x, y) {
            const item = entries.get(id);
            if (!item || (!drag && !begin(item)) || drag.item !== item) return false;
            place(item, surfaceHit(item, pointFromBoard(x, y, item.cherry)), drag.angle);
            store?.publish(id, coordinates(item));
            return true;
        },
        end: () => finish(false),
        cancel: () => finish(true),
    };
}
