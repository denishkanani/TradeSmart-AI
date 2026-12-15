type AngelOneMasterRow = {
  token?: string;
  symbol?: string;
  name?: string;
  exch_seg?: string;
  instrumenttype?: string;
};

type MasterCache = {
  rows: AngelOneMasterRow[];
  expiresAt: number;
};

let cache: MasterCache | null = null;
let loading: Promise<AngelOneMasterRow[]> | null = null;

const MASTER_URL =
  'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function cleanSymbol(value: string): string {
  return value.trim().toUpperCase().replace(/-EQ$/, '');
}

async function loadMaster(): Promise<AngelOneMasterRow[]> {
  if (cache && cache.expiresAt > Date.now()) return cache.rows;
  if (loading) return loading;

  loading = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(MASTER_URL, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`Angel One Scrip Master returned HTTP ${response.status}.`);
      }

      const payload: unknown = await response.json();

      if (!Array.isArray(payload) || payload.length === 0) {
        throw new Error('Angel One Scrip Master response is invalid.');
      }

      const rows = payload as AngelOneMasterRow[];

      cache = {
        rows,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };

      return rows;
    } finally {
      clearTimeout(timeout);
      loading = null;
    }
  })();

  return loading;
}

export async function resolveAngelOneCashInstrument(
  exchange: 'NSE' | 'BSE',
  symbol: string,
): Promise<{ exchangeType: 1 | 3; token: string; symbol: string }> {
  const clean = cleanSymbol(symbol);

  if (!/^[A-Z0-9&._-]{1,30}$/.test(clean)) {
    throw new Error('Invalid stock symbol.');
  }

  const rows = await loadMaster();
  const segmentAliases = exchange === 'NSE'
    ? new Set(['NSE', 'NSE_CM'])
    : new Set(['BSE', 'BSE_CM']);

  const matches = rows.filter((row) => {
    const rowSegment = (row.exch_seg ?? '').trim().toUpperCase();
    const rowSymbol = cleanSymbol(row.symbol ?? '');
    const instrumentType = (row.instrumenttype ?? '').trim().toUpperCase();

    return (
      segmentAliases.has(rowSegment) &&
      rowSymbol === clean &&
      instrumentType === '' &&
      typeof row.token === 'string' &&
      /^[0-9]{1,25}$/.test(row.token)
    );
  });

  if (matches.length !== 1) {
    throw new Error(
      matches.length === 0
        ? `Angel One cash instrument not found: ${exchange}:${clean}`
        : `Angel One instrument mapping is ambiguous: ${exchange}:${clean}`,
    );
  }

  return {
    exchangeType: exchange === 'NSE' ? 1 : 3,
    token: matches[0].token!,
    symbol: clean,
  };
}
