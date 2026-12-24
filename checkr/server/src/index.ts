import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Chess, type Color as ChessColor, type Square } from 'chess.js';
import { Server } from 'socket.io';

type Color = 'white' | 'black';
type TimeControl = 'bullet' | 'blitz' | 'rapid';
type PieceCode = 'q' | 'r' | 'b' | 'n';
type GameStatus = 'waiting' | 'playing' | 'finished';
type FinishKind = 'checkmate' | 'stalemate' | 'draw' | 'resign' | 'timeout';
interface MoveInput { from: string; to: string; promotion?: PieceCode }
interface GameSnapshot {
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
  lastMove: [string, string] | null;
  lastMoveCapture: boolean;
  moveId: number;
  checkSquare: string | null;
  status: GameStatus;
  result: { kind: FinishKind; winner: Color | null } | null;
  playerCount: number;
  drawOfferBy: Color | null;
}
interface Game {
  id: string;
  chess: Chess;
  players: Partial<Record<Color, { key: string; socketId: string }>>;
  clocks: Record<Color, number>;
  initialMs: number;
  timeControl: TimeControl;
  incrementMs: number;
  lastTick: number;
  status: GameStatus;
  result: GameSnapshot['result'];
  drawOfferBy: Color | null;
  lastMove: [string, string] | null;
  lastMoveCapture: boolean;
  moveId: number;
}
interface CreateInput { playerKey: string; timeControl: TimeControl }
interface JoinInput { gameId: string; playerKey: string }
interface MoveEvent { gameId: string; playerKey: string; move: MoveInput }
interface ActionEvent { gameId: string; playerKey: string; action: 'resign' | 'draw-offer' | 'draw-accept' | 'draw-decline' }
interface TenchRequest {
  id: number;
  type: 'position' | 'apply' | 'search';
  fen: string;
  move?: string;
  depth?: number;
}
interface TenchResponse {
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
type CreateResult = { ok: true; gameId: string; color: Color; snapshot: GameSnapshot } | { ok: false; error: string };
type JoinResult = { ok: true; color: Color; snapshot: GameSnapshot } | { ok: false; error: string };
interface ClientToServerEvents {
  'tench:fallback': (request: TenchRequest, callback: (result: TenchResponse) => void) => void;
  'game:create': (input: CreateInput, callback: (result: CreateResult) => void) => void;
  'game:join': (input: JoinInput, callback: (result: JoinResult) => void) => void;
  'game:move': (input: MoveEvent) => void;
  'game:action': (input: ActionEvent) => void;
}
interface ServerToClientEvents {
  'game:state': (snapshot: GameSnapshot) => void;
  'game:clock': (update: { gameId: string; clocks: Record<Color, number>; clockUpdatedAt: number }) => void;
  'game:error': (message: string) => void;
}

const PORT = Number(process.env.PORT ?? 3001);
const controls: Record<TimeControl, { initialMs: number; incrementMs: number }> = {
  bullet: { initialMs: 60_000, incrementMs: 0 },
  blitz: { initialMs: 180_000, incrementMs: 2_000 },
  rapid: { initialMs: 600_000, incrementMs: 0 },
};
const games = new Map<string, Game>();
const httpServer = createServer();
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: process.env.CLIENT_ORIGIN?.split(',') ?? ['http://localhost:5173'],
    methods: ['GET', 'POST'],
  },
  pingInterval: 10_000,
  pingTimeout: 20_000,
});

function opposite(color: Color): Color {
  return color === 'white' ? 'black' : 'white';
}

function colorFor(game: Game, playerKey: string): Color | undefined {
  if (game.players.white?.key === playerKey) return 'white';
  if (game.players.black?.key === playerKey) return 'black';
  return undefined;
}

function updateClock(game: Game, now = Date.now()): boolean {
  if (game.status !== 'playing') return false;
  const color = game.chess.turn() === 'w' ? 'white' : 'black';
  game.clocks[color] = Math.max(0, game.clocks[color] - Math.max(0, now - game.lastTick));
  game.lastTick = now;
  if (game.clocks[color] === 0) {
    finish(game, 'timeout', opposite(color));
    return true;
  }
  return false;
}

function findKingSquare(game: Game, color: ChessColor): string | null {
  for (const row of game.chess.board()) {
    for (const piece of row) {
      if (piece?.type === 'k' && piece.color === color) return piece.square;
    }
  }
  return null;
}

