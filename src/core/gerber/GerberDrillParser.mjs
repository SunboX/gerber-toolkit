import { GerberArcSampler } from './GerberArcSampler.mjs'
import { GerberBounds } from './GerberBounds.mjs'
import { GerberCoordinateParser } from './GerberCoordinateParser.mjs'

/** Ways that a tool cuts by the digit of their G code. */
const ROUTES = new Map([
    ['1', { isArc: false }],
    ['2', { isArc: true, clockwise: true }],
    ['3', { isArc: true, clockwise: false }]
])

/** Plating by the X2 tool function that states it. */
const TOOL_PLATING = new Map([
    ['plated', true],
    ['nonplated', false]
])

/**
 * Parses Excellon drill and routed-slot files into normalized drill hits.
 */
export class GerberDrillParser {
    /**
     * Parses one Excellon drill source.
     * @param {string} text Source text.
     * @param {{ plated: boolean }} role Role metadata.
     * @returns {{ unit: string, drills: object[], diagnostics: object[], bounds: object }}
     */
    static parse(text, role) {
        const state = GerberDrillParser.#initialState(role)

        for (const rawLine of String(text || '').split(/\r?\n/u)) {
            GerberDrillParser.#applyLine(rawLine.trim(), state)
        }

        return {
            unit: state.unit,
            drills: state.drills,
            diagnostics: state.diagnostics,
            bounds: state.bounds.toObject()
        }
    }

