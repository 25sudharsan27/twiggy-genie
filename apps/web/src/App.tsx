import { useEffect, useRef, useState } from 'react';

type User = { id: number; name: string; diet: string; allergens: string[]; city: string; budget: number };
type ToolEv = { id: string; name: string; input?: any; output?: any };
type Msg = { role: 'user' | 'assistant'; text: string; tools: ToolEv[]; preview?: any; order?: any; meta?: any; error?: string };
type Cart = { restaurant: any; items: any[]; subtotal: number; item_count: number; within_budget?: boolean };

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'];
const ALLERGENS = ['dairy', 'gluten', 'nuts', 'peanuts', 'soy', 'egg', 'shellfish', 'fish', 'sesame'];
const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const api = async (path: string, token: string | null, opts: RequestInit = {}) => {
  const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.error || r.statusText);
  return j;
};

function suggestions() {
  const h = new Date().getHours();
  const meal = h < 11 ? ['Idli and filter coffee for breakfast', 'Something light under ₹200'] : h < 16 ? ['Veg thali for lunch under ₹350', 'Biryani for 2'] : h < 19 ? ['Evening snacks: momos or dhokla', 'Cold coffee and a sandwich'] : ['Paneer butter masala with 2 naan', 'Pizza for 4 friends'];
  return [...meal, 'Kuch spicy chahiye, budget 300', 'Track my last order'];
}

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('tg_token'));
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    if (!token) return;
    api('/api/me', token).then(setUser).catch(() => { localStorage.removeItem('tg_token'); setToken(null); });
  }, [token]);
  const logout = () => { localStorage.removeItem('tg_token'); setToken(null); setUser(null); };
  if (!token) return <Auth onToken={(t) => { localStorage.setItem('tg_token', t); setToken(t); }} />;
  if (!user) return <div className="center">Loading…</div>;
  return <Main token={token} user={user} setUser={setUser} logout={logout} />;
}

