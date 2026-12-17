/**
 * Moves to an element that the state change just made is about to show. React has put a tap's
 * changes on screen by the time a timer runs; an animation frame would wait for a visible page.
 */
export function focusSoon(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus())
}