function snapshot(game: Game, color: Color): GameSnapshot {
  const now = Date.now();
  const clocks = { ...game.clocks };
  if (game.status === 'playing') {
    const turn = game.chess.turn() === 'w' ? 'white' : 'black';
    clocks[turn] = Math.max(0, clocks[turn] - Math.max(0, now - game.lastTick));
  }

  const dests: Record<string, string[]> = {};
  const promotions: MoveInput[] = [];
  if (game.status === 'playing' && game.chess.turn() === (color === 'white' ? 'w' : 'b')) {
    for (const move of game.chess.moves({ verbose: true })) {
      const from = move.from;
      const to = move.to;
      if (!dests[from]) dests[from] = [];
      if (!dests[from].includes(to)) dests[from].push(to);
      if (move.promotion) promotions.push({ from, to, promotion: move.promotion as PieceCode });
    }
  }

  const checkedColor = game.chess.turn() === 'w' ? 'white' : 'black';
  return {
    gameId: game.id,
    fen: game.chess.fen(),
    color,
    turnColor: game.chess.turn() === 'w' ? 'white' : 'black',
    dests,
    promotions,
    clocks,
    initialMs: game.initialMs,
    clockUpdatedAt: now,
    timeControl: game.timeControl,
    incrementMs: game.incrementMs,
    history: game.chess.history(),
    lastMove: game.lastMove,
    lastMoveCapture: game.lastMoveCapture,
    moveId: game.moveId,
    checkSquare: game.chess.isCheck() ? findKingSquare(game, checkedColor === 'white' ? 'w' : 'b') : null,
    status: game.status,
    result: game.result,
    playerCount: Number(Boolean(game.players.white)) + Number(Boolean(game.players.black)),
    drawOfferBy: game.drawOfferBy,
  };
}

function broadcast(game: Game) {
  for (const color of ['white', 'black'] as const) {
    const player = game.players[color];
    if (player) io.to(player.socketId).emit('game:state', snapshot(game, color));
  }
}

function finish(game: Game, kind: FinishKind, winner: Color | null) {
  game.status = 'finished';
  game.result = { kind, winner };
  game.drawOfferBy = null;
}

function errorTo(socketId: string, message: string) {
  io.to(socketId).emit('game:error', message);
}

function tenchStatus(chess: Chess): NonNullable<TenchResponse['status']> {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isDraw()) return 'draw';
  return 'playing';
}

function uciMoves(chess: Chess): string[] {
  return chess.moves({ verbose: true }).map((move) => `${move.from}${move.to}${move.promotion ?? ''}`);
}

function tenchPosition(chess: Chess, id: number, move?: string): TenchResponse {
  let checkSquare: string | undefined;
  if (chess.isCheck()) {
    for (const row of chess.board()) {
      const king = row.find((piece) => piece?.type === 'k' && piece.color === chess.turn());
      if (king) checkSquare = king.square;
    }
  }
  return {
    id,
    type: 'position',
    fen: chess.fen(),
    legalMoves: uciMoves(chess),
    status: tenchStatus(chess),
    turnColor: chess.turn() === 'w' ? 'white' : 'black',
    checkSquare,
    move,
  };
}

function fallbackEvaluation(chess: Chess): number {
  if (chess.isCheckmate()) return -30_000;
  if (chess.isDraw()) return 0;
  const values: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  let score = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece) score += (piece.color === 'w' ? 1 : -1) * values[piece.type];
    }
  }
  return chess.turn() === 'w' ? score : -score;
}

function fallbackSearch(chess: Chess, depth: number, alpha: number, beta: number, ply: number): number {
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0 || chess.isDraw()) {
    return legalMoves.length === 0 && chess.isCheckmate() ? -30_000 + ply : 0;
  }
  if (depth <= 0) return fallbackEvaluation(chess);
  const values: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20_000 };
  legalMoves.sort((left, right) =>
    (values[right.captured ?? ''] ?? 0) * 16 + (right.promotion ? values[right.promotion] : 0)
    - (values[left.captured ?? ''] ?? 0) * 16 - (left.promotion ? values[left.promotion] : 0));
  let best = -Infinity;
  for (const move of legalMoves) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = -fallbackSearch(chess, depth - 1, -beta, -alpha, ply + 1);
    chess.undo();
    best = Math.max(best, score);
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  return best;
}

function fallbackBestMove(chess: Chess, depth: number): string {
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) return '0000';
  const boundedDepth = Number.isFinite(depth) ? Math.min(4, Math.max(1, Math.floor(depth))) : 1;
  let bestMove = legalMoves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  for (const move of legalMoves) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = -fallbackSearch(chess, boundedDepth - 1, -Infinity, -alpha, 1);
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    alpha = Math.max(alpha, score);
  }
  return `${bestMove.from}${bestMove.to}${bestMove.promotion ?? ''}`;
}

