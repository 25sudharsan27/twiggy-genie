import { FormEvent, useState } from 'react';
import type { ProfileInput } from '../types';
import { api } from '../lib/api';
import { ProfileFields } from './ProfileFields';

type Mode = 'signup' | 'login';
const EMPTY: ProfileInput = { name: '', email: '', password: '', diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 };

export function AuthScreen({ onToken }: { onToken: (token: string) => void }) {
  const [mode, setMode] = useState<Mode>('signup');
  const [form, setForm] = useState<ProfileInput>(EMPTY);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const { token } = mode === 'signup' ? await api.signup(form) : await api.login({ email: form.email!, password: form.password! });
      onToken(token);
    } catch (err: any) {
      setError(err.message);
    }
  }

  const tryDemo = async () => onToken((await api.demoToken()).token);

  return (
    <div className="auth">
      <form onSubmit={submit} className="card">
        <h1>🧞 Twiggy <span>Genie</span></h1>
        <p className="muted">Order food by chatting. Your diet and allergies are enforced on every order.</p>
        <div className="tabs">
          {(['signup', 'login'] as const).map((m) => (
            <button type="button" key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'signup' ? 'Sign up' : 'Log in'}</button>
          ))}
        </div>
        {mode === 'signup' && <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <input placeholder="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input placeholder="Password (6+ chars)" type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {mode === 'signup' && <ProfileFields value={form} onChange={setForm} />}
        {error && <div className="err">{error}</div>}
        <button className="primary">{mode === 'signup' ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={tryDemo}>Try instantly with a demo profile (veg, peanut allergy, Bengaluru)</button>
      </form>
    </div>
  );
}
