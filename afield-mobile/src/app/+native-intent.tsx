// The iOS share extension reopens the app with afield://dataUrl=<key>. That is not a screen:
// send it to the inbox while ShareIntentBridge reads the shared payload from the native module.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes("dataUrl=")) return "/inbox";
    return path;
  } catch {
    return "/chapters";
  }
}
