// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.

import getData from "@gi-tcg/data";
import {
  CURRENT_VERSION,
  Game,
  Version,
  VERSIONS,
  serializeGameStateLog,
  setAsyncContext,
  type GameStateLogEntry,
} from "@gi-tcg/core";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { For, Show, createSignal, onSettled } from "solid-js";
import { createClient } from "@gi-tcg/web-ui-core";
import "@gi-tcg/web-ui-core/style.css";
import { useNavigate } from "@solidjs/router";
import { useMobile } from "../App";
import { Layout } from "../layouts/Layout";
import { useI18n } from "../i18n";
import { createAIPlayerIO } from "../local-ai/ai";
import { saveReplayFromLog } from "../replay/format";

const INIT_DECK0 =
  "FZDByRUNGRCB0WoNFlGgWpEPE0AB9TAPFGCB9kgWGIERCoEQDLFADcQQDPFgacYWDJAA";
const INIT_DECK1 =
  "FdHxNj8TAWDQxFkMFkAhyWIYCYDA45wOCUDQ5J0PGEAh9IIPGWDh9p4YC6FgirYRCxAA";

interface GameSetup {
  deck0: string;
  deck1: string;
  version: Version;
}

const decodeDeck = (code: string) =>
  DEFAULT_ASSETS_MANAGER.decode(code, { requireComplete: true });

export default function LocalAI() {
  const { t } = useI18n();
  const [deck0, setDeck0] = createSignal(INIT_DECK0);
  const [deck1, setDeck1] = createSignal(INIT_DECK1);
  const [version, setVersion] = createSignal<Version>(CURRENT_VERSION);
  const [error, setError] = createSignal<string | null>(null);
  const [gameSetup, setGameSetup] = createSignal<GameSetup | null>(null);

  const startGame = () => {
    setError(null);
    if (!deck0().trim() || !deck1().trim()) {
      setError(t("localAiNeedDeck"));
      return;
    }
    try {
      decodeDeck(deck0());
      decodeDeck(deck1());
    } catch (e) {
      setError(
        t("localAiInvalidDeck", {
          message: e instanceof Error ? e.message : String(e),
        }),
      );
      return;
    }
    setGameSetup({
      deck0: deck0(),
      deck1: deck1(),
      version: version(),
    });
  };

  return (
    <Show
      when={gameSetup()}
      fallback={
        <Layout>
          <div class="md3-ai-page">
            <div class="md3-ai-intro">
              <div class="md3-ai-intro-icon">
                <i class="i-mdi-robot-outline" />
              </div>
              <div>
                <h2 class="md3-headline-medium">{t("localAiTitle")}</h2>
                <p class="md3-body-medium md3-on-surface-variant">
                  {t("localAiDescription")}
                </p>
              </div>
            </div>

            <div class="md3-ai-decks">
              <section class="md3-card md3-ai-deck-card">
                <label class="md3-field-label" for="local-ai-deck-0">
                  {t("localAiPlayerDeck")}
                </label>
                <textarea
                  id="local-ai-deck-0"
                  class="md3-textarea"
                  spellcheck="false"
                  placeholder={t("localAiDeckPlaceholder")}
                  value={deck0()}
                  onInput={(e) => setDeck0(e.currentTarget.value)}
                />
              </section>
              <section class="md3-card md3-ai-deck-card">
                <label class="md3-field-label" for="local-ai-deck-1">
                  {t("localAiOpponentDeck")}
                </label>
                <textarea
                  id="local-ai-deck-1"
                  class="md3-textarea"
                  spellcheck="false"
                  placeholder={t("localAiDeckPlaceholder")}
                  value={deck1()}
                  onInput={(e) => setDeck1(e.currentTarget.value)}
                />
              </section>
            </div>

            <section class="md3-card mt-4">
              <label class="md3-field-label" for="local-ai-version">
                {t("gameVersion")}
              </label>
              <select
                id="local-ai-version"
                class="select w-full"
                value={version()}
                onChange={(e) => setVersion(e.currentTarget.value as Version)}
              >
                <For each={VERSIONS}>
                  {(item) => <option value={item}>{item}</option>}
                </For>
              </select>
            </section>

            <Show when={error()}>
              <div class="md3-ai-error mt-4">
                <pre>{error()}</pre>
              </div>
            </Show>

            <div class="md3-ai-start">
              <button
                type="button"
                class="btn btn-solid-green"
                onClick={startGame}
              >
                <i class="i-mdi-play" />
                {t("localAiStart")}
              </button>
              <a class="btn btn-outline" href="/">
                {t("backHome")}
              </a>
            </div>

            <p class="md3-ai-note">
              <i class="i-mdi-information-outline" />
              {t("localAiNote")}
            </p>
          </div>
        </Layout>
      }
    >
      {(setup) => (
        <LocalAIGame
          deck0={setup().deck0}
          deck1={setup().deck1}
          version={setup().version}
          onBack={() => setGameSetup(null)}
        />
      )}
    </Show>
  );
}

