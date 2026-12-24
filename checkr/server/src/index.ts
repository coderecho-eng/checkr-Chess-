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
type CreateResult = { ok: true; gameId: string; color: Color; snapshot: GameSnapshot } | { ok: false; error: string };
type JoinResult = { ok: true; color: Color; snapshot: GameSnapshot } | { ok: false; error: string };
interface ClientToServerEvents {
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

const PORT = Number(process.env.PORT ?? 3000);
const controls: Record<TimeControl, { initialMs: number; incrementMs: number }> = {
  bullet: { initialMs: 60_000, incrementMs: 0 },
  blitz: { initialMs: 180_000, incrementMs: 2_000 },
  rapid: { initialMs: 600_000, incrementMs: 0 },
};
const games = new Map<string, Game>();
const httpServer = createServer();
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: '*',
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

io.on('connection', (socket) => {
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
