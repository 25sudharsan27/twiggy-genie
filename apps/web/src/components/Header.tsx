import type { User } from '../types';

type Props = { user: User; onEditProfile: () => void; onLogout: () => void };

export function Header({ user, onEditProfile, onLogout }: Props) {
  return (
    <header>
      <b>🧞 Twiggy Genie</b>
      <div className="prof" onClick={onEditProfile} title="Edit profile">
        <span className="tag">{user.diet}</span>
        {user.allergens.map((a) => <span key={a} className="tag warn">no {a}</span>)}
        <span className="tag">{user.city}</span>
        <span className="tag">₹{user.budget}</span> ✎
      </div>
      <button className="link" onClick={onLogout}>Log out</button>
    </header>
  );
}
