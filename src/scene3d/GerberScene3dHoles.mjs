import { GerberDrillIndex } from '../core/gerber/GerberDrillIndex.mjs'
import { GerberScene3dLayerClassifier } from './GerberScene3dLayerClassifier.mjs'

/**
 * @typedef {object} Hole Drilled hole or slot, given by its middle.
 * @property {number} x X in millimeters.
 * @property {number} y Y in millimeters.
 * @property {number} diameter Width in millimeters.
 * @property {number | null} slotLength Full length of a slot in millimeters.
 * @property {number} rotationDeg Turn of a slot in degrees.
 * @property {boolean} plated Whether the hole is plated.
 * @property {number} padSize Largest size in millimeters of the pad that has taken the hole, or 0 without one.
 */

/** Holds the holes of a scene and hands each of them to one pad. */
export class GerberScene3dHoles {
    /** @type {Set<Hole>} Holes without a pad. */
    #free
    /** @type {Hole[]} */
    #all
    #index

    /**
     * @param {object[]} layers Fabrication layers.
     */
    constructor(layers) {
        const holes = (layers || [])
            .filter(GerberScene3dLayerClassifier.isDrillLayer)
            .flatMap((layer) => layer.drills || [])
            .map(GerberScene3dHoles.#hole)
            .filter(Boolean)
        this.#all = holes
        this.#free = new Set(holes)
        this.#index = new GerberDrillIndex(holes)
    }

    /** @returns {Hole[]} All holes, with or without a pad. */
    get all() {
        return this.#all
    }

    /**
     * Takes the hole at a flash.
     * @param {number} x X in millimeters.
     * @param {number} y Y in millimeters.
     * @param {number} size Largest size of the flash in millimeters.
     * @returns {Hole | null}
     */
    take(x, y, size) {
        const hole = this.#index.at(x, y, (entry) => this.#free.has(entry))
        if (hole) {
            this.#free.delete(hole)
            hole.padSize = size
        }
        return hole
    }

    /**
     * Returns the holes that no pad has taken.
     * @returns {Hole[]}
     */
    rest() {
        return [...this.#free]
    }

    /**
     * Normalizes a drill hit or a slot.
     * @param {object} drill Source drill.
     * @returns {Hole | null}
     */
    static #hole(drill) {
        const isSlot = drill?.type === 'slot'
        const [x1, y1, x2, y2] = isSlot
            ? [drill.x1, drill.y1, drill.x2, drill.y2].map(Number)
            : [drill?.x, drill?.y, drill?.x, drill?.y].map(Number)
        const diameter = Number(drill?.diameter)
        if (!(diameter > 0) || !Number.isFinite(x1 + y1 + x2 + y2)) return null

        return {
            x: (x1 + x2) / 2,
            y: (y1 + y2) / 2,
            diameter,
            slotLength: isSlot ? Math.hypot(x2 - x1, y2 - y1) + diameter : null,
            rotationDeg: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
            plated: drill.plated !== false,
            padSize: 0
        }
    }
}
