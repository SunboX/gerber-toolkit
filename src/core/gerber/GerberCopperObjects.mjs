import { GerberDrillIndex } from './GerberDrillIndex.mjs'

/** Largest copper in millimeters that counts as the ring of a via. */
const VIA_FLASH_MAX_DIAMETER = 0.85
/** Largest hole in millimeters that counts as the hole of a via. */
const VIA_DRILL_MAX_DIAMETER = 0.45

/** Kinds of objects that the type of a CircuitJSON row tells by itself. */
const ROW_OBJECTS = {
    pcb_trace: 'tracks',
    pcb_copper_pour: 'zones',
    pcb_smtpad: 'pads'
}

/** Names of the kinds in the field `source_type` of a CircuitJSON row. */
const SOURCE_TYPES = {
    tracks: 'track',
    zones: 'zone',
    vias: 'via',
    pads: 'pad'
}

/**
 * Tells what the shapes of a copper layer are. A Gerber file only states how
 * they are drawn, so strokes are tracks, regions are zones, and flashes are
 * pads. Small round flashes with a small drill in their middle are vias. The
 * drawing, clicks, and CircuitJSON rows all read this here.
 */
export class GerberCopperObjects {
    /**
     * Indexes the holes of a package that are as small as those of vias.
     * @param {object[]} drills Drill hits and slots.
     * @returns {GerberDrillIndex}
     */
    static viaHoles(drills) {
        return new GerberDrillIndex(
            drills.filter(
                (drill) =>
                    drill?.type !== 'slot' &&
                    drill?.plated !== false &&
                    Number(drill?.diameter) <= VIA_DRILL_MAX_DIAMETER
            )
        )
    }

    /**
     * Names the kind of object that a copper shape belongs to.
     * @param {object} primitive Primitive model.
     * @param {GerberDrillIndex} [viaHoles] Holes that are as small as those of vias.
     * @returns {'tracks' | 'zones' | 'vias' | 'pads'}
     */
    static of(primitive, viaHoles) {
        if (primitive.type === 'line' || primitive.type === 'arc') {
            return 'tracks'
        }
        if (primitive.type === 'region') return 'zones'
        return primitive.type === 'flash' &&
            primitive.shape === 'circle' &&
            Number(primitive.diameter) <= VIA_FLASH_MAX_DIAMETER &&
            viaHoles?.at(primitive.x, primitive.y)
            ? 'vias'
            : 'pads'
    }

    /**
     * Lets the CircuitJSON rows of a copper shape state what it is. Rows whose
     * type tells it already stay as they are. The others are pads of an unusual
     * shape and copper that a solder mask covers in part, which are areas, and
     * the rings of vias, which are pads.
     * @param {object[]} rows Rows of the shape.
     * @param {'tracks' | 'zones' | 'vias' | 'pads'} object Kind of object.
     * @returns {object[]}
     */
    static name(rows, object) {
        return rows.map((row) =>
            ROW_OBJECTS[row.type] === object
                ? row
                : { ...row, source_type: SOURCE_TYPES[object] }
        )
    }
}

Object.freeze(GerberCopperObjects.prototype)
Object.freeze(GerberCopperObjects)
