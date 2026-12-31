// Copyright (C) 2024-2025 Guyutongxue
// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.

import getData from "@gi-tcg/data";
import { Game, Version, setAsyncContext } from "@gi-tcg/core";
import { createClient } from "@gi-tcg/web-ui-core";
import "@gi-tcg/web-ui-core/style.css";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { Show, createSignal, onSettled } from "solid-js";
import { createAIPlayerIO } from "./ai";

export interface StandaloneAIProps {
  deck0: string;
  deck1: string;
  version: Version;
  onBack: () => void;
}

/**
 * Single-window game against the built-in heuristic AI.
 *
 * The human is always player 0 (先手) and the AI is player 1 (后手). Unlike
 * the original local two-player mode this does not open a popup window, which
 * makes it usable inside the Android WebView.
 */
export function StandaloneAI(props: StandaloneAIProps) {
  const [uiIo, Chessboard] = createClient(0, {
    onGiveUp: () => {
      game?.giveUp(0);
    },
  });

  let game: Game | null = null;
  let disposed = false;
  const [status, setStatus] = createSignal("正在准备对局…");
  const [error, setError] = createSignal<string | null>(null);

  const stopGame = () => {
    game?.terminate();
    game = null;
  };

  const backToDeck = () => {
    stopGame();
    props.onBack();
  };

  const startGame = async () => {
    try {
      const data = getData(props.version);
      const deck0 = DEFAULT_ASSETS_MANAGER.decode(props.deck0, {
        requireComplete: true,
      });
      const deck1 = DEFAULT_ASSETS_MANAGER.decode(props.deck1, {
        requireComplete: true,
      });
      const state = Game.createInitialState({
        decks: [deck0, deck1],
        data,
        versionBehavior: props.version,
      });
      await setAsyncContext(true);

      const newGame = new Game(state);
      newGame.players[0].io = uiIo;
      newGame.players[1].io = createAIPlayerIO(1);
      game = newGame;
      setStatus("对局进行中 · 你执先手");

      newGame
        .start()
        .then((winner) => {
          if (disposed) {
            return;
          }
          if (winner === 0) {
            setStatus("你赢了！");
          } else if (winner === 1) {
            setStatus("AI 获胜，再来一局吧");
          } else {
            setStatus("对局结束");
          }
        })
        .catch((e: unknown) => {
          if (disposed) {
            return;
          }
          console.error(e);
          setStatus("对局中断");
          setError(e instanceof Error ? e.message : String(e));
        });
    } catch (e) {
      if (disposed) {
        return;
      }
      console.error(e);
      setStatus("无法开始对局");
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

  return (
    <div class="standalone-board-shell ai-board-shell">
      <div class="title-row">
        <button class="ai-back-button" onClick={backToDeck}>
          返回牌组
        </button>
        <span class="title">{status()}</span>
        <span class="ai-side-badge">你 vs AI</span>
      </div>
      <Show when={error()} fallback={<Chessboard />}>
        {(message) => (
          <div class="ai-error">
            <div class="ai-error__title">对局出现错误</div>
            <pre>{message()}</pre>
            <button class="ai-back-button" onClick={backToDeck}>
              返回牌组
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}