io.on('connection', (socket) => {
  socket.on('tench:fallback', (request, callback) => {
    if (typeof callback !== 'function') return;
    if (!request || typeof request.fen !== 'string' || request.fen.length > 256
      || !['position', 'apply', 'search'].includes(request.type)) {
      callback({ id: request?.id ?? 0, type: 'error', message: 'Tench yedek motor isteği geçersiz.' });
      return;
    }
    try {
      const chess = new Chess(request.fen);
      if (request.type === 'search') {
        callback({ id: request.id, type: 'bestmove', move: fallbackBestMove(chess, request.depth ?? 1) });
        return;
      }
      let appliedMove: string | undefined;
      if (request.type === 'apply') {
        if (!request.move || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(request.move)) {
          callback({ id: request.id, type: 'error', message: 'Tench hamle biçimi geçersiz.' });
          return;
        }
        const applied = chess.move({
          from: request.move.slice(0, 2) as Square,
          to: request.move.slice(2, 4) as Square,
          ...(request.move[4] ? { promotion: request.move[4] } : {}),
        });
        appliedMove = `${applied.from}${applied.to}${applied.promotion ?? ''}`;
      }
      callback(tenchPosition(chess, request.id, appliedMove));
    } catch (error) {
      callback({
        id: request.id,
        type: 'error',
        message: error instanceof Error ? error.message : 'Tench yedek motor isteği işlenemedi.',
      });
    }
  });

  socket.on('game:create', (input, callback) => {
    if (typeof callback !== 'function') return;
    if (!input || typeof input.playerKey !== 'string' || input.playerKey.length < 8 || input.playerKey.length > 128
      || !Object.hasOwn(controls, input.timeControl)) {
      callback({ ok: false, error: 'Oyun ayarları geçersiz.' });
      return;
    }
    const id = randomBytes(5).toString('hex');
    const control = controls[input.timeControl];
    const now = Date.now();
    const game: Game = {
      id,
      chess: new Chess(),
      players: { white: { key: input.playerKey, socketId: socket.id } },
      clocks: { white: control.initialMs, black: control.initialMs },
      initialMs: control.initialMs,
      timeControl: input.timeControl,
      incrementMs: control.incrementMs,
      lastTick: now,
      status: 'waiting',
      result: null,
      drawOfferBy: null,
      lastMove: null,
      lastMoveCapture: false,
      moveId: 0,
    };
    games.set(id, game);
    void socket.join(id);
    callback({ ok: true, gameId: id, color: 'white', snapshot: snapshot(game, 'white') });
  });

  socket.on('game:join', (input, callback) => {
    if (typeof callback !== 'function') return;
    if (!input || typeof input.gameId !== 'string' || !/^[a-f0-9]{10}$/.test(input.gameId)
      || typeof input.playerKey !== 'string' || input.playerKey.length < 8 || input.playerKey.length > 128) {
      callback({ ok: false, error: 'Oda bilgileri geçersiz.' });
      return;
    }
    const game = games.get(input.gameId);
    if (!game) {
      callback({ ok: false, error: 'Bu oyun bulunamadı veya sunucu yeniden başlatıldı.' });
      return;
    }
    let color = colorFor(game, input.playerKey);
    if (!color) {
      if (game.status !== 'waiting' || game.players.black) {
        callback({ ok: false, error: 'Bu oyun dolu veya başlamış.' });
        return;
      }
      color = 'black';
      game.players.black = { key: input.playerKey, socketId: socket.id };
      game.status = 'playing';
      game.lastTick = Date.now();
    } else {
      game.players[color] = { key: input.playerKey, socketId: socket.id };
      if (color === 'white' && game.status === 'waiting' && game.players.black) {
        game.status = 'playing';
        game.lastTick = Date.now();
      }
    }
    void socket.join(game.id);
    broadcast(game);
    callback({ ok: true, color, snapshot: snapshot(game, color) });
  });

  socket.on('game:move', (payload) => {
    if (!payload || typeof payload.gameId !== 'string' || typeof payload.playerKey !== 'string') {
      errorTo(socket.id, 'Hamle isteği geçersiz.');
      return;
    }
    const { gameId, playerKey, move } = payload;
    const game = games.get(gameId);
    if (!game) return errorTo(socket.id, 'Oyun bulunamadı.');
    const color = colorFor(game, playerKey);
    if (!color || game.players[color]?.socketId !== socket.id) return errorTo(socket.id, 'Bu oyun için oyuncu yetkiniz yok.');
    const rejectMove = (message: string) => {
      errorTo(socket.id, message);
      io.to(socket.id).emit('game:state', snapshot(game, color));
    };
    if (game.status !== 'playing') return rejectMove('Bu oyun şu anda hamle kabul etmiyor.');
    if (updateClock(game)) {
      broadcast(game);
      return;
    }
    if ((game.chess.turn() === 'w' ? 'white' : 'black') !== color) return rejectMove('Sıra sizde değil.');
    if (!move || typeof move.from !== 'string' || typeof move.to !== 'string' || !/^[a-h][1-8]$/.test(move.from) || !/^[a-h][1-8]$/.test(move.to)) {
      return rejectMove('Hamle biçimi geçersiz.');
    }
    if (move.promotion !== undefined && !['q', 'r', 'b', 'n'].includes(move.promotion)) return rejectMove('Terfi taşı geçersiz.');
    try {
      const applied = game.chess.move({
        from: move.from as Square,
        to: move.to as Square,
        ...(move.promotion ? { promotion: move.promotion } : {}),
      });
      if (!applied) return rejectMove('Bu hamle yasal değil.');
      game.clocks[color] += game.incrementMs;
      game.lastTick = Date.now();
      game.lastMove = [applied.from, applied.to];
      game.lastMoveCapture = applied.captured !== undefined;
      game.moveId += 1;
      game.drawOfferBy = null;

      if (game.chess.isCheckmate()) finish(game, 'checkmate', opposite(color));
      else if (game.chess.isStalemate()) finish(game, 'stalemate', null);
      else if (game.chess.isDraw()) finish(game, 'draw', null);
      broadcast(game);
    } catch (error) {
      if (error instanceof Error) rejectMove(error.message);
      else rejectMove('Hamle sunucuda doğrulanamadı.');
    }
  });

  socket.on('game:action', (payload) => {
    if (!payload || typeof payload.gameId !== 'string' || typeof payload.playerKey !== 'string'
      || !['resign', 'draw-offer', 'draw-accept', 'draw-decline'].includes(payload.action)) {
      errorTo(socket.id, 'Oyun işlemi geçersiz.');
      return;
    }
    const { gameId, playerKey, action } = payload;
    const game = games.get(gameId);
    if (!game) return errorTo(socket.id, 'Oyun bulunamadı.');
    const color = colorFor(game, playerKey);
    if (!color || game.players[color]?.socketId !== socket.id) return errorTo(socket.id, 'Bu oyun için oyuncu yetkiniz yok.');
    if (game.status !== 'playing') return errorTo(socket.id, 'Bu oyun şu anda işlem kabul etmiyor.');
    if (updateClock(game)) {
      broadcast(game);
      return;
    }
    if (action === 'resign') {
      finish(game, 'resign', opposite(color));
    } else if (action === 'draw-offer') {
      if (game.drawOfferBy === color) return errorTo(socket.id, 'Beraberlik teklifiniz zaten gönderildi.');
      game.drawOfferBy = color;
    } else if (action === 'draw-accept') {
      if (game.drawOfferBy !== opposite(color)) return errorTo(socket.id, 'Kabul edilecek bir beraberlik teklifi yok.');
      finish(game, 'draw', null);
    } else if (action === 'draw-decline') {
      if (game.drawOfferBy !== opposite(color)) return errorTo(socket.id, 'Reddedilecek bir beraberlik teklifi yok.');
      game.drawOfferBy = null;
    } else {
      return errorTo(socket.id, 'Oyun işlemi geçersiz.');
    }
    broadcast(game);
  });
});

let clockBroadcastTicks = 0;
setInterval(() => {
  const now = Date.now();
  for (const game of games.values()) {
    if (updateClock(game, now)) {
      broadcast(game);
      continue;
    }
    if (game.status !== 'playing' || clockBroadcastTicks % 5 !== 0) continue;
    const update = { gameId: game.id, clocks: { ...game.clocks }, clockUpdatedAt: now };
    for (const player of Object.values(game.players)) {
      if (player) io.to(player.socketId).emit('game:clock', update);
    }
  }
  clockBroadcastTicks += 1;
}, 100);

httpServer.listen(PORT, () => {
  console.log(`Checkr game server listening on http://localhost:${PORT}`);
});
