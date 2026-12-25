// An important rule wins over every other one.
const IMPORTANT = 1000000

/**
 * Tells how the shapes of a drawing look. It decides between the rules inside
 * of the drawing like a browser.
 */
export class SvgPaint {
    #rules
    #shapes = []

    /**
     * @param {string} markup Drawing with its style sheet.
     */
    constructor(markup) {
        const [, sheet] = /<style>([^<]*)<\/style>/u.exec(markup)
        this.#rules = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].flatMap(
            ([, selectors, body]) => SvgPaint.#rulesOf(selectors, body)
        )
        this.#read(markup)
    }

    /**
     * Finds shapes by their classes and those of the elements around them.
     * @param {string} selector Classes such as `.pad .part`.
     * @returns {object[]} Shapes in the order of the drawing.
     */
    find(selector) {
        const steps = selector.split(' ')
        return this.#shapes.filter((shape) => SvgPaint.#matches(shape, steps))
    }

    /**
     * Returns what a property is for a shape. Rules win over the attribute of
     * the same name. Without both, the value of the parent counts.
     * @param {object} shape Shape of the drawing.
     * @param {string} property Property that parts inherit, such as `fill`.
     * @returns {string | undefined}
     */
    value(shape, property) {
        let value = shape.attributes.get(property)
        let heaviest = 0
        for (const { steps, weight, values } of this.#rules) {
            const [found, isImportant] = values.get(property)?.split('!') || []
            const ownWeight = weight + (isImportant ? IMPORTANT : 0)
            if (found === undefined || ownWeight < heaviest) continue
            if (!SvgPaint.#matches(shape, steps)) continue
            heaviest = ownWeight
            value = found
        }
        if (value !== undefined && value !== 'inherit') return value
        return shape.parent && this.value(shape.parent, property)
    }

    /**
     * Reads the elements of the drawing with the elements around them.
     * @param {string} markup Drawing.
     * @returns {void}
     */
    #read(markup) {
        let parent
        for (const [, isEnd, tag, text, isEmpty] of markup.matchAll(
            /<(\/?)([a-z]+)([^>]*?)(\/?)>/giu
        )) {
            if (isEnd) {
                parent = parent.parent
                continue
            }
            const attributes = new Map(
                [...text.matchAll(/([\w-]+)="([^"]*)"/gu)].map(
                    ([, name, value]) => [name, value]
                )
            )
            const classes = new Set(attributes.get('class')?.split(' '))
            const shape = { tag, attributes, classes, parent }
            this.#shapes.push(shape)
            if (!isEmpty) parent = shape
        }
    }

    /**
     * Reads one rule for every selector in its list.
     * @param {string} selectors Selectors of classes and tags.
     * @param {string} body Declarations.
     * @returns {{ steps: string[], weight: number, values: Map<string, string> }[]}
     */
    static #rulesOf(selectors, body) {
        const values = new Map(
            body
                .split(';')
                .filter(Boolean)
                .map((row) => /^([^:]+):(.*)$/su.exec(row).slice(1))
        )
        return selectors.split(',').map((selector) => {
            const steps = selector.split(' ')
            const tags = steps.filter((step) => !step.startsWith('.')).length
            const classes = selector.split('.').length - 1
            return { steps, weight: 100 * classes + tags, values }
        })
    }

    /**
     * Tells whether a shape and the elements around it fit to a selector.
     * @param {object} shape Shape of the drawing.
     * @param {string[]} steps Tag and classes from the outside to the shape.
     * @returns {boolean}
     */
    static #matches(shape, steps) {
        const rest = [...steps]
        if (!SvgPaint.#fits(shape, rest.pop())) return false
        for (let place = shape.parent; place && rest.length; ) {
            if (SvgPaint.#fits(place, rest.at(-1))) rest.pop()
            place = place.parent
        }
        return !rest.length
    }

    /**
     * Tells whether an element has a tag and classes.
     * @param {object} shape Element of the drawing.
     * @param {string} step Tag and classes such as `g.pad`.
     * @returns {boolean}
     */
    static #fits(shape, step) {
        const [tag, ...classes] = step.split('.')
        return (
            (!tag || tag === shape.tag) &&
            classes.every((name) => shape.classes.has(name))
        )
    }
}
