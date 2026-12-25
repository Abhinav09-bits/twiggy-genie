import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db, Row } from './db.ts';
import { AppError } from './errors.ts';
import { resolveArea, resolveCity } from './cities.ts';
import { parseAllergens, parseDiet, type Diet } from './guardrails.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface User {
  id: string;
  email: string | null;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number | null;
}
const COLUMNS = 'id, email, name, address, city, lat, lng, diet, allergens, budget';
const toUser = (r: Row): User => ({
  id: r.id, email: r.email, name: r.name, address: r.address, city: r.city, lat: r.lat, lng: r.lng,
  diet: r.diet, allergens: r.allergens, budget: r.budget,
});

export interface ProfileInput {
  name?: string;
  address?: string;
  city?: string;
  area?: string;
  diet?: string;
  allergens?: string[];
  budget?: number | null;
}

function location(input: ProfileInput) {
  const city = resolveCity(input.city || 'Bengaluru');
  const area = resolveArea(city, input.area);
  const line = input.address?.trim();
  return { city, lat: area.lat, lng: area.lng, address: line ? `${line}, ${area.name}, ${city}` : `${area.name}, ${city}` };
}
function diet(input?: string): Diet {
  const parsed = parseDiet(input || 'nonveg');
  if (!parsed) throw new AppError('BAD_DIET', 'Diet must be veg, jain, eggetarian or nonveg.');
  return parsed;
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export async function issueToken(db: Db, userId: string, kind: 'session' | 'mcp', days = 30): Promise<string> {
  const token = `twg_${randomBytes(32).toString('base64url')}`;
  await db.query(`INSERT INTO tokens VALUES ($1, $2, $3, now() + make_interval(days => $4::int))`, [hashToken(token), userId, kind, days]);
  return token;
}
export async function userByToken(db: Db, token: string): Promise<User | null> {
  const cols = COLUMNS.split(', ').map((c) => `u.${c}`).join(', ');
  const [row] = await db.query(
    `SELECT ${cols} FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.expires_at > now()`,
    [hashToken(token)],
  );
  return row ? toUser(row) : null;
}
export const revokeToken = (db: Db, token: string) => db.query('DELETE FROM tokens WHERE token_hash = $1', [hashToken(token)]);

async function insertUser(db: Db, input: ProfileInput, login?: { email: string; hash: string }): Promise<User> {
  const at = location(input);
  const rows = await db.query(
    `INSERT INTO users (email, password_hash, name, address, city, lat, lng, diet, allergens, budget)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (email) DO NOTHING RETURNING ${COLUMNS}`,
    [login?.email ?? null, login?.hash ?? null, input.name?.trim() || 'Guest', at.address, at.city, at.lat, at.lng,
      diet(input.diet), parseAllergens(input.allergens ?? []), input.budget ?? null],
  );
  if (!rows[0]) throw new AppError('EMAIL_TAKEN', 'An account with this email already exists. Log in instead.', 409);
  await db.query('INSERT INTO carts (user_id) VALUES ($1)', [rows[0].id]);
  return toUser(rows[0]);
}

export async function signUp(db: Db, input: ProfileInput & { email: string; password: string }): Promise<User> {
  const salt = randomBytes(16);
  const key = await scrypt(input.password, salt, 64);
  return insertUser(db, input, { email: input.email.trim().toLowerCase(), hash: `${salt.toString('hex')}:${key.toString('hex')}` });
}
export const createEvalUser = (db: Db, input: ProfileInput) => insertUser(db, { ...input, name: 'Eval user' });

const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(64)}`;
export async function logIn(db: Db, email: string, password: string): Promise<User> {
  const [row] = await db.query(`SELECT ${COLUMNS}, password_hash FROM users WHERE email = $1`, [email.trim().toLowerCase()]);
  // Hash even when the email is unknown, so timing does not reveal which emails exist.
  const [salt, key] = (row?.password_hash ?? DUMMY).split(':');
  const ok = timingSafeEqual(await scrypt(password, Buffer.from(salt, 'hex'), 64), Buffer.from(key, 'hex'));
  if (!row || !ok) throw new AppError('BAD_LOGIN', 'That email and password do not match.', 401);
  return toUser(row);
}

export async function updateProfile(db: Db, user: User, input: ProfileInput): Promise<User> {
  const moved = input.city !== undefined || input.area !== undefined || input.address !== undefined;
  const at = moved ? location({ ...input, city: input.city ?? user.city }) : user;
  const [row] = await db.query(
    `UPDATE users SET name=$2, address=$3, city=$4, lat=$5, lng=$6, diet=$7, allergens=$8, budget=$9 WHERE id=$1 RETURNING ${COLUMNS}`,
    [user.id, input.name?.trim() || user.name, at.address, at.city, at.lat, at.lng,
      input.diet ? diet(input.diet) : user.diet, input.allergens ? parseAllergens(input.allergens) : user.allergens,
      input.budget === undefined ? user.budget : input.budget],
  );
  return toUser(row!);
}
