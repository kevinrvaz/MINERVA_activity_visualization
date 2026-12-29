export function pageStart(index: number, count: number, step: number) {
  return Math.max(0, Math.floor(Math.min(index, count - 1) / step) * step)
}
