import { Chess, type Move } from 'chess.js';

type TenchStatus = 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'invalid';
type PieceRole = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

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
  status?: TenchStatus;
  turnColor?: 'white' | 'black';
  checkSquare?: string;
  move?: string;
  message?: string;
}

interface TenchWorkerScope {
  onmessage: ((event: MessageEvent<TenchRequest>) => void) | null;
  postMessage(message: TenchResponse): void;
}

interface TranspositionEntry {
  depth: number;
  score: number;
  bound: 'exact' | 'lower' | 'upper';
  bestMove: string;
}

const VALUES: Record<PieceRole, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20_000,
};
const MATE = 30_000;
const MAX_QUIESCENCE_PLY = 12;
const workerScope = self as unknown as TenchWorkerScope;
const transpositionTable = new Map<string, TranspositionEntry>();

function centerDistance(file: number, rank: number): number {
  return Math.abs(file * 2 - 7) + Math.abs(rank * 2 - 7);
}

function pieceSquareBonus(role: PieceRole, file: number, rank: number, endgame: boolean): number {
  const center = centerDistance(file, rank);
  switch (role) {
    case 'p':
      return rank * 7 + (file === 3 || file === 4 ? 5 : 0);
    case 'n':
      return 28 - center * 4;
    case 'b':
      return 20 - center * 2 + rank;
    case 'r':
      return rank === 6 ? 20 : rank * 2;
    case 'q':
      return 12 - center;
    case 'k':
      return endgame ? 24 - center * 5 : rank < 2 ? -Math.abs(file * 2 - 7) * 2 : -center * 2;
  }
}

function evaluate(chess: Chess): number {
  let material = 0;
  let nonPawnMaterial = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (piece && piece.type !== 'p' && piece.type !== 'k') nonPawnMaterial += VALUES[piece.type];
    }
  }
  const endgame = nonPawnMaterial <= 2_600;
  const board = chess.board();
  for (let rowIndex = 0; rowIndex < 8; rowIndex += 1) {
    for (let file = 0; file < 8; file += 1) {
      const piece = board[rowIndex][file];
      if (!piece) continue;
      const rankFromSide = piece.color === 'w' ? 7 - rowIndex : rowIndex;
      const value = VALUES[piece.type] + pieceSquareBonus(piece.type, file, rankFromSide, endgame);
      material += piece.color === 'w' ? value : -value;
    }
  }
  return chess.turn() === 'w' ? material : -material;
}

function moveOrderScore(move: Move): number {
  const victim = move.captured ? VALUES[move.captured] : move.isEnPassant() ? VALUES.p : 0;
  const attacker = VALUES[move.piece];
  const promotion = move.promotion ? VALUES[move.promotion] + 800 : 0;
  return (victim ? victim * 16 - attacker : 0) + promotion;
}

function moveUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

function orderedMoves(chess: Chess, capturesOnly = false, preferredMove = ''): Move[] {
  const moves = chess.moves({ verbose: true });
  return moves
    .filter((move) => !capturesOnly || move.isCapture() || move.isPromotion())
    .sort((left, right) => {
      const leftUci = moveUci(left);
      const rightUci = moveUci(right);
      if (leftUci === preferredMove) return -1;
      if (rightUci === preferredMove) return 1;
      return moveOrderScore(right) - moveOrderScore(left);
    });
}

function quiescence(chess: Chess, alpha: number, beta: number, ply: number): number {
  if (chess.isDraw()) return 0;
  const inCheck = chess.isCheck();
  if (!inCheck) {
    const standPat = evaluate(chess);
    if (standPat >= beta) return beta;
    alpha = Math.max(alpha, standPat);
  }
  if (ply >= MAX_QUIESCENCE_PLY) return evaluate(chess);

  const moves = orderedMoves(chess, !inCheck);
  if (moves.length === 0) return inCheck ? -MATE + ply : chess.isCheckmate() ? -MATE + ply : alpha;
  for (const move of moves) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = -quiescence(chess, -beta, -alpha, ply + 1);
    chess.undo();
    if (score >= beta) return beta;
    alpha = Math.max(alpha, score);
  }
  return alpha;
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number, ply: number): number {
  if (chess.isDraw()) return 0;
  if (depth <= 0) return quiescence(chess, alpha, beta, 0);

  const originalAlpha = alpha;
  const originalBeta = beta;
  const hash = chess.hash();
  const cached = transpositionTable.get(hash);
  if (cached && cached.depth >= depth) {
    if (cached.bound === 'exact') return cached.score;
    if (cached.bound === 'lower') alpha = Math.max(alpha, cached.score);
    else beta = Math.min(beta, cached.score);
    if (alpha >= beta) return cached.score;
  }

  const moves = orderedMoves(chess, false, cached?.bestMove);
  if (moves.length === 0) return chess.isCheck() ? -MATE + ply : 0;
  let best = -Infinity;
  let bestUci = '';
  for (const move of moves) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = -negamax(chess, depth - 1, -beta, -alpha, ply + 1);
    chess.undo();
    if (score > best) {
      best = score;
      bestUci = moveUci(move);
    }
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  transpositionTable.set(hash, {
    depth,
    score: best,
    bound: best <= originalAlpha ? 'upper' : best >= originalBeta ? 'lower' : 'exact',
    bestMove: bestUci,
  });
  return best;
}

function bestMove(chess: Chess, requestedDepth: number): string {
  transpositionTable.clear();
  const moves = orderedMoves(chess);
  if (moves.length === 0) return '0000';
  const depth = Number.isFinite(requestedDepth) ? Math.min(4, Math.max(1, Math.floor(requestedDepth))) : 1;
  let best = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  for (const move of moves) {
    chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = -negamax(chess, depth - 1, -Infinity, -alpha, 1);
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
    alpha = Math.max(alpha, score);
  }
  return moveUci(best);
}

function status(chess: Chess): TenchStatus {
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isDraw()) return 'draw';
  return 'playing';
}

function checkSquare(chess: Chess): string | undefined {
  if (!chess.isCheck()) return undefined;
  for (const row of chess.board()) {
    const king = row.find((piece) => piece?.type === 'k' && piece.color === chess.turn());
    if (king) return king.square;
  }
  return undefined;
}

function positionResponse(chess: Chess, id: number, move?: string): TenchResponse {
  return {
    id,
    type: 'position',
    fen: chess.fen(),
    legalMoves: chess.moves({ verbose: true }).map((legal) => `${legal.from}${legal.to}${legal.promotion ?? ''}`),
    status: status(chess),
    turnColor: chess.turn() === 'w' ? 'white' : 'black',
    checkSquare: checkSquare(chess),
    move,
  };
}

workerScope.onmessage = ({ data }) => {
  try {
    const chess = new Chess(data.fen);
    if (data.type === 'position') {
      workerScope.postMessage({ ...positionResponse(chess, data.id), move: undefined });
      return;
    }
    if (data.type === 'search') {
      workerScope.postMessage({ id: data.id, type: 'bestmove', move: bestMove(chess, data.depth ?? 1) });
      return;
    }
    if (!data.move || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(data.move)) {
      throw new Error('Tench hamle biçimi geçersiz.');
    }
    const applied = chess.move({
      from: data.move.slice(0, 2),
      to: data.move.slice(2, 4),
      ...(data.move[4] ? { promotion: data.move[4] } : {}),
    });
    const uci = `${applied.from}${applied.to}${applied.promotion ?? ''}`;
    workerScope.postMessage(positionResponse(chess, data.id, uci));
  } catch (error) {
    workerScope.postMessage({
      id: data.id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Tench worker işlemi başarısız oldu.',
    });
  }
};
