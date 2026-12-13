import type { MicrocosmosApi } from '../../app/preload.ts'

declare global {
  interface Window {
    microcosmos: MicrocosmosApi
  }
}
