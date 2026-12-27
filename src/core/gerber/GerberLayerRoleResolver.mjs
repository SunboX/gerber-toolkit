const EXTENSION_ROLES = new Map([
    ['gtl', ['top-copper', 'top']],
    ['gbl', ['bottom-copper', 'bottom']],
    ['gto', ['top-silkscreen', 'top']],
    ['gbo', ['bottom-silkscreen', 'bottom']],
    ['gts', ['top-soldermask', 'top']],
    ['gbs', ['bottom-soldermask', 'bottom']],
    ['gtp', ['top-paste', 'top']],
    ['gbp', ['bottom-paste', 'bottom']],
    ['gko', ['board-outline', 'both']],
    ['gm1', ['board-outline', 'both']],
    ['drl', ['plated-drill', 'both']],
    ['xln', ['plated-drill', 'both']]
])

/** Artwork of one board side by the X2 file function that names it. */
const FILE_FUNCTION_ARTWORK = new Map([
    ['copper', 'copper'],
    ['legend', 'silkscreen'],
    ['paste', 'paste'],
    ['soldermask', 'soldermask']
])

/** Layers without a side by the X2 file function that names them. */
const FILE_FUNCTION_LAYERS = new Map([
    ['profile', { role: 'board-outline' }],
    ['plated', { role: 'plated-drill', isDrill: true, plated: true }],
    ['nonplated', { role: 'nonplated-drill', isDrill: true }],
    ['drillmap', { role: 'drill-map', isDocumentation: true }]
])

/**
 * Resolves fabrication source file roles from the X2 file function that a file
 * states about itself, and otherwise from common naming conventions.
 */
export class GerberLayerRoleResolver {
    /**
     * Resolves source-layer metadata for one file.
     * @param {string} fileName Source file name.
     * @param {string} [contentText] Optional source text, which can state the file function.
     * @returns {{ role: string, side: string, isDrill: boolean, isDocumentation: boolean, plated: boolean }}
     */
    static resolve(fileName, contentText = '') {
        const stated = GerberLayerRoleResolver.#statedLayer(contentText)
        if (stated.role) {
            return GerberLayerRoleResolver.#metadata(
                stated.role,
                stated.side,
                Boolean(stated.isDrill),
                Boolean(stated.isDocumentation),
                Boolean(stated.plated)
            )
        }

