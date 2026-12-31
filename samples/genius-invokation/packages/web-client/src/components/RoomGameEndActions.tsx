import { Show, createSignal, onSettled } from "solid-js";
import { useNavigate } from "@solidjs/router";
import axios from "axios";
import { useI18n } from "../i18n";
import { saveReplayFromLog } from "../replay/format";

interface RoomGameEndActionsProps {
  roomId: number;
  viewerWho: 0 | 1;
  winner?: 0 | 1 | null;
  winnerKnown?: boolean;
  onDownload: () => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function RoomGameEndActions(props: RoomGameEndActionsProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [replayId, setReplayId] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);

  onSettled(() => {
    let cancelled = false;
    void (async () => {
      let data: unknown;
      for (let attempt = 0; attempt < 7; attempt++) {
        if (cancelled) {
          return;
        }
        try {
          const response = await axios.get(`rooms/${props.roomId}/gameLog`);
          data = response.data;
          break;
        } catch (error) {
          if (attempt === 6) {
            console.error(error);
          } else {
            await sleep(700);
          }
        }
      }
      if (data === undefined) {
        if (!cancelled) {
          setFailed(true);
        }
        return;
      }
      try {
        const id = await saveReplayFromLog(data, {
          mode: "online",
          viewerWho: props.viewerWho,
          winner: props.winner,
          winnerKnown: props.winnerKnown,
          roomId: props.roomId,
        });
        if (!cancelled) {
          setReplayId(id);
        }
      } catch (error) {
        console.error(error);
        if (!cancelled) {
          setFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  return (
    <div class="md3-game-end-actions">
      <button
        type="button"
        class="md3-game-end-button px-4 py-1 w-36 h-10 font-bold font-size-4.5"
        onClick={props.onDownload}
      >
        {t("downloadLog")}
      </button>
      <Show
        when={replayId()}
        fallback={
          <span class="md3-game-end-note">
            {failed() ? t("replaySaveError") : t("replaySaving")}
          </span>
        }
      >
        {(id) => (
          <button
            type="button"
            class="md3-game-end-button px-4 py-1 w-36 h-10 font-bold font-size-4.5"
            onClick={() => navigate(`/replay?id=${encodeURIComponent(id())}`)}
          >
            {t("replayOpen")}
          </button>
        )}
      </Show>
      <button
        type="button"
        class="md3-game-end-button px-4 py-1 w-36 h-10 font-bold font-size-4.5"
        onClick={() => navigate("/")}
      >
        {t("backHome")}
      </button>
    </div>
  );
}
