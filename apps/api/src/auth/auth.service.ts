import { HttpException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { User } from '../common/types';
import { q } from '../database/database';
import * as users from '../users/users.repository';
import { normalizeProfile, randomLocation } from './profile';

export const signToken = (uid: number) => jwt.sign({ uid }, env.jwtSecret, { expiresIn: '30d' });

/** Resolves "Bearer <jwt>" to a user, or throws 401. Shared by REST, MCP and Genie. */
export async function userFromAuth(header?: string): Promise<User> {
  const token = (header || '').replace(/^Bearer\s+/i, '').trim();
  try {
    const { uid } = jwt.verify(token, env.jwtSecret) as { uid: number };
    const u = await users.findUserById(uid);
    if (u) return u;
  } catch {}
  throw new HttpException({ error: 'unauthorized', message: 'Missing or invalid bearer token' }, 401);
}

async function createUser(email: string, name: string, profileInput: any, password: string | null, isEval = false) {
  const p = normalizeProfile(profileInput);
  const [lat, lng] = randomLocation(p.city);
  const passwordHash = password ? await bcrypt.hash(password, 10) : null;
  return users.insertUser({ email, name, passwordHash, ...p, lat, lng, isEval });
}

/** Evaluation hook: a fresh user with the given profile, returning a token usable as the MCP bearer. */
export async function createEvalUser(profileInput: any) {
  const u = await createUser(`eval-${randomUUID()}@twiggy.local`, 'Eval User', profileInput || {}, null, true);
  return { token: signToken(u.id) };
}

/** Creates the account if the email is free (used for the README demo logins). */
export async function ensureUser(u: { email: string; password: string; name: string; diet: string; allergens: string[]; city: string; budget: number }) {
  if (await users.emailExists(u.email)) return;
  await createUser(u.email, u.name, u, u.password);
}

export async function signup(b: any) {
  if (!b?.email || !b?.password || String(b.password).length < 6) throw new HttpException('email and password (6+ chars) required', 400);
  if (await users.emailExists(b.email)) throw new HttpException('email already registered', 409);
  const email = String(b.email).toLowerCase();
  const u = await createUser(email, b.name || email.split('@')[0], b, String(b.password));
  return { token: signToken(u.id), user: await users.findUserById(u.id) };
}

export async function login(b: any) {
  const u = await users.findCredentialsByEmail(b?.email || '');
  if (!u?.password_hash || !(await bcrypt.compare(String(b?.password || ''), u.password_hash)))
    throw new HttpException('invalid email or password', 401);
  return { token: signToken(u.id), user: await users.findUserById(u.id) };
}

/** Updates diet/allergens/city/budget. Moving city relocates the user and clears the cart. */
export async function updateProfile(u: User, b: any) {
  const p = normalizeProfile({ ...u, ...b });
  const moved = p.city !== u.city;
  const [lat, lng] = moved ? randomLocation(p.city) : [u.lat, u.lng];
  await users.updateUserProfile(u.id, { ...p, lat, lng, name: b.name || null });
  if (moved) await q('DELETE FROM cart_items WHERE user_id=$1', [u.id]);
  return users.findUserById(u.id);
}
