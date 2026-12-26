import { AreaSamples } from './AreaSamples.mjs'

const MILS_PER_MM = 1000 / 25.4
const RADIANS = Math.PI / 180

/**
 * @typedef {object} CopperAtPlace
 * @property {boolean} isPad Whether a pad covers the place. Its hole is not cut out.
 * @property {boolean} isStroke Whether a track, an arc, or an area covers the place beside its holes.
 */

/** Tells what a scene holds at a place of one copper layer, without the tested code. */
export class SceneCopper {
    #centerY
    #pads
    #tracks
    #arcs
    #areas
    #isTop

    /**
     * @param {object} scene Scene.
     * @param {'top' | 'bottom'} side Side of the layer.
     */
    constructor({ board, detail }, side) {
        const layerId = side === 'top' ? 1 : 32
        const isHere = (item) => item.layerId === layerId
        this.#centerY = board.centerY
        this.#isTop = side === 'top'
        this.#pads = detail.pads
        this.#tracks = detail.tracks.filter(isHere)
        this.#arcs = detail.arcs.filter(isHere)
        this.#areas = detail.polygons
            .filter(isHere)
            .map(({ points, holes = [] }) => [
                [points, ...holes].map(SceneCopper.#ring)
            ])
    }

    /**
     * Tells what the layer holds at a place.
     * @param {number} millimetersX X in the axes of the files.
     * @param {number} millimetersY Y in the axes of the files.
     * @returns {CopperAtPlace}
     */
    at(millimetersX, millimetersY) {
        const x = millimetersX * MILS_PER_MM
        // Scenes show boards mirrored.
        const y = 2 * this.#centerY - millimetersY * MILS_PER_MM
        return {
            isPad: this.#pads.some((pad) => this.#isInPad(pad, x, y)),
            isStroke:
                this.#tracks.some(
                    (track) =>
                        SceneCopper.#isInTrack(track, x, y) &&
                        !SceneCopper.#isInHole(track, x, y)
                ) ||
                this.#arcs.some(
                    (arc) =>
                        SceneCopper.#isInArc(arc, x, y) &&
                        !SceneCopper.#isInHole(arc, x, y)
                ) ||
                this.#areas.some((area) => AreaSamples.covers(area, x, y))
        }
    }

    /**
     * Closes an outline of the scene.
     * @param {{ x: number, y: number }[]} loop Corners.
     * @returns {number[][]}
     */
    static #ring(loop) {
        return [...loop, loop[0]].map(({ x, y }) => [x, y])
    }

    /**
     * Tells whether a place lies in one of the holes that a stroke names.
     * @param {{ holes?: { x: number, y: number }[][] }} stroke Track or arc.
     * @param {number} x X in the scene.
     * @param {number} y Y in the scene.
     * @returns {boolean}
     */
    static #isInHole({ holes = [] }, x, y) {
        return holes.some((loop) =>
            AreaSamples.covers([[SceneCopper.#ring(loop)]], x, y)
        )
    }

    /**
     * Tells whether a round or long round pad covers a place.
     * @param {object} pad Pad.
     * @param {number} x X in the scene.
     * @param {number} y Y in the scene.
     * @returns {boolean}
     */
    #isInPad(pad, x, y) {
        const [width, height] = this.#isTop
            ? [pad.sizeTopX, pad.sizeTopY]
            : [pad.sizeBottomX, pad.sizeBottomY]
        if (!(width > 0 && height > 0)) return false

        const angle = (pad.rotation || 0) * RADIANS
        const [fromX, fromY] = [x - pad.x, y - pad.y]
        const along = fromX * Math.cos(angle) + fromY * Math.sin(angle)
        const beside = fromY * Math.cos(angle) - fromX * Math.sin(angle)
        const radius = Math.min(width, height) / 2
        return (
            Math.hypot(
                Math.max(Math.abs(along) - width / 2 + radius, 0),
                Math.max(Math.abs(beside) - height / 2 + radius, 0)
            ) <= radius
        )
    }

    /**
     * Tells whether a track covers a place. Its ends are round or flat.
     * @param {object} track Track.
     * @param {number} x X in the scene.
     * @param {number} y Y in the scene.
     * @returns {boolean}
     */
    static #isInTrack(track, x, y) {
        const [runX, runY] = [track.x2 - track.x1, track.y2 - track.y1]
        const length = Math.hypot(runX, runY) || 1
        const [toX, toY] = [x - track.x1, y - track.y1]
        const along = (toX * runX + toY * runY) / length
        if (along < 0 && track.capStartRound === false) return false
        if (along > length && track.capEndRound === false) return false

        const inside = Math.min(Math.max(along / length, 0), 1)
        return (
            Math.hypot(toX - inside * runX, toY - inside * runY) <=
            track.width / 2
        )
    }

    /**
     * Tells whether an arc covers a place. Its ends are round.
     * @param {object} arc Arc.
     * @param {number} x X in the scene.
     * @param {number} y Y in the scene.
     * @returns {boolean}
     */
    static #isInArc({ x: centerX, y: centerY, ...arc }, x, y) {
        const sweep = arc.sweepAngle ?? arc.endAngle - arc.startAngle
        const angle = Math.atan2(y - centerY, x - centerX) / RADIANS
        const turned =
            ((((angle - arc.startAngle) * Math.sign(sweep)) % 360) + 360) % 360
        const half = arc.width / 2
        if (turned <= Math.abs(sweep)) {
            const distance = Math.hypot(x - centerX, y - centerY)
            return Math.abs(distance - arc.radius) <= half
        }
        return [arc.startAngle, arc.startAngle + sweep].some(
            (end) =>
                Math.hypot(
                    x - centerX - arc.radius * Math.cos(end * RADIANS),
                    y - centerY - arc.radius * Math.sin(end * RADIANS)
                ) <= half
        )
    }
}

Object.freeze(SceneCopper.prototype)
Object.freeze(SceneCopper)
