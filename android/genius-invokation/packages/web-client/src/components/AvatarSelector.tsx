// Copyright (C) 2026 Piovium Labs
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

import { For, Show } from "solid-js";
import { useI18n } from "../i18n";
import { avatarToUrl } from "../utils";

export interface AvatarSelectorProps {
  ref?: HTMLDialogElement | ((el: HTMLDialogElement) => void);
  value: string;
  onChange?: (value: string) => void;
}

export function AvatarSelector(props: AvatarSelectorProps) {
  const { t } = useI18n();

  let dialogEl: HTMLDialogElement;

  const avatarUrls = AVATARS.map(avatarToUrl);

  return (
    <dialog
      ref={(el) => (dialogEl = el) && (props.ref as any)?.(el)}
      class="md3-dialog max-h-unset max-w-unset h-100dvh w-100dvw overflow-auto p-6 scrollbar-hidden md:m-auto md:h-[calc(100vh-6rem)] md:w-min md:max-h-200"
    >
      <div class="flex flex-col md:min-h-full md:h-min w-full gap-5">
        <h3 class="md3-headline-small flex-shrink-0">{t("selectAvatar")}</h3>
        <div class="md:w-120 flex-grow min-h-0 overflow-auto scrollbar-thin-hover p-2 mb-[calc(4.5rem+var(--root-padding-bottom))] md:mb-0">
          <div class="md3-avatar-selector">
            <For each={avatarUrls}>
              {(avatarUrl) => (
                <button
                  class="md3-avatar-option"
                  data-selected={props.value === avatarUrl || void 0}
                  onClick={() => props.onChange?.(avatarUrl)}
                >
                  <img src={avatarUrl} class="w-full h-full object-cover" />
                  <Show when={props.value === avatarUrl}>
                    <div class="md3-avatar-selected absolute inset-0 flex items-center justify-center">
                      <i class="i-mdi-check-circle md3-primary text-2xl" />
                    </div>
                  </Show>
                </button>
              )}
            </For>
          </div>
        </div>
      </div>
      <button
        autofocus
        class="md3-icon-button absolute right-3 top-3"
        onClick={() => dialogEl.close()}
      >
        <i class="inline-block h-full w-full i-mdi-window-close" />
      </button>
    </dialog>
  );
}
