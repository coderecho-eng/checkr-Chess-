interface TenchModule {
  getBestMove(fen: string, depth: number): string;
  getLegalMoves(fen: string): string;
  applyMove(fen: string, move: string): string;
  getStatus(fen: string): 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'invalid';
  getCheckSquare(fen: string): string;
  getTurnColor(fen: string): 'white' | 'black' | '';
}

interface TenchModuleFactory {
  (options: { locateFile: (path: string) => string }): Promise<TenchModule>;
}

interface TenchRequest {
  id: number;
  type: 'position' | 'apply' | 'search';
  fen: string;
  move?: string;
  depth?: number;
}

type TenchStatus = 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'invalid';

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

const workerScope = self as unknown as TenchWorkerScope;
const wasmInstallHelp = 'Tench WebAssembly dosyaları bulunamadı. Emscripten SDK kurup tench-engine klasöründen build.bat (Windows) veya ./build.sh (Linux/macOS) çalıştırın.';

async function loadEngine(): Promise<TenchModule> {
  const engineUrl = '/engine/tench.js';
  const available = await fetch(engineUrl, { method: 'HEAD' });
  if (!available.ok) throw new Error('Tench Wasm derlemesi bulunamadı.');
  const loaded = await import(/* @vite-ignore */ engineUrl) as { default?: TenchModuleFactory };
  if (!loaded.default) throw new Error('Emscripten modül fabrikası bulunamadı.');
  return loaded.default({ locateFile: (path) => path.endsWith('.wasm') ? '/engine/tench.wasm' : `/engine/${path}` });
}

const enginePromise = loadEngine();

function readPosition(engine: TenchModule, fen: string, move?: string): TenchResponse {
  const status = engine.getStatus(fen);
  if (status === 'invalid') throw new Error('Tench geçersiz bir FEN konumu aldı.');
  return {
    id: 0,
    type: 'position',
    fen,
    legalMoves: engine.getLegalMoves(fen).split(/\s+/).filter(Boolean),
    status,
    turnColor: engine.getTurnColor(fen) || 'white',
    checkSquare: engine.getCheckSquare(fen),
    move,
  };
}

workerScope.onmessage = async ({ data }) => {
  try {
    const engine = await enginePromise;
    if (data.type === 'position') {
      workerScope.postMessage({ ...readPosition(engine, data.fen), id: data.id });
      return;
    }
    if (data.type === 'apply') {
      if (!data.move) throw new Error('Hamle bilgisi eksik.');
      const nextFen = engine.applyMove(data.fen, data.move);
      if (!nextFen) throw new Error('Hamle yasal değil.');
      workerScope.postMessage({ ...readPosition(engine, nextFen, data.move), id: data.id });
      return;
    }
    if (data.type === 'search') {
      const move = engine.getBestMove(data.fen, data.depth ?? 1);
      workerScope.postMessage({ id: data.id, type: 'bestmove', move });
    }
  } catch (error) {
    workerScope.postMessage({
      id: data.id,
      type: 'error',
      message: error instanceof Error ? `${error.message} ${wasmInstallHelp}` : wasmInstallHelp,
    });
  }
};
