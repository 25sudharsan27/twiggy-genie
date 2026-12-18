import { FormEvent, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../types';
import { suggestions } from '../constants';
import { useVoiceInput } from '../hooks/useVoiceInput';
import { MessageBubble } from './MessageBubble';

type Props = { userName: string; messages: ChatMessage[]; busy: boolean; onSend: (text: string) => void };

export function ChatPanel({ userName, messages, busy, onSend }: Props) {
  const [input, setInput] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoiceInput(onSend);

  // Block body on purpose: newer browsers return a Promise from scrollIntoView, and React
  // would treat an arrow's return value as the effect's cleanup function.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSend(input);
    setInput('');
  }

  return (
    <section className="chat">
      <div className="msgs">
        {!messages.length && (
          <div className="hello">
            <h2>Hi {userName.split(' ')[0]}! What are you craving?</h2>
            <div className="sugg">{suggestions().map((s) => <button key={s} onClick={() => onSend(s)}>{s}</button>)}</div>
          </div>
        )}
        {messages.map((m, i) => <MessageBubble key={i} message={m} isLast={i === messages.length - 1} busy={busy} onSend={onSend} />)}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <button type="button" className={'mic ' + (voice.listening ? 'on' : '')} onClick={voice.start} title="Speak">🎤</button>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={busy ? 'Genie is working…' : 'e.g. 2 masala dosa from somewhere open, under ₹300'} />
        <button className="primary" disabled={busy}>Send</button>
      </form>
    </section>
  );
}
