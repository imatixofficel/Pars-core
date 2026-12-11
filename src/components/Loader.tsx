import "./Loader.css";
// From Uiverse.io by kennyotsu (MIT). Same look & animation; only the words change.
const WORDS = ["Coding", "Images", "Video", "Audio", "Coding"]; // last = first for a seamless loop
export default function Loader() {
  return (
    <div className="pars-loader-card"><div className="pars-loader"><p>PARS ai</p><div className="pars-loader-words">{WORDS.map((w, i) => <span className="pars-loader-word" key={i}>{w}</span>)}</div></div></div>
  );
}