    /**
     * Builds initial parser state.
     * @param {{ plated: boolean }} role Role metadata.
     * @returns {object}
     */
    static #initialState(role) {
        const plated = role?.plated !== false
        return {
            unit: 'mm',
            coordinateParser: new GerberCoordinateParser(),
            tools: new Map(),
            currentTool: '',
            currentPlated: plated,
            defaultPlated: plated,
            currentX: null,
            currentY: null,
            route: null,
            arc: {},
            // Unknown until the file lowers its tool for the first time.
            isToolDown: undefined,
            drills: [],
            diagnostics: [],
            bounds: new GerberBounds()
        }
    }

    /**
     * Applies one Excellon source line.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyLine(line, state) {
        if (!line) return

        if (line.startsWith(';')) {
            GerberDrillParser.#applyComment(line, state)
            return
        }

        if (/^(?:INCH|METRIC)\b/iu.test(line)) {
            GerberDrillParser.#applyUnitLine(line, state)
            return
        }

        if (/^M7[12]$/iu.test(line)) {
            GerberDrillParser.#setUnit(
                state,
                /^M72$/iu.test(line) ? 'inch' : 'mm'
            )
            return
        }

        if (GerberDrillParser.#applyToolDefinition(line, state)) return
        if (GerberDrillParser.#applyToolSelection(line, state)) return
        if (GerberDrillParser.#applyToolPosition(line, state)) return
        if (GerberDrillParser.#applySlotCommand(line, state)) return

        GerberDrillParser.#applyCoordinateLine(line, state)
    }

    /**
     * Applies a semicolon-prefixed Excellon comment.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyComment(line, state) {
        const type = /^;\s*TYPE\s*=\s*(.+)$/iu.exec(line)
        if (type) {
            state.currentPlated = !/NON[\s_-]*PLATED/iu.test(type[1])
            return
        }

        // A tool function counts for all tools that follow, until the file
        // states another one or deletes it.
        const tool =
            /^;\s*#@!\s*T(?:A\.AperFunction,\s*(\w+).*|D(?:\.AperFunction)?)$/iu.exec(
                line
            )
        if (tool) {
            state.currentPlated =
                TOOL_PLATING.get(tool[1]?.toLowerCase()) ?? state.defaultPlated
            return
        }

        const fileFormat = /^;\s*FILE_FORMAT\s*=\s*(\d+)\s*:\s*(\d+)/iu.exec(
            line
        )
        if (!fileFormat) return

        GerberDrillParser.#setCoordinateFormat(
            state,
            Number(fileFormat[1]),
            Number(fileFormat[2])
        )
    }

    /**
     * Applies an Excellon unit and zero-retention line.
     * @param {string} line Unit line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyUnitLine(line, state) {
        const unit = /^INCH\b/iu.test(line) ? 'inch' : 'mm'
        GerberDrillParser.#setUnit(state, unit)

        // Excellon LZ/TZ names identify retained zeroes, not suppressed zeroes.
        if (/,LZ\b/iu.test(line)) {
            GerberDrillParser.#setZeroSuppression(state, 'trailing')
        }

        if (/,TZ\b/iu.test(line)) {
            GerberDrillParser.#setZeroSuppression(state, 'leading')
        }
    }

    /**
     * Updates parser unit.
     * @param {object} state Parser state.
     * @param {'inch' | 'mm'} unit Coordinate unit.
     * @returns {void}
     */
    static #setUnit(state, unit) {
        state.unit = unit
        state.coordinateParser.unit = unit
    }

    /**
     * Updates the parser coordinate precision.
     * @param {object} state Parser state.
     * @param {number} integerDigits Integer digit count.
     * @param {number} decimalDigits Decimal digit count.
     * @returns {void}
     */
    static #setCoordinateFormat(state, integerDigits, decimalDigits) {
        if (
            !Number.isFinite(integerDigits) ||
            !Number.isFinite(decimalDigits)
        ) {
            return
        }

        state.coordinateParser.xInteger = integerDigits
        state.coordinateParser.yInteger = integerDigits
        state.coordinateParser.xDecimal = decimalDigits
        state.coordinateParser.yDecimal = decimalDigits
    }

    /**
     * Updates parser zero suppression semantics.
     * @param {object} state Parser state.
     * @param {'leading' | 'trailing'} zeroSuppression Suppressed-zero mode.
     * @returns {void}
     */
    static #setZeroSuppression(state, zeroSuppression) {
        state.coordinateParser.zeroSuppression = zeroSuppression
    }

    /**
     * Applies one drill tool definition.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #applyToolDefinition(line, state) {
        const match = /^T(\d+).*?C([0-9.]+)/iu.exec(line)
        if (!match) return false

        const tool = GerberDrillParser.#toolCode(match[1])
        state.tools.set(tool, {
            diameter: Number.parseFloat(match[2]),
            plated: state.currentPlated
        })
        return true
    }

    /**
     * Applies one drill tool selection.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #applyToolSelection(line, state) {
        const match = /^T(\d+)$/iu.exec(line)
        if (!match) return false

        state.currentTool = GerberDrillParser.#toolCode(match[1])
        state.route = null
        return true
    }

    /**
     * Applies a command that lowers or lifts the routing tool.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #applyToolPosition(line, state) {
        const match = /^M1([4-7])$/iu.exec(line)
        if (!match) return false

        if (match[1] < '6') state.isToolDown = true
        else GerberDrillParser.#liftTool(state)
        return true
    }

    /**
     * Lifts the routing tool. Files that never lower it cut wherever they name
     * a way, so its position stays unknown for them.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #liftTool(state) {
        state.route = null
        if (state.isToolDown) state.isToolDown = false
    }

    /**
     * Applies one G85 slot command when present.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #applySlotCommand(line, state) {
        const match =
            /^(?:X([+-]?[0-9.]+)Y([+-]?[0-9.]+))?G85X([+-]?[0-9.]+)Y([+-]?[0-9.]+)$/iu.exec(
                line
            )
        if (!match) return false
        if (match[1] !== undefined && match[2] !== undefined) {
            GerberDrillParser.#setCurrentPoint(
                state,
                state.coordinateParser.parseX(match[1]),
                state.coordinateParser.parseY(match[2])
            )
        }
        if (
            !Number.isFinite(state.currentX) ||
            !Number.isFinite(state.currentY)
        ) {
            return false
        }

        const x = state.coordinateParser.parseX(match[3])
        const y = state.coordinateParser.parseY(match[4])
        GerberDrillParser.#appendSlot(state, x, y)
        GerberDrillParser.#setCurrentPoint(state, x, y)
        return true
    }

    /**
     * Applies one coordinate-bearing drill line. A G code counts for the lines
     * after it as well.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyCoordinateLine(line, state) {
        const [, code] = /^G0?([0-35])(?![0-9])/iu.exec(line) || []
        if (code) state.route = ROUTES.get(code) || null
        if (code === '5') GerberDrillParser.#liftTool(state)

        const words = GerberDrillParser.#words(line)
        const point = GerberDrillParser.#parsePoint(words, state)
        if (!point) return

        if (code !== '0') {
            if (!state.isToolDown && !state.route) {
                GerberDrillParser.#appendDrill(state, point.x, point.y)
            } else if (state.isToolDown !== false) {
                GerberDrillParser.#appendRoute(state, words, point)
            }
        }
        GerberDrillParser.#setCurrentPoint(state, point.x, point.y)
    }

    /**
     * Reads the coordinates and arc values of a line.
     * @param {string} line Source line.
     * @returns {Map<string, string>} Values by their letter.
     */
    static #words(line) {
        return new Map(
            [...line.matchAll(/([XYIJA])([+-]?[0-9.]+)/giu)].map(
                ([, letter, value]) => [letter.toUpperCase(), value]
            )
        )
    }

    /**
     * Parses the point of a line. An omitted axis keeps its value, and a full
     * circle can omit both.
     * @param {Map<string, string>} words Values of the line.
     * @param {object} state Parser state.
     * @returns {{ x: number, y: number } | null}
     */
    static #parsePoint(words, state) {
        const isCircle =
            state.route?.isArc && (words.has('I') || words.has('J'))
        if (!words.has('X') && !words.has('Y') && !isCircle) return null

        const x = words.has('X')
            ? state.coordinateParser.parseX(words.get('X'))
            : state.currentX
        const y = words.has('Y')
            ? state.coordinateParser.parseY(words.get('Y'))
            : state.currentY

        return Number.isFinite(x) && Number.isFinite(y)
            ? {
                  x: GerberDrillParser.#round(x),
                  y: GerberDrillParser.#round(y)
              }
            : null
    }

    /**
     * Appends the way of the tool to a point. An arc becomes a row of slots.
     * @param {object} state Parser state.
     * @param {Map<string, string>} words Values of the line.
     * @param {{ x: number, y: number }} point End of the way.
     * @returns {void}
     */
    static #appendRoute(state, words, point) {
        const { currentX: x1, currentY: y1, route } = state
        if (!Number.isFinite(x1) || !Number.isFinite(y1)) return

        const way = { ...route, x1, y1, x2: point.x, y2: point.y }
        const [, ...ends] = GerberArcSampler.points(
            route?.isArc
                ? {
                      ...way,
                      ...GerberDrillParser.#arcCenter(state, words, way)
                  }
                : way
        )
        for (const end of ends) {
            const [x, y] = [end.x, end.y].map(GerberDrillParser.#round)
            GerberDrillParser.#appendSlot(state, x, y)
            GerberDrillParser.#setCurrentPoint(state, x, y)
        }
    }

    /**
     * Returns the way from the start of an arc to its center. A file states
     * this way, or the radius of an arc that turns no further than half a
     * circle. Arcs without either use the values of the arc before.
     * @param {object} state Parser state.
     * @param {Map<string, string>} words Values of the line.
     * @param {{ x1: number, y1: number, x2: number, y2: number, clockwise: boolean }} way Ends and direction of the arc.
     * @returns {{ i?: number, j?: number }} Way, which is empty without any values.
     */
    static #arcCenter(state, words, { x1, y1, x2, y2, clockwise }) {
        const parse = (letter) =>
            state.coordinateParser.parseOffset(words.get(letter)) || 0
        if (words.has('A')) {
            state.arc = { radius: Math.abs(parse('A')) }
        } else if (words.has('I') || words.has('J')) {
            state.arc = { i: parse('I'), j: parse('J') }
        }
        if (!('radius' in state.arc)) return state.arc

        const [halfX, halfY] = [(x2 - x1) / 2, (y2 - y1) / 2]
        const half = Math.hypot(halfX, halfY)
        if (!(half > 0)) return {}
        // Rounded coordinates can lie a little further apart than two radii.
        const rise =
            Math.sqrt(Math.max(state.arc.radius ** 2 - half ** 2, 0)) / half
        const side = clockwise ? rise : -rise
        return { i: halfX + side * halfY, j: halfY - side * halfX }
    }

    /**
     * Appends one round drill hit.
     * @param {object} state Parser state.
     * @param {number} x Drill X.
     * @param {number} y Drill Y.
     * @returns {void}
     */
    static #appendDrill(state, x, y) {
        const tool = GerberDrillParser.#currentTool(state)
        const diameter = GerberDrillParser.#diameterMillimeters(
            tool.diameter,
            state.unit
        )
        state.drills.push({
            x,
            y,
            diameter,
            plated: tool.plated,
            tool: state.currentTool || 'T00'
        })
        state.bounds.includePoint(x, y, diameter / 2)
    }

    /**
     * Appends one routed slot.
     * @param {object} state Parser state.
     * @param {number} x End X.
     * @param {number} y End Y.
     * @returns {void}
     */
    static #appendSlot(state, x, y) {
        if (
            !Number.isFinite(state.currentX) ||
            !Number.isFinite(state.currentY)
        ) {
            return
        }

        const tool = GerberDrillParser.#currentTool(state)
        const diameter = GerberDrillParser.#diameterMillimeters(
            tool.diameter,
            state.unit
        )
        state.drills.push({
            type: 'slot',
            x1: state.currentX,
            y1: state.currentY,
            x2: x,
            y2: y,
            diameter,
            plated: tool.plated,
            tool: state.currentTool || 'T00'
        })
        state.bounds.includeSegment(
            state.currentX,
            state.currentY,
            x,
            y,
            diameter / 2
        )
    }

    /**
     * Updates the current drill position.
     * @param {object} state Parser state.
     * @param {number} x Current X.
     * @param {number} y Current Y.
     * @returns {void}
     */
    static #setCurrentPoint(state, x, y) {
        state.currentX = x
        state.currentY = y
    }

    /**
     * Returns the active tool metadata.
     * @param {object} state Parser state.
     * @returns {{ diameter: number, plated: boolean }}
     */
    static #currentTool(state) {
        return (
            state.tools.get(state.currentTool) || {
                diameter: 0,
                plated: state.defaultPlated
            }
        )
    }

    /**
     * Converts a tool diameter to millimeters.
     * @param {number} diameter Tool diameter in source units.
     * @param {'inch' | 'mm'} unit Source unit.
     * @returns {number}
     */
    static #diameterMillimeters(diameter, unit) {
        const normalized =
            unit === 'inch'
                ? Number(diameter || 0) * 25.4
                : Number(diameter || 0)
        return GerberDrillParser.#round(normalized)
    }

    /**
     * Normalizes one tool id.
     * @param {string} value Raw tool id digits.
     * @returns {string}
     */
    static #toolCode(value) {
        return 'T' + String(value || '').padStart(2, '0')
    }

    /**
     * Rounds one numeric value.
     * @param {number} value Numeric value.
     * @returns {number}
     */
    static #round(value) {
        return Number(Number(value || 0).toFixed(6))
    }
}
