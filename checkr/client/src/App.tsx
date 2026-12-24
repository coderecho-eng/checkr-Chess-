import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import { socket } from './socket';
import type { Color, GameSnapshot, MoveInput, TenchRequest, TenchResponse, TimeControl } from './types';

const controls: { id: TimeControl; label: string; name: string }[] = [
  { id: 'bullet', label: '1 + 0', name: 'Bullet' },
  { id: 'blitz', label: '3 + 2', name: 'Blitz' },
  { id: 'rapid', label: '10 + 0', name: 'Rapid' },
];

const tenchLevels = [
  { id: 1, name: 'Yavru Tench', detail: 'Kolay · Derinlik 1' },
  { id: 3, name: 'Göl Tench’i', detail: 'Orta · Derinlik 3' },
  { id: 4, name: 'Derin Su Tench’i', detail: 'Zor · Derinlik 4' },
] as const;

function playerKey(gameId: string): string {
  const storageKey = `checkr:player:${gameId}`;
  const existing = window.localStorage.getItem(storageKey);
  if (existing) return existing;
  const key = window.crypto.randomUUID();
  window.localStorage.setItem(storageKey, key);
  return key;
}

function Navbar({ onAbout }: { onAbout: () => void }) {
  return (
    <header className="navbar">
      <Link className="brand" to="/" aria-label="Checkr ana sayfa">
        <img src="/whitelogo.png" alt="Checkr" />
      </Link>
      <button className="about-link" onClick={onAbout}>Hakkında</button>
    </header>
  );
}

function AboutModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="modal-close" aria-label="Kapat" onClick={onClose}>×</button>
        <h2 id="about-title">Checkr Hakkında</h2>
        <p>Bu uygulama, satranç tutkunları için sade, hızlı ve reklamsız bir oyun deneyimi sunmak amacıyla geliştirilmiş açık kaynaklı ve kâr amacı gütmeyen bir kişisel projedir.</p>
        <h3>Yapımcı Stüdyo</h3>
        <p>EKELAB© (2026)</p>
        <h3>Geliştirme Süreci ve Şeffaflık</h3>
        <p>Bu projenin geliştirme ve tasarım süreçlerinde yapay zeka (AI) araçlarından yararlanılmıştır.</p>
        <h3>Lisans ve Açık Kaynak Bilgileri</h3>
        <ul>
          <li><strong>Kaynak Kod:</strong> Bu proje açık kaynak olarak geliştirilmiştir. Kodları inceleyebilir, geliştirmeye katkıda bulunabilir veya kendi projeleriniz için kaynak alabilirsiniz.</li>
          <li><strong>Satranç Taşları (Monarchy):</strong> slither77 tarafından tasarlanmış olup CC BY-NC-SA 4.0 lisansı altında kullanılmaktadır.</li>
        </ul>
        <p className="about-signoff">İyi oyunlar dileriz!</p>
      </section>
    </div>
  );
}