function Auth({ onToken }: { onToken: (t: string) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [f, setF] = useState<any>({ name: '', email: '', password: '', diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
  const [err, setErr] = useState('');
  const submit = async (e: any) => {
    e.preventDefault(); setErr('');
    try { onToken((await api(`/api/auth/${mode}`, null, { method: 'POST', body: JSON.stringify(f) })).token); } catch (x: any) { setErr(x.message); }
  };
  const demo = async () => onToken((await api('/api/eval/token', null, { method: 'POST', body: JSON.stringify({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 600 }) })).token);
  return (
    <div className="auth">
      <form onSubmit={submit} className="card">
        <h1>🧞 Twiggy <span>Genie</span></h1>
        <p className="muted">Order food by chatting. Your diet and allergies are enforced on every order.</p>
        <div className="tabs">{(['signup', 'login'] as const).map((m) => <button type="button" key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'signup' ? 'Sign up' : 'Log in'}</button>)}</div>
        {mode === 'signup' && <input placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
        <input placeholder="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input placeholder="Password (6+ chars)" type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {mode === 'signup' && <ProfileFields f={f} setF={setF} />}
        {err && <div className="err">{err}</div>}
        <button className="primary">{mode === 'signup' ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={demo}>Try instantly with a demo profile (veg, peanut allergy, Bengaluru)</button>
      </form>
    </div>
  );
}

function ProfileFields({ f, setF }: any) {
  return (
    <div className="pf">
      <label>Diet<select value={f.diet} onChange={(e) => setF({ ...f, diet: e.target.value })}>{DIETS.map((d) => <option key={d}>{d}</option>)}</select></label>
      <label>City<select value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{CITIES.map((d) => <option key={d}>{d}</option>)}</select></label>
      <label>Budget ₹<input type="number" value={f.budget} onChange={(e) => setF({ ...f, budget: +e.target.value })} /></label>
      <div className="chips">{ALLERGENS.map((a) => <span key={a} className={'chip ' + (f.allergens.includes(a) ? 'on' : '')} onClick={() => setF({ ...f, allergens: f.allergens.includes(a) ? f.allergens.filter((x: string) => x !== a) : [...f.allergens, a] })}>{a}</span>)}</div>
    </div>
  );
}

function historyOf(msgs: Msg[]) {
  // Tool results are folded into a compact log so the next turn still knows dish_ids and confirmation ids.
  return msgs.filter((m) => m.text || m.tools.length).map((m) => ({
    role: m.role,
    content: m.role === 'user' ? m.text : (m.text || '(tool calls only)') + (m.tools.length ? `\n<tool_log>${m.tools.map((t) => `${t.name}(${JSON.stringify(t.input)}) -> ${JSON.stringify(t.output).slice(0, 900)}`).join('\n')}</tool_log>` : ''),
  }));
}

function Main({ token, user, setUser, logout }: { token: string; user: User; setUser: (u: User) => void; logout: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [editing, setEditing] = useState(false);
  const [listening, setListening] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const refresh = () => { api('/api/cart', token).then(setCart); api('/api/orders', token).then(setOrders); };
  useEffect(() => {
    refresh();
    const es = new EventSource(`/api/orders-stream?token=${token}`);
    es.onmessage = () => api('/api/orders', token).then(setOrders);
    return () => es.close();
  }, [token]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', text, tools: [] }, { role: 'assistant', text: '', tools: [] }];
    setMsgs(next); setInput(''); setBusy(true);
    const patch = (fn: (m: Msg) => void) => setMsgs((ms) => { const c = [...ms]; const m = { ...c[c.length - 1], tools: [...c[c.length - 1].tools] }; fn(m); c[c.length - 1] = m; return c; });
    try {
      const r = await fetch('/api/genie/chat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: historyOf(next.slice(0, -1)) }) });
      const reader = r.body!.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /event: (.*)/.exec(chunk)?.[1]; const data = JSON.parse(/data: (.*)/s.exec(chunk)?.[1] || '{}');
          if (ev === 'text') patch((m) => { m.text += data.delta; });
          else if (ev === 'tool-call') patch((m) => { m.tools.push({ id: data.id, name: data.name, input: data.input }); });
          else if (ev === 'tool-result') patch((m) => { const t = m.tools.find((x) => x.id === data.id); if (t) m.tools[m.tools.indexOf(t)] = { ...t, output: data.output }; });
          else if (ev === 'cart') setCart(data);
          else if (ev === 'preview') patch((m) => { m.preview = data; });
          else if (ev === 'order') { patch((m) => { m.order = data; m.preview = undefined; }); api('/api/orders', token).then(setOrders); }
          else if (ev === 'error') patch((m) => { m.error = data.message; });
          else if (ev === 'done') patch((m) => { m.meta = data; });
        }
      }
    } catch (e: any) { patch((m) => { m.error = e.message; }); }
    setBusy(false);
  }

  function voice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return alert('Voice input is not supported in this browser (try Chrome).');
    const r = new SR(); r.lang = 'en-IN'; r.interimResults = false;
    r.onresult = (e: any) => send(e.results[0][0].transcript);
    r.onend = () => setListening(false); setListening(true); r.start();
  }

  async function saveProfile(p: any) { setUser(await api('/api/me', token, { method: 'PUT', body: JSON.stringify(p) })); setEditing(false); refresh(); }

  return (
    <div className="app">
      <header>
        <b>🧞 Twiggy Genie</b>
        <div className="prof" onClick={() => setEditing(!editing)} title="Edit profile">
          <span className="tag">{user.diet}</span>{user.allergens.map((a) => <span key={a} className="tag warn">no {a}</span>)}<span className="tag">{user.city}</span><span className="tag">₹{user.budget}</span> ✎
        </div>
        <button className="link" onClick={logout}>Log out</button>
      </header>
      {editing && <ProfileEditor user={user} onSave={saveProfile} />}
      <main>
        <section className="chat">
          <div className="msgs">
            {!msgs.length && <div className="hello"><h2>Hi {user.name.split(' ')[0]}! What are you craving?</h2><div className="sugg">{suggestions().map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div></div>}
            {msgs.map((m, i) => <Bubble key={i} m={m} onYes={() => send('Yes, place it')} onNo={() => send('No, wait')} busy={busy} last={i === msgs.length - 1} />)}
            <div ref={end} />
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <button type="button" className={'mic ' + (listening ? 'on' : '')} onClick={voice} title="Speak">🎤</button>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={busy ? 'Genie is working…' : 'e.g. 2 masala dosa from somewhere open, under ₹300'} />
            <button className="primary" disabled={busy}>Send</button>
          </form>
        </section>
        <aside>
          <CartPanel cart={cart} />
          <Orders orders={orders} token={token} onChange={() => api('/api/orders', token).then(setOrders)} />
        </aside>
      </main>
    </div>
  );
}

function ProfileEditor({ user, onSave }: { user: User; onSave: (p: any) => void }) {
  const [f, setF] = useState<any>({ ...user });
  return <div className="editor card"><ProfileFields f={f} setF={setF} /><button className="primary" onClick={() => onSave(f)}>Save profile</button></div>;
}

function Bubble({ m, onYes, onNo, busy, last }: { m: Msg; onYes: () => void; onNo: () => void; busy: boolean; last: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className={'bubble ' + m.role}>
      {m.tools.length > 0 && <div className="tools">{m.tools.map((t, i) => (
        <div key={t.id + i} className={'tool ' + (t.output ? (t.output.error ? 'bad' : 'ok') : 'run')} onClick={() => setOpen(open === i ? null : i)}>
          <span>{t.output ? (t.output.error ? '⛔' : '✓') : '⏳'} {t.name}</span>
          {t.output?.error && <small> {t.output.error.code}</small>}
          {open === i && <pre>{JSON.stringify({ input: t.input, output: t.output }, null, 2)}</pre>}
        </div>))}</div>}
      {m.text && <div className="text">{m.text}</div>}
      {!m.text && m.role === 'assistant' && busy && last && <div className="typing">●●●</div>}
      {m.preview && <div className="preview">
        <b>Confirm order · {m.preview.restaurant.name}</b>
        {m.preview.items.map((i: any) => <div key={i.dish_id} className="row"><span>{i.qty} × {i.name}</span><span>₹{i.line_total}</span></div>)}
        <div className="row muted"><span>Delivery + taxes</span><span>₹{m.preview.delivery_fee + m.preview.taxes}</span></div>
        <div className="row"><b>Total</b><b>₹{m.preview.total}</b></div>
        <div className="muted">ETA ~{m.preview.eta_minutes} min · valid 5 min</div>
        {m.preview.warnings?.map((w: string) => <div key={w} className="warnline">⚠ {w}</div>)}
        {last && !busy && <div className="btns"><button className="primary" onClick={onYes}>Yes, place it</button><button onClick={onNo}>Not yet</button></div>}
      </div>}
      {m.order && <div className="placed">✅ Order {m.order.order_id} placed · ₹{m.order.total} · ETA {m.order.eta_minutes} min</div>}
      {m.error && <div className="err">{m.error}</div>}
      {m.meta?.latencyMs > 0 && <div className="meta">{m.meta.toolCalls} tool calls · {(m.meta.latencyMs / 1000).toFixed(1)}s · {m.meta.inputTokens + m.meta.outputTokens || 0} tokens</div>}
    </div>
  );
}

function CartPanel({ cart }: { cart: Cart | null }) {
  return (
    <div className="card cart">
      <h3>🛒 Cart</h3>
      {!cart?.items.length ? <p className="muted">Empty. Ask Genie to add something.</p> : <>
        <div className="muted">{cart.restaurant?.name}{cart.restaurant && !cart.restaurant.open_now && ' · closed'}</div>
        {cart.items.map((i) => <div key={i.dish_id} className="row"><span><i className={'dot ' + i.diet} />{i.qty} × {i.name}</span><span>₹{i.line_total}</span></div>)}
        <div className="row"><b>Subtotal</b><b>₹{cart.subtotal}</b></div>
        {cart.within_budget === false && <div className="warnline">Over your budget</div>}
      </>}
    </div>
  );
}

function Orders({ orders, token, onChange }: { orders: any[]; token: string; onChange: () => void }) {
  if (!orders.length) return null;
  return (
    <div className="card">
      <h3>📦 Orders</h3>
      {orders.slice(0, 4).map((o) => {
        const idx = STAGES.indexOf(o.status);
        return (
          <div key={o.order_id} className="order">
            <div className="row"><b>{o.restaurant}</b><span>₹{o.total}</span></div>
            {o.status === 'CANCELLED' ? <div className="warnline">Cancelled</div> :
              <div className="stages">{STAGES.map((s, i) => <span key={s} className={i <= idx ? 'done' : ''} title={s}>{s.replace(/_/g, ' ').toLowerCase()}</span>)}</div>}
            {['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status) && <button className="link" onClick={async () => { await fetch(`/api/orders/${o.order_id}/cancel`, { method: 'POST', headers: { authorization: `Bearer ${token}` } }); onChange(); }}>Cancel</button>}
          </div>
        );
      })}
    </div>
  );
}
