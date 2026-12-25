/** Creates the tables and loads the dataset. The server also does this on first start. */
import { openDb } from './db.ts';

const db = await openDb();
const [n] = await db.query('SELECT (SELECT count(*)::int FROM restaurants) AS restaurants, (SELECT count(*)::int FROM dishes) AS dishes');
console.log(`Ready: ${n!.restaurants} restaurants, ${n!.dishes} dishes.`);
await db.close();
