import { useState } from 'react';
import type { User } from '../types';
import { api } from '../lib/api';
import { useGenieChat } from '../hooks/useGenieChat';
import { useCartAndOrders } from '../hooks/useCartAndOrders';
import { CartPanel } from '../components/CartPanel';
import { ChatPanel } from '../components/ChatPanel';
import { Header } from '../components/Header';
import { OrdersPanel } from '../components/OrdersPanel';
import { ProfileEditor } from '../components/ProfileEditor';

type Props = { token: string; user: User; onUserChange: (u: User) => void; onLogout: () => void };

export function MainPage({ token, user, onUserChange, onLogout }: Props) {
  const [editing, setEditing] = useState(false);
  const store = useCartAndOrders(token);
  const chat = useGenieChat(token, { onCart: store.setCart, onOrderPlaced: store.refreshOrders });

  async function saveProfile(draft: User) {
    onUserChange(await api.updateProfile(token, draft));
    setEditing(false);
    store.refreshAll();
  }

  return (
    <div className="app">
      <Header user={user} onEditProfile={() => setEditing(!editing)} onLogout={onLogout} />
      {editing && <ProfileEditor user={user} onSave={saveProfile} />}
      <main>
        <ChatPanel userName={user.name} messages={chat.messages} busy={chat.busy} onSend={chat.send} />
        <aside>
          <CartPanel cart={store.cart} />
          <OrdersPanel orders={store.orders} onCancel={store.cancel} />
        </aside>
      </main>
    </div>
  );
}
