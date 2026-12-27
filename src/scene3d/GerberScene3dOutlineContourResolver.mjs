import { GerberCircuitJsonLayerSemantics } from '../convergence/GerberCircuitJsonLayerSemantics.mjs'
import { GerberArcSampler } from '../core/gerber/GerberArcSampler.mjs'
import { GerberScene3dArcGeometry } from './GerberScene3dArcGeometry.mjs'
import { GerberScene3dLayerClassifier } from './GerberScene3dLayerClassifier.mjs'
import { GerberScene3dShownPlaces } from './GerberScene3dShownPlaces.mjs'
import { GerberScene3dStrokeLoops } from './GerberScene3dStrokeLoops.mjs'

const CONNECT_EPSILON_MM = 0.01
const CORNER_EPSILON_MM = 0.5
/**
 * A scene follows an arc of the outline on the shorter way between its ends, so
 * no arc may reach a half circle.
 */
const MAX_ARC_SWEEP = (Math.PI * 2) / 3
/** Corners of a board on the way around it, each between two of its edges. */
const CORNERS = [
    ['left', 'top'],
    ['top', 'right'],
    ['right', 'bottom'],
    ['bottom', 'left']
]
/** Smallest share of its box that a perimeter with closed gaps has to fill. */
const MIN_PERIMETER_SHARE = 0.25
/** Smallest share of the largest contour, and of all shapes, that a whole board takes. */
const BOARD_SHARE = 0.75
/** Share of all shapes that no cutout lies around. */
const CUTOUT_SHARE = 0.1

/**
 * Resolves the source contour that should define the generated 3D board body.
 * @typedef {object} DrawnContours Contours of all outline layers. Those that end where they start are closed.
 * @property {object[][]} ordered Contours that the files draw in one go.
 * @property {object[][]} joined Closed contours in one go, and loops and chains of loose strokes.
 * @property {object[][]} open Chains that stay open when all loose strokes are joined.
 * @property {{ contour: object[], isStated: boolean }[]} cutters Closed contours that cut the board where they lie inside of it, and whether their file states the profile.
 * @property {boolean} isStated Whether a file states that it holds the profile of the board.
 */
