import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import fa from "./fa"; import en from "./en"; import ar from "./ar"; import tr from "./tr";
export const LANGS = [{ code: "fa", label: "فارسی", dir: "rtl" }, { code: "en", label: "English", dir: "ltr" }, { code: "ar", label: "العربية", dir: "rtl" }, { code: "tr", label: "Türkçe", dir: "ltr" }] as const;
i18n.use(initReactI18next).init({ resources: { fa: { translation: fa }, en: { translation: en }, ar: { translation: ar }, tr: { translation: tr } }, lng: "fa", fallbackLng: ["en"], interpolation: { escapeValue: false } });
export const dirOf = (l: string) => LANGS.find((x) => x.code === l)?.dir || "ltr";
export default i18n;
