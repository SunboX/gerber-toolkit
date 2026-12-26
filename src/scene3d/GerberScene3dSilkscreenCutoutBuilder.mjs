import { GerberScene3dRounding } from './GerberScene3dRounding.mjs'
import { GerberScene3dSilkscreenReach } from './GerberScene3dSilkscreenReach.mjs'

const PAD_SHAPE_CIRCLE = 1
const PAD_HOLE_SHAPE_SLOT = 2
const CIRCLE_SEGMENTS = 24
const SLOT_CAP_SEGMENTS = 12
const CUTOUT_CLEARANCE_MIL = 2
const EPSILON = 0.001
const SILKSCREEN_STROKE_COLOR = 0xf8f6ef
const SILKSCREEN_FILL_COLOR = 0xf8f6ef

/**
 * Builds Gerber 3D silkscreen cutout contours from rendered copper features.
 */
export class GerberScene3dSilkscreenCutoutBuilder {
    /**
     * Creates an empty side-specific silkscreen detail object.
     * @returns {object}
     */
    static emptySide() {
        return {
            tracks: [],
            arcs: [],
            fills: [],
            texts: [],
            drillCutouts: [],
            strokeColor: SILKSCREEN_STROKE_COLOR,
            fillColor: SILKSCREEN_FILL_COLOR
        }
    }

