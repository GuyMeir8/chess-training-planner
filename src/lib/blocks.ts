import type { Block } from '../core/types'

export const totalMinutes = (blocks: Block[]) => blocks.reduce((sum, b) => sum + (b.minutes || 0), 0)
