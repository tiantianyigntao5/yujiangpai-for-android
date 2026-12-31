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

import { paths } from "../router";
import { useNavigate } from "@solidjs/router";
import { For, Show, createMemo } from "solid-js";
import { DeckInfo } from "../pages/Decks";
import { copyShareCode } from "../utils";
import { useI18n } from "../i18n";
import type { JSX } from "@solidjs/web";

export interface DeckInfoProps extends DeckInfo {
  editable?: boolean;
  onDelete?: () => void;
  onPin?: () => void;
  onSelect?: () => void;
  selected?: boolean;
}

export function CharacterAvatar(props: { id: number; class?: JSX.ClassValue }) {
  const { assetsManager } = useI18n();
  const placeholder = `data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%" fill="%23f0f0f0"/></svg>`;
  const url = createMemo(
    () =>
      assetsManager()
        .getImageUrl(props.id, {
          type: "icon",
          thumbnail: true,
        })
        .catch(() => placeholder),
    { loadingValue: placeholder },
  );
  return (
    <img
      class={[props.class, "b-gray-500 rounded-full"]}
      src={url()}
      alt={assetsManager().getNameSync(props.id)}
    />
  );
}

export function DeckBriefInfo(props: DeckInfoProps) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (props.onSelect) {
      props.onSelect();
      return;
    }
    navigate(paths.decks(props.id, { name: props.name }));
  };

  const copyCode = async (e: MouseEvent) => {
    e.stopPropagation();
    await copyShareCode(props.code, t);
  };

  const deleteDeck = (e: MouseEvent) => {
    e.stopPropagation();
    if (confirm(t("deleteDeckConfirm", { name: props.name }))) {
      props.onDelete?.();
    }
  };

  let menuEl: HTMLDetailsElement | undefined;

  return (
    <div
      class="w-full deck-info-card transition-all flex flex-col p-1 md:p-2 rounded-xl select-none cursor-pointer data-[selected]:ring-2 data-[selected]:ring-inset data-[selected]:ring-blue-500"
      data-selected={props.selected || void 0}
      onClick={handleClick}
    >
      <div class="px-2 py-1 flex flex-row justify-between items-center">
        <h5 class="font-bold text-blue-900 overflow-hidden whitespace-nowrap text-ellipsis">
          {props.name}
        </h5>
        <Show
          when={props.onSelect}
          fallback={
            <Show
              when={props.editable}
              fallback={
                <button
                  class="md3-icon-button primary"
                  title={t("copyShareCode")}
                  onClick={copyCode}
                >
                  <i class="i-mdi-file-export-outline h-5.5 w-5.5" />
                </button>
              }
            >
              <details
                ref={menuEl}
                class="md3-menu"
                onClick={(e) => e.stopPropagation()}
              >
                <summary
                  class="md3-icon-button primary md3-menu-trigger"
                  aria-label={t("deckActions")}
                  title={t("deckActions")}
                >
                  <i class="i-mdi-dots-vertical" />
                </summary>
                <div class="md3-menu-content">
                  <button
                    type="button"
                    class="md3-menu-item"
                    onClick={(e) => {
                      copyCode(e);
                      if (menuEl) {
                        menuEl.open = false;
                      }
                    }}
                  >
                    <i class="i-mdi-file-export-outline" />
                    <span>{t("copyShareCode")}</span>
                  </button>
                  <button
                    type="button"
                    class="md3-menu-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onPin?.();
                      if (menuEl) {
                        menuEl.open = false;
                      }
                    }}
                  >
                    <i class="i-mdi-sort-descending" />
                    <span>{t("pinDeck")}</span>
                  </button>
                  <button
                    type="button"
                    class="md3-menu-item md3-menu-item-error"
                    onClick={(e) => {
                      deleteDeck(e);
                      if (menuEl) {
                        menuEl.open = false;
                      }
                    }}
                  >
                    <i class="i-mdi-delete-outline" />
                    <span>{t("deleteDeck")}</span>
                  </button>
                </div>
              </details>
            </Show>
          }
        >
          <input
            type="checkbox"
            class="shrink-0 w-5 h-5 my-0.5 cursor-pointer accent-blue-600"
            aria-label={props.name}
            checked={props.selected}
            onClick={(e) => e.stopPropagation()}
            onChange={() => props.onSelect?.()}
          />
        </Show>
      </div>
      <div class="p-1 md:p-2 flex flex-row items-center justify-around">
        <For each={props.characters}>
          {(id) => (
            <CharacterAvatar
              id={id}
              class="h-10 w-10 b-2 md:h-14 md:w-14 md:b-3"
            />
          )}
        </For>
      </div>
    </div>
  );
}
