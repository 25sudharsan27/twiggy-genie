import { User } from '../common/types';
import { one, q } from '../database/database';

const USER_COLUMNS = 'id, name, diet, allergens, city, budget, lat, lng';

export const findUserById = (id: number) => one<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id=$1`, [id]);

export const findCredentialsByEmail = (email: string) =>
  one<{ id: number; password_hash: string | null }>('SELECT id, password_hash FROM users WHERE lower(email)=lower($1)', [email]);

export const emailExists = async (email: string) => !!(await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [email]));

export type NewUser = { email: string; name: string; passwordHash: string | null; diet: string; allergens: string[]; city: string; budget: number; lat: number; lng: number; isEval: boolean };

export const insertUser = (u: NewUser) =>
  one<{ id: number }>(
    `INSERT INTO users (email,name,password_hash,diet,allergens,city,budget,lat,lng,is_eval) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [u.email, u.name, u.passwordHash, u.diet, u.allergens, u.city, u.budget, u.lat, u.lng, u.isEval],
  );

export const updateUserProfile = (id: number, p: { diet: string; allergens: string[]; city: string; budget: number; lat: number; lng: number; name?: string | null }) =>
  q('UPDATE users SET diet=$2, allergens=$3, city=$4, budget=$5, lat=$6, lng=$7, name=COALESCE($8,name) WHERE id=$1',
    [id, p.diet, p.allergens, p.city, p.budget, p.lat, p.lng, p.name ?? null]);
