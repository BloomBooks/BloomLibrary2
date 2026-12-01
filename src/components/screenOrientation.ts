// Safari on iOS has screen.orientation but no unlock(), and where unlock() does exist the spec
// lets it throw when locking isn't supported. Either way there is nothing to undo.
export function unlockScreenOrientation(): void {
    try {
        window.screen.orientation?.unlock?.();
    } catch {
        // Locking isn't supported here, so the orientation was never locked.
    }
}
