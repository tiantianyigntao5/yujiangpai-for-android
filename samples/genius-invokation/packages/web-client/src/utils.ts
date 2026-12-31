// Copyright (C) 2024-2025 Guyutongxue
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import type { Deck } from "@gi-tcg/typings";
import type { Translator } from "./i18n";
import { isAxiosError } from "axios";

export function getErrorMessage(error: unknown): string {
  if (isAxiosError<{ error?: { message?: unknown } }>(error)) {
    const errorField = error.response?.data?.error;
    if (errorField) {
      if (typeof errorField === "string") {
        return errorField;
      } else {
        return JSON.stringify(errorField);
      }
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export interface PlayerInfo {
  isGuest: boolean;
  id: number | string;
  name: string;
  avatarUrl?: string | null;
  deck: Deck;
}

export function getGithubAvatarUrl(userId: number) {
  return `https://avatars.githubusercontent.com/u/${userId}?v=4`;
}

function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++)
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

export const EMPTY_IMAGE = `data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`;

export function avatarToUrl(avatar: string): string {
  return `${import.meta.env.BASE_URL}avatars/${avatar}`;
}

export function getGuestAvatarUrl(name: string, avatarUrl?: string | null) {
  // Previously saved guest avatars used /avatars/ even on subpath deployments.
  const avatar = avatarUrl?.split("/").at(-1);
  if (avatar && AVATARS.includes(avatar)) {
    return avatarToUrl(avatar);
  }
  return avatarToUrl(AVATARS[Math.abs(hashCode(name)) % AVATARS.length]);
}

export function getPlayerAvatarUrl(player: PlayerInfo): string {
  if (!player.isGuest && typeof player.id === "number") {
    return getGithubAvatarUrl(player.id);
  }
  return getGuestAvatarUrl(player.name, player.avatarUrl);
}

export async function copyShareCode(content: string, t: Translator) {
  let textarea: HTMLTextAreaElement | null = null;
  try {
    if (window.AndroidBridge) {
      window.AndroidBridge.copyText(content);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(content);
    } else {
      textarea = document.createElement("textarea");
      textarea.value = content;
      textarea.style.position = "fixed";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand("copy");
    }
    alert(t("shareCodeCopied", { code: content }));
  } catch (e) {
    alert(
      t("shareCodeFallback", {
        code: content,
        error: (e as Error).message,
      }),
    );
  } finally {
    if (textarea) {
      document.body.removeChild(textarea);
    }
  }
}

/**
 * Save a generated file from the web app. In the Android shell this goes
 * through the native bridge so that blob downloads are written to the
 * public Downloads folder; in a browser the legacy anchor download is used.
 */
export async function downloadBlob(blob: Blob, filename: string) {
  if (window.AndroidBridge) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result);
        const comma = result.indexOf(",");
        resolve(comma === -1 ? result : result.slice(comma + 1));
      };
      reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
      reader.readAsDataURL(blob);
    });
    window.AndroidBridge.saveBase64(filename, base64);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  a.remove();
}

export function roomIdToCode(id: number) {
  return String(id).padStart(4, "0");
}

export function roomCodeToId(code: string) {
  return Number.parseInt(code, 10);
}
