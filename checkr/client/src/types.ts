import type { Key } from '@lichess-org/chessground/types';

export type Color = 'white' | 'black';
export type TimeControl = 'bullet' | 'blitz' | 'rapid';

export interface MoveInput {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

export interface GameSnapshot {
  gameId: string;
  fen: string;
  color: Color;
  turnColor: Color;
  dests: Record<string, string[]>;
  promotions: MoveInput[];
  clocks: Record<Color, number>;
  initialMs: number;
  clockUpdatedAt: number;
  timeControl: TimeControl;
  incrementMs: number;
  history: string[];
  lastMove: [Key, Key] | null;
  lastMoveCapture: boolean;
  moveId: number;
  checkSquare: string | null;
  status: 'waiting' | 'playing' | 'finished';
  result: {
    kind: 'checkmate' | 'stalemate' | 'draw' | 'resign' | 'timeout';
    winner: Color | null;
  } | null;
  playerCount: number;
  drawOfferBy: Color | null;
}

export interface TenchRequest {
  id: number;
  type: 'position' | 'apply' | 'search';
  fen: string;
  move?: string;
  depth?: number;
}

export interface TenchResponse {
  id: number;
  type: 'position' | 'bestmove' | 'error';
  fen?: string;
  legalMoves?: string[];
  status?: 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'invalid';
  turnColor?: Color;
  checkSquare?: string;
  move?: string;
  message?: string;
}

export type CreateResult =
  | { ok: true; gameId: string; color: Color; snapshot: GameSnapshot }
  | { ok: false; error: string };

export type JoinResult =
  | { ok: true; color: Color; snapshot: GameSnapshot }
  | { ok: false; error: string };

export interface ServerToClientEvents {
  'game:state': (snapshot: GameSnapshot) => void;
  'game:clock': (update: { gameId: string; clocks: Record<Color, number>; clockUpdatedAt: number }) => void;
  'game:error': (message: string) => void;
}

export interface ClientToServerEvents {
  'tench:fallback': (request: TenchRequest, callback: (result: TenchResponse) => void) => void;
  'game:create': (
    input: { playerKey: string; timeControl: TimeControl },
    callback: (result: CreateResult) => void,
  ) => void;
  'game:join': (
    input: { gameId: string; playerKey: string },
    callback: (result: JoinResult) => void,
  ) => void;
  'game:move': (input: { gameId: string; playerKey: string; move: MoveInput }) => void;
  'game:action': (
    input: {
      gameId: string;
      playerKey: string;
      action: 'resign' | 'draw-offer' | 'draw-accept' | 'draw-decline';
    },
  ) => void;
}