        const named = GerberLayerRoleResolver.#resolveName(
            fileName,
            contentText
        )
        // Glue, assembly drawings, and the like belong to a side as well.
        return named.role === 'fabrication-layer'
            ? { ...named, side: stated.side }
            : named
    }

    /**
     * Tells whether a file states its role itself, so that its name does not
     * matter.
     * @param {string} contentText Source text.
     * @returns {boolean}
     */
    static isStated(contentText) {
        return GerberLayerRoleResolver.#statedLayer(contentText).role !== ''
    }

    /**
     * Reads the X2 file function. Files in older formats state it in a comment.
     * @param {string} contentText Source text.
     * @returns {{ role: string, side: 'top' | 'bottom' | 'both', isDrill?: boolean, isDocumentation?: boolean, plated?: boolean }} Role, which is empty for functions that name no layer of the board, side, and what the file holds.
     */
    static #statedLayer(contentText) {
        const [, value = ''] =
            /TF\.FileFunction,([^*%\r\n]*)/u.exec(contentText) || []
        const [name, ...fields] = value
            .toLowerCase()
            .split(',')
            .map((field) => field.trim())
        const side = fields.includes('top')
            ? 'top'
            : fields.includes('bot')
              ? 'bottom'
              : 'both'
        const layer = FILE_FUNCTION_LAYERS.get(name)
        if (layer) return { ...layer, side: 'both' }

        const artwork = FILE_FUNCTION_ARTWORK.get(name)
        if (artwork && side !== 'both') {
            return { role: side + '-' + artwork, side }
        }
        // Copper between both sides has no role of its own.
        return { role: name === 'copper' ? 'fabrication-layer' : '', side }
    }

    /**
     * Resolves source-layer metadata from one file name.
     * @param {string} fileName Source file name.
     * @param {string} contentText Source text for ambiguous names.
     * @returns {{ role: string, side: string, isDrill: boolean, isDocumentation: boolean, plated: boolean }}
     */
    static #resolveName(fileName, contentText) {
        const normalized = GerberLayerRoleResolver.#baseName(fileName)
        const lower = normalized.toLowerCase()
        const extension = lower.split('.').pop() || ''
        const extensionRole = EXTENSION_ROLES.get(extension)

        if (GerberLayerRoleResolver.#isDrillMap(lower)) {
            return GerberLayerRoleResolver.#metadata(
                'drill-map',
                'both',
                false,
                true,
                false
            )
        }

        if (lower.includes('npth')) {
            return GerberLayerRoleResolver.#metadata(
                'nonplated-drill',
                'both',
                true,
                false,
                false
            )
        }

        if (lower.includes('pth') && extension === 'drl') {
            return GerberLayerRoleResolver.#metadata(
                'plated-drill',
                'both',
                true,
                false,
                true
            )
        }

        if (GerberLayerRoleResolver.#looksLikeExcellonDrill(contentText)) {
            const plated = !/(?:npth|non[-_\s]?plated)/iu.test(lower)
            return GerberLayerRoleResolver.#metadata(
                plated ? 'plated-drill' : 'nonplated-drill',
                'both',
                true,
                false,
                plated
            )
        }

        if (lower.includes('edge_cuts') || lower.includes('edge-cuts')) {
            return GerberLayerRoleResolver.#metadata(
                'board-outline',
                'both',
                false,
                false,
                false
            )
        }

        if (lower.includes('f_cu') || lower.includes('top_cu')) {
            return GerberLayerRoleResolver.#metadata(
                'top-copper',
                'top',
                false,
                false,
                false
            )
        }

        if (lower.includes('b_cu') || lower.includes('bottom_cu')) {
            return GerberLayerRoleResolver.#metadata(
                'bottom-copper',
                'bottom',
                false,
                false,
                false
            )
        }

        if (lower.includes('f_mask')) {
            return GerberLayerRoleResolver.#metadata(
                'top-soldermask',
                'top',
                false,
                false,
                false
            )
        }

        if (lower.includes('b_mask')) {
            return GerberLayerRoleResolver.#metadata(
                'bottom-soldermask',
                'bottom',
                false,
                false,
                false
            )
        }

        if (lower.includes('f_silk') || lower.includes('f_silkscreen')) {
            return GerberLayerRoleResolver.#metadata(
                'top-silkscreen',
                'top',
                false,
                false,
                false
            )
        }

        if (lower.includes('b_silk') || lower.includes('b_silkscreen')) {
            return GerberLayerRoleResolver.#metadata(
                'bottom-silkscreen',
                'bottom',
                false,
                false,
                false
            )
        }

        if (extensionRole) {
            return GerberLayerRoleResolver.#metadata(
                extensionRole[0],
                extensionRole[1],
                extension === 'drl' || extension === 'xln',
                false,
                true
            )
        }

        return GerberLayerRoleResolver.#metadata(
            'fabrication-layer',
            'both',
            false,
            false,
            false
        )
    }

    /**
     * Returns true when one path has a Gerber or drill extension.
     * @param {string} fileName Source file name.
     * @returns {boolean}
     */
    static isFabricationFileName(fileName) {
        const lower = String(fileName || '').toLowerCase()
        return /\.(?:gbr|gtl|gbl|gto|gbo|gts|gbs|gtp|gbp|gko|gm1|drl|xln)$/u.test(
            lower
        )
    }

    /**
     * Returns true when one path is a ZIP archive.
     * @param {string} fileName Source file name.
     * @returns {boolean}
     */
    static isZipFileName(fileName) {
        return String(fileName || '')
            .toLowerCase()
            .endsWith('.zip')
    }

    /**
     * Builds resolved metadata.
     * @param {string} role Layer role.
     * @param {string} side Layer side.
     * @param {boolean} isDrill Whether this is a drill file.
     * @param {boolean} isDocumentation Whether this is documentation artwork.
     * @param {boolean} plated Whether drill hits are plated.
     * @returns {{ role: string, side: string, isDrill: boolean, isDocumentation: boolean, plated: boolean }}
     */
    static #metadata(role, side, isDrill, isDocumentation, plated) {
        return { role, side, isDrill, isDocumentation, plated }
    }

    /**
     * Returns one path's final segment.
     * @param {string} fileName Source file name.
     * @returns {string}
     */
    static #baseName(fileName) {
        const normalized = String(fileName || '').replace(/\\+/gu, '/')
        const parts = normalized.split('/')
        return parts[parts.length - 1] || normalized
    }

    /**
     * Returns true when a file name describes drill-map artwork.
     * @param {string} lower Lowercase base file name.
     * @returns {boolean}
     */
    static #isDrillMap(lower) {
        return lower.includes('drl_map') || lower.includes('drill_map')
    }

    /**
     * Returns true when source text appears to be Excellon drill data.
     * @param {string} text Source text.
     * @returns {boolean}
     */
    static #looksLikeExcellonDrill(text) {
        const sample = String(text || '').slice(0, 2048)
        return /^M48\b/imu.test(sample) && /\bT\d+.*?C[0-9.]+/imu.test(sample)
    }
}
