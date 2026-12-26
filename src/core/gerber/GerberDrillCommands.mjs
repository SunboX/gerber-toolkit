/** A letter with its number, or without one. */
const WORDS = /([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))?/giu

/** Comments, messages, and switches, which hold no values. */
const REMARKS = /\([^)]*\)?|[;,].*/gu

/** A letter that begins a text, because it has no number and is no axis. */
const TEXT = /[A-WZ](?![+-]?\.?\d)/iu

/** Letters of a place. They never belong to a tool. */
const AXES = new Set(['X', 'Y'])

/** Letters that begin a command wherever they stand. */
const COMMANDS = new Set(['G', 'M', 'T'])

/** Letters that begin a command only at the start of a line. */
const LEADING_COMMANDS = new Set(['P', 'R'])

/**
 * Splits the lines of an Excellon file into commands. Each one holds the values
 * that follow it, up to the next one.
 */
export class GerberDrillCommands {
    /**
     * Reads the commands of one line up to its first text. Coordinates in front
     * of the first command, or behind a tool, form a command without a letter.
     * @param {string} line Source line without its block number.
     * @returns {{ letter: string, digits: string, number: number, values: Map<string, string> }[]} Commands in their order.
     */
    static read(line) {
        const code = line.replace(REMARKS, ' ')
        const textStart = code.search(TEXT)
        const hasText = textStart >= 0
        const words = hasText ? code.slice(0, textStart) : code
        const commands = []

        for (const [, name, number] of words.matchAll(WORDS)) {
            // An axis without a number means zero, or belongs to the text.
            if (!number && hasText) continue
            const letter = name.toUpperCase()
            const last = commands.at(-1)
            if (
                COMMANDS.has(letter) ||
                (!last && LEADING_COMMANDS.has(letter))
            ) {
                commands.push(GerberDrillCommands.#command(letter, number))
            } else {
                const isTool = last?.letter === 'T' && AXES.has(letter)
                if (!last || isTool) {
                    commands.push(GerberDrillCommands.#command('', '0'))
                }
                commands.at(-1).values.set(letter, number || '0')
            }
        }
        return commands
    }

    /**
     * Creates a command without values.
     * @param {string} letter Letter, which is empty for plain coordinates.
     * @param {string} digits Number of the command as written.
     * @returns {{ letter: string, digits: string, number: number, values: Map<string, string> }}
     */
    static #command(letter, digits) {
        return { letter, digits, number: Number(digits), values: new Map() }
    }
}

Object.freeze(GerberDrillCommands.prototype)
Object.freeze(GerberDrillCommands)
