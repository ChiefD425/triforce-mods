export type Usage = { input: number; output: number; thinking: number; cacheRead: number }

export type ChangedFile = { path: string; add: number; del: number }
export type RunEvent = { seq: number; atMs: number; key: string; kind: string; attempt: number; text: string }

export type SwarmMember = { name: string; role: string; phase: string; model: string; killed: boolean }
export type SwarmPost = { seq: number; agent: string; text: string }
export type SwarmView = {
  id: string
  title: string
  goal: string
  members: SwarmMember[]
  threads: { title: string; tasks: string[] }[]
  boardTotal: number
  board: SwarmPost[]
}

export type TaskView = {
  key: string
  taskdir: string
  engine: string
  model: string
  status: string
  attempts: number
  elapsedS: number
  timeoutS: number
  verdict: string
  failNote: string
  tokens: number
  usage: Usage
  title?: string
  owns?: string[]
  group?: string
  phase?: string
  attemptElapsedS?: number
  /** Epoch ms of the first attempt's start and the task's end; 0 when the runner recorded none. */
  startedAtMs?: number
  endedAtMs?: number
  log?: string
  files?: ChangedFile[]
  filesTotal?: number
  checkOutput?: string[]
  mode?: string
  swarm?: SwarmView
}

export type RunView = {
  runId: string
  runName: string
  session?: string
  state: string
  startedAt: string
  elapsedS: number
  pass: number
  fail: number
  isFinished: boolean
  isStale: boolean
  tasks: TaskView[]
  tokens: number
  usage: Usage
  events?: RunEvent[]
  /** When the run file was last written; a live runner writes every 20 s. */
  updatedAtMs?: number
}

export type DirectCall = {
  id: string
  state: 'live' | 'done' | 'fail' | 'lost'
  head: string
  model: string
  cwd: string
  elapsedS: number
  inputTokens: number
  outputTokens: number
  startedAtMs?: number
}

export type SubagentView = {
  key: string
  agentId: string
  description: string
  type: string
  model: string
  background: boolean
  status: 'running' | 'completed' | 'failed' | 'killed'
  startedAtMs: number
  endedAtMs: number
  tokens: number
  input: number
  output: number
  cacheRead: number
  toolUses: number
  /** Reasoning effort of the subagent's latest model request, as text: 'low', 'high', '8000'. */
  effort?: string
  /** Tool calls the subagent has made so far, counted live. */
  steps?: number
  /** Plain words for the subagent's latest tool call, e.g. 'Reading register.tsx'. '' once finished. */
  now?: string
  /** Total of the subagent's latest model request (context plus reply): the Agent tool's own measure. */
  liveTokens?: number
  /** Colour index 0-7 for the subagent's card and crab, picked when its row is made. */
  hue?: number
  /** Plain words for the subagent's last 4 tool calls, oldest first; the last one is `now`. */
  recent?: string[]
  /** When the subagent last started a tool call or finished a model request. */
  lastAtMs?: number
}

export type MainTurn = {
  turnId: string
  prompt: string
  model: string
  tokens: number
  startedAtMs: number
  endedAtMs: number
  status: 'running' | 'done' | 'failed'
}

declare module 'claude-code' {
  interface PluginState {
    'cerebro-panel': {
      autoOpenedFor: string
      poll: {
        at: number
        files: number
        error: string
        runsDir?: string
      }
      subagentsVersion: number
      quotaVersion: number
      planVersion: number
      view: { tab: string; sel: string; open: string[]; seen: string[] }
    }
  }
}


