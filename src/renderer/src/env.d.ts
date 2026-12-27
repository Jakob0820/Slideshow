/// <reference types="vite/client" />
import type { DiashowApi } from '../../shared/types'

declare global {
  interface Window {
    api: DiashowApi
  }
}
