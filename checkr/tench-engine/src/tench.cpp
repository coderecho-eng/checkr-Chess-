#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <sstream>
#include <string>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/bind.h>
#endif

namespace {

constexpr char START_FEN[] = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
constexpr int INF = 32000;
constexpr int MATE_SCORE = 30000;
constexpr int MAX_PLY = 80;
constexpr int WHITE_KING_SIDE = 1;
constexpr int WHITE_QUEEN_SIDE = 2;
constexpr int BLACK_KING_SIDE = 4;
constexpr int BLACK_QUEEN_SIDE = 8;
constexpr std::array<int, 8> KNIGHT_OFFSETS = {33, 31, 18, 14, -14, -18, -31, -33};
constexpr std::array<int, 8> KING_OFFSETS = {1, -1, 16, -16, 15, 17, -15, -17};
constexpr std::array<int, 4> BISHOP_OFFSETS = {15, 17, -15, -17};
constexpr std::array<int, 4> ROOK_OFFSETS = {1, -1, 16, -16};

struct Position {
  std::array<char, 128> board{};
  bool whiteToMove = true;
  int castling = 0;
  int enPassant = -1;
  int halfmove = 0;
  int fullmove = 1;
  int whiteKing = -1;
  int blackKing = -1;
};

struct Move {
  int from = -1;
  int to = -1;
  char promotion = 0;
  bool enPassant = false;
  bool castle = false;
};

constexpr int absolute(int value) {
  return value < 0 ? -value : value;
}

constexpr int maximum(int left, int right) {
  return left > right ? left : right;
}

constexpr std::array<std::array<int, 64>, 6> makePieceSquareTables() {
  std::array<std::array<int, 64>, 6> tables{};
  for (int rank = 0; rank < 8; ++rank) {
    for (int file = 0; file < 8; ++file) {
      const int index = rank * 8 + file;
      const int centerDistance = absolute(file * 2 - 7) + absolute(rank * 2 - 7);
      tables[0][index] = rank * 7 + ((file == 3 || file == 4) ? 5 : 0);
      tables[1][index] = 28 - centerDistance * 4;
      tables[2][index] = 20 - centerDistance * 2 + rank;
      tables[3][index] = rank == 6 ? 20 : rank * 2;
      tables[4][index] = 12 - centerDistance;
      tables[5][index] = rank < 2 ? -absolute(file * 2 - 7) * 2 : 24 - centerDistance * 5;
    }
  }
  return tables;
}

constexpr auto PIECE_SQUARE_TABLES = makePieceSquareTables();

bool onBoard(int square) {
  return square >= 0 && square < 128 && (square & 0x88) == 0;
}

bool isWhitePiece(char piece) {
  return piece >= 'A' && piece <= 'Z';
}

char lowerPiece(char piece) {
  return static_cast<char>(std::tolower(static_cast<unsigned char>(piece)));
}

int pieceIndex(char piece) {
  switch (lowerPiece(piece)) {
    case 'p': return 0;
    case 'n': return 1;
    case 'b': return 2;
    case 'r': return 3;
    case 'q': return 4;
    case 'k': return 5;
    default: return -1;
  }
}

int pieceValue(char piece) {
  switch (lowerPiece(piece)) {
    case 'p': return 100;
    case 'n': return 320;
    case 'b': return 330;
    case 'r': return 500;
    case 'q': return 900;
    case 'k': return 20000;
    default: return 0;
  }
}

int squareFromString(const std::string& square) {
  if (square.size() != 2 || square[0] < 'a' || square[0] > 'h' || square[1] < '1' || square[1] > '8') {
    return -1;
  }
  return (square[1] - '1') * 16 + square[0] - 'a';
}

bool parseNonnegativeInteger(const std::string& token, int& value) {
  if (token.empty()) return false;
  int parsed = 0;
  for (char digit : token) {
    if (digit < '0' || digit > '9') return false;
    const int number = digit - '0';
    if (parsed > (std::numeric_limits<int>::max() - number) / 10) return false;
    parsed = parsed * 10 + number;
  }
  value = parsed;
  return true;
}

std::string squareToString(int square) {
  if (!onBoard(square)) return {};
  return std::string{static_cast<char>('a' + (square & 7)), static_cast<char>('1' + (square >> 4))};
}

bool parseFen(const std::string& fen, Position& position) {
  Position parsed;
  std::istringstream input(fen);
  std::string placement;
  std::string activeColor;
  std::string castling;
  std::string ep;
  if (!(input >> placement >> activeColor >> castling >> ep)) return false;

  int rank = 7;
  int file = 0;
  int whiteKings = 0;
  int blackKings = 0;
  for (char token : placement) {
    if (token == '/') {
      if (file != 8 || rank == 0) return false;
      --rank;
      file = 0;
    } else if (token >= '1' && token <= '8') {
      file += token - '0';
      if (file > 8) return false;
    } else if (pieceIndex(token) >= 0) {
      if (file >= 8) return false;
      const int square = rank * 16 + file++;
      parsed.board[square] = token;
      if (token == 'K') {
        parsed.whiteKing = square;
        ++whiteKings;
      } else if (token == 'k') {
        parsed.blackKing = square;
        ++blackKings;
      }
    } else {
      return false;
    }
  }
  if (rank != 0 || file != 8 || whiteKings != 1 || blackKings != 1) return false;
  if (activeColor != "w" && activeColor != "b") return false;
  parsed.whiteToMove = activeColor == "w";
  if (castling != "-") {
    for (char right : castling) {
      if (right == 'K') parsed.castling |= WHITE_KING_SIDE;
      else if (right == 'Q') parsed.castling |= WHITE_QUEEN_SIDE;
      else if (right == 'k') parsed.castling |= BLACK_KING_SIDE;
      else if (right == 'q') parsed.castling |= BLACK_QUEEN_SIDE;
      else return false;
    }
  }
  parsed.enPassant = ep == "-" ? -1 : squareFromString(ep);
  if (ep != "-" && parsed.enPassant < 0) return false;

  std::string halfmove;
  std::string fullmove;
  if (input >> halfmove) {
    if (!parseNonnegativeInteger(halfmove, parsed.halfmove) || !(input >> fullmove)
        || !parseNonnegativeInteger(fullmove, parsed.fullmove)) return false;
    parsed.fullmove = std::max(1, parsed.fullmove);
  }
  position = parsed;
  return true;
}

std::string toFen(const Position& position) {
  std::ostringstream output;
  for (int rank = 7; rank >= 0; --rank) {
    int empty = 0;
    for (int file = 0; file < 8; ++file) {
      const char piece = position.board[rank * 16 + file];
      if (piece == 0) {
        ++empty;
      } else {
        if (empty != 0) output << empty;
        output << piece;
        empty = 0;
      }
    }
    if (empty != 0) output << empty;
    if (rank != 0) output << '/';
  }
  output << (position.whiteToMove ? " w " : " b ");
  if (position.castling == 0) output << '-';
  else {
    if (position.castling & WHITE_KING_SIDE) output << 'K';
    if (position.castling & WHITE_QUEEN_SIDE) output << 'Q';
    if (position.castling & BLACK_KING_SIDE) output << 'k';
    if (position.castling & BLACK_QUEEN_SIDE) output << 'q';
  }
  output << ' ' << (position.enPassant < 0 ? "-" : squareToString(position.enPassant));
  output << ' ' << position.halfmove << ' ' << position.fullmove;
  return output.str();
}

bool isSquareAttacked(const Position& position, int square, bool byWhite) {
  const int pawnSourceOffsetA = byWhite ? -15 : 15;
  const int pawnSourceOffsetB = byWhite ? -17 : 17;
  for (int source : {square + pawnSourceOffsetA, square + pawnSourceOffsetB}) {
    if (onBoard(source) && position.board[source] == (byWhite ? 'P' : 'p')) return true;
  }

  for (int offset : KNIGHT_OFFSETS) {
    const int source = square + offset;
    if (onBoard(source) && position.board[source] == (byWhite ? 'N' : 'n')) return true;
  }
  for (int offset : KING_OFFSETS) {
    const int source = square + offset;
    if (onBoard(source) && position.board[source] == (byWhite ? 'K' : 'k')) return true;
  }

  for (int offset : BISHOP_OFFSETS) {
    for (int source = square + offset; onBoard(source); source += offset) {
      const char piece = position.board[source];
      if (piece == 0) continue;
      if (isWhitePiece(piece) == byWhite && (lowerPiece(piece) == 'b' || lowerPiece(piece) == 'q')) return true;
      break;
    }
  }
  for (int offset : ROOK_OFFSETS) {
    for (int source = square + offset; onBoard(source); source += offset) {
      const char piece = position.board[source];
      if (piece == 0) continue;
      if (isWhitePiece(piece) == byWhite && (lowerPiece(piece) == 'r' || lowerPiece(piece) == 'q')) return true;
      break;
    }
  }
  return false;
}

bool inCheck(const Position& position, bool whiteKing) {
  const int kingSquare = whiteKing ? position.whiteKing : position.blackKing;
  return kingSquare >= 0 && isSquareAttacked(position, kingSquare, !whiteKing);
}

void appendMove(std::vector<Move>& moves, int from, int to, bool isPromotion = false, bool enPassant = false, bool castle = false) {
  if (isPromotion) {
    for (char promotion : {'q', 'r', 'b', 'n'}) moves.push_back({from, to, promotion, enPassant, castle});
  } else {
    moves.push_back({from, to, 0, enPassant, castle});
  }
}

void appendPawnMove(std::vector<Move>& moves, int from, int to, bool white, bool enPassant = false) {
  const int finalRank = white ? 7 : 0;
  appendMove(moves, from, to, (to >> 4) == finalRank, enPassant);
}

std::vector<Move> generatePseudoLegal(const Position& position) {
  std::vector<Move> moves;
  const bool white = position.whiteToMove;
  const int direction = white ? 16 : -16;
  const int pawnStartRank = white ? 1 : 6;

  for (int from = 0; from < 128; ++from) {
    if (!onBoard(from)) {
      from += 7;
      continue;
    }
    const char piece = position.board[from];
    if (piece == 0 || isWhitePiece(piece) != white) continue;
    const char role = lowerPiece(piece);

    if (role == 'p') {
      const int oneStep = from + direction;
      if (onBoard(oneStep) && position.board[oneStep] == 0) {
        appendPawnMove(moves, from, oneStep, white);
        const int twoStep = oneStep + direction;
        if ((from >> 4) == pawnStartRank && position.board[twoStep] == 0) {
          appendMove(moves, from, twoStep);
        }
      }
      for (int offset : {direction - 1, direction + 1}) {
        const int to = from + offset;
        if (!onBoard(to)) continue;
        const char target = position.board[to];
        if ((target != 0 && isWhitePiece(target) != white && lowerPiece(target) != 'k') || to == position.enPassant) {
          appendPawnMove(moves, from, to, white, to == position.enPassant && target == 0);
        }
      }
      continue;
    }

    if (role == 'n' || role == 'k') {
      const auto& offsets = role == 'n' ? KNIGHT_OFFSETS : KING_OFFSETS;
      for (int offset : offsets) {
        const int to = from + offset;
        if (!onBoard(to)) continue;
        const char target = position.board[to];
        if (target == 0 || (isWhitePiece(target) != white && lowerPiece(target) != 'k')) appendMove(moves, from, to);
      }
      if (role == 'k') {
        const int home = white ? 4 : 116;
        const int kingRight = white ? WHITE_KING_SIDE : BLACK_KING_SIDE;
        const int queenRight = white ? WHITE_QUEEN_SIDE : BLACK_QUEEN_SIDE;
        const int rook = white ? 'R' : 'r';
        if (from == home && !inCheck(position, white)) {
          if ((position.castling & kingRight) && position.board[home + 3] == rook
              && position.board[home + 1] == 0 && position.board[home + 2] == 0
              && !isSquareAttacked(position, home + 1, !white) && !isSquareAttacked(position, home + 2, !white)) {
            moves.push_back({from, home + 2, 0, false, true});
          }
          if ((position.castling & queenRight) && position.board[home - 4] == rook
              && position.board[home - 1] == 0 && position.board[home - 2] == 0 && position.board[home - 3] == 0
              && !isSquareAttacked(position, home - 1, !white) && !isSquareAttacked(position, home - 2, !white)) {
            moves.push_back({from, home - 2, 0, false, true});
          }
        }
      }
      continue;
    }

    const bool diagonal = role == 'b' || role == 'q';
    const bool straight = role == 'r' || role == 'q';
    const auto addSlidingMoves = [&](const auto& offsets) {
      for (int offset : offsets) {
        for (int to = from + offset; onBoard(to); to += offset) {
          const char target = position.board[to];
          if (target == 0) appendMove(moves, from, to);
          else {
            if (isWhitePiece(target) != white && lowerPiece(target) != 'k') appendMove(moves, from, to);
            break;
          }
        }
      }
    };
    if (diagonal) addSlidingMoves(BISHOP_OFFSETS);
    if (straight) addSlidingMoves(ROOK_OFFSETS);
  }
  return moves;
}

void applyMove(Position& position, const Move& move) {
  const char movingPiece = position.board[move.from];
  char capturedPiece = position.board[move.to];
  const bool white = position.whiteToMove;
  const char role = lowerPiece(movingPiece);

  position.board[move.from] = 0;
  if (move.enPassant) {
    const int capturedSquare = move.to + (white ? -16 : 16);
    capturedPiece = position.board[capturedSquare];
    position.board[capturedSquare] = 0;
  }
  position.board[move.to] = move.promotion
      ? static_cast<char>(white ? std::toupper(static_cast<unsigned char>(move.promotion)) : move.promotion)
      : movingPiece;

  if (movingPiece == 'K') {
    position.whiteKing = move.to;
    position.castling &= ~(WHITE_KING_SIDE | WHITE_QUEEN_SIDE);
  } else if (movingPiece == 'k') {
    position.blackKing = move.to;
    position.castling &= ~(BLACK_KING_SIDE | BLACK_QUEEN_SIDE);
  }
  if (move.castle) {
    if (move.to > move.from) {
      position.board[move.to - 1] = position.board[move.to + 1];
      position.board[move.to + 1] = 0;
    } else {
      position.board[move.to + 1] = position.board[move.to - 2];
      position.board[move.to - 2] = 0;
    }
  }

  if (move.from == 0 || move.to == 0) position.castling &= ~WHITE_QUEEN_SIDE;
  if (move.from == 7 || move.to == 7) position.castling &= ~WHITE_KING_SIDE;
  if (move.from == 112 || move.to == 112) position.castling &= ~BLACK_QUEEN_SIDE;
  if (move.from == 119 || move.to == 119) position.castling &= ~BLACK_KING_SIDE;

  position.enPassant = -1;
  if (role == 'p' && absolute(move.to - move.from) == 32) {
    position.enPassant = (move.to + move.from) / 2;
  }
  position.halfmove = role == 'p' || capturedPiece != 0 ? 0 : position.halfmove + 1;
  if (!white) ++position.fullmove;
  position.whiteToMove = !white;
}

std::vector<Move> generateLegal(const Position& position) {
  const bool movingSide = position.whiteToMove;
  std::vector<Move> legal;
  for (const Move& move : generatePseudoLegal(position)) {
    Position next = position;
    applyMove(next, move);
    if (!inCheck(next, movingSide)) legal.push_back(move);
  }
  return legal;
}

std::string moveToUci(const Move& move) {
  std::string result = squareToString(move.from) + squareToString(move.to);
  if (move.promotion) result += move.promotion;
  return result;
}

int moveOrderingScore(const Position& position, const Move& move) {
  const char attacker = position.board[move.from];
  char victim = position.board[move.to];
  if (move.enPassant) victim = position.whiteToMove ? 'p' : 'P';
  const int captureScore = victim == 0 ? 0 : pieceValue(victim) * 16 - pieceValue(attacker);
  const int promotionScore = move.promotion ? pieceValue(move.promotion) + 800 : 0;
  return captureScore + promotionScore;
}

int evaluate(const Position& position) {
  int score = 0;
  for (int square = 0; square < 128; ++square) {
    if (!onBoard(square)) {
      square += 7;
      continue;
    }
    const char piece = position.board[square];
    if (piece == 0) continue;
    const bool white = isWhitePiece(piece);
    const int index = pieceIndex(piece);
    const int rank = white ? square >> 4 : 7 - (square >> 4);
    const int tableIndex = rank * 8 + (square & 7);
    const int value = pieceValue(piece) + PIECE_SQUARE_TABLES[index][tableIndex];
    score += white ? value : -value;
  }
  return position.whiteToMove ? score : -score;
}

bool insufficientMaterial(const Position& position) {
  int minorCount = 0;
  int knightCount = 0;
  int bishopCount = 0;
  int bishopSquareColor = -1;
  bool bishopsSameColor = true;
  for (int square = 0; square < 128; ++square) {
    if (!onBoard(square)) {
      square += 7;
      continue;
    }
    const char piece = lowerPiece(position.board[square]);
    if (piece == 0 || piece == 'k') continue;
    if (piece == 'p' || piece == 'r' || piece == 'q') return false;
    if (piece == 'n') {
      ++minorCount;
      ++knightCount;
    } else if (piece == 'b') {
      ++minorCount;
      ++bishopCount;
      const int squareColor = ((square >> 4) + (square & 7)) & 1;
      if (bishopSquareColor < 0) bishopSquareColor = squareColor;
      else if (bishopSquareColor != squareColor) bishopsSameColor = false;
    }
  }
  return minorCount <= 1 || (knightCount == 0 && bishopCount > 0 && bishopsSameColor);
}

bool isDraw(const Position& position) {
  return position.halfmove >= 100 || insufficientMaterial(position);
}

int quiescence(const Position& position, int alpha, int beta, int ply) {
  if (ply >= MAX_PLY) return evaluate(position);
  const bool checked = inCheck(position, position.whiteToMove);
  int standPat = -INF;
  if (!checked) {
    standPat = evaluate(position);
    if (standPat >= beta) return beta;
    alpha = std::max(alpha, standPat);
  }

  std::vector<Move> moves = generateLegal(position);
  if (moves.empty()) return checked ? -MATE_SCORE + ply : 0;
  if (isDraw(position)) return 0;
  if (!checked) {
    moves.erase(std::remove_if(moves.begin(), moves.end(), [&](const Move& move) {
      return position.board[move.to] == 0 && !move.enPassant && !move.promotion;
    }), moves.end());
  }
  std::sort(moves.begin(), moves.end(), [&](const Move& left, const Move& right) {
    return moveOrderingScore(position, left) > moveOrderingScore(position, right);
  });

  for (const Move& move : moves) {
    Position next = position;
    applyMove(next, move);
    const int score = -quiescence(next, -beta, -alpha, ply + 1);
    if (score >= beta) return beta;
    alpha = std::max(alpha, score);
  }
  return alpha;
}

int negamax(const Position& position, int depth, int alpha, int beta, int ply) {
  if (ply >= MAX_PLY) return evaluate(position);
  if (isDraw(position)) return 0;
  if (depth <= 0) return quiescence(position, alpha, beta, ply);

  std::vector<Move> moves = generateLegal(position);
  if (moves.empty()) return inCheck(position, position.whiteToMove) ? -MATE_SCORE + ply : 0;
  std::sort(moves.begin(), moves.end(), [&](const Move& left, const Move& right) {
    return moveOrderingScore(position, left) > moveOrderingScore(position, right);
  });

  int best = -INF;
  for (const Move& move : moves) {
    Position next = position;
    applyMove(next, move);
    const int score = -negamax(next, depth - 1, -beta, -alpha, ply + 1);
    best = std::max(best, score);
    alpha = std::max(alpha, score);
    if (alpha >= beta) break;
  }
  return best;
}

int parseUciSquare(const std::string& text, std::size_t offset) {
  if (text.size() < offset + 2) return -1;
  return squareFromString(text.substr(offset, 2));
}

bool applyUciMove(Position& position, const std::string& text) {
  if (text.size() < 4 || text.size() > 5) return false;
  const int from = parseUciSquare(text, 0);
  const int to = parseUciSquare(text, 2);
  if (from < 0 || to < 0) return false;
  const char promotion = text.size() == 5 ? static_cast<char>(std::tolower(static_cast<unsigned char>(text[4]))) : 0;
  for (const Move& move : generateLegal(position)) {
    if (move.from == from && move.to == to && move.promotion == promotion) {
      applyMove(position, move);
      return true;
    }
  }
  return false;
}

std::string getLegalMoves(const std::string& fen) {
  Position position;
  if (!parseFen(fen, position)) return {};
  const std::vector<Move> moves = generateLegal(position);
  std::ostringstream output;
  for (std::size_t index = 0; index < moves.size(); ++index) {
    if (index != 0) output << ' ';
    output << moveToUci(moves[index]);
  }
  return output.str();
}

std::string getStatus(const std::string& fen) {
  Position position;
  if (!parseFen(fen, position)) return "invalid";
  const std::vector<Move> moves = generateLegal(position);
  if (moves.empty()) return inCheck(position, position.whiteToMove) ? "checkmate" : "stalemate";
  if (isDraw(position)) return "draw";
  return "playing";
}

std::string getCheckSquare(const std::string& fen) {
  Position position;
  if (!parseFen(fen, position) || !inCheck(position, position.whiteToMove)) return {};
  return squareToString(position.whiteToMove ? position.whiteKing : position.blackKing);
}

std::string getTurnColor(const std::string& fen) {
  Position position;
  if (!parseFen(fen, position)) return {};
  return position.whiteToMove ? "white" : "black";
}

std::string applyUciMoveToFen(const std::string& fen, const std::string& moveText) {
  Position position;
  if (!parseFen(fen, position) || !applyUciMove(position, moveText)) return {};
  return toFen(position);
}

std::string getBestMove(const std::string& fen, int depth) {
  Position position;
  if (!parseFen(fen, position)) return "0000";
  std::vector<Move> moves = generateLegal(position);
  if (moves.empty() || isDraw(position)) return "0000";
  depth = std::clamp(depth, 1, 8);
  std::sort(moves.begin(), moves.end(), [&](const Move& left, const Move& right) {
    return moveOrderingScore(position, left) > moveOrderingScore(position, right);
  });

  Move bestMove = moves.front();
  int bestScore = -INF;
  int alpha = -INF;
  for (const Move& move : moves) {
    Position next = position;
    applyMove(next, move);
    const int score = -negamax(next, depth - 1, -INF, -alpha, 1);
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    alpha = std::max(alpha, score);
  }
  return moveToUci(bestMove);
}

std::uint64_t perft(const Position& position, int depth) {
  if (depth <= 0) return 1;
  const std::vector<Move> moves = generateLegal(position);
  if (depth == 1) return moves.size();
  std::uint64_t nodes = 0;
  for (const Move& move : moves) {
    Position next = position;
    applyMove(next, move);
    nodes += perft(next, depth - 1);
  }
  return nodes;
}

bool selfTest() {
  Position start;
  if (!parseFen(START_FEN, start) || perft(start, 1) != 20 || perft(start, 2) != 400 || perft(start, 3) != 8902) {
    std::cerr << "Start-position perft test failed.\n";
    return false;
  }
  Position kiwipete;
  if (!parseFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", kiwipete)) return false;
  const auto kiwiDepth1 = perft(kiwipete, 1);
  const auto kiwiDepth2 = perft(kiwipete, 2);
  const auto kiwiDepth3 = perft(kiwipete, 3);
  if (kiwiDepth1 != 48 || kiwiDepth2 != 2039 || kiwiDepth3 != 97862) {
    std::cerr << "Kiwipete nodes: " << kiwiDepth1 << ", " << kiwiDepth2 << ", " << kiwiDepth3 << ".\n";
    std::cerr << "Kiwipete perft test failed.\n";
    return false;
  }
  Position endgame;
  if (!parseFen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", endgame)
      || perft(endgame, 1) != 14 || perft(endgame, 2) != 191 || perft(endgame, 3) != 2812) {
    std::cerr << "Endgame perft test failed.\n";
    return false;
  }
  Position promotions;
  if (!parseFen("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", promotions)
      || perft(promotions, 1) != 6 || perft(promotions, 2) != 264 || perft(promotions, 3) != 9467) {
    std::cerr << "Promotion perft test failed.\n";
    return false;
  }
  Position castles;
  if (!parseFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", castles)) return false;
  const std::string castleMoves = getLegalMoves(toFen(castles));
  if (castleMoves.find("e1g1") == std::string::npos || castleMoves.find("e1c1") == std::string::npos) {
    std::cerr << "Castling test failed.\n";
    return false;
  }
  Position enPassant;
  if (!parseFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", enPassant)
      || getLegalMoves(toFen(enPassant)).find("e5d6") == std::string::npos) {
    std::cerr << "En-passant test failed.\n";
    return false;
  }
  Position promotion;
  if (!parseFen("7k/P7/8/8/8/8/8/7K w - - 0 1", promotion)) return false;
  const std::string promotionMoves = getLegalMoves(toFen(promotion));
  for (char piece : {'q', 'r', 'b', 'n'}) {
    if (promotionMoves.find(std::string("a7a8") + piece) == std::string::npos) {
      std::cerr << "Promotion test failed.\n";
      return false;
    }
  }
  if (getStatus("7k/6Q1/5K2/8/8/8/8/8 b - - 0 1") != "checkmate") {
    std::cerr << "Checkmate test failed.\n";
    return false;
  }
  if (getStatus("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1") != "stalemate") {
    std::cerr << "Stalemate test failed.\n";
    return false;
  }
  if (getStatus("7k/8/8/8/8/8/5BN1/7K w - - 0 1") != "playing") {
    std::cerr << "Minor-piece material test failed.\n";
    return false;
  }
  if (applyUciMoveToFen(START_FEN, "e2e4").empty() || getTurnColor(START_FEN) != "white"
      || getCheckSquare("7k/6Q1/5K2/8/8/8/8/8 b - - 0 1") != "h8") {
    std::cerr << "Wasm API test failed.\n";
    return false;
  }
  std::cout << "Tench self-tests passed (perft, castling, en-passant, promotion, mate, stalemate).\n";
  return true;
}

void handlePositionCommand(const std::string& command, Position& position) {
  std::istringstream input(command);
  std::string token;
  input >> token;
  input >> token;
  if (token == "startpos") {
    if (!parseFen(START_FEN, position)) return;
    input >> token;
  } else if (token == "fen") {
    std::string fen;
    for (int field = 0; field < 6 && input >> token && token != "moves"; ++field) {
      if (!fen.empty()) fen += ' ';
      fen += token;
    }
    if (!parseFen(fen, position)) return;
    if (token != "moves") input >> token;
  } else {
    return;
  }
  while (input >> token) {
    if (!applyUciMove(position, token)) break;
  }
}

void runUci() {
  Position position;
  parseFen(START_FEN, position);
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line == "uci") {
      std::cout << "id name Tench\nid author EKELAB\nuciok\n" << std::flush;
    } else if (line == "isready") {
      std::cout << "readyok\n" << std::flush;
    } else if (line == "ucinewgame") {
      parseFen(START_FEN, position);
    } else if (line.rfind("position ", 0) == 0) {
      handlePositionCommand(line, position);
    } else if (line.rfind("go", 0) == 0) {
      int depth = 3;
      std::istringstream command(line);
      std::string token;
      while (command >> token) {
        if (token == "depth" && command >> depth) break;
      }
      std::cout << "bestmove " << getBestMove(toFen(position), depth) << "\n" << std::flush;
    } else if (line == "quit") {
      break;
    }
  }
}

} // namespace

#ifdef __EMSCRIPTEN__
EMSCRIPTEN_BINDINGS(tench_engine) {
  emscripten::function("getBestMove", &getBestMove);
  emscripten::function("getLegalMoves", &getLegalMoves);
  emscripten::function("applyMove", &applyUciMoveToFen);
  emscripten::function("getStatus", &getStatus);
  emscripten::function("getCheckSquare", &getCheckSquare);
  emscripten::function("getTurnColor", &getTurnColor);
}
#else
int main(int argc, char** argv) {
  if (argc > 1 && std::string(argv[1]) == "--selftest") return selfTest() ? 0 : 1;
  runUci();
  return 0;
}
#endif
