import { backupFileName } from "./backup";
import type { Backup } from "./backup";
import * as DocumentPicker from "expo-document-picker";
import { readAsStringAsync } from "./web/files";

export async function shareBackup(backup: Backup) {
  const json = JSON.stringify(backup);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.download = backupFileName(backup.exportedAt);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return { shared: true, bytes: json.length };
}
export async function pickBackupText(): Promise<string | undefined> {
  const picked = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "*/*"], multiple: false });
  if (picked.canceled || !picked.assets?.length) return undefined;
  return readAsStringAsync(picked.assets[0].uri);
}
