import { Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as DocumentPicker from "expo-document-picker";
import { backupFileName } from "./backup";
import type { Backup } from "./backup";

// Writes the backup to a file and opens the share sheet (Save to Files, AirDrop, mail…).
// Reading the existing data is the only thing done to it.
export async function shareBackup(backup: Backup) {
  const json = JSON.stringify(backup);
  if (!FileSystem.cacheDirectory) throw Error("이 기기에서 파일을 만들 수 없어요.");
  const uri = FileSystem.cacheDirectory + backupFileName(backup.exportedAt);
  await FileSystem.writeAsStringAsync(uri, json);
  // iOS shares the file itself. Android's Share only takes text, so the JSON goes as the message.
  const result = await Share.share(
    Platform.OS === "ios" ? { url: uri } : { message: json, title: backupFileName(backup.exportedAt) },
  );
  return { shared: result.action === Share.sharedAction, bytes: json.length };
}
export async function pickBackupText(): Promise<string | undefined> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/plain", "public.json", "*/*"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.length) return undefined;
  const asset = picked.assets[0];
  if (asset.size && asset.size > 30 * 1024 * 1024) throw Error("파일이 너무 커요.");
  return FileSystem.readAsStringAsync(asset.uri);
}