export class GerberScene3dOutlineContourResolver {
    /**
     * Resolves board outline source segments and optional selected-contour bounds.
     * @param {object[]} layers Fabrication layers with the outlines to resolve.
     * @param {object[]} [boardLayers] All layers of the board, also when only some of them are shown. Their shapes tell boards from cutouts.
     * @returns {{ segments: object[], bounds: { minX: number, minY: number, maxX: number, maxY: number } | null, cutouts: { x: number, y: number }[][] }}
     */
    static resolve(layers, boardLayers = layers) {
        const drawn = GerberScene3dOutlineContourResolver.#drawnContours(
            layers || []
        )
        const places = new GerberScene3dShownPlaces(boardLayers || [])
        const fallbackBounds = drawn.ordered.length
            ? GerberScene3dOutlineContourResolver.#segmentBounds(
                  drawn.ordered.flat()
              )
            : null
        const selectedSegments =
            GerberScene3dOutlineContourResolver.#boardContour(
                drawn,
                fallbackBounds,
                places
            )
        const bounds = selectedSegments.length
            ? GerberScene3dOutlineContourResolver.#segmentBounds(
                  selectedSegments
              )
            : fallbackBounds

        return {
            segments: selectedSegments,
            bounds,
            cutouts: GerberScene3dOutlineContourResolver.#closedCutoutContours(
                drawn,
                selectedSegments,
                places
            )
        }
    }

    /**
     * Collects the contours of all outline layers. A file may draw an edge as
     * strokes in any order and direction, so those that are not closed in one
     * go are joined at their ends. When a file states that it is the profile,
     * its loops cut the board, and loose strokes of other files are drawings.
     * Without such a file, loops of loose strokes can be drawings as well, so
     * they do not cut, by the same rule as for the cutouts in CircuitJSON.
     * @param {object[]} layers Fabrication layers.
     * @returns {DrawnContours}
     */
    static #drawnContours(layers) {
        const outlines = layers.filter(
            (layer) =>
                GerberScene3dLayerClassifier.isBoardOutline(layer) &&
                layer.primitives?.length
        )
        const drawn = {
            ordered: [],
            joined: [],
            open: [],
            cutters: [],
            isStated: outlines.some((layer) =>
                GerberCircuitJsonLayerSemantics.isStatedOutline(layer)
            )
        }
        for (const layer of outlines) {
            const isStated =
                GerberCircuitJsonLayerSemantics.isStatedOutline(layer)
            const strokes = []
            for (const contour of GerberScene3dOutlineContourResolver.#connectedContours(
                GerberScene3dOutlineContourResolver.#layerSegments(layer)
            )) {
                drawn.ordered.push(contour)
                if (GerberScene3dStrokeLoops.isLoop(contour)) {
                    drawn.joined.push(contour)
                    drawn.cutters.push({ contour, isStated })
                } else {
                    for (const stroke of contour) strokes.push(stroke)
                }
            }

            if (drawn.isStated && !isStated) continue

            const { loops, chains } = GerberScene3dStrokeLoops.join(strokes)
            for (const loop of loops) {
                drawn.joined.push(loop)
                if (isStated) drawn.cutters.push({ contour: loop, isStated })
            }
            for (const chain of chains) {
                drawn.joined.push(chain)
                drawn.open.push(chain)
            }
        }
        return drawn
    }

    /**
     * Returns the contour of the board. A contour in one go comes first: Where
     * only the name of a file tells that it holds the outline, a drawing of
     * loose strokes may lie around the board.
     * @param {DrawnContours} drawn Contours of all outline layers.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null} bounds Bounds of all contours.
     * @param {GerberScene3dShownPlaces} places Places of all shapes.
     * @returns {object[]} Closed contour. Without segments, the board fills the bounds.
     */
    static #boardContour(drawn, bounds, places) {
        const ordered =
            GerberScene3dOutlineContourResolver.#selectOuterClosedContour(
                drawn.ordered
            )
        const joined =
            GerberScene3dOutlineContourResolver.#selectOuterClosedContour(
                drawn.joined
            )
        if (
            ordered.length &&
            (!drawn.isStated || ordered === joined) &&
            !GerberScene3dOutlineContourResolver.#isCutout(
                ordered,
                bounds,
                places
            )
        ) {
            return ordered
        }
        if (
            joined.length &&
            !GerberScene3dOutlineContourResolver.#isCutout(
                joined,
                bounds,
                places
            ) &&
            !GerberScene3dOutlineContourResolver.#isOneOfSeveral(
                joined,
                drawn.joined,
                places
            )
        ) {
            return joined
        }

        return GerberScene3dOutlineContourResolver.#synthesizeCornerPerimeter(
            drawn.open,
            bounds
        )
    }

    /**
     * Tells whether a closed contour is a cutout of an edge that has gaps. All
     * others reach further then, and hardly anything lies inside of it.
     * @param {object[]} contour Closed contour.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds of all contours.
     * @param {GerberScene3dShownPlaces} places Places of all shapes.
     * @returns {boolean}
     */
    static #isCutout(contour, bounds, places) {
        const inner =
            GerberScene3dOutlineContourResolver.#segmentBounds(contour)
        return (
            inner.minX > bounds.minX + CONNECT_EPSILON_MM &&
            inner.maxX < bounds.maxX - CONNECT_EPSILON_MM &&
            inner.minY > bounds.minY + CONNECT_EPSILON_MM &&
            inner.maxY < bounds.maxY - CONNECT_EPSILON_MM &&
            GerberScene3dOutlineContourResolver.#shareInside(contour, places) <
                CUTOUT_SHARE
        )
    }

    /**
     * Tells whether a closed contour is the edge of one of several boards. Then
     * other ones beside it lie around shapes as well.
     * @param {object[]} contour Closed contour.
     * @param {object[][]} contours All contours.
     * @param {GerberScene3dShownPlaces} places Places of all shapes.
     * @returns {boolean}
     */
    static #isOneOfSeveral(contour, contours, places) {
        const bounds =
            GerberScene3dOutlineContourResolver.#segmentBounds(contour)
        const beside = contours.filter(
            (other) =>
                !GerberScene3dOutlineContourResolver.#liesWithin(
                    GerberScene3dOutlineContourResolver.#segmentBounds(other),
                    bounds
                ) && GerberScene3dStrokeLoops.isLoop(other)
        )
        return (
            beside.length > 0 &&
            GerberScene3dOutlineContourResolver.#shareInside(contour, places) <
                BOARD_SHARE &&
            beside.some(
                (other) =>
                    GerberScene3dOutlineContourResolver.#shareInside(
                        other,
                        places
                    ) > 0
            )
        )
    }

    /**
     * Returns which share of all shapes a contour lies around.
     * @param {object[]} contour Closed contour.
     * @param {GerberScene3dShownPlaces} places Places of all shapes.
     * @returns {number} NaN when there are no shapes.
     */
    static #shareInside(contour, places) {
        return places.shareInside(GerberScene3dStrokeLoops.points(contour))
    }

    /**
     * Tells whether some extents lie in other ones, or touch them from inside.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} inner Extents.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} outer Extents that can lie around them.
     * @returns {boolean}
     */
    static #liesWithin(inner, outer) {
        return (
            inner.minX >= outer.minX - CONNECT_EPSILON_MM &&
            inner.maxX <= outer.maxX + CONNECT_EPSILON_MM &&
            inner.minY >= outer.minY - CONNECT_EPSILON_MM &&
            inner.maxY <= outer.maxY + CONNECT_EPSILON_MM
        )
    }

    /**
     * Builds outline segments of one layer in source millimeter coordinates.
     * @param {object} layer Outline layer.
     * @returns {object[]}
     */
    static #layerSegments(layer) {
        return (layer.primitives || []).flatMap((primitive) =>
            GerberScene3dOutlineContourResolver.#primitiveToSegments(primitive)
        )
    }

    /**
     * Converts one outline primitive into source coordinate segments.
     * @param {object} primitive Source primitive.
     * @returns {object[]}
     */
    static #primitiveToSegments(primitive) {
        if (primitive?.type === 'line') {
            return GerberScene3dOutlineContourResolver.#lineSegment(primitive)
        }

        if (primitive?.type === 'arc') {
            return GerberScene3dOutlineContourResolver.#arcSegments(primitive)
        }

        if (primitive?.type === 'region') {
            return GerberScene3dOutlineContourResolver.#pointSegments(
                primitive.points || []
            )
        }

        return []
    }

    /**
     * Normalizes one source line segment.
     * @param {object} primitive Source primitive.
     * @returns {object[]}
     */
    static #lineSegment(primitive) {
        const segment = {
            type: 'line',
            x1: Number(primitive.x1),
            y1: Number(primitive.y1),
            x2: Number(primitive.x2),
            y2: Number(primitive.y2),
            width: Number(primitive.width || 0)
        }

        return GerberScene3dOutlineContourResolver.#hasFiniteEndpoints(
            segment
        ) &&
            !GerberScene3dOutlineContourResolver.#pointsNear(
                GerberScene3dOutlineContourResolver.#startPoint(segment),
                GerberScene3dOutlineContourResolver.#endPoint(segment)
            )
            ? [segment]
            : []
    }

    /**
     * Normalizes one source arc. Long arcs become several segments.
     * @param {object} primitive Source primitive.
     * @returns {object[]}
     */
    static #arcSegments(primitive) {
        const center = GerberScene3dArcGeometry.center(primitive)
        const arc = {
            type: 'arc',
            x1: Number(primitive.x1),
            y1: Number(primitive.y1),
            x2: Number(primitive.x2),
            y2: Number(primitive.y2),
            i: Number(primitive.i || 0),
            j: Number(primitive.j || 0),
            clockwise: primitive.clockwise === true,
            cx: Number(center.x),
            cy: Number(center.y),
            radius: Number(center.radius),
            width: Number(primitive.width || 0)
        }

        return GerberScene3dOutlineContourResolver.#hasFiniteEndpoints(arc) &&
            Number.isFinite(arc.cx + arc.cy + arc.radius)
            ? GerberArcSampler.pieces(arc, MAX_ARC_SWEEP)
            : []
    }

    /**
     * Converts a closed region point list into source line segments.
     * @param {{ x: number, y: number }[]} points Source points.
     * @returns {object[]}
     */
    static #pointSegments(points) {
        const normalizedPoints = (points || []).filter((point) =>
            Number.isFinite(Number(point?.x) + Number(point?.y))
        )
        if (normalizedPoints.length < 2) {
            return []
        }

        return normalizedPoints.flatMap((point, index) => {
            const next = normalizedPoints[(index + 1) % normalizedPoints.length]
            return GerberScene3dOutlineContourResolver.#lineSegment({
                x1: point.x,
                y1: point.y,
                x2: next.x,
                y2: next.y
            })
        })
    }

    /**
     * Selects the largest credible closed contour.
     * @param {object[][]} contours Source contours.
     * @returns {object[]}
     */
    static #selectOuterClosedContour(contours) {
        let largestArea = 0
        let selected = []
        let selectedScore = -1
        for (const contour of contours) {
            largestArea = Math.max(
                largestArea,
                GerberScene3dOutlineContourResolver.#boundingArea(contour)
            )
            if (!GerberScene3dStrokeLoops.isLoop(contour)) {
                continue
            }
            const score =
                GerberScene3dOutlineContourResolver.#contourScore(contour)
            if (score > selectedScore) {
                selected = contour
                selectedScore = score
            }
        }

        return GerberScene3dOutlineContourResolver.#boundingArea(selected) >=
            largestArea * BOARD_SHARE
            ? selected
            : []
    }

    /**
     * Synthesizes a closed perimeter from the open contours that lie in the
     * corners of the board. One of them can reach around several corners.
     * @param {object[][]} contours Open source contours.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null} bounds Source bounds.
     * @returns {object[]}
     */
    static #synthesizeCornerPerimeter(contours, bounds) {
        if (!bounds) {
            return []
        }

        const corners = CORNERS.map(([from, to]) => ({
            from,
            to,
            contour: GerberScene3dOutlineContourResolver.#findCornerContour(
                contours,
                bounds,
                from,
                to
            )
        }))
        if (corners.some(({ contour }) => !contour)) {
            return []
        }

        // The way starts at a corner where another contour begins.
        const first = corners.findIndex(
            ({ contour }, index) => contour !== corners.at(index - 1).contour
        )
        const parts = []
        for (let index = 0; index < corners.length; index += 1) {
            const corner =
                corners[(Math.max(first, 0) + index) % corners.length]
            const previous = parts.at(-1)
            if (previous?.contour === corner.contour) {
                previous.to = corner.to
            } else {
                parts.push({ ...corner })
            }
        }

        const perimeter = GerberScene3dOutlineContourResolver.#connectContours(
            parts.map(({ contour, from, to }) =>
                GerberScene3dOutlineContourResolver.#orientContour(
                    contour,
                    bounds,
                    from,
                    to
                )
            )
        )
        return GerberScene3dStrokeLoops.area(perimeter) >=
            GerberScene3dOutlineContourResolver.#boundingArea(perimeter) *
                MIN_PERIMETER_SHARE
            ? perimeter
            : []
    }

    /**
     * Finds the largest contour that touches two adjacent boundary edges.
     * @param {object[][]} contours Open source contours.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Source bounds.
     * @param {'left' | 'right' | 'top' | 'bottom'} firstEdge First edge.
     * @param {'left' | 'right' | 'top' | 'bottom'} secondEdge Second edge.
     * @returns {object[] | null}
     */
    static #findCornerContour(contours, bounds, firstEdge, secondEdge) {
        let found = null
        let foundArea = 0
        for (const contour of contours) {
            const area =
                GerberScene3dOutlineContourResolver.#boundingArea(contour)
            if (
                area > foundArea &&
                GerberScene3dOutlineContourResolver.#contourTouchesEdges(
                    contour,
                    bounds,
                    firstEdge,
                    secondEdge
                )
            ) {
                found = contour
                foundArea = area
            }
        }
        return found
    }

    /**
     * Returns true when one contour touches both requested boundary edges.
     * @param {object[]} contour Source contour.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Source bounds.
     * @param {'left' | 'right' | 'top' | 'bottom'} firstEdge First edge.
     * @param {'left' | 'right' | 'top' | 'bottom'} secondEdge Second edge.
     * @returns {boolean}
     */
    static #contourTouchesEdges(contour, bounds, firstEdge, secondEdge) {
        const contourBounds =
            GerberScene3dOutlineContourResolver.#segmentBounds(contour)
        return (
            GerberScene3dOutlineContourResolver.#boundsTouchEdge(
                contourBounds,
                bounds,
                firstEdge
            ) &&
            GerberScene3dOutlineContourResolver.#boundsTouchEdge(
                contourBounds,
                bounds,
                secondEdge
            ) &&
            GerberScene3dOutlineContourResolver.#boundingArea(contour) >
                CONNECT_EPSILON_MM
        )
    }

    /**
     * Returns true when contour bounds touch one board boundary edge.
     * @param {object} contourBounds Contour bounds.
     * @param {object} bounds Board bounds.
     * @param {'left' | 'right' | 'top' | 'bottom'} edge Boundary edge.
     * @returns {boolean}
     */
    static #boundsTouchEdge(contourBounds, bounds, edge) {
        if (edge === 'left') {
            return (
                Math.abs(contourBounds.minX - bounds.minX) <= CORNER_EPSILON_MM
            )
        }
        if (edge === 'right') {
            return (
                Math.abs(contourBounds.maxX - bounds.maxX) <= CORNER_EPSILON_MM
            )
        }
        if (edge === 'top') {
            return (
                Math.abs(contourBounds.minY - bounds.minY) <= CORNER_EPSILON_MM
            )
        }
        return Math.abs(contourBounds.maxY - bounds.maxY) <= CORNER_EPSILON_MM
    }

    /**
     * Orients one contour from a start boundary edge to an end boundary edge.
     * @param {object[]} contour Source contour.
     * @param {object} bounds Board bounds.
     * @param {'left' | 'right' | 'top' | 'bottom'} startEdge Start edge.
     * @param {'left' | 'right' | 'top' | 'bottom'} endEdge End edge.
     * @returns {object[]}
     */
    static #orientContour(contour, bounds, startEdge, endEdge) {
        const start = GerberScene3dOutlineContourResolver.#startPoint(
            contour[0]
        )
        const end = GerberScene3dOutlineContourResolver.#endPoint(
            contour[contour.length - 1]
        )
        const currentDistance =
            GerberScene3dOutlineContourResolver.#edgeDistance(
                start,
                bounds,
                startEdge
            ) +
            GerberScene3dOutlineContourResolver.#edgeDistance(
                end,
                bounds,
                endEdge
            )
        const reverseDistance =
            GerberScene3dOutlineContourResolver.#edgeDistance(
                end,
                bounds,
                startEdge
            ) +
            GerberScene3dOutlineContourResolver.#edgeDistance(
                start,
                bounds,
                endEdge
            )

        return reverseDistance < currentDistance
            ? GerberScene3dStrokeLoops.reverse(contour)
            : contour
    }

    /**
     * Connects ordered contours into one closed perimeter.
     * @param {object[][]} contours Ordered contours.
     * @returns {object[]}
     */
    static #connectContours(contours) {
        const output = []
        for (const contour of contours) {
            if (output.length) {
                GerberScene3dOutlineContourResolver.#appendConnector(
                    output,
                    contour[0]
                )
            }
            output.push(...contour)
        }
        GerberScene3dOutlineContourResolver.#appendConnector(output, output[0])
        return output
    }

    /**
     * Appends a connector from the current output end to a target segment start.
     * @param {object[]} output Mutable output segments.
     * @param {object} target Target segment.
     * @returns {void}
     */
    static #appendConnector(output, target) {
        const start = GerberScene3dOutlineContourResolver.#endPoint(
            output[output.length - 1]
        )
        const end = GerberScene3dOutlineContourResolver.#startPoint(target)
        if (GerberScene3dOutlineContourResolver.#pointsNear(start, end)) {
            return
        }

        output.push({
            type: 'line',
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y
        })
    }

    /**
     * Resolves distance from one point to a boundary edge.
     * @param {{ x: number, y: number }} point Source point.
     * @param {object} bounds Board bounds.
     * @param {'left' | 'right' | 'top' | 'bottom'} edge Boundary edge.
     * @returns {number}
     */
    static #edgeDistance(point, bounds, edge) {
        if (edge === 'left') return Math.abs(point.x - bounds.minX)
        if (edge === 'right') return Math.abs(point.x - bounds.maxX)
        if (edge === 'top') return Math.abs(point.y - bounds.minY)
        return Math.abs(point.y - bounds.maxY)
    }

    /**
     * Resolves closed contours as explicit board cutouts. They lie in the
     * extents of the board and take less than half of its area, which a line
     * along its edge does not. A file that states the profile can have larger
     * windows, too: Hardly any shape of the board lies inside of them. Without
     * the contour of a board, closed contours beside each other are boards, and
     * only what lies inside of another contour is cut.
     * @param {DrawnContours} drawn Contours of all outline layers.
     * @param {object[]} board Selected contour of the board.
     * @param {GerberScene3dShownPlaces} places Places of all shapes.
     * @returns {{ x: number, y: number }[][]} Every cutout once, even if it is drawn several times.
     */
    static #closedCutoutContours(drawn, board, places) {
        const measure = (contour) => ({
            contour,
            area: GerberScene3dStrokeLoops.area(contour),
            bounds: GerberScene3dOutlineContourResolver.#segmentBounds(contour)
        })
        const shareIn = ({ contour }) =>
            GerberScene3dOutlineContourResolver.#shareInside(contour, places)
        const around = (board.length ? [board] : drawn.joined).map(measure)
        const known = new Set()
        const cutouts = []
        for (const { contour, isStated } of drawn.cutters) {
            const inner = measure(contour)
            const key = [inner.area, ...Object.values(inner.bounds)]
                .map((value) => Math.round(value / CONNECT_EPSILON_MM))
                .join()
            if (known.has(key)) continue

            known.add(key)
            const isCut = around.some(
                (outer) =>
                    outer.contour !== contour &&
                    GerberScene3dOutlineContourResolver.#liesWithin(
                        inner.bounds,
                        outer.bounds
                    ) &&
                    (inner.area < outer.area / 2 ||
                        (isStated &&
                            shareIn(inner) < shareIn(outer) * CUTOUT_SHARE))
            )
            if (isCut) cutouts.push(GerberScene3dStrokeLoops.points(contour))
        }
        return cutouts
    }

    /**
     * Splits source-ordered outline strokes whenever the drawing pen jumps, and
     * where it is back at its start. What follows there is another contour.
     * @param {object[]} segments Source segments.
     * @returns {object[][]}
     */
    static #connectedContours(segments) {
        const contours = []
        let start = null
        let end = null
        let hasLeft = false
        for (const segment of segments) {
            const from =
                GerberScene3dOutlineContourResolver.#startPoint(segment)
            if (
                !end ||
                !GerberScene3dOutlineContourResolver.#pointsNear(end, from)
            ) {
                contours.push([])
                start = from
                hasLeft = false
            }

            contours.at(-1).push(segment)
            end = GerberScene3dOutlineContourResolver.#endPoint(segment)
            if (!GerberScene3dOutlineContourResolver.#pointsNear(start, end)) {
                hasLeft = true
            } else if (hasLeft) {
                end = null
            }
        }
        return contours
    }

    /**
     * Scores one contour by its enclosed area, then its bounding area.
     * @param {object[]} contour Source contour.
     * @returns {number}
     */
    static #contourScore(contour) {
        return (
            GerberScene3dStrokeLoops.area(contour) * 1000000 +
            GerberScene3dOutlineContourResolver.#boundingArea(contour)
        )
    }

    /**
     * Computes one contour's bounding-box area.
     * @param {object[]} contour Source contour.
     * @returns {number}
     */
    static #boundingArea(contour) {
        if (!Array.isArray(contour) || !contour.length) {
            return 0
        }

        const bounds =
            GerberScene3dOutlineContourResolver.#segmentBounds(contour)
        return (
            Math.max(bounds.maxX - bounds.minX, 0) *
            Math.max(bounds.maxY - bounds.minY, 0)
        )
    }

    /**
     * Computes source-coordinate bounds for line and arc segments.
     * @param {object[]} segments Source segments.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #segmentBounds(segments) {
        return (segments || [])
            .flatMap((segment) =>
                segment?.type === 'arc'
                    ? GerberArcSampler.extrema(segment)
                    : [
                          GerberScene3dOutlineContourResolver.#startPoint(
                              segment
                          ),
                          GerberScene3dOutlineContourResolver.#endPoint(segment)
                      ]
            )
            .reduce(
                (bounds, point) =>
                    GerberScene3dOutlineContourResolver.#mergePoint(
                        bounds,
                        point
                    ),
                GerberScene3dOutlineContourResolver.#emptyBounds()
            )
    }

    /**
     * Returns one segment start point.
     * @param {object} segment Source segment.
     * @returns {{ x: number, y: number }}
     */
    static #startPoint(segment) {
        return { x: Number(segment?.x1 || 0), y: Number(segment?.y1 || 0) }
    }

    /**
     * Returns one segment end point.
     * @param {object} segment Source segment.
     * @returns {{ x: number, y: number }}
     */
    static #endPoint(segment) {
        return { x: Number(segment?.x2 || 0), y: Number(segment?.y2 || 0) }
    }

    /**
     * Returns true when two points are connected within tolerance.
     * @param {{ x: number, y: number }} left First point.
     * @param {{ x: number, y: number }} right Second point.
     * @returns {boolean}
     */
    static #pointsNear(left, right) {
        return (
            Math.hypot(left.x - right.x, left.y - right.y) <= CONNECT_EPSILON_MM
        )
    }

    /**
     * Returns true when one segment has finite endpoints.
     * @param {object} segment Source segment.
     * @returns {boolean}
     */
    static #hasFiniteEndpoints(segment) {
        return Number.isFinite(
            segment.x1 + segment.y1 + segment.x2 + segment.y2
        )
    }

    /**
     * Builds initial empty bounds.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #emptyBounds() {
        return {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
    }

    /**
     * Merges one point into existing bounds.
     * @param {object} bounds Existing bounds.
     * @param {{ x: number, y: number }} point Source point.
     * @returns {object}
     */
    static #mergePoint(bounds, point) {
        return {
            minX: Math.min(bounds.minX, point.x),
            minY: Math.min(bounds.minY, point.y),
            maxX: Math.max(bounds.maxX, point.x),
            maxY: Math.max(bounds.maxY, point.y)
        }
    }
}