    /**
     * Applies pad, via, and drill cutouts to both silkscreen sides. Shapes that
     * no silkscreen comes near cut nothing and are left out.
     * @param {{ pads?: object[], vias?: object[], silkscreen?: { top?: object, bottom?: object } }} detail Scene detail.
     * @returns {void}
     */
    static apply(detail) {
        if (!detail?.silkscreen) {
            return
        }

        detail.silkscreen.top.drillCutouts =
            GerberScene3dSilkscreenCutoutBuilder.#buildSideCutouts(
                detail,
                'top'
            )
        detail.silkscreen.bottom.drillCutouts =
            GerberScene3dSilkscreenCutoutBuilder.#buildSideCutouts(
                detail,
                'bottom'
            )
    }

    /**
     * Builds all cutout point lists for one board side.
     * @param {{ pads?: object[], vias?: object[] }} detail Scene detail.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {{ x: number, y: number }[][]}
     */
    static #buildSideCutouts(detail, side) {
        const shapes = [
            ...(detail.pads || []).map((pad) => ({
                ...GerberScene3dSilkscreenCutoutBuilder.#padBounds(pad, side),
                cutouts: () =>
                    GerberScene3dSilkscreenCutoutBuilder.#padCutouts(pad, side)
            })),
            ...(detail.vias || []).map((via) => ({
                ...GerberScene3dSilkscreenCutoutBuilder.#boundsAround(
                    via,
                    GerberScene3dSilkscreenCutoutBuilder.#viaDiameter(
                        via,
                        side
                    ) / 2
                ),
                cutouts: () =>
                    GerberScene3dSilkscreenCutoutBuilder.#viaCutouts(via, side)
            }))
        ]
        return GerberScene3dSilkscreenCutoutBuilder.#dedupeCutouts(
            GerberScene3dSilkscreenReach.of(
                shapes,
                detail.silkscreen[side]
            ).flatMap(({ cutouts }) => cutouts())
        ).map((cutout) => cutout.points)
    }

    /**
     * Resolves bounds that hold every cutout of a pad and its hole.
     * @param {object} pad Scene pad.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #padBounds(pad, side) {
        const length = (value) => Number(value) || 0
        const [width, height] = ['X', 'Y'].map(
            (axis) =>
                length(
                    GerberScene3dSilkscreenCutoutBuilder.#sideSize(
                        pad,
                        side,
                        axis
                    )
                ) +
                CUTOUT_CLEARANCE_MIL * 2
        )
        const hole =
            Math.max(length(pad?.holeDiameter), length(pad?.holeSlotLength)) +
            CUTOUT_CLEARANCE_MIL * 2
        return GerberScene3dSilkscreenCutoutBuilder.#boundsAround(
            pad,
            Math.max(
                Math.hypot(width, height) / 2,
                Math.hypot(length(pad?.holeOffsetX), length(pad?.holeOffsetY)) +
                    hole / 2
            )
        )
    }

    /**
     * Resolves the bounds of a circle.
     * @param {{ x?: number, y?: number }} middle Middle of the circle.
     * @param {number} radius Radius.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #boundsAround(middle, radius) {
        const x = Number(middle?.x)
        const y = Number(middle?.y)
        return {
            minX: x - radius,
            minY: y - radius,
            maxX: x + radius,
            maxY: y + radius
        }
    }

    /**
     * Resolves the diameter of the cutout of a via. Below solder mask, only its
     * hole cuts the silkscreen.
     * @param {object} via Scene via.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {number}
     */
    static #viaDiameter(via, side) {
        const isTented =
            side === 'bottom' ? via?.isTentingBottom : via?.isTentingTop
        return (
            Math.max(
                isTented ? 0 : Number(via?.diameter || 0),
                Number(via?.holeDiameter || 0)
            ) +
            CUTOUT_CLEARANCE_MIL * 2
        )
    }

    /**
     * Builds the cutout contours for one pad on one side.
     * @param {object} pad Scene pad.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {object[]}
     */
    static #padCutouts(pad, side) {
        const surfaceCutout =
            GerberScene3dSilkscreenCutoutBuilder.#buildPadSurfaceCutout(
                pad,
                side
            )
        if (surfaceCutout) {
            return pad.outlineRegions
                ? GerberScene3dSilkscreenCutoutBuilder.#outlineCutouts(
                      pad,
                      side
                  )
                : [surfaceCutout]
        }

        const drillCutout =
            GerberScene3dSilkscreenCutoutBuilder.#buildPadDrillCutout(pad)
        return drillCutout ? [drillCutout] : []
    }

    /**
     * Builds a pad-surface cutout for the selected side.
     * @param {object} pad Scene pad.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {object | null}
     */
    static #buildPadSurfaceCutout(pad, side) {
        const x = Number(pad?.x)
        const y = Number(pad?.y)
        const width = GerberScene3dSilkscreenCutoutBuilder.#sideSize(
            pad,
            side,
            'X'
        )
        const height = GerberScene3dSilkscreenCutoutBuilder.#sideSize(
            pad,
            side,
            'Y'
        )

        // A pad has no size on a side without bare copper.
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !(width > EPSILON) ||
            !(height > EPSILON)
        ) {
            return null
        }

        const rotation = Number(pad?.rotation || 0)
        const shape = Number(side === 'bottom' ? pad.shapeBottom : pad.shapeTop)
        if (shape === PAD_SHAPE_CIRCLE || Math.abs(width - height) <= EPSILON) {
            return GerberScene3dSilkscreenCutoutBuilder.#circleCutout(
                x,
                y,
                Math.max(width, height) + CUTOUT_CLEARANCE_MIL * 2
            )
        }

        if (pad?.hasRoundedRect) {
            return GerberScene3dSilkscreenCutoutBuilder.#slotCutout(
                x,
                y,
                Math.min(width, height) + CUTOUT_CLEARANCE_MIL * 2,
                Math.max(width, height) + CUTOUT_CLEARANCE_MIL * 2,
                width >= height ? rotation : rotation + 90
            )
        }

        return GerberScene3dSilkscreenCutoutBuilder.#rectangleCutout(
            x,
            y,
            width + CUTOUT_CLEARANCE_MIL * 2,
            height + CUTOUT_CLEARANCE_MIL * 2,
            rotation
        )
    }

    /**
     * Builds a cutout for every region of a pad with an outline. The outline is
     * stretched, so that its box has the clearance on all sides.
     * @param {object} pad Scene pad.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {(object | null)[]}
     */
    static #outlineCutouts(pad, side) {
        const [scaleX, scaleY] = ['X', 'Y'].map(
            (axis) =>
                1 +
                (CUTOUT_CLEARANCE_MIL * 2) /
                    GerberScene3dSilkscreenCutoutBuilder.#sideSize(
                        pad,
                        side,
                        axis
                    )
        )
        const rotation = GerberScene3dSilkscreenCutoutBuilder.#radians(
            pad.rotation
        )
        return pad.outlineRegions.map(([outline]) =>
            GerberScene3dSilkscreenCutoutBuilder.#fromPoints(
                outline.map(([x, y]) =>
                    GerberScene3dSilkscreenCutoutBuilder.#rotatePoint(
                        Number(pad.x),
                        Number(pad.y),
                        x * scaleX,
                        y * scaleY,
                        rotation
                    )
                )
            )
        )
    }

    /**
     * Builds a drill-only cutout for one pad.
     * @param {object} pad Scene pad.
     * @returns {object | null}
     */
    static #buildPadDrillCutout(pad) {
        const x = Number(pad?.x) + Number(pad?.holeOffsetX || 0)
        const y = Number(pad?.y) + Number(pad?.holeOffsetY || 0)
        const diameter = Number(pad?.holeDiameter || 0)
        const slotLength = Number(pad?.holeSlotLength || 0)
        const rotation = Number(pad?.holeRotation || 0)
        // Copper on the other side alone leaves this side whole.
        if (!(diameter > 0)) return null

        if (Number(pad?.holeShape) === PAD_HOLE_SHAPE_SLOT) {
            return GerberScene3dSilkscreenCutoutBuilder.#slotCutout(
                x,
                y,
                diameter + CUTOUT_CLEARANCE_MIL * 2,
                slotLength + CUTOUT_CLEARANCE_MIL * 2,
                rotation
            )
        }

        return GerberScene3dSilkscreenCutoutBuilder.#circleCutout(
            x,
            y,
            diameter + CUTOUT_CLEARANCE_MIL * 2
        )
    }

    /**
     * Builds cutouts for one via.
     * @param {object} via Scene via.
     * @param {'top' | 'bottom'} side Board side.
     * @returns {object[]}
     */
    static #viaCutouts(via, side) {
        const cutout = GerberScene3dSilkscreenCutoutBuilder.#circleCutout(
            Number(via?.x),
            Number(via?.y),
            GerberScene3dSilkscreenCutoutBuilder.#viaDiameter(via, side)
        )

        return cutout ? [cutout] : []
    }

    /**
     * Resolves the size of the bare copper of a pad on one side. Silkscreen is
     * printed on the solder mask, so it stays whole over a covered pad.
     * @param {object} pad Scene pad.
     * @param {'top' | 'bottom'} side Board side.
     * @param {'X' | 'Y'} axis Size axis.
     * @returns {number}
     */
    static #sideSize(pad, side, axis) {
        const isBare =
            side === 'bottom'
                ? pad?.hasBottomSolderMaskOpening
                : pad?.hasTopSolderMaskOpening
        if (isBare === false) return 0

        return Number(
            side === 'bottom'
                ? pad?.['sizeBottom' + axis]
                : pad?.['sizeTop' + axis]
        )
    }

    /**
     * Builds a circular cutout.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} diameter Diameter.
     * @returns {object | null}
     */
    static #circleCutout(x, y, diameter) {
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(diameter) ||
            diameter <= EPSILON
        ) {
            return null
        }

        const radius = diameter / 2
        return GerberScene3dSilkscreenCutoutBuilder.#fromPoints(
            Array.from({ length: CIRCLE_SEGMENTS }, (_, index) => {
                const angle = (Math.PI * 2 * index) / CIRCLE_SEGMENTS
                return {
                    x: x + Math.cos(angle) * radius,
                    y: y + Math.sin(angle) * radius
                }
            })
        )
    }

    /**
     * Builds a rectangular cutout.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} width Width.
     * @param {number} height Height.
     * @param {number} rotationDeg Rotation in degrees.
     * @returns {object | null}
     */
    static #rectangleCutout(x, y, width, height, rotationDeg) {
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            width <= EPSILON ||
            height <= EPSILON
        ) {
            return null
        }

        const halfWidth = width / 2
        const halfHeight = height / 2
        const rotation =
            GerberScene3dSilkscreenCutoutBuilder.#radians(rotationDeg)

        return GerberScene3dSilkscreenCutoutBuilder.#fromPoints(
            [
                { x: -halfWidth, y: -halfHeight },
                { x: halfWidth, y: -halfHeight },
                { x: halfWidth, y: halfHeight },
                { x: -halfWidth, y: halfHeight }
            ].map((point) =>
                GerberScene3dSilkscreenCutoutBuilder.#rotatePoint(
                    x,
                    y,
                    point.x,
                    point.y,
                    rotation
                )
            )
        )
    }

    /**
     * Builds an obround slot cutout.
     * @param {number} x Center X.
     * @param {number} y Center Y.
     * @param {number} diameter Slot cap diameter.
     * @param {number} slotLength Overall slot length.
     * @param {number} rotationDeg Rotation in degrees.
     * @returns {object | null}
     */
    static #slotCutout(x, y, diameter, slotLength, rotationDeg) {
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(diameter) ||
            diameter <= EPSILON
        ) {
            return null
        }

        if (!Number.isFinite(slotLength) || slotLength <= diameter + EPSILON) {
            return GerberScene3dSilkscreenCutoutBuilder.#circleCutout(
                x,
                y,
                diameter
            )
        }

        const radius = diameter / 2
        const halfStraight = Math.max((slotLength - diameter) / 2, 0)
        const rotation =
            GerberScene3dSilkscreenCutoutBuilder.#radians(rotationDeg)
        const points = []

        for (let index = 0; index <= SLOT_CAP_SEGMENTS; index += 1) {
            const angle = -Math.PI / 2 + (Math.PI * index) / SLOT_CAP_SEGMENTS
            points.push(
                GerberScene3dSilkscreenCutoutBuilder.#rotatePoint(
                    x,
                    y,
                    halfStraight + Math.cos(angle) * radius,
                    Math.sin(angle) * radius,
                    rotation
                )
            )
        }

        for (let index = 0; index <= SLOT_CAP_SEGMENTS; index += 1) {
            const angle = Math.PI / 2 + (Math.PI * index) / SLOT_CAP_SEGMENTS
            points.push(
                GerberScene3dSilkscreenCutoutBuilder.#rotatePoint(
                    x,
                    y,
                    -halfStraight + Math.cos(angle) * radius,
                    Math.sin(angle) * radius,
                    rotation
                )
            )
        }

        return GerberScene3dSilkscreenCutoutBuilder.#fromPoints(points)
    }

    /**
     * Rotates a local point around a center.
     * @param {number} centerX Center X.
     * @param {number} centerY Center Y.
     * @param {number} localX Local X.
     * @param {number} localY Local Y.
     * @param {number} rotation Rotation in radians.
     * @returns {{ x: number, y: number }}
     */
    static #rotatePoint(centerX, centerY, localX, localY, rotation) {
        const cos = Math.cos(rotation)
        const sin = Math.sin(rotation)

        return {
            x: centerX + localX * cos - localY * sin,
            y: centerY + localX * sin + localY * cos
        }
    }

    /**
     * Creates a cutout record from point geometry.
     * @param {{ x: number, y: number }[]} points Source points.
     * @returns {object | null}
     */
    static #fromPoints(points) {
        const normalizedPoints = points
            .map((point) => ({
                x: GerberScene3dSilkscreenCutoutBuilder.#roundMil(point.x),
                y: GerberScene3dSilkscreenCutoutBuilder.#roundMil(point.y)
            }))
            .filter(
                (point) => Number.isFinite(point.x) && Number.isFinite(point.y)
            )
        if (normalizedPoints.length < 3) {
            return null
        }

        return {
            points: normalizedPoints,
            bounds: GerberScene3dSilkscreenCutoutBuilder.#bounds(
                normalizedPoints
            )
        }
    }

    /**
     * Removes duplicate cutouts.
     * @param {(object | null)[]} cutouts Candidate cutouts.
     * @returns {object[]}
     */
    static #dedupeCutouts(cutouts) {
        const seen = new Set()
        const deduped = []

        for (const cutout of cutouts || []) {
            if (!cutout?.points?.length) {
                continue
            }

            const key = cutout.points
                .map((point) => point.x.toFixed(3) + ':' + point.y.toFixed(3))
                .join('|')
            if (seen.has(key)) {
                continue
            }

            seen.add(key)
            deduped.push(cutout)
        }

        return deduped
    }

    /**
     * Resolves point-list bounds.
     * @param {{ x: number, y: number }[]} points Points.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(points) {
        return points.reduce(
            (bounds, point) => ({
                minX: Math.min(bounds.minX, point.x),
                minY: Math.min(bounds.minY, point.y),
                maxX: Math.max(bounds.maxX, point.x),
                maxY: Math.max(bounds.maxY, point.y)
            }),
            {
                minX: Infinity,
                minY: Infinity,
                maxX: -Infinity,
                maxY: -Infinity
            }
        )
    }

    /**
     * Converts degrees to radians.
     * @param {number} degrees Degrees.
     * @returns {number}
     */
    static #radians(degrees) {
        return (Number(degrees || 0) * Math.PI) / 180
    }

    /**
     * Rounds one mil value.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #roundMil(value) {
        return GerberScene3dRounding.round(Number(value || 0))
    }
}
