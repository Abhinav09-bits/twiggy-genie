import { createApp } from './app.ts';
import { Commerce } from './commerce.ts';
import { config } from './config.ts';
import { openDb } from './db.ts';

const db = await openDb();
const commerce = new Commerce(db);
const simulator = setInterval(() => commerce.advance().catch((e) => console.error('Order simulator failed:', e.message)), 5000);
const server = createApp(db).listen(config.port, () => {
  console.log(`Twiggy is running at http://localhost:${config.port}  (MCP at /mcp)`);
  if (!config.geminiKey && !config.groqKey && config.llm !== 'mock') console.warn('No GEMINI_API_KEY or GROQ_API_KEY is set, so Genie cannot answer yet. Everything else works.');
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => { clearInterval(simulator); server.close(); server.closeAllConnections(); void db.close().finally(() => process.exit(0)); });
}
