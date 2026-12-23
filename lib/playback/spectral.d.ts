declare module 'spectral.js' {
  export class Color {
    constructor(hex: string)
    readonly sRGB: [number, number, number]
  }
  export function mix(...paints: [Color, number][]): Color
}
