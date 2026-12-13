import type { PerceptibleFeatures, SpeciesId } from '../world/plants.ts'
import type { AnimalSpecies } from '../world/fauna.ts'

/**
 * Traços de personalidade (GENESIS §3). Valores 0–1. São condições iniciais:
 * modulam outros sistemas e podem derivar lentamente com a experiência.
 */
export interface Traits {
  curiosity: number
  exploration: number
  observation: number
  planning: number
  sociability: number
  learning: number
}

/** Corpo. Todos os valores 0–1, exceto quando indicado. */
export interface Body {
  /** 0 saciado, 1 faminto. */
  hunger: number
  /** 0 hidratado, 1 sedento. */
  thirst: number
  /** 1 descansado, 0 exausto. */
  energy: number
  /** 1 saudável, 0 morte. */
  health: number
  /** Carga tóxica no organismo (≥ 0; decai com o tempo). */
  toxins: number
  /** Molhado pela chuva ou pela água (esfria). */
  wetness: number
  /** Estresse de frio acumulado. */
  cold: number
  /** Dor física recente (ferimentos, mal-estar). */
  pain: number
  /** Velocidade-base em células por tick. */
  speed: number
}

export type ActionKind = 'idle' | 'move' | 'eat' | 'drink' | 'sleep' | 'rest' | 'look' | 'gesture' | 'vocalize'

export interface Intention {
  action: ActionKind
  /** Célula alvo para mover, ou planta para comer. */
  x?: number
  y?: number
  plantId?: number
  /** Caminho já planejado (células), do próximo passo até o alvo. */
  path?: [number, number][]
  /** Para gestos e sons (G4). */
  signal?: string
  targetEntity?: string
}

/** Resultado de uma ação, lido pela mente no tick seguinte para aprender. */
export type Outcome =
  | {
      kind: 'ate'
      tick: number
      plantId: number
      species: SpeciesId
      features: PerceptibleFeatures
      hungerBefore: number
      hungerAfter: number
      thirstBefore: number
      thirstAfter: number
      /** Saciedade sentida (o estômago informa quanto encheu, mesmo sem fome). */
      satiety: number
      quench: number
    }
  | { kind: 'ate-nothing'; tick: number; plantId: number }
  | { kind: 'drank'; tick: number; x: number; y: number; thirstBefore: number; thirstAfter: number }
  | { kind: 'drink-failed'; tick: number; x: number; y: number }
  | { kind: 'arrived'; tick: number; x: number; y: number }
  | { kind: 'blocked'; tick: number; x: number; y: number }
  | { kind: 'woke'; tick: number }
  /** Ferido por um animal. `look` é a aparência de quem atacou. */
  | { kind: 'attacked'; tick: number; animalId: number; look: string; damage: number; x: number; y: number }

/** O que o habitante percebe neste tick. Só isto chega à mente. */
export interface Percepts {
  tick: number
  radius: number
  plants: PerceivedPlant[]
  /** Células de água visíveis (amostra das mais próximas). */
  water: [number, number][]
  /** Novas células vistas neste tick (para o mapa mental). */
  newlySeen: number[]
  agents: PerceivedAgent[]
  /** Sensações do corpo (interocepção). */
  feel: {
    hunger: number
    thirst: number
    tiredness: number
    pain: number
    nausea: number
    cold: number
    wet: number
  }
  dark: boolean
  raining: boolean
  /** Temperatura sentida na pele (°C). */
  feltTemperature: number
  biome: number
}

export interface PerceivedPlant {
  id: number
  x: number
  y: number
  species: SpeciesId
  features: PerceptibleFeatures
  fruits: number
  distance: number
}

export interface PerceivedAgent {
  /** "E002" para habitantes, "animal:7" para animais. */
  id: string
  x: number
  y: number
  distance: number
  kind: 'humanoid' | 'animal'
  /** Aparência ("humanoid" ou "creature:large|brown|quadruped"). */
  look: string
  /** Ação visível (para observação e imitação). */
  action: ActionKind | 'graze' | 'flee' | 'threat' | 'attack' | 'wander'
  plantId?: number
  /** Gesto ou som visível neste tick. */
  signal?: string
  targetEntity?: string
  alive: boolean
  asleep: boolean
  /** Sinais visíveis no corpo do outro: náusea, ferimento. */
  looksSick: boolean
  looksHurt: boolean
}

export interface Entity {
  id: string
  /** Rótulo do criador. O habitante não sabe que se chama assim. */
  name: string
  kind: 'humanoid'
  bornTick: number
  alive: boolean
  diedTick?: number
  causeOfDeath?: string
  x: number
  y: number
  /** Direção em que olha (radianos), para visualização. */
  facing: number
  traits: Traits
  body: Body
  /** Ação em execução, decidida pela mente. */
  action: Intention
  /** Ticks restantes da ação atual (comer, beber, dormir…). */
  busy: number
  asleep: boolean
  percepts?: Percepts
  outcomes: Outcome[]
  /** Distância percorrida (células), para métricas. */
  traveled: number
  /** Fôlego acumulado para atravessar terreno difícil (custo que sobra entre ticks). */
  stride: number
}

export interface Harvest {
  seq: number
  plantId: number
  by: string
  tick: number
}
