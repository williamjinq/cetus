import { api } from "@/lib/api";
import { tt } from "@/lib/i18n";

/** Relaunch to apply a downloaded update, asking first when that would stop
 *  running work. */
export async function restartToUpdate(): Promise<void> {
  // If the check itself fails, ask rather than risk killing something.
  const busy = await api.restartWouldInterrupt().catch(() => true);
  if (busy && !window.confirm(tt("common", "update.restartConfirm"))) return;
  await api.relaunchApp();
}
