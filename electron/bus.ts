import type { ChatEvent } from "../shared/types";
let _emit: (e: ChatEvent) => void = () => {};
export const setEmitter = (f: (e: ChatEvent) => void) => (_emit = f);
export const emitChat = (e: ChatEvent) => _emit(e);
export let broadcast: (channel: string, payload: any) => void = () => {};
export const setBroadcast = (f: typeof broadcast) => (broadcast = f);