interface LocalAIGameProps extends GameSetup {
  onBack: () => void;
}

function LocalAIGame(props: LocalAIGameProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const mobile = useMobile();
  const [uiIo, Chessboard] = createClient(0, {
    onGiveUp: () => {
      game?.giveUp(0);
    },
  });
  let game: Game | null = null;
  let disposed = false;
  const [status, setStatus] = createSignal(t("localAiPreparing"));
  const [error, setError] = createSignal<string | null>(null);
  const [replayId, setReplayId] = createSignal<string>();
  const [replayError, setReplayError] = createSignal(false);
  const stateLog: GameStateLogEntry[] = [];
  let startedAt = new Date().toISOString();

  const stopGame = () => {
    game?.terminate();
    game = null;
  };

  const back = () => {
    stopGame();
    props.onBack();
  };

  const startGame = async () => {
    try {
      const data = getData(props.version);
      const deck0 = decodeDeck(props.deck0);
      const deck1 = decodeDeck(props.deck1);
      const state = Game.createInitialState({
        decks: [deck0, deck1],
        data,
        versionBehavior: props.version,
      });
      await setAsyncContext(true);

      stateLog.length = 0;
      startedAt = new Date().toISOString();
      const newGame = new Game(state);
      newGame.onPause = async (nextState, _mutations, canResume) => {
        stateLog.push({ state: nextState, canResume });
      };
      newGame.players[0].io = uiIo;
      newGame.players[1].io = createAIPlayerIO(1);
      game = newGame;
      setStatus(t("localAiInProgress"));

      newGame
        .start()
        .then(async (winner) => {
          const endedAt = new Date().toISOString();
          const log = {
            ...serializeGameStateLog(stateLog),
            gv: props.version,
            m: {
              startedAt,
              endedAt,
              players: [
                { who: 0, id: "local-me", name: t("replayLocalAiPlayer") },
                { who: 1, id: "local-ai", name: t("replayLocalAiOpponent") },
              ],
            },
          };
          try {
            const id = await saveReplayFromLog(log, {
              mode: "local-ai",
              viewerWho: 0,
              winner,
              winnerKnown: true,
              createdAt: endedAt,
              sourceId: `local:${startedAt}:${endedAt}`,
            });
            if (!disposed) {
              setReplayId(id);
            }
          } catch (replayError) {
            console.error(replayError);
            if (!disposed) {
              setReplayError(true);
            }
          }
          if (disposed) {
            return;
          }
          if (winner === 0) {
            setStatus(t("localAiWon"));
          } else if (winner === 1) {
            setStatus(t("localAiLost"));
          } else {
            setStatus(t("localAiDraw"));
          }
        })
        .catch((e: unknown) => {
          if (disposed) {
            return;
          }
          console.error(e);
          setStatus(t("localAiError"));
          setError(e instanceof Error ? e.message : String(e));
        });
    } catch (e) {
      if (disposed) {
        return;
      }
      console.error(e);
      setStatus(t("localAiError"));
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  onSettled(() => {
    void startGame();
    return () => {
      disposed = true;
      stopGame();
    };
  });

  const gameEndExtra = () => (
    <div class="md3-game-end-actions">
      <Show
        when={replayId()}
        fallback={
          <span class="md3-game-end-note">
            {replayError() ? t("replaySaveError") : t("replaySaving")}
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
    </div>
  );

  return (
    <Show
      when={mobile()}
      fallback={
        <Layout>
          <div class="md3-page md3-ai-game">
            <div class="md3-ai-game-title">
              <h2 class="md3-headline-small">{status()}</h2>
              <button type="button" class="btn btn-outline" onClick={back}>
                <i class="i-mdi-arrow-left" />
                {t("localAiBack")}
              </button>
            </div>
            <Show
              when={error()}
              fallback={<Chessboard gameEndExtra={gameEndExtra()} />}
            >
              {(message) => (
                <div class="md3-ai-error">
                  <strong>{t("localAiError")}</strong>
                  <pre>{message()}</pre>
                  <button
                    type="button"
                    class="btn btn-soft-green"
                    onClick={back}
                  >
                    {t("localAiBack")}
                  </button>
                </div>
              )}
            </Show>
          </div>
        </Layout>
      }
    >
      <div class="md3-ai-game-mobile">
        <button type="button" class="md3-ai-game-mobile-exit" onClick={back}>
          <i class="i-mdi-arrow-left" />
          {t("localAiBack")}
        </button>
        <Show
          when={error()}
          fallback={
            <Chessboard
              rotation={90}
              autoHeight={false}
              class="mobile-chessboard"
              gameEndExtra={gameEndExtra()}
            />
          }
        >
          {(message) => (
            <div class="md3-ai-error md3-ai-mobile-error">
              <strong>{t("localAiError")}</strong>
              <pre>{message()}</pre>
              <button class="btn btn-soft-green" type="button" onClick={back}>
                {t("localAiBack")}
              </button>
            </div>
          )}
        </Show>
      </div>
    </Show>
  );
}
