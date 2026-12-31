import type { GameData, GameState, GameStateLogEntry } from "@gi-tcg/core";

export type ReplayMode = "local-ai" | "online" | "record" | "import";

export interface ReplayPlayer {
  who: 0 | 1;
  id?: number | string | null;
  name?: string;
}

export interface ReplayMeta {
  id: string;
  mode: ReplayMode;
  createdAt: string;
  version: string;
  players: ReplayPlayer[];
  winner: 0 | 1 | null;
  winnerKnown: boolean;
  rounds: number;
  steps: number;
  viewerWho: 0 | 1;
  roomId?: number;
  gameId?: number;
  sourceId?: string;
}

export interface ReplayRecord extends ReplayMeta {
  log: ReplayLogFile;
}

export interface ReplayLogEntryRaw {
  s: unknown;
  e?: readonly unknown[];
  r: boolean;
}

export interface ReplayMetaBlock {
  roomId?: number;
  startedAt?: string | null;
  endedAt?: string | null;
  players?: Array<{
    who: 0 | 1;
    id?: number | string | null;
    name?: string;
  } | null>;
}

/** Serialized game-state log as downloaded from the official server. */
export interface ReplayLogFile {
  v?: string;
  store: unknown[];
  log: ReplayLogEntryRaw[];
  gv?: string;
  profile?: {
    id?: string;
    [key: string]: unknown;
  };
  m?: ReplayMetaBlock;
  [key: string]: unknown;
}

export interface ReplayRound {
  round: number;
  start: number;
  end: number;
}

export interface ReplayParsed {
  log: ReplayLogFile;
  version: string;
  data: GameData;
  entries: GameStateLogEntry[];
  players: ReplayPlayer[];
  finalRound: number;
  winner: 0 | 1 | null;
  winnerKnown: boolean;
  rounds: ReplayRound[];
}

export interface ReplaySideChanges {
  who: 0 | 1;
  lines: string[];
}

export interface ReplayStep {
  index: number;
  round: number;
  phase: string;
  currentTurn: 0 | 1;
  actor: 0 | 1 | null;
  title: string;
  changes: ReplaySideChanges[];
  /** Whether the board has an actual visible state change in this step. */
  visible: boolean;
  state: GameState;
}

export interface SaveReplayOptions {
  mode: ReplayMode;
  viewerWho?: 0 | 1;
  winner?: 0 | 1 | null;
  winnerKnown?: boolean;
  createdAt?: string;
  roomId?: number;
  gameId?: number;
  sourceId?: string;
}
