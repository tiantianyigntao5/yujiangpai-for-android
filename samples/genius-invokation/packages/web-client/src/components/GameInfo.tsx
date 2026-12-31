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

import dayjs from "dayjs";
import { useNavigate } from "@solidjs/router";
import relativeTime from "dayjs/plugin/relativeTime";
import { onSettled, Show } from "solid-js";
import axios from "axios";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { downloadBlob, getErrorMessage } from "../utils";
import { saveReplayFromLog } from "../replay/format";

dayjs.extend(relativeTime);

export interface GameInfoProps {
  gameId: number;
  createdAt: string;
  winnerId: number | null;
}

export function GameInfo(props: GameInfoProps) {
  const { status } = useAuth();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  onSettled(() => {
    dayjs.locale(locale().toLocaleLowerCase());
  });

  const downloadLog = async () => {
    try {
      const { data } = await axios.get(`games/${props.gameId}`);
      await downloadBlob(
        new Blob([data.data], { type: "application/json" }),
        `gameLog-${props.gameId}.json`,
      );
    } catch (e) {
      console.error(e);
      alert(
        t("downloadFailed", {
          message: getErrorMessage(e),
        }),
      );
    }
  };
  const openReplay = async () => {
    try {
      const { data } = await axios.get<{
        data: string;
        players?: Array<{ player: { id: number }; who: 0 | 1 }>;
      }>(`games/${props.gameId}`);
      const rawLog =
        typeof data.data === "string" ? JSON.parse(data.data) : data.data;
      const gamePlayers = data.players ?? [];
      const current = status();
      const viewerWho =
        current.type === "user"
          ? (gamePlayers.find((item) => item.player.id === current.id)?.who ?? 0)
          : 0;
      const winnerWho = gamePlayers.find(
        (item) => item.player.id === props.winnerId,
      )?.who;
      const id = await saveReplayFromLog(rawLog, {
        mode: "record",
        viewerWho,
        winner: winnerWho,
        winnerKnown: winnerWho !== undefined,
        gameId: props.gameId,
        createdAt: props.createdAt,
      });
      navigate(`/replay?id=${encodeURIComponent(id)}`);
    } catch (error) {
      console.error(error);
      alert(
        t("replayLoadError", {
          message: getErrorMessage(error),
        }),
      );
    }
  };

  return (
    <div class="md3-game-record">
      <div class="w-24 md3-muted" title={props.createdAt}>
        {dayjs(props.createdAt).fromNow()}
      </div>
      <div class="text-lg">
        <Show
          when={status()?.id === props.winnerId}
          fallback={<div class="md3-error">{t("defeat")}</div>}
        >
          <div class="md3-success">{t("victory")}</div>
        </Show>
      </div>
      <button class="btn btn-outline" onClick={openReplay}>
        {t("replayOpen")}
      </button>
      <button class="btn btn-outline" onClick={downloadLog}>
        {t("downloadLog")}
      </button>
    </div>
  );
}
