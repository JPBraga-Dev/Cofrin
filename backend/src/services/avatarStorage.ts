import { supabaseProfileImageStorage } from "./supabaseMediaStorage.js";

export interface ProfileImageStorage {
  saveAvatar(userId: string, version: number, contents: Buffer): Promise<string>;
  deleteAvatar(path?: string): Promise<void>;
  saveCover(userId: string, version: number, contents: Buffer): Promise<string>;
  deleteCover(path?: string): Promise<void>;
}

export const profileImageStorage: ProfileImageStorage = supabaseProfileImageStorage;
// Compatibility name: this adapter always uses Supabase Storage.
export const localProfileImageStorage = profileImageStorage;
