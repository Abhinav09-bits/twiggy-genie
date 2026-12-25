/** Speech in and out through the browser. Listening works in Chrome, Edge and Safari. */
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const canListen = !!Recognition;
export const canSpeak = 'speechSynthesis' in window;

export function listen(lang: string, on: { text(t: string, final: boolean): void; end(): void; error(message: string): void }): () => void {
  const r = new Recognition();
  r.lang = lang;
  r.interimResults = true;
  r.onresult = (e: any) => {
    const text = [...e.results].map((x: any) => x[0].transcript).join('');
    on.text(text, e.results[e.results.length - 1].isFinal);
  };
  r.onerror = (e: any) => {
    if (e.error === 'not-allowed') on.error('Allow the microphone in your browser settings, then try again.');
    else if (e.error === 'no-speech') on.error('Nothing was heard. Tap the microphone and speak.');
    else if (e.error !== 'aborted') on.error('Voice is not working right now. Type your order instead.');
  };
  r.onend = on.end;
  r.start();
  return () => r.stop();
}

export function speak(text: string) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/₹\s?([\d,]+)/g, '$1 rupees'));
  u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-') === u.lang);
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}
export const hush = () => canSpeak && speechSynthesis.cancel();
