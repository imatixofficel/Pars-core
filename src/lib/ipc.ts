declare global { interface Window { pars: { invoke: (ch: string, ...a: any[]) => Promise<any>; on: (ch: string, cb: (p: any) => void) => () => void; platform: string; pathOf: (f: File) => string } } }
export const ipc = (ch: string, ...a: any[]) => window.pars.invoke(ch, ...a);
export const on = (ch: string, cb: (p: any) => void) => window.pars.on(ch, cb);
