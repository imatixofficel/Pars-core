// lets other modules ask for the full-screen cursor overlay to be shown (it hides itself again when idle)
let show: () => void = () => {};
export const setCursorShow = (f: () => void) => { show = f; };
export const cursorShow = () => show();
