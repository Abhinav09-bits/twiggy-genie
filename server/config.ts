const num = (key: string, fallback: number) => {
  const n = Number(process.env[key]);
  return process.env[key] && Number.isFinite(n) ? n : fallback;
};

export const config = {
  port: num('PORT', 8787),
  databaseUrl: process.env.DATABASE_URL || '',
  dataDir: process.env.PGLITE_DIR ?? '.data/pg',
  production: process.env.NODE_ENV === 'production',
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  modelRpm: num('MODEL_RPM', 0), // most model calls per minute; 0 = no limit of our own
  modelMaxWaitMs: num('MODEL_MAX_WAIT_MS', 12_000), // longest wait for a rate limit before telling the user
  modelStallMs: num('MODEL_STALL_MS', 12_000), // give up on a call that has gone quiet
  groqKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  llm: process.env.LLM_PROVIDER || '', // gemini, groq, or mock (tests and UI work without a key). Empty picks by key.

  confirmationTtlSeconds: num('CONFIRMATION_TTL_SECONDS', 600),
  highValueLimit: 2000,
  maxQtyPerDish: 20,

  // Travel time = straight-line km * road factor / speed
  roadFactor: 1.3,
  speedKmph: 25,

  sim: {
    ACCEPTED: num('SIM_ACCEPTED', 20),
    PREPARING: num('SIM_PREPARING', 60),
    OUT_FOR_DELIVERY: num('SIM_OUT', 120),
    DELIVERED: num('SIM_DELIVERED', 210),
  },
};