function Home() {
  const [selected, setSelected] = useState<TimeControl>('blitz');
  const [tenchOpen, setTenchOpen] = useState(false);
  const [tenchDepth, setTenchDepth] = useState<1 | 3 | 4>(1);
  const [tenchColor, setTenchColor] = useState<'white' | 'black' | 'random'>('white');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const creationAttempt = useRef(0);
  const creationTimeout = useRef<number | null>(null);
  const navigate = useNavigate();

  useEffect(() => () => {
    if (creationTimeout.current !== null) window.clearTimeout(creationTimeout.current);
  }, []);

  const createGame = () => {
    const attempt = ++creationAttempt.current;
    if (creationTimeout.current !== null) window.clearTimeout(creationTimeout.current);
    setCreating(true);
    setError('');
    if (!socket.connected) socket.connect();
    const key = window.crypto.randomUUID();
    socket.emit('game:create', { playerKey: key, timeControl: selected }, (result) => {
      if (attempt !== creationAttempt.current) return;
      if (creationTimeout.current !== null) window.clearTimeout(creationTimeout.current);
      creationTimeout.current = null;
      setCreating(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      window.localStorage.setItem(`checkr:player:${result.gameId}`, key);
      navigate(`/game/${result.gameId}`);
    });
    creationTimeout.current = window.setTimeout(() => {
      if (attempt !== creationAttempt.current) return;
      setCreating(false);
      setError('Sunucuya ulaşılamadı. Sunucunun çalıştığını kontrol edip tekrar deneyin.');
    }, 10_000);
  };

  const startTenchGame = () => navigate(`/tench?depth=${tenchDepth}&color=${tenchColor}`);

  return (
    <main className="home-page">
      <section className="home-card">
        <img className="home-logo" src="/whitelogo.png" alt="Checkr" />
        <p className="eyebrow">HIZLI. SADE. ÜCRETSİZ.</p>
        <h1>Satranç, olduğu gibi.</h1>
        <p className="home-description">Bir oda oluştur, bağlantıyı arkadaşınla paylaş ve hemen oyna.</p>
        <div className="control-picker" aria-label="Oyun süresi">
          {controls.map((control) => (
            <button
              key={control.id}
              className={`control-option ${selected === control.id ? 'selected' : ''}`}
              onClick={() => setSelected(control.id)}
              aria-pressed={selected === control.id}
            >
              <strong>{control.label}</strong>
              <span>{control.name}</span>
            </button>
          ))}
        </div>
        <div className="home-modes">
          <button className="primary-button create-button" onClick={createGame} disabled={creating}>
            {creating ? <><span className="spinner" /> Oda hazırlanıyor</> : 'Arkadaşınla Oyna'}
            {!creating && <span aria-hidden="true">→</span>}
          </button>
          <button className="secondary-button tench-mode-button" onClick={() => setTenchOpen((open) => !open)} aria-expanded={tenchOpen}>
            <img className="tench-fish-mark" src="/tenchlogo.png" alt="" />
            <span><strong>Tench’e Karşı Oyna</strong><small>Yapay zeka</small></span>
            <span className="tench-chevron">{tenchOpen ? '−' : '+'}</span>
          </button>
        </div>
        {tenchOpen && (
          <section className="tench-setup">
            <div className="setup-heading"><strong>Bir Tench seç</strong><span>C++ motoruyla oyna</span></div>
            <div className="tench-levels">
              {tenchLevels.map((level) => (
                <button key={level.id} className={`tench-level ${tenchDepth === level.id ? 'selected' : ''}`} onClick={() => setTenchDepth(level.id)}>
                  <strong>{level.name}</strong><span>{level.detail}</span>
                </button>
              ))}
            </div>
            <div className="tench-color-picker" aria-label="Taş rengini seç">
              {([
                { id: 'white', label: 'Beyaz' },
                { id: 'black', label: 'Siyah' },
                { id: 'random', label: 'Rastgele' },
              ] as const).map((choice) => (
                <button key={choice.id} className={tenchColor === choice.id ? 'selected' : ''} onClick={() => setTenchColor(choice.id)} aria-pressed={tenchColor === choice.id}>
                  {choice.label}
                </button>
              ))}
            </div>
            <button className="primary-button tench-start-button" onClick={startTenchGame}>Tench ile başla <span aria-hidden="true">→</span></button>
          </section>
        )}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <p className="no-account">Hesap gerekmez · Tek tıkla oda oluştur</p>
      </section>
    </main>
  );
}

function formatClock(milliseconds: number): string {
  const remaining = Math.max(0, Math.floor(milliseconds));
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  const tenths = Math.floor((remaining % 1_000) / 100);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function boardKey(value: string): Key | null {
  return /^[a-h][1-8]$/.test(value) ? value as Key : null;
}

function legalDestinations(dests: GameSnapshot['dests']): Map<Key, Key[]> {
  const result = new Map<Key, Key[]>();
  for (const [from, targets] of Object.entries(dests)) {
    const origin = boardKey(from);
    if (!origin) continue;
    const validTargets = targets.map(boardKey).filter((key): key is Key => key !== null);
    result.set(origin, validTargets);
  }
  return result;
}

function playMoveSound(kind: 'move' | 'capture' | 'check') {
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) return;
  const context = new AudioContextConstructor();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = kind === 'check' ? 660 : kind === 'capture' ? 390 : 520;
  gain.gain.setValueAtTime(0.08, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.09);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.09);
  oscillator.onended = () => void context.close();
}

