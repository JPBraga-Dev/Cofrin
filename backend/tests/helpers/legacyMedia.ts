import { mkdir, unlink, writeFile } from "node:fs/promises";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transactionEffectsContext } from "../../src/data/databaseContext.js";
import { supabaseProfileImageStorage, usesSupabaseMedia } from "../../src/services/supabaseMediaStorage.js";

export interface ProfileImageStorage {
  saveAvatar(userId: string, version: number, contents: Buffer): Promise<string>;
  deleteAvatar(path?: string): Promise<void>;
  saveCover(userId: string, version: number, contents: Buffer): Promise<string>;
  deleteCover(path?: string): Promise<void>;
}

const mediaStorageRoot = process.env.MEDIA_STORAGE_PATH ?? resolve(dirname(fileURLToPath(import.meta.url)), "../../.test-media");
export const avatarStorageRoot = resolve(mediaStorageRoot, "avatars");
export const coverStorageRoot = resolve(mediaStorageRoot, "covers");

async function save(root: string, userId: string, version: number, contents: Buffer) {
    const directory = resolve(root, userId);
    const effects = transactionEffectsContext.getStore();
    if (effects) {
      if (effects.state !== "pending") throw new Error("Operação de mídia cancelada.");
      mkdirSync(directory, { recursive: true });
      const filename = `${version}-${randomUUID()}.webp`;
      const target = resolve(directory, filename);
      const descriptor = openSync(target, "wx", 0o600);
      try { writeFileSync(descriptor, contents); fsyncSync(descriptor); }
      catch (cause) { closeSync(descriptor); if (existsSync(target)) unlinkSync(target); throw cause; }
      closeSync(descriptor);
      effects.rollback.push(() => { if (existsSync(target)) unlinkSync(target); });
      return `${userId}/${filename}`;
    }
    await mkdir(directory, { recursive: true });
    const filename = `${version}.webp`;
    await writeFile(resolve(directory, filename), contents, { flag: "wx" });
    return `${userId}/${filename}`;
}
async function remove(root: string, path?: string) {
    if (!path || !/^[0-9a-f-]{36}\/\d+(?:-[0-9a-f-]{36})?\.webp$/i.test(path)) return;
    const target = resolve(root, path);
    const effects = transactionEffectsContext.getStore();
    if (effects) {
      if (effects.state === "pending") effects.afterCommit.push(() => { if (existsSync(target)) unlinkSync(target); });
      return;
    }
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try { await unlink(target); return; }
      catch (cause) {
        const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
        if (code === "ENOENT") return;
        if (!["EBUSY", "EPERM"].includes(String(code)) || attempt === 3) throw cause;
        await new Promise((done) => setTimeout(done, 25 * (attempt + 1)));
      }
    }
}

const fileProfileImageStorage: ProfileImageStorage = {
  saveAvatar: (userId, version, contents) => save(avatarStorageRoot, userId, version, contents),
  deleteAvatar: (path) => remove(avatarStorageRoot, path),
  saveCover: (userId, version, contents) => save(coverStorageRoot, userId, version, contents),
  deleteCover: (path) => remove(coverStorageRoot, path),
};

export const localProfileImageStorage: ProfileImageStorage = {
  saveAvatar: (...args) => (usesSupabaseMedia() ? supabaseProfileImageStorage : fileProfileImageStorage).saveAvatar(...args),
  deleteAvatar: (...args) => (usesSupabaseMedia() ? supabaseProfileImageStorage : fileProfileImageStorage).deleteAvatar(...args),
  saveCover: (...args) => (usesSupabaseMedia() ? supabaseProfileImageStorage : fileProfileImageStorage).saveCover(...args),
  deleteCover: (...args) => (usesSupabaseMedia() ? supabaseProfileImageStorage : fileProfileImageStorage).deleteCover(...args),
};

// Compatibilidade com os consumidores existentes; novos fluxos usam o adapter acima.
export const localAvatarStorage = {
  save: localProfileImageStorage.saveAvatar,
  remove: localProfileImageStorage.deleteAvatar,
};
