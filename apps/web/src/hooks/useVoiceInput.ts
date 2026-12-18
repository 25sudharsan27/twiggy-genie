import { useState } from 'react';

/** Web Speech API voice input (Chrome/Edge). Calls onText with the final transcript. */
export function useVoiceInput(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);

  function start() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input is not supported in this browser (try Chrome).');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e: any) => onText(e.results[0][0].transcript);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return { listening, start };
}
