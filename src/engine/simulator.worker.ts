import { run } from './run'
import type { WorkerRequest, WorkerResponse } from '../types'

self.onmessage = ({ data: { graph, settings, key } }: MessageEvent<WorkerRequest>) => {
  let reply: WorkerResponse
  try {
    reply = { trace: run(graph, settings), key }
  } catch (err) {
    reply = { key, error: err instanceof Error ? err.message : 'Simulation failed' }
  }
  self.postMessage(reply)
}