function Game() {
  const { gameId = '' } = useParams();
  const boardElement = useRef<HTMLDivElement>(null);
  const boardApi = useRef<Api | null>(null);
  const snapshotRef = useRef<GameSnapshot | null>(null);
  const playerRef = useRef('');
  const pendingRef = useRef<MoveInput | null>(null);
  const lastSoundedMove = useRef(0);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [clockSync, setClockSync] = useState<{ clocks: GameSnapshot['clocks']; receivedAt: number } | null>(null);
  const [promotionMove, setPromotionMove] = useState<MoveInput | null>(null);
  const [clockNow, setClockNow] = useState(() => performance.now());
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [joining, setJoining] = useState(true);
  const [actionPending, setActionPending] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!gameId) return;
    let alive = true;
    playerRef.current = playerKey(gameId);

    const join = () => {
      socket.emit('game:join', { gameId, playerKey: playerRef.current }, (result) => {
        if (!alive) return;
        setJoining(false);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError('');
        setClockSync({ clocks: result.snapshot.clocks, receivedAt: performance.now() });
        setSnapshot(result.snapshot);
      });
    };
    const onState = (next: GameSnapshot) => {
      if (!alive || next.gameId !== gameId) return;
      setError('');
      setClockSync({ clocks: next.clocks, receivedAt: performance.now() });
      setSnapshot(next);
    };
    const onClock = (update: { gameId: string; clocks: GameSnapshot['clocks']; clockUpdatedAt: number }) => {
      if (!alive || update.gameId !== gameId) return;
      setClockSync({ clocks: update.clocks, receivedAt: performance.now() });
    };
    const onError = (message: string) => {
      if (alive) setError(message);
    };
    const onConnect = () => join();

    socket.on('game:state', onState);
    socket.on('game:clock', onClock);
    socket.on('game:error', onError);
    socket.on('connect', onConnect);
    if (socket.connected) join();
    else socket.connect();

    return () => {
      alive = false;
      socket.off('game:state', onState);
      socket.off('game:clock', onClock);
      socket.off('game:error', onError);
      socket.off('connect', onConnect);
    };
  }, [gameId]);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(performance.now()), 50);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    snapshotRef.current = snapshot;
    if (snapshot && snapshot.moveId > lastSoundedMove.current) {
      lastSoundedMove.current = snapshot.moveId;
      playMoveSound(snapshot.checkSquare ? 'check' : snapshot.lastMoveCapture ? 'capture' : 'move');
    }
  }, [snapshot]);

  useEffect(() => {
    const element = boardElement.current;
    if (!element) return;
    if (!boardApi.current) boardApi.current = Chessground(element, {});
    const current = boardApi.current;
    if (!snapshot) return;

    const config: Config = {
      fen: snapshot.fen,
      orientation: snapshot.color,
      turnColor: snapshot.turnColor,
      lastMove: snapshot.lastMove ?? undefined,
      check: Boolean(snapshot.checkSquare),
      coordinates: true,
      viewOnly: snapshot.status !== 'playing' || snapshot.turnColor !== snapshot.color,
      movable: {
        free: false,
        color: snapshot.status === 'playing' && snapshot.turnColor === snapshot.color ? snapshot.color : undefined,
        dests: legalDestinations(snapshot.dests),
        showDests: true,
        events: {
          after: (from, to) => {
            const promotion = snapshotRef.current?.promotions.some((move) => move.from === from && move.to === to);
            if (promotion) {
              const move = { from, to };
              pendingRef.current = move;
              setPromotionMove(move);
              return;
            }
            socket.emit('game:move', {
              gameId,
              playerKey: playerRef.current,
              move: { from, to },
            });
          },
        },
      },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: false, visible: false },
    };
    current.set(config);
  }, [gameId, snapshot]);

  useEffect(() => () => {
    boardApi.current?.destroy();
    boardApi.current = null;
  }, []);

  const currentClock = (color: Color) => {
    if (!snapshot) return 0;
    const elapsed = snapshot.status === 'playing' && snapshot.turnColor === color
      ? Math.max(0, clockNow - (clockSync?.receivedAt ?? clockNow))
      : 0;
    return Math.max(0, (clockSync?.clocks[color] ?? snapshot.clocks[color]) - elapsed);
  };

  const submitAction = (action: 'resign' | 'draw-offer' | 'draw-accept' | 'draw-decline') => {
    if (!snapshot || actionPending) return;
    setActionPending(true);
    socket.emit('game:action', { gameId, playerKey: playerRef.current, action });
    window.setTimeout(() => setActionPending(false), 300);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Bağlantı panoya kopyalanamadı. Adres çubuğundan kopyalayabilirsiniz.');
    }
  };

  if (joining && !snapshot && !error) {
    return <main className="loading-page"><span className="spinner" /> Odaya bağlanılıyor…</main>;
  }
  if (error && !snapshot) {
    return <main className="loading-page"><div className="error-card"><h2>Odaya bağlanılamadı</h2><p>{error}</p><button className="secondary-button" onClick={() => navigate('/')}>Ana sayfaya dön</button></div></main>;
  }
  if (!snapshot) return null;

  const isMyTurn = snapshot.status === 'playing' && snapshot.turnColor === snapshot.color;
  const opponent = snapshot.color === 'white' ? 'black' : 'white';
  const moves = Array.from({ length: Math.ceil(snapshot.history.length / 2) }, (_, index) => ({
    number: index + 1,
    white: snapshot.history[index * 2],
    black: snapshot.history[index * 2 + 1],
  }));
  const statusText = snapshot.status === 'waiting'
    ? 'Rakip bekleniyor'
    : snapshot.status === 'finished'
      ? snapshot.result?.winner === null ? 'Berabere' : snapshot.result?.winner === snapshot.color ? 'Kazandın' : 'Kaybettin'
      : isMyTurn ? 'Sıra sende' : 'Rakibin hamlesi';

  const choosePromotion = (piece: 'q' | 'r' | 'b' | 'n') => {
    const move = pendingRef.current;
    if (move) socket.emit('game:move', { gameId, playerKey: playerRef.current, move: { ...move, promotion: piece } });
    pendingRef.current = null;
    setPromotionMove(null);
  };

  return (
    <main className="game-page">
      <div className="game-layout">
        <section className="board-column">
          <div className="player-strip opponent-strip">
            <div className="player-avatar">{opponent === 'white' ? '♙' : '♟'}</div>
            <div className="player-name">Arkadaşın <span>{snapshot.playerCount < 2 ? 'bağlantı bekleniyor' : 'çevrimiçi'}</span></div>
            <div className={`clock ${snapshot.turnColor === opponent && snapshot.status === 'playing' ? 'clock-active' : ''}`}>
              {formatClock(currentClock(opponent))}
            </div>
          </div>
          <div className="board-shell">
            <div className="board" ref={boardElement} />
            {promotionMove && (
              <div className="promotion-backdrop">
                <div className="promotion-picker" role="dialog" aria-label="Terfi taşı seç">
                  <p>Hangi taş olsun?</p>
                  <div className="promotion-options">
                    {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                      <button key={piece} onClick={() => choosePromotion(piece)} aria-label={{ q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At' }[piece]}>
                        <span className={`promotion-piece ${snapshot.color} ${{ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[piece]}`} />
                      </button>
                    ))}
                  </div>
                  <button className="promotion-cancel" onClick={() => {
                    pendingRef.current = null;
                    setPromotionMove(null);
                    boardApi.current?.set({ fen: snapshot.fen });
                  }}>İptal</button>
                </div>
              </div>
            )}
          </div>
          <div className="player-strip own-strip">
            <div className="player-avatar">{snapshot.color === 'white' ? '♙' : '♟'}</div>
            <div className="player-name">Sen <span>{snapshot.color === 'white' ? 'Beyaz' : 'Siyah'}</span></div>
            <div className={`clock ${snapshot.turnColor === snapshot.color && snapshot.status === 'playing' ? 'clock-active' : ''}`}>
              {formatClock(currentClock(snapshot.color))}
            </div>
          </div>
        </section>
        <aside className="game-panel">
          <div className="panel-heading"><div><span className={`status-dot ${snapshot.status}`} />{statusText}</div><span className="time-control-label">{controls.find((control) => control.id === snapshot.timeControl)?.label}</span></div>
          {snapshot.status === 'waiting' && (
            <div className="invite-card">
              <div className="invite-icon">↗</div>
              <strong>Arkadaşını davet et</strong>
              <span>Bu bağlantıyı paylaş, rakibin katılır katılmaz maç başlasın.</span>
              <button className="primary-button copy-button" onClick={copyLink}>{copied ? 'Kopyalandı ✓' : 'Oyun bağlantısını kopyala'}</button>
            </div>
          )}
          {snapshot.status === 'finished' && (
            <div className="result-card"><strong>{statusText}</strong><span>{snapshot.result?.kind === 'checkmate' ? 'Şah mat' : snapshot.result?.kind === 'resign' ? 'Terk edildi' : snapshot.result?.kind === 'timeout' ? 'Süre doldu' : snapshot.result?.kind === 'stalemate' ? 'Pat' : 'Oyun sona erdi'}</span><Link className="secondary-button" to="/">Yeni oyun</Link></div>
          )}
          <div className="moves-panel">
            <div className="section-title"><span>Hamleler</span><span>{snapshot.history.length} hamle</span></div>
            <div className="move-list" aria-live="polite">
              {moves.length === 0 ? <p className="empty-moves">İlk hamleyi yapmak için hazırsın.</p> : moves.map((move) => (
                <div className="move-row" key={move.number}>
                  <span className="move-number">{move.number}.</span><span>{move.white}</span><span>{move.black ?? ''}</span>
                </div>
              ))}
            </div>
          </div>
          {snapshot.status === 'playing' && (
            <div className="game-actions">
              {snapshot.drawOfferBy === opponent
                ? <><button className="secondary-button" disabled={actionPending} onClick={() => submitAction('draw-accept')}>Beraberliği kabul et</button><button className="text-button" disabled={actionPending} onClick={() => submitAction('draw-decline')}>Reddet</button></>
                : <button className="secondary-button" disabled={actionPending || snapshot.drawOfferBy === snapshot.color} onClick={() => submitAction('draw-offer')}>{snapshot.drawOfferBy === snapshot.color ? 'Teklif gönderildi' : 'Beraberlik teklif et'}</button>}
              <button className="text-button resign-button" disabled={actionPending} onClick={() => submitAction('resign')}>Terk et</button>
            </div>
          )}
          {error && <p className="panel-error" role="alert">{error}</p>}
          <div className="panel-footer"><span>CHECKR</span><span>İyi oyunlar.</span></div>
        </aside>
      </div>
    </main>
  );
}

