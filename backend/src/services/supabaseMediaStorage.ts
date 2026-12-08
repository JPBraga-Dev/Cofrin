import { randomUUID } from "node:crypto";
import { requestSupabase } from "../infrastructure/supabaseClient.js";
import { transactionEffectsContext } from "../data/databaseContext.js";
import { AppError } from "../core/appError.js";
import type { ProfileImageStorage } from "./avatarStorage.js";

export const usesSupabaseMedia = () => process.env.MEDIA_PROVIDER === "supabase";
const bucket = "cofrin-media";
async function removeNow(kind: "avatars" | "covers", path: string) {
  const { error } = await requestSupabase().storage.from(bucket).remove([`${kind}/${path}`]);
  if (error) throw new AppError(503, "MEDIA_STORAGE_UNAVAILABLE", "Não foi possível remover a imagem agora.");
}
async function save(kind: "avatars" | "covers", userId: string, version: number, contents: Buffer) {
  const effects = transactionEffectsContext.getStore();
  if (effects && effects.state !== "pending") throw new AppError(409, "OPERATION_CANCELLED", "Operação cancelada.");
  const path = `${userId}/${version}-${randomUUID()}.webp`;
  const { error } = await requestSupabase().storage.from(bucket).upload(`${kind}/${path}`, contents, { contentType: "image/webp", cacheControl: "31536000", upsert: false });
  if (error) throw new AppError(503, "MEDIA_STORAGE_UNAVAILABLE", "Não foi possível salvar a imagem agora.");
  if (effects) {
    if (effects.state !== "pending") { await removeNow(kind, path); throw new AppError(409, "OPERATION_CANCELLED", "Operação cancelada."); }
    effects.rollback.push(() => removeNow(kind, path));
  }
  return path;
}
async function remove(kind: "avatars" | "covers", path?: string) {
  if (!path) return;
  if (!/^[0-9a-f-]{36}\/\d+(?:-[0-9a-f-]{36})?\.webp$/i.test(path)) throw new AppError(400, "MEDIA_PATH_INVALID", "Caminho de mídia inválido.");
  const effects = transactionEffectsContext.getStore();
  if (effects?.state === "pending") { effects.afterCommit.push(() => removeNow(kind, path)); return; }
  if (!effects) await removeNow(kind, path);
}
export const supabaseProfileImageStorage: ProfileImageStorage = {
  saveAvatar: (userId, version, contents) => save("avatars", userId, version, contents),
  deleteAvatar: (path) => remove("avatars", path),
  saveCover: (userId, version, contents) => save("covers", userId, version, contents),
  deleteCover: (path) => remove("covers", path),
};
export function publicSupabaseMediaUrl(kind: "avatars" | "covers", path: string) {
  const base = process.env.SUPABASE_URL;
  if (!base) throw new Error("SUPABASE_URL não configurada.");
  return `${base}/storage/v1/object/public/${bucket}/${kind}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
