import type { RngState } from './rng.ts'
import type { Plant } from '../world/plants.ts'
import type { Weather } from '../world/weather.ts'
import type { Entity, Harvest } from '../entities/types.ts'
import type { Mind } from '../cognition/types.ts'
import type { Animal, Attack } from '../world/fauna.ts'
import type { SocialSection } from '../social/types.ts'

/**
 * Estado completo de um universo. Tudo que é necessário para retomar a
 * simulação exatamente de onde parou cabe aqui, e é isso que vai no snapshot.
 *
 * Cada seção tem um motor dono (ARCHITECTURE §3): só ele escreve nela.
 */

export type UniverseKind = 'canonical' | 'laboratory'

export interface UniverseMeta {
  id: string
  name: string
  seed: string
  engineVersion: string
  kind: UniverseKind
  /** Hora real (ms) da criação. */
  createdAtReal: number
  /** Versão do gerador de terreno com que o universo nasceu (ausente = 1). */
  terrainVersion?: number
}

/** Dono: WORLD ENGINE */
export interface WorldSection {
  environment: {
    /** 0 = noite fechada, 1 = sol a pino. */
    light: number
    isDaylight: boolean
  }
  weather: Weather
  /** Plantas e seus frutos. O terreno não fica aqui: é derivado da semente (world/terrain.ts). */
  plants: Plant[]
  /** Último registro de colheita já aplicado às plantas (ver EntitiesSection.harvests). */
  harvestCursor: number
  /** Fauna: animais com comportamento simples por regras (fase "fauna" do WORLD). */
  animals: Animal[]
  /** Ataques que o ENTITY ENGINE ainda vai aplicar aos corpos. */
  attacks: Attack[]
  nextAttackSeq: number
}

/** Dono: ENTITY ENGINE. Corpos, posições, percepção e execução de ações. */
export interface EntitiesSection {
  byId: Record<string, Entity>
  /**
   * Frutos colhidos que o WORLD ENGINE ainda vai descontar das plantas.
   * Assim cada motor escreve só no que é seu, sem colheita em dobro.
   */
  harvests: Harvest[]
  nextHarvestSeq: number
  /** Último ataque (WorldSection.attacks) já aplicado aos corpos. */
  attackCursor: number
}

/** Dono: COGNITIVE ENGINE. Memória, crenças, emoções, objetivos. */
export interface MindsSection {
  byId: Record<string, Mind>
}

export interface UniverseState {
  meta: UniverseMeta
  /** Ticks já simulados. O tempo atual do universo é timeOf(tick). */
  tick: number
  /** Próximo número de evento. */
  seqCursor: number
  rng: Record<string, RngState>
  world: WorldSection
  entities: EntitiesSection
  minds: MindsSection
  /** Dono: SOCIAL ENGINE. Relações, vocabulários e trocas. */
  social: SocialSection
}

export type SectionName = 'world' | 'entities' | 'minds' | 'social'

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T
