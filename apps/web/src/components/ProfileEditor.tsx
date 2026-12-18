import { useState } from 'react';
import type { User } from '../types';
import { ProfileFields } from './ProfileFields';

export function ProfileEditor({ user, onSave }: { user: User; onSave: (u: User) => void }) {
  const [draft, setDraft] = useState<User>({ ...user });
  return (
    <div className="editor card">
      <ProfileFields value={draft} onChange={setDraft} />
      <button className="primary" onClick={() => onSave(draft)}>Save profile</button>
    </div>
  );
}
