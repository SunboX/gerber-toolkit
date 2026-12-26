import { GerberArcSampler } from './GerberArcSampler.mjs'
import { GerberBounds } from './GerberBounds.mjs'
import { GerberCoordinateParser } from './GerberCoordinateParser.mjs'
import { GerberDrillCommands } from './GerberDrillCommands.mjs'
import { GerberDrillPattern } from './GerberDrillPattern.mjs'

/** Ways that a tool cuts by their G code. */
const ROUTES = new Map([
    [1, { isArc: false }],
    [2, { isArc: true, clockwise: true }],
    [3, { isArc: true, clockwise: false }]
])

/** G codes that return to drilling. The older format writes the second one. */
const DRILL_CODES = new Set([5, 81])

/** G codes that mill a circle around a center. */
const CIRCLE_CODES = new Set([32, 33])

/** G codes that make a slot or a round opening of the coordinates before them. */
const SLOT_CODES = new Set([85, 87])
const OPENING_CODE = 84

/** G codes with other values than places to drill: a pause, and places that a camera looks at. */
const VALUE_CODES = new Set([4, 35, 36, 45, 46])

/** G codes that drill groups of holes which only the machine knows. */
const GROUP_CODES = new Set([39, 82, 83])

/** Largest number of repeats that a command can state. */
const MAX_REPEATS = 9999

