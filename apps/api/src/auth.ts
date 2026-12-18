import { Body, Controller, Get, HttpException, Post, Put, Req } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { getUser, User } from './commerce';
import { one, q } from './db';
import { DIETS, normAllergen, normDiet } from './guardrails';
import { CITIES } from './seed';

const SECRET = process.env.JWT_SECRET || 'twiggy-dev-secret-change-me';
export const sign = (uid: number) => jwt.sign({ uid }, SECRET, { expiresIn: '30d' });

export async function userFromAuth(header?: string): Promise<User> {
  const tok = (header || '').replace(/^Bearer\s+/i, '').trim();
  try {
    const { uid } = jwt.verify(tok, SECRET) as any;
    const u = await getUser(uid);
    if (u) return u;
  } catch {}
  throw new HttpException({ error: 'unauthorized', message: 'Missing or invalid bearer token' }, 401);
}

function normCity(c?: string) {
  const k = Object.keys(CITIES).find((x) => x.toLowerCase() === (c || '').trim().toLowerCase());
  if (k) return k;
  if (/bangalore/i.test(c || '')) return 'Bengaluru';
  if (/bombay/i.test(c || '')) return 'Mumbai';
  if (/new delhi|ncr|gurgaon|noida/i.test(c || '')) return 'Delhi';
  if (/madras/i.test(c || '')) return 'Chennai';
  return 'Bengaluru';
}
const loc = (city: string) => { const [lat, lng] = CITIES[city]; return [lat + (Math.random() - 0.5) * 0.08, lng + (Math.random() - 0.5) * 0.08]; };

function profile(b: any) {
  const city = normCity(b.city);
  const allergens = Array.isArray(b.allergens) ? [...new Set(b.allergens.map((a: any) => normAllergen(String(a))).filter(Boolean))] : [];
  const budget = Number.isFinite(+b.budget) && +b.budget > 0 ? Math.round(+b.budget) : 500;
  return { diet: normDiet(b.diet), allergens, city, budget };
}

async function createUser(email: string, name: string, b: any, pw: string | null, isEval = false) {
  const p = profile(b);
  const [lat, lng] = loc(p.city);
  return one(`INSERT INTO users (email,name,password_hash,diet,allergens,city,budget,lat,lng,is_eval) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [email, name, pw ? await bcrypt.hash(pw, 10) : null, p.diet, p.allergens, p.city, p.budget, lat, lng, isEval]);
}

@Controller('api')
export class AuthController {
  /** Evaluation hook: creates a fresh user with the given profile and returns an MCP bearer token. */
  @Post('eval/token')
  async evalToken(@Body() b: any) {
    if (b?.diet && !DIETS.includes(normDiet(b.diet))) throw new HttpException('bad diet', 400);
    const u = await createUser(`eval-${randomUUID()}@twiggy.local`, 'Eval User', b || {}, null, true);
    return { token: sign(u.id) };
  }

  @Post('auth/signup')
  async signup(@Body() b: any) {
    if (!b?.email || !b?.password || String(b.password).length < 6) throw new HttpException('email and password (6+ chars) required', 400);
    if (await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [b.email])) throw new HttpException('email already registered', 409);
    const u = await createUser(String(b.email).toLowerCase(), b.name || String(b.email).split('@')[0], b, String(b.password));
    return { token: sign(u.id), user: await getUser(u.id) };
  }

  @Post('auth/login')
  async login(@Body() b: any) {
    const u = await one('SELECT id, password_hash FROM users WHERE lower(email)=lower($1)', [b?.email || '']);
    if (!u?.password_hash || !(await bcrypt.compare(String(b.password || ''), u.password_hash))) throw new HttpException('invalid email or password', 401);
    return { token: sign(u.id), user: await getUser(u.id) };
  }

  @Get('me')
  me(@Req() req: any) { return userFromAuth(req.headers.authorization); }

  @Put('me')
  async update(@Req() req: any, @Body() b: any) {
    const u = await userFromAuth(req.headers.authorization);
    const p = profile({ ...u, ...b });
    const moved = p.city !== u.city;
    const [lat, lng] = moved ? loc(p.city) : [u.lat, u.lng];
    await q('UPDATE users SET diet=$2, allergens=$3, city=$4, budget=$5, lat=$6, lng=$7, name=COALESCE($8,name) WHERE id=$1', [u.id, p.diet, p.allergens, p.city, p.budget, lat, lng, b.name || null]);
    if (moved) await q('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
    return getUser(u.id);
  }
}
