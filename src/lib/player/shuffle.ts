export const SHUFFLE_STORAGE_KEY = 'books-on-port-shuffle';
export const MAX_SHUFFLE_HISTORY = 200;

export type RandomIntFn = (maxExclusive: number) => number;

export interface ShuffleSession {
  readonly queueLength: number;
  readonly history: number[];
  readonly cursor: number;
  readonly deck: number[];
}

/**
 * Cryptographically unbiased uniform integer in `[0, maxExclusive)` using rejection sampling
 * so module bias and deterministic PRNG seeds never create predictable cycles.
 */
export function cryptoRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 1) {
    return 0;
  }

  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const uint32Range = 0x1_0000_0000;
    const limit = uint32Range - (uint32Range % maxExclusive);
    const buf = new Uint32Array(1);
    while (true) {
      cryptoObj.getRandomValues(buf);
      const sample = buf[0] ?? 0;
      if (sample < limit) {
        return sample % maxExclusive;
      }
    }
  }

  return Math.floor(Math.random() * maxExclusive);
}

/**
 * In-place Fisher-Yates (Durstenfeld) shuffle over a shallow copy using unbiased CSPRNG draws.
 */
export function shuffleIndices(
  indices: ReadonlyArray<number>,
  randomInt: RandomIntFn = cryptoRandomInt,
): number[] {
  const copy = [...indices];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const current = copy[i];
    const picked = copy[j];
    if (current !== undefined && picked !== undefined) {
      copy[i] = picked;
      copy[j] = current;
    }
  }
  return copy;
}

function appendBoundedHistory(
  history: ReadonlyArray<number>,
  nextIndex: number,
): { history: number[]; cursor: number } {
  const combined = [...history, nextIndex];
  const bounded =
    combined.length > MAX_SHUFFLE_HISTORY
      ? combined.slice(combined.length - MAX_SHUFFLE_HISTORY)
      : combined;
  return {
    history: bounded,
    cursor: bounded.length - 1,
  };
}

function buildFreshCycleDeck(
  queueLength: number,
  lastPlayedIndex: number | null,
  recentHistory: ReadonlyArray<number>,
  randomInt: RandomIntFn,
): number[] {
  if (queueLength <= 1) return [];
  const all = Array.from({ length: queueLength }, (_, i) => i);
  const deck = shuffleIndices(all, randomInt);

  if (lastPlayedIndex !== null && deck[0] === lastPlayedIndex) {
    // Prefer avoiding tracks played near the end of the previous cycle when queue >= 4
    const recentCount = queueLength >= 4 ? Math.min(2, queueLength - 2) : 1;
    const recentTail = new Set(recentHistory.slice(-recentCount));
    recentTail.add(lastPlayedIndex);

    const candidates: number[] = [];
    for (let i = 1; i < deck.length; i += 1) {
      const candidate = deck[i];
      if (candidate !== undefined && !recentTail.has(candidate)) {
        candidates.push(i);
      }
    }
    const swapPos =
      candidates.length > 0
        ? (candidates[randomInt(candidates.length)] ?? 1)
        : 1 + randomInt(deck.length - 1);

    const first = deck[0];
    const swapVal = deck[swapPos];
    if (first !== undefined && swapVal !== undefined) {
      deck[0] = swapVal;
      deck[swapPos] = first;
    }
  }

  return deck;
}

export function createShuffleSession(
  queueLength: number,
  startIndex: number,
  randomInt: RandomIntFn = cryptoRandomInt,
): ShuffleSession {
  if (queueLength <= 0) {
    return { queueLength: 0, history: [], cursor: -1, deck: [] };
  }
  const safeStart = Math.max(0, Math.min(queueLength - 1, startIndex));
  if (queueLength === 1) {
    return { queueLength: 1, history: [0], cursor: 0, deck: [] };
  }

  const remaining: number[] = [];
  for (let i = 0; i < queueLength; i += 1) {
    if (i !== safeStart) remaining.push(i);
  }
  const deck = shuffleIndices(remaining, randomInt);
  return {
    queueLength,
    history: [safeStart],
    cursor: 0,
    deck,
  };
}

export function peekNextShuffleIndex(session: ShuffleSession | null): number | null {
  if (!session || session.queueLength <= 1) return null;
  if (session.cursor >= 0 && session.cursor < session.history.length - 1) {
    return session.history[session.cursor + 1] ?? null;
  }
  return session.deck[0] ?? null;
}

export function stepBackShuffle(
  session: ShuffleSession,
): { session: ShuffleSession; prevIndex: number } | null {
  if (session.cursor <= 0) return null;
  const nextCursor = session.cursor - 1;
  const prevIndex = session.history[nextCursor];
  if (prevIndex === undefined) return null;
  return {
    session: {
      ...session,
      cursor: nextCursor,
    },
    prevIndex,
  };
}

export function advanceShuffle(
  session: ShuffleSession,
  randomInt: RandomIntFn = cryptoRandomInt,
): { session: ShuffleSession; nextIndex: number } | null {
  if (session.queueLength <= 1) return null;

  if (session.cursor >= 0 && session.cursor < session.history.length - 1) {
    const nextCursor = session.cursor + 1;
    const forwardIndex = session.history[nextCursor];
    if (forwardIndex !== undefined) {
      return {
        session: {
          ...session,
          cursor: nextCursor,
        },
        nextIndex: forwardIndex,
      };
    }
  }

  const currentIndex = session.history[session.cursor] ?? null;
  const sourceDeck =
    session.deck.length > 0
      ? session.deck
      : buildFreshCycleDeck(session.queueLength, currentIndex, session.history, randomInt);

  const [nextIndex, ...restDeck] = sourceDeck;
  if (nextIndex === undefined) return null;

  const { history, cursor } = appendBoundedHistory(session.history.slice(0, session.cursor + 1), nextIndex);
  // Pre-materialize the next CSPRNG round immediately when this round empties so gapless preloading works 24/7
  const nextDeck =
    restDeck.length > 0
      ? restDeck
      : buildFreshCycleDeck(session.queueLength, nextIndex, history, randomInt);

  return {
    session: {
      queueLength: session.queueLength,
      history,
      cursor,
      deck: nextDeck,
    },
    nextIndex,
  };
}

export function jumpShuffleToIndex(
  session: ShuffleSession,
  targetIndex: number,
  randomInt: RandomIntFn = cryptoRandomInt,
): ShuffleSession {
  if (session.queueLength <= 0) return session;
  const clamped = Math.max(0, Math.min(session.queueLength - 1, targetIndex));
  const currentIndex = session.history[session.cursor];
  if (currentIndex === clamped) {
    return session;
  }

  const { history, cursor } = appendBoundedHistory(session.history.slice(0, session.cursor + 1), clamped);
  const filteredDeck = session.deck.filter((idx) => idx !== clamped);
  const nextDeck =
    session.queueLength <= 1
      ? []
      : filteredDeck.length > 0
        ? filteredDeck
        : buildFreshCycleDeck(session.queueLength, clamped, history, randomInt);

  return {
    queueLength: session.queueLength,
    history,
    cursor,
    deck: nextDeck,
  };
}

export function readStoredShuffle(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SHUFFLE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistShuffle(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHUFFLE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors in restricted contexts
  }
}