/** Digits before and after the decimal point, which coordinates can leave out. */
const UNIT_DIGITS = { mm: [3, 3], inch: [2, 4] }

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
            // Some files number their lines.
            GerberDrillParser.#applyLine(
                rawLine.trim().replace(/^N\d+\s*/iu, ''),
                state
            )
        }

        return {
            unit: state.unit,
            drills: state.drills,
            diagnostics: state.diagnostics,
            bounds: GerberDrillParser.#boundsOf(state.drills).toObject()
        }
    }

    /**
     * Builds initial parser state.
     * @param {{ plated: boolean }} role Role metadata.
     * @returns {object}
     */
    static #initialState(role) {
        const plated = role?.plated !== false
        const drills = []
        return {
            unit: 'mm',
            coordinateParser: new GerberCoordinateParser(),
            // Digits by unit, and those that a comment states for the file.
            digits: { ...UNIT_DIGITS, file: null },
            tools: new Map(),
            currentTool: '',
            currentPlated: plated,
            defaultPlated: plated,
            // A header only describes the tools.
            isHeader: false,
            isIncremental: false,
            // Zero point of the program, the place of the tool once it is known,
            // and the place that an axis has when the file leaves it out.
            zero: { x: 0, y: 0 },
            position: null,
            kept: { x: 0, y: 0 },
            route: null,
            arc: {},
            // Unknown until the file lowers its tool for the first time.
            isToolDown: undefined,
            // The next coordinates say where a text begins.
            isReference: false,
            pattern: new GerberDrillPattern(drills),
            drills,
            diagnostics: []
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

        if (line.startsWith('%')) {
            // It ends the header, and everything after it can be repeated.
            state.isHeader = false
            state.pattern.begin()
            return
        }

        if (/^(?:INCH|METRIC)\b/iu.test(line)) {
            GerberDrillParser.#applyUnitLine(line, state)
            return
        }

        const increments = /^ICI,(ON|OFF)\b/iu.exec(line)
        if (increments) {
            state.isIncremental = increments[1].toUpperCase() === 'ON'
            return
        }

        if (GerberDrillParser.#applyToolDefinition(line, state)) return
        if (GerberDrillParser.#applyStoredText(line, state)) return

        const commands = GerberDrillCommands.read(line)
        for (const index of commands.keys()) {
            GerberDrillParser.#applyCommand(commands, index, state)
        }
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

        // Written as `FILE_FORMAT=4:4` or as `FORMAT={3:3/ absolute / metric`.
        // No machine reads ten digits or more, such a comment is damaged.
        const format =
            /^;\s*(?:FILE_)?FORMAT\s*=\s*\{?\s*(\d)\s*:\s*(\d)(?!\d)/iu.exec(
                line
            )
        if (!format) return

        state.digits.file = [Number(format[1]), Number(format[2])]
        GerberDrillParser.#applyDigits(state)
    }

    /**
     * Applies an Excellon unit line. It can also state which zeros the numbers
     * keep, and their digits as in `METRIC,TZ,000.000`.
     * @param {string} line Unit line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyUnitLine(line, state) {
        const unit = /^INCH\b/iu.test(line) ? 'inch' : 'mm'
        const digits = /,\s*(0{1,9})\.(0{1,9})\b/u.exec(line)
        if (digits) state.digits[unit] = [digits[1].length, digits[2].length]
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
        GerberDrillParser.#applyDigits(state)
    }

    /**
     * Applies the digits of coordinates without a decimal point. A comment about
     * them counts for the whole file, all others for their unit.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyDigits({ coordinateParser, digits, unit }) {
        const [integerDigits, decimalDigits] = digits.file || digits[unit]
        coordinateParser.xInteger = integerDigits
        coordinateParser.yInteger = integerDigits
        coordinateParser.xDecimal = decimalDigits
        coordinateParser.yDecimal = decimalDigits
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
     * Applies one drill tool definition. Outside of the header it also picks up
     * the tool.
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
        if (!state.isHeader) GerberDrillParser.#selectTool(state, match[1])
        return true
    }

    /**
     * Picks up a tool, which drills until the file names a way.
     * @param {object} state Parser state.
     * @param {string} digits Digits of the tool.
     * @returns {void}
     */
    static #selectTool(state, digits) {
        const tool = GerberDrillParser.#toolCode(digits)
        // The last two of four digits name a compensation value.
        const isIndexed = digits.length === 4 && !state.tools.has(tool)
        state.currentTool = isIndexed
            ? GerberDrillParser.#toolCode(digits.slice(0, 2))
            : tool
        state.route = null
    }

    /**
     * Applies a text or a pattern that the machine drills with its own font or
     * from its own memory. The coordinates behind it, or in the next line, only
     * say where it begins.
     * @param {string} line Source line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #applyStoredText(line, state) {
        const [command] = /^M9[789]\b/iu.exec(line) || []
        if (!command) return false

        GerberDrillParser.#reportUnsupported(state, command.toUpperCase())
        state.isReference = !/\sX[+-]?[0-9.]*Y[+-]?[0-9.]*$/iu.test(line)
        return true
    }

    /**
     * Applies one command of a line.
     * @param {ReturnType<typeof GerberDrillCommands.read>} commands Commands of the line.
     * @param {number} index Index of the command.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyCommand(commands, index, state) {
        const command = commands[index]
        const { letter, digits, number } = command
        if (letter === 'T') {
            GerberDrillParser.#selectTool(state, digits)
        } else if (letter === 'M') {
            GerberDrillParser.#applyMachineCommand(commands, index, state)
        } else if (letter === 'R') {
            GerberDrillParser.#repeatHole(command, state)
        } else if (
            letter === 'P' ||
            (letter === 'G' && GROUP_CODES.has(number))
        ) {
            GerberDrillParser.#reportUnsupported(
                state,
                letter === 'P' ? letter : letter + digits
            )
        } else {
            GerberDrillParser.#applyGeometry(
                command,
                commands[index + 1],
                state
            )
        }
    }

    /**
     * Applies one M code. Coordinates behind it are no place to drill.
     * @param {ReturnType<typeof GerberDrillCommands.read>} commands Commands of the line.
     * @param {number} index Index of the code.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyMachineCommand(commands, index, state) {
        // The older format has codes of its own for the same patterns.
        switch (commands[index].number) {
            case 1:
            case 24:
                state.pattern.end()
                break
            case 2:
            case 26:
                GerberDrillParser.#repeatPattern(commands, index, state)
                break
            case 8:
            case 27:
                state.pattern.finish()
                break
            case 14:
            case 15:
                state.isToolDown = true
                break
            case 16:
            case 17:
                GerberDrillParser.#liftTool(state)
                break
            case 25:
                state.pattern.begin()
                break
            case 48:
                state.isHeader = true
                break
            case 71:
                GerberDrillParser.#setUnit(state, 'mm')
                break
            case 72:
                GerberDrillParser.#setUnit(state, 'inch')
                break
            case 95:
                state.isHeader = false
                break
        }
    }

    /**
     * Repeats a pattern of holes. Without coordinates the next repeat starts
     * from the pattern again.
     * @param {ReturnType<typeof GerberDrillCommands.read>} commands Commands of the line.
     * @param {number} index Index of the code.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #repeatPattern(commands, index, state) {
        const { values } = commands[index]
        if (!values.has('X') && !values.has('Y')) {
            state.pattern.rewind()
            return
        }

        const [first] = commands
        const turns = commands
            .slice(index)
            .filter(({ letter }) => letter === 'M')
            .map(({ number }) => number)
        const hasTurn = (...numbers) =>
            numbers.some((number) => turns.includes(number))
        const isComplete = state.pattern.repeat(
            GerberDrillParser.#parseStep(values, state),
            {
                count:
                    first.letter === 'R'
                        ? Math.min(first.number, MAX_REPEATS)
                        : 1,
                isMirroredX: hasTurn(80, 21),
                isMirroredY: hasTurn(90, 22),
                isSwapped: hasTurn(70, 23),
                zero: state.zero
            }
        )
        if (!isComplete) GerberDrillParser.#reportLimit(state)
    }

    /**
     * Repeats the last hole in a row. The position moves along, and the step
     * between two holes does not depend on the zero point.
     * @param {ReturnType<typeof GerberDrillCommands.read>[number]} command Command with the number of repeats and their step.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #repeatHole({ number, values }, state) {
        if (!values.has('X') && !values.has('Y')) return

        const step = GerberDrillParser.#parseStep(values, state)
        const start = state.position || state.zero
        const count = Math.min(number, MAX_REPEATS)
        if (!GerberDrillPattern.hasRoom(state.drills, count)) {
            GerberDrillParser.#reportLimit(state)
            return
        }
        for (let index = 1; index <= count; index += 1) {
            const point = GerberDrillParser.#point(
                start.x + index * step.x,
                start.y + index * step.y
            )
            GerberDrillParser.#appendDrill(state, point)
            GerberDrillParser.#moveTool(state, point)
        }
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
     * Applies coordinates and the G code before them. A way counts for the
     * lines after it as well.
     * @param {ReturnType<typeof GerberDrillCommands.read>[number]} command Command.
     * @param {ReturnType<typeof GerberDrillCommands.read>[number] | undefined} next Next command of the line.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #applyGeometry(command, next, state) {
        const { values } = command
        const code = command.letter === 'G' ? command.number : null
        if (VALUE_CODES.has(code)) return
        if (code === 93) {
            GerberDrillParser.#moveZero(values, state)
            return
        }
        if (code === OPENING_CODE) {
            GerberDrillParser.#appendOpening(values, state)
            return
        }

        if (code === 90 || code === 91) state.isIncremental = code === 91
        if (code === 0 || ROUTES.has(code)) state.route = ROUTES.get(code)
        if (DRILL_CODES.has(code)) GerberDrillParser.#liftTool(state)

        const isCircle = CIRCLE_CODES.has(code)
        if (!GerberDrillParser.#hasPoint(values, isCircle, state)) return

        const point = GerberDrillParser.#parsePoint(values, state)
        if (isCircle) {
            GerberDrillParser.#appendCircle(values, point, state)
        } else if (SLOT_CODES.has(code) && state.position) {
            GerberDrillParser.#appendSlot(state, state.position, point)
        } else if (!GerberDrillParser.#isMove(code, next, state)) {
            if (!state.isToolDown && !state.route) {
                GerberDrillParser.#appendDrill(state, point)
            } else if (state.isToolDown !== false) {
                GerberDrillParser.#appendRoute(state, values, point)
            }
        }
        GerberDrillParser.#moveTool(state, point)
        state.isReference = false
    }

    /**
     * Tells whether coordinates only move the tool: a fast move, the start of a
     * slot, the center of an opening, or the place of a text.
     * @param {number | null} code G code before the coordinates.
     * @param {ReturnType<typeof GerberDrillCommands.read>[number] | undefined} next Next command of the line.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #isMove(code, next, state) {
        return (
            code === 0 ||
            state.isReference ||
            (next?.letter === 'G' &&
                (SLOT_CODES.has(next.number) || next.number === OPENING_CODE))
        )
    }

    /**
     * Moves the tool to a point.
     * @param {object} state Parser state.
     * @param {{ x: number, y: number }} point Point.
     * @returns {void}
     */
    static #moveTool(state, point) {
        state.position = point
        state.kept = point
    }

    /**
     * Moves the zero point of the program, but not the tool. An omitted axis
     * keeps the value that the file has stated, which now lies elsewhere.
     * @param {Map<string, string>} values Values of the command.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #moveZero(values, state) {
        const { kept, zero } = state
        const step = GerberDrillParser.#parseStep(values, state)
        state.zero = {
            x: values.has('X') ? step.x : zero.x,
            y: values.has('Y') ? step.y : zero.y
        }
        state.kept = GerberDrillParser.#point(
            kept.x + state.zero.x - zero.x,
            kept.y + state.zero.y - zero.y
        )
    }

    /**
     * Parses the way between two holes. An omitted axis has no way.
     * @param {Map<string, string>} values Values of a command.
     * @param {object} state Parser state.
     * @returns {{ x: number, y: number }}
     */
    static #parseStep(values, state) {
        return {
            x: state.coordinateParser.parseX(values.get('X')) || 0,
            y: state.coordinateParser.parseY(values.get('Y')) || 0
        }
    }

    /**
     * Tells whether a command has a point. Most state an axis at least. A circle
     * around the tool, or one that starts and ends there, can omit both.
     * @param {Map<string, string>} values Values of the command.
     * @param {boolean} isCircle Whether the point is the center of a circle.
     * @param {object} state Parser state.
     * @returns {boolean}
     */
    static #hasPoint(values, isCircle, { position, route }) {
        if (values.has('X') || values.has('Y')) return true
        if (!position) return false
        return isCircle
            ? values.has('A')
            : Boolean(route?.isArc && (values.has('I') || values.has('J')))
    }

    /**
     * Parses the point of a command. Relative coordinates count from the tool,
     * all others from the zero point of the program. An omitted axis keeps its
     * value.
     * @param {Map<string, string>} values Values of the command.
     * @param {object} state Parser state.
     * @returns {{ x: number, y: number }}
     */
    static #parsePoint(values, state) {
        const { isIncremental, kept, position, zero } = state
        const step = GerberDrillParser.#parseStep(values, state)
        const start = isIncremental ? position || zero : zero
        const omitted = isIncremental ? start : kept
        return GerberDrillParser.#point(
            values.has('X') ? start.x + step.x : omitted.x,
            values.has('Y') ? start.y + step.y : omitted.y
        )
    }

    /**
     * Appends the way of the tool to a point. An arc becomes a row of slots.
     * @param {object} state Parser state.
     * @param {Map<string, string>} values Values of the command.
     * @param {{ x: number, y: number }} point End of the way.
     * @returns {void}
     */
    static #appendRoute(state, values, point) {
        const { position, route } = state
        if (!position) return

        const way = {
            ...route,
            x1: position.x,
            y1: position.y,
            x2: point.x,
            y2: point.y
        }
        const [, ...ends] = GerberArcSampler.points(
            route?.isArc
                ? {
                      ...way,
                      ...GerberDrillParser.#arcCenter(state, values, way)
                  }
                : way
        )
        let start = position
        for (const { x, y } of ends) {
            const end = GerberDrillParser.#point(x, y)
            GerberDrillParser.#appendSlot(state, start, end)
            start = end
        }
    }

    /**
     * Appends the opening of a milled circle. The file states its center and its
     * radius, or leaves out the radius when it is the same as before. The tool
     * runs inside of the circle, so the opening has the stated size.
     * @param {Map<string, string>} values Values of the command.
     * @param {{ x: number, y: number }} center Center of the circle.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #appendCircle(values, center, state) {
        if (values.has('A')) {
            state.arc = {
                radius: Math.abs(
                    state.coordinateParser.parseOffset(values.get('A'))
                )
            }
        }
        GerberDrillParser.#appendDrill(state, center, 2 * state.arc.radius)
    }

    /**
     * Appends an opening of many holes in a circle around the last coordinates.
     * The file states its diameter.
     * @param {Map<string, string>} values Values of the command.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #appendOpening(values, state) {
        if (!state.position) return
        const { x: diameter } = GerberDrillParser.#parseStep(values, state)
        GerberDrillParser.#appendDrill(state, state.position, diameter)
    }

    /**
     * Returns the way from the start of an arc to its center. A file states
     * this way, or the radius of an arc that turns no further than half a
     * circle. Arcs without either use the values of the arc before.
     * @param {object} state Parser state.
     * @param {Map<string, string>} values Values of the command.
     * @param {{ x1: number, y1: number, x2: number, y2: number, clockwise: boolean }} way Ends and direction of the arc.
     * @returns {{ i?: number, j?: number }} Way, which is empty without any values.
     */
    static #arcCenter(state, values, { x1, y1, x2, y2, clockwise }) {
        const parse = (letter) =>
            state.coordinateParser.parseOffset(values.get(letter)) || 0
        if (values.has('A')) {
            state.arc = { radius: Math.abs(parse('A')) }
        } else if (values.has('I') || values.has('J')) {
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
     * Appends one round hole. No hole is smaller than its tool.
     * @param {object} state Parser state.
     * @param {{ x: number, y: number }} point Center.
     * @param {number} [opening] Diameter of a hole that the tool makes larger, in millimeters.
     * @returns {void}
     */
    static #appendDrill(state, point, opening) {
        const { diameter, plated } = GerberDrillParser.#currentTool(state)
        state.drills.push({
            x: point.x,
            y: point.y,
            diameter: opening
                ? Math.max(diameter, GerberDrillParser.#round(opening))
                : diameter,
            plated,
            tool: state.currentTool || 'T00'
        })
    }

    /**
     * Appends one slot as wide as its tool.
     * @param {object} state Parser state.
     * @param {{ x: number, y: number }} start Start.
     * @param {{ x: number, y: number }} end End.
     * @returns {void}
     */
    static #appendSlot(state, start, end) {
        const { diameter, plated } = GerberDrillParser.#currentTool(state)
        state.drills.push({
            type: 'slot',
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
            diameter,
            plated,
            tool: state.currentTool || 'T00'
        })
    }

    /**
     * Returns a point with rounded coordinates.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {{ x: number, y: number }}
     */
    static #point(x, y) {
        return {
            x: GerberDrillParser.#round(x),
            y: GerberDrillParser.#round(y)
        }
    }

    /**
     * Reports a command whose holes are missing.
     * @param {object} state Parser state.
     * @param {string} name Letter and number of the command.
     * @returns {void}
     */
    static #reportUnsupported(state, name) {
        GerberDrillParser.#warn(
            state,
            `Drill command ${name} is not supported, its holes are missing.`
        )
    }

    /**
     * Reports that a file repeats more holes than can be shown.
     * @param {object} state Parser state.
     * @returns {void}
     */
    static #reportLimit(state) {
        GerberDrillParser.#warn(
            state,
            'The drill file repeats too many holes, some of them are missing.'
        )
    }

    /**
     * Adds a warning, which counts once for the whole file.
     * @param {object} state Parser state.
     * @param {string} message Message.
     * @returns {void}
     */
    static #warn({ diagnostics }, message) {
        if (diagnostics.some((diagnostic) => diagnostic.message === message)) {
            return
        }
        diagnostics.push({ severity: 'warning', message })
    }

    /**
     * Returns the area of all holes.
     * @param {object[]} drills Holes and slots.
     * @returns {GerberBounds}
     */
    static #boundsOf(drills) {
        const bounds = new GerberBounds()
        for (const { type, x, y, x1, y1, x2, y2, diameter } of drills) {
            if (type === 'slot') {
                bounds.includeSegment(x1, y1, x2, y2, diameter / 2)
            } else {
                bounds.includePoint(x, y, diameter / 2)
            }
        }
        return bounds
    }

    /**
     * Returns the diameter of the active tool in millimeters, and its plating.
     * @param {object} state Parser state.
     * @returns {{ diameter: number, plated: boolean }}
     */
    static #currentTool({ currentTool, defaultPlated, tools, unit }) {
        const tool = tools.get(currentTool)
        return {
            diameter: GerberDrillParser.#diameterMillimeters(
                tool?.diameter,
                unit
            ),
            plated: tool?.plated ?? defaultPlated
        }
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