type TenchStatus = 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'invalid';
interface TenchPosition {
  fen: string;
  legalMoves: string[];
  dests: Map<Key, Key[]>;
  promotions: MoveInput[];
  status: TenchStatus;
  turnColor: Color;
  checkSquare: Key | null;
  lastMove: [Key, Key] | null;
  history: string[];
}
const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function tenchPositionFromMessage(message: TenchResponse, previous?: TenchPosition): TenchPosition {
  const fen = message.fen ?? INITIAL_FEN;
  const legalMoves = message.legalMoves ?? [];
  const dests: Record<string, string[]> = {};
  const promotions: MoveInput[] = [];
  for (const move of legalMoves) {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(move);
    if (!match) continue;
    const [, from, to, promotion] = match;
    (dests[from] ??= []).push(to);
    if (promotion) promotions.push({ from, to, promotion: promotion as MoveInput['promotion'] });
  }
  const moveFrom = message.move ? boardKey(message.move.slice(0, 2)) : null;
  const moveTo = message.move ? boardKey(message.move.slice(2, 4)) : null;
  const lastMove: [Key, Key] | null = moveFrom && moveTo ? [moveFrom, moveTo] : null;
  return {
    fen,
    legalMoves,
    dests: legalDestinations(dests),
    promotions,
    status: message.status ?? 'invalid',
    turnColor: message.turnColor ?? 'white',
    checkSquare: message.checkSquare ? boardKey(message.checkSquare) : null,
    lastMove,
    history: message.move ? [...(previous?.history ?? []), message.move] : previous?.history ?? [],
  };
}

