import { GerberAreaEdges } from './GerberAreaEdges.mjs'
import { GerberAreaGrid } from './GerberAreaGrid.mjs'
import { GerberAreaNoder } from './GerberAreaNoder.mjs'
import { GerberAreaRing } from './GerberAreaRing.mjs'
import { GerberAreaSweep } from './GerberAreaSweep.mjs'

// Up to this many corners a ring is checked for crossings side by side.
const SMALL_RING = 64
// Rings that cross themselves are resolved together in groups of this size.
const MOST_WAITING_CORNERS = 20_000
// Free grid steps between two rings that are resolved together.
const GAP = 4

/**
 * Collects images as grid edges. Afterwards every place inside a polygon has a
 * winding of one, no matter in which direction its rings were drawn or whether
 * they cross themselves, and every further polygon adds one.
 */
export class GerberAreaDrawing {
    // Every ring is laid out here first, most of them are not needed longer.
    static #ring = new GerberAreaRing()
    #edges
    #waiting = []
    #waitingCorners = 0

    /** @param {GerberAreaEdges} [edges] Border the drawing starts with. */
    constructor(edges = new GerberAreaEdges()) {
        this.#edges = edges
    }

    /** @returns {boolean} Whether nothing was drawn yet. */
    get isEmpty() {
        return !this.#edges.count && !this.#waiting.length
    }

    /**
     * Adds the polygons of an image.
     * @param {number[][][][]} image Polygons in millimeters.
     * @param {boolean} clip Whether the image is the clip instead of the subject.
     * @returns {void}
     */
    add(image, clip) {
        for (const polygon of image) {
            let winding = 1
            for (const points of GerberAreaGrid.polygon(polygon)) {
                GerberAreaGrid.ring(points, GerberAreaDrawing.#ring)
                this.#addRing(GerberAreaDrawing.#ring, winding, clip)
                winding = -1
            }
        }
    }

    /**
     * Adds one area by its outline.
     * @param {import('./GerberAreaCorners.mjs').GerberAreaCorners} corners Outline in millimeters.
     * @param {boolean} clip Whether the area belongs to the clip instead of the subject.
     * @returns {void}
     */
    addOutline(corners, clip) {
        GerberAreaGrid.outline(corners, GerberAreaDrawing.#ring)
        this.#addRing(GerberAreaDrawing.#ring, 1, clip)
    }

    /**
     * Returns the edges of everything that was drawn.
     * @returns {GerberAreaEdges} Edges in any position.
     */
    edges() {
        if (this.#waiting.length) this.#resolveWaiting()
        return this.#edges
    }

    /**
     * Adds one ring. A ring that does not cross itself only needs its
     * direction, any other one is resolved first.
     * @param {import('./GerberAreaRing.mjs').GerberAreaRing} ring Ring.
     * @param {number} winding Winding of every place inside the ring.
     * @param {boolean} clip Whether the ring belongs to the clip.
     * @returns {void}
     */
    #addRing(ring, winding, clip) {
        if (ring.size < 3) return
        const isSmall = ring.size <= SMALL_RING
        const direction =
            ring.convexDirection() ||
            (isSmall && ring.isSimple() ? ring.direction() : 0)
        if (direction) {
            ring.appendTo(this.#edges, winding * direction, clip)
        } else if (isSmall) {
            this.#waiting.push({ clip, ring: ring.copy(), winding })
            this.#waitingCorners += ring.size
            if (this.#waitingCorners > MOST_WAITING_CORNERS) {
                this.#resolveWaiting()
            }
        } else {
            this.#resolveLarge(ring, winding, clip)
        }
    }

    /**
     * Resolves one ring with many corners.
     * @param {import('./GerberAreaRing.mjs').GerberAreaRing} ring Ring.
     * @param {number} winding Winding of every place inside the ring.
     * @param {boolean} clip Whether the ring belongs to the clip.
     * @returns {void}
     */
    #resolveLarge(ring, winding, clip) {
        const drawn = new GerberAreaEdges(ring.size)
        ring.appendTo(drawn, 1, false)
        const mesh = GerberAreaNoder.split(drawn)
        drawn.release()
        // As many edges and points as before: nothing crosses or touches.
        if (mesh.count === ring.size && mesh.pointCount === ring.size) {
            mesh.release()
            ring.appendTo(this.#edges, winding * ring.direction(), clip)
            return
        }
        const border = GerberAreaDrawing.#enclosed(mesh)
        this.#edges.append(border, 0, clip ? 0 : winding, clip ? winding : 0)
        border.release()
    }

    /**
     * Resolves all waiting rings in one step. They are laid out side by side,
     * so that they do not meet, and moved back afterwards.
     * @returns {void}
     */
    #resolveWaiting() {
        const drawn = new GerberAreaEdges(this.#waitingCorners)
        let place = 0
        for (const entry of this.#waiting) {
            const { left, right } = entry.ring.reach()
            entry.shift = place - left
            entry.ring.appendTo(drawn, 1, false, entry.shift)
            place += right - left + GAP
            entry.end = place
        }
        const border = GerberAreaDrawing.#enclosed(GerberAreaNoder.split(drawn))
        drawn.release()
        // The border is sorted from left to right as the rings are.
        let edge = 0
        for (const { clip, end, shift, winding } of this.#waiting) {
            const first = edge
            while (edge < border.count && border.ax[edge] < end) edge += 1
            this.#edges.append(
                border,
                -shift,
                clip ? 0 : winding,
                clip ? winding : 0,
                first,
                edge
            )
        }
        border.release()
        this.#waiting = []
        this.#waitingCorners = 0
    }

    /**
     * Returns the border around every place that rings run around.
     * @param {import('./GerberAreaMesh.mjs').GerberAreaMesh} mesh Split rings.
     * @returns {GerberAreaEdges} Border.
     */
    static #enclosed(mesh) {
        const sweep = new GerberAreaSweep(mesh).mark(GerberAreaSweep.ENCLOSED)
        const border = sweep.outline()
        sweep.release()
        return border
    }
}

Object.freeze(GerberAreaDrawing.prototype)
Object.freeze(GerberAreaDrawing)
