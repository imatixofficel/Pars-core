import "./Loader.css";
import { useTranslation } from "react-i18next";
// From Uiverse.io by kennyotsu (MIT). Same look & animation; only the words change.
const WORDS_FA = ["کدنویسی", "تصویر", "ویدیو", "صدا", "کدنویسی"]; // last = first for a seamless loop
const WORDS_EN = ["Coding", "Images", "Video", "Audio", "Coding"];
export default function Loader() {
  const { i18n } = useTranslation(); const words = i18n.language === "fa" || i18n.language === "ar" ? WORDS_FA : WORDS_EN;
  return (
    <div className="pars-loader-card"><div className="pars-loader"><p>Pars AI</p><div className="pars-loader-words">{words.map((w, i) => <span className="pars-loader-word" key={i}>{w}</span>)}</div></div></div>
  );
}