function TenchGame() {
  const [searchParams] = useSearchParams();
  const requestedDepth = Number(searchParams.get('depth'));
  const depth = tenchLevels.some((level) => level.id === requestedDepth) ? requestedDepth as 1 | 3 | 4 : 1;
  const colorChoice = searchParams.get('color');
  const [humanColor] = useState<Color>(() => colorChoice === 'white' || colorChoice === 'black'
    ? colorChoice
    : Math.random() < 0.5 ? 'white' : 'black');
  const level = tenchLevels.find((item) => item.id === depth) ?? tenchLevels[0];
  const boardElement = useRef<HTMLDivElement>(null);
  const boardApi = useRef<Api | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const positionRef = useRef<TenchPosition | null>(null);
  const requestId = useRef(0);
  const fallbackModeRef = useRef(false);
  const responseHandlerRef = useRef<(response: TenchResponse) => void>(() => undefined);
  const requestHandlerRef = useRef<(request: TenchRequest) => void>(() => undefined);
  const fallbackTimeoutRef = useRef<number | null>(null);
  const [position, setPosition] = useState<TenchPosition | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [fallbackMode, setFallbackMode] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [movePending, setMovePending] = useState(false);
  const [promotionMove, setPromotionMove] = useState<MoveInput | null>(null);

  const sendApply = (move: string, fen: string) => {
    setMovePending(true);
    requestHandlerRef.current({ id: ++requestId.current, type: 'apply', fen, move });
  };

  responseHandlerRef.current = (data) => {
    if (data.type === 'error') {
      setEngineError(data.message ?? 'Tench yedek motorunda bir hata oluştu.');
      setThinking(false);
      setMovePending(false);
      boardApi.current?.set({ fen: positionRef.current?.fen ?? INITIAL_FEN });
      return;
    }
    if (data.type === 'bestmove') {
      setThinking(false);
      const current = positionRef.current;
      if (data.move && data.move !== '0000' && current) sendApply(data.move, current.fen);
      return;
    }
    if (data.type === 'position') {
      const next = tenchPositionFromMessage(data, positionRef.current ?? undefined);
      positionRef.current = next;
      setPosition(next);
      setEngineReady(true);
      setEngineError('');
      setThinking(false);
      setMovePending(false);
    }
  };
  requestHandlerRef.current = (request) => {
    if (!fallbackModeRef.current) {
      workerRef.current?.postMessage(request);
      return;
    }
    if (!socket.connected) socket.connect();
    if (fallbackTimeoutRef.current !== null) window.clearTimeout(fallbackTimeoutRef.current);
    const timeout = window.setTimeout(() => {
      setEngineError('Yedek Tench motoruna bağlanılamadı. Oyun sunucusunun çalıştığını kontrol edin.');
      setMovePending(false);
      setThinking(false);
    }, 12_000);
    fallbackTimeoutRef.current = timeout;
    socket.emit('tench:fallback', request, (response) => {
      if (fallbackTimeoutRef.current !== timeout) return;
      window.clearTimeout(timeout);
      fallbackTimeoutRef.current = null;
      responseHandlerRef.current(response);
    });
  };

  useEffect(() => {
    const worker = new Worker(new URL('./tench.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    const enableFallback = (id: number) => {
      if (fallbackModeRef.current) return;
      fallbackModeRef.current = true;
      setFallbackMode(true);
      if (!socket.connected) socket.connect();
      requestHandlerRef.current({
        id,
        type: 'position',
        fen: positionRef.current?.fen ?? INITIAL_FEN,
      });
    };
    worker.onmessage = ({ data }: MessageEvent<TenchResponse>) => {
      if (data.type === 'error') {
        enableFallback(data.id);
        return;
      }
      responseHandlerRef.current(data);
    };
    worker.onerror = () => {
      enableFallback(++requestId.current);
    };
    worker.postMessage({ id: ++requestId.current, type: 'position', fen: INITIAL_FEN });
    return () => {
      if (fallbackTimeoutRef.current !== null) window.clearTimeout(fallbackTimeoutRef.current);
      worker.terminate();
      workerRef.current = null;
      boardApi.current?.destroy();
      boardApi.current = null;
    };
  }, []);

  useEffect(() => {
    if (!engineReady || !position || position.status !== 'playing' || position.turnColor === humanColor
      || thinking || movePending || promotionMove || engineError) return;
    setThinking(true);
    requestHandlerRef.current({ id: ++requestId.current, type: 'search', fen: position.fen, depth });
  }, [depth, engineError, engineReady, humanColor, movePending, position, promotionMove, thinking]);

  useEffect(() => {
    if (!boardElement.current) return;
    if (!boardApi.current) boardApi.current = Chessground(boardElement.current, {});
    if (!position) return;
    const config: Config = {
      fen: position.fen,
      orientation: humanColor,
      turnColor: position.turnColor,
      lastMove: position.lastMove ?? undefined,
      check: Boolean(position.checkSquare),
      coordinates: true,
      viewOnly: !engineReady || Boolean(engineError) || position.status !== 'playing'
        || position.turnColor !== humanColor || thinking || movePending,
      movable: {
        free: false,
        color: engineReady && !engineError && position.status === 'playing'
          && position.turnColor === humanColor && !thinking && !movePending ? humanColor : undefined,
        dests: position.dests,
        showDests: true,
        events: {
          after: (from, to) => {
            const current = positionRef.current;
            if (!current || current.turnColor !== humanColor || movePending || thinking) return;
            if (current.promotions.some((move) => move.from === from && move.to === to)) {
              setPromotionMove({ from, to });
              return;
            }
            sendApply(`${from}${to}`, current.fen);
          },
        },
      },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: false, visible: false },
    };
    boardApi.current.set(config);
  }, [engineError, engineReady, humanColor, movePending, position, thinking]);

  const choosePromotion = (piece: 'q' | 'r' | 'b' | 'n') => {
    const current = positionRef.current;
    if (promotionMove && current) sendApply(`${promotionMove.from}${promotionMove.to}${piece}`, current.fen);
    setPromotionMove(null);
  };

  if (engineError) {
    return (
      <main className="loading-page">
        <section className="error-card tench-error-card">
          <img className="tench-fish-mark large" src="/tenchlogo.png" alt="" />
          <h2>{fallbackMode ? 'Tench sunucuya ulaşamıyor' : 'Tench şu an suya dalamıyor'}</h2>
          <p>{engineError}</p>
          {!fallbackMode && <><code>cd tench-engine; .\build.bat</code><p>Linux/macOS: <strong>cd tench-engine &amp;&amp; ./build.sh</strong>. Öncesinde Emscripten SDK etkin olmalı.</p></>}
          {fallbackMode && <p>Proje kökünden <strong>npm run dev</strong> ile oyun sunucusunu başlatın.</p>}
          <Link className="secondary-button" to="/">Ana sayfaya dön</Link>
        </section>
      </main>
    );
  }
  if (!position) return <main className="loading-page"><span className="spinner" /> Tench motoru yükleniyor…</main>;

  const isFinished = position.status !== 'playing';
  const resultText = position.status === 'checkmate'
    ? position.turnColor === humanColor ? 'Tench kazandı' : 'Tench’i yendin'
    : position.status === 'stalemate' ? 'Pat — berabere' : position.status === 'draw' ? 'Berabere' : '';
  const moves = Array.from({ length: Math.ceil(position.history.length / 2) }, (_, index) => ({
    number: index + 1,
    white: position.history[index * 2],
    black: position.history[index * 2 + 1],
  }));

  return (
    <main className="game-page tench-game-page">
      <div className="game-layout">
        <section className="board-column">
          <div className="player-strip">
            <img className="player-avatar tench-avatar" src="/tenchlogo.png" alt="" />
            <div className="player-name">Tench Engine<span>{level.name} · Derinlik {depth}</span></div>
            {thinking && <span className="thinking-indicator"><span className="thinking-pulse" />Düşünüyor…</span>}
          </div>
          <div className="board-shell">
            <div className="board" ref={boardElement} />
            {promotionMove && (
              <div className="promotion-backdrop">
                <div className="promotion-picker" role="dialog" aria-label="Terfi taşı seç">
                  <p>Hangi taş olsun?</p>
                  <div className="promotion-options">
                    {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                      <button key={piece} onClick={() => choosePromotion(piece)} aria-label={{ q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At' }[piece]}>
                        <span className={`promotion-piece ${humanColor} ${{ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[piece]}`} />
                      </button>
                    ))}
                  </div>
                  <button className="promotion-cancel" onClick={() => {
                    setPromotionMove(null);
                    boardApi.current?.set({ fen: position.fen });
                  }}>İptal</button>
                </div>
              </div>
            )}
          </div>
          <div className="player-strip">
            <div className="player-avatar">{humanColor === 'white' ? '♙' : '♟'}</div>
            <div className="player-name">Sen <span>{humanColor === 'white' ? 'Beyaz' : 'Siyah'}</span></div>
            <span className="tench-human-tag">OYUNCU</span>
          </div>
        </section>
        <aside className="game-panel">
          <div className="panel-heading"><div><span className={`status-dot ${isFinished ? 'finished' : 'playing'}`} />{isFinished ? resultText : thinking ? 'Tench düşünüyor…' : position.turnColor === humanColor ? 'Sıra sende' : 'Tench’in sırası'}</div><span className="time-control-label">TENCH ENGINE</span></div>
          <div className="tench-level-banner"><img className="tench-fish-mark" src="/tenchlogo.png" alt="" /><div><strong>{level.name}</strong><span>{level.detail}</span></div></div>
          <div className="moves-panel">
            <div className="section-title"><span>Hamleler</span><span>{position.history.length} hamle</span></div>
            <div className="move-list" aria-live="polite">
              {moves.length === 0 ? <p className="empty-moves">{engineReady ? 'İlk hamleni yap.' : 'Motor hazırlanıyor…'}</p> : moves.map((move) => (
                <div className="move-row" key={move.number}>
                  <span className="move-number">{move.number}.</span>
                  <span>{move.white ? `${move.white.slice(0, 2)} → ${move.white.slice(2, 4)}${move.white[4] ?? ''}` : ''}</span>
                  <span>{move.black ? `${move.black.slice(0, 2)} → ${move.black.slice(2, 4)}${move.black[4] ?? ''}` : ''}</span>
                </div>
              ))}
            </div>
          </div>
          {isFinished && <div className="tench-result"><strong>{resultText}</strong><Link className="secondary-button" to="/">Yeni oyun</Link></div>}
          <div className="game-actions"><Link className="text-button" to="/">Oyundan çık</Link><span className="tench-worker-note">{fallbackMode ? 'Sunucu tabanlı yedek motor.' : 'Motor ayrı bir Web Worker’da çalışır.'}</span></div>
          <div className="panel-footer"><span>TENCH · CHECKR</span><span>İyi oyunlar.</span></div>
        </aside>
      </div>
    </main>
  );
}

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false);
  const closeAbout = () => setAboutOpen(false);
  return (
    <>
      <Navbar onAbout={() => setAboutOpen(true)} />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/game/:gameId" element={<Game />} />
        <Route path="/tench" element={<TenchGame />} />
        <Route path="*" element={<Home />} />
      </Routes>
      {aboutOpen && <AboutModal onClose={closeAbout} />}
      <footer className="site-footer"><span>© EKELAB 2026</span><button onClick={() => setAboutOpen(true)}>Hakkında</button></footer>
    </>
  );
}
