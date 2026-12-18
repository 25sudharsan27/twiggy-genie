import { useAuth } from './hooks/useAuth';
import { AuthScreen } from './components/AuthScreen';
import { MainPage } from './pages/MainPage';

export default function App() {
  const { token, user, setUser, login, logout } = useAuth();
  if (!token) return <AuthScreen onToken={login} />;
  if (!user) return <div className="center">Loading…</div>;
  return <MainPage token={token} user={user} onUserChange={setUser} onLogout={logout} />;
}
