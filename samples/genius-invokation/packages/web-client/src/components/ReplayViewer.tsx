import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
} from "solid-js";
import { exposeState } from "@gi-tcg/core";
import { StandaloneChessboard } from "@gi-tcg/web-ui-core";
import "@gi-tcg/web-ui-core/style.css";
import { useI18n } from "../i18n";
import { downloadBlob, getErrorMessage } from "../utils";
import {
  buildReplaySteps,
  parseReplayLog,
  replayModeLabel,
  replayPlayerName,
  replayResultLabel,
  replayTitle,
} from "../replay/format";
import type {
  ReplayParsed,
  ReplayPlayer,
  ReplayRecord,
  ReplayStep,
} from "../replay/types";
import { ToggleSwitch } from "./ToggleSwitch";
import { ReplayVideoDialog } from "./ReplayVideoDialog";

type StepFilter = "all" | 0 | 1;

interface ReplayViewerProps {
  record: ReplayRecord;
  onBack: () => void;
}

export function ReplayViewer(props: ReplayViewerProps) {
  const { t, locale, assetsManager } = useI18n();
  const [parsed, setParsed] = createSignal<ReplayParsed>();
  const [loadError, setLoadError] = createSignal<unknown>();
  const [index, setIndex] = createSignal(0);
  const [playing, setPlaying] = createSignal(false);
  const [roundPause, setRoundPause] = createSignal(true);
  const [speed, setSpeed] = createSignal(1);
  const [viewerWho, setViewerWho] = createSignal<0 | 1>(props.record.viewerWho);
  const [filter, setFilter] = createSignal<StepFilter>("all");
  const [videoOpen, setVideoOpen] = createSignal(false);

  onSettled(() => {
    try {
      setParsed(parseReplayLog(props.record.log));
    } catch (error) {
      setLoadError(error);
    }
  });

  const assets = createMemo(() => assetsManager(parsed()?.version));
  const steps = createMemo<ReplayStep[]>(() => {
    locale();
    const value = parsed();
    return value ? buildReplaySteps(value, assets(), t) : [];
  });
  const rounds = createMemo(() => parsed()?.rounds ?? []);
  const players = createMemo<ReplayPlayer[]>(
    () => parsed()?.players ?? props.record.players,
  );
  const playerNames = createMemo<[string, string]>(() => {
    locale();
    const current = players();
    return [replayPlayerName(current, 0, t), replayPlayerName(current, 1, t)];
  });
  const step = createMemo(() => steps()[index()]);
  const currentRound = createMemo(() => step()?.round ?? 0);
  const currentRoundIndex = createMemo(() =>
    rounds().findIndex((round) => round.round === currentRound()),
  );
  const roundSteps = createMemo(() => {
    const active = filter();
    return steps().filter(
      (item) =>
        item.round === currentRound() &&
        (active === "all" || item.actor === active),
    );
  });
  const result = createMemo(() => {
    const value = parsed();
    return replayResultLabel(
      value
        ? {
            ...props.record,
            winner: value.winner,
            winnerKnown: value.winnerKnown,
          }
        : props.record,
      t,
    );
  });

  const clampIndex = (value: number) =>
    Math.max(0, Math.min(value, Math.max(0, steps().length - 1)));

  const goTo = (value: number) => {
    setPlaying(false);
    setIndex(clampIndex(value));
  };

  const play = () => {
    if (steps().length === 0) {
      return;
    }
    if (index() >= steps().length - 1) {
      setIndex(0);
    }
    setPlaying(true);
  };

  const pause = () => setPlaying(false);

  const togglePlay = () => {
    if (playing()) {
      pause();
    } else {
      play();
    }
  };

  const goRound = (offset: -1 | 1) => {
    const list = rounds();
    if (list.length === 0) {
      return;
    }
    const current = currentRoundIndex();
    const target =
      list[Math.max(0, Math.min(list.length - 1, current + offset))];
    if (target) {
      goTo(target.start);
    }
  };

  const jumpToRound = (round: number) => {
    const target = rounds().find((item) => item.round === round);
    if (target) {
      goTo(target.start);
    }
  };

  const roundLabel = (round: number) =>
    round <= 0 ? t("replayRoundSetup") : t("replayRound", { round });

  createEffect(
    () => ({
      playing: playing(),
      index: index(),
      steps: steps(),
      roundPause: roundPause(),
      speed: speed(),
    }),
    (state) => {
      if (!state.playing) {
        return;
      }
      const list = state.steps;
      const current = state.index;
      if (list.length === 0 || current >= list.length - 1) {
        setPlaying(false);
        return;
      }
      const next = current + 1;
      if (state.roundPause && list[next]!.round !== list[current]!.round) {
        setIndex(next);
        setPlaying(false);
        return;
      }
      const timer = window.setTimeout(
        () => setIndex(next),
        800 / Math.max(0.25, state.speed),
      );
      onCleanup(() => window.clearTimeout(timer));
    },
  );

  const exportReplay = () => {
    try {
      downloadBlob(
        new Blob([JSON.stringify(props.record.log)], {
          type: "application/json",
        }),
        `replay-${props.record.id}.json`,
      );
    } catch (error) {
      alert(
        t("replayExportError", {
          message: getErrorMessage(error),
        }),
      );
    }
  };

  const date = () => {
    const value = new Date(props.record.createdAt);
    if (Number.isNaN(value.getTime())) {
      return props.record.createdAt;
    }
    return value.toLocaleString(locale() === "zh-CN" ? "zh-CN" : "en-US");
  };

  return (
    <div class="md3-replay-viewer">
      <header class="md3-replay-viewer-head">
        <div class="md3-replay-heading">
          <button type="button" class="btn btn-outline" onClick={props.onBack}>
            <i class="i-mdi-arrow-left" />
            {t("replayBackToList")}
          </button>
          <div class="min-w-0">
            <div class="md3-replay-title-row">
              <h2 class="md3-headline-small">{replayTitle(props.record, t)}</h2>
              <span class="md3-replay-chip">
                {replayModeLabel(props.record, t)}
              </span>
              <span
                class="md3-replay-chip"
                data-result={
                  props.record.winnerKnown
                    ? (props.record.winner ?? "draw")
                    : "unknown"
                }
              >
                {result()}
              </span>
            </div>
            <p class="md3-body-small md3-on-surface-variant">
              {playerNames()[0]} vs {playerNames()[1]} · {date()}
            </p>
          </div>
        </div>
        <div class="md3-replay-head-actions">
          <div
            class="md3-replay-perspective"
            role="group"
            aria-label={t("replayPerspective")}
          >
            <button
              type="button"
              class="md3-replay-chip-button"
              data-active={viewerWho() === 0}
              onClick={() => setViewerWho(0)}
            >
              {t("replayPerspectivePlayer", { player: playerNames()[0] })}
            </button>
            <button
              type="button"
              class="md3-replay-chip-button"
              data-active={viewerWho() === 1}
              onClick={() => setViewerWho(1)}
            >
              {t("replayPerspectivePlayer", { player: playerNames()[1] })}
            </button>
          </div>
          <button
            type="button"
            class="btn btn-solid-green"
            disabled={!parsed()}
            onClick={() => setVideoOpen(true)}
          >
            <i class="i-mdi-video-outline" />
            {t("replayExportVideo")}
          </button>
          <button type="button" class="btn btn-outline" onClick={exportReplay}>
            <i class="i-mdi-download" />
            {t("replayExport")}
          </button>
        </div>
      </header>

      <Show
        when={!loadError()}
        fallback={
          <div class="md3-replay-error">
            {t("replayLoadError", {
              message: getErrorMessage(loadError()),
            })}
          </div>
        }
      >
        <Show
          when={parsed()}
          fallback={<div class="md3-replay-loading">{t("loading")}</div>}
        >
          <div class="md3-replay-content">
            <div class="md3-replay-controls">
              <div class="md3-replay-transport">
                <button
                  type="button"
                  class="md3-replay-icon-button"
                  aria-label={t("replayPrevStep")}
                  title={t("replayPrevStep")}
                  disabled={index() <= 0}
                  onClick={() => goTo(index() - 1)}
                >
                  <i class="i-mdi-skip-previous" />
                </button>
                <button
                  type="button"
                  class="md3-replay-play-button"
                  onClick={togglePlay}
                >
                  <i class={playing() ? "i-mdi-pause" : "i-mdi-play"} />
                  {playing() ? t("replayPause") : t("replayPlay")}
                </button>
                <button
                  type="button"
                  class="md3-replay-icon-button"
                  aria-label={t("replayNextStep")}
                  title={t("replayNextStep")}
                  disabled={index() >= steps().length - 1}
                  onClick={() => goTo(index() + 1)}
                >
                  <i class="i-mdi-skip-next" />
                </button>
                <span class="md3-replay-counter" aria-live="polite">
                  {t("replayCounter", {
                    current: index() + 1,
                    total: steps().length,
                  })}
                </span>
              </div>
              <div class="md3-replay-settings">
                <div class="md3-replay-switch-row">
                  <span>{t("replayPauseAtRound")}</span>
                  <ToggleSwitch
                    checked={roundPause()}
                    aria-label={t("replayPauseAtRound")}
                    onChange={(e) => setRoundPause(e.currentTarget.checked)}
                  />
                </div>
                <label class="md3-replay-speed">
                  <span>{t("replaySpeed")}</span>
                  <select
                    class="select"
                    value={speed()}
                    onChange={(e) => setSpeed(Number(e.currentTarget.value))}
                  >
                    <option value="0.5">{t("replaySpeedHalf")}</option>
                    <option value="1">{t("replaySpeedNormal")}</option>
                    <option value="2">{t("replaySpeedDouble")}</option>
                  </select>
                </label>
              </div>
            </div>

            <div class="md3-replay-main">
              <section class="md3-replay-board-panel">
                <div class="md3-replay-round-nav">
                  <button
                    type="button"
                    class="btn btn-outline"
                    disabled={currentRoundIndex() <= 0}
                    onClick={() => goRound(-1)}
                  >
                    <i class="i-mdi-chevron-left" />
                    {t("replayPrevRound")}
                  </button>
                  <div class="md3-replay-round-chips" role="tablist">
                    <For each={rounds()}>
                      {(item) => (
                        <button
                          type="button"
                          role="tab"
                          class="md3-replay-round-chip"
                          aria-selected={
                            item.round === currentRound() ? "true" : "false"
                          }
                          data-active={item.round === currentRound()}
                          onClick={() => jumpToRound(item.round)}
                        >
                          {roundLabel(item.round)}
                        </button>
                      )}
                    </For>
                  </div>
                  <button
                    type="button"
                    class="btn btn-outline"
                    disabled={currentRoundIndex() >= rounds().length - 1}
                    onClick={() => goRound(1)}
                  >
                    {t("replayNextRound")}
                    <i class="i-mdi-chevron-right" />
                  </button>
                </div>

                <div class="md3-replay-board-card">
                  <Show
                    when={step()}
                    fallback={
                      <div class="md3-replay-loading">{t("loading")}</div>
                    }
                  >
                    {(current) => (
                      <StandaloneChessboard
                        class="md3-replay-board"
                        who={viewerWho()}
                        state={exposeState(viewerWho(), current().state)}
                        mutations={[]}
                        assetsManager={assets()}
                        locale={locale()}
                      />
                    )}
                  </Show>
                </div>
                <div class="md3-replay-step-caption">
                  <span>{roundLabel(currentRound())}</span>
                  <span>·</span>
                  <span>{step()?.phase ?? ""}</span>
                  <Show
                    when={step()?.actor !== null && step()?.actor !== undefined}
                  >
                    <span>·</span>
                    <span>{playerNames()[step()!.actor!]}</span>
                  </Show>
                </div>
              </section>

              <aside class="md3-replay-side">
                <section class="md3-replay-panel">
                  <div class="md3-replay-panel-head">
                    <h3 class="md3-title-medium">{t("replayRoundActions")}</h3>
                    <div class="md3-replay-filters" role="group">
                      <button
                        type="button"
                        class="md3-replay-filter"
                        data-active={filter() === "all"}
                        onClick={() => setFilter("all")}
                      >
                        {t("replayFilterAll")}
                      </button>
                      <button
                        type="button"
                        class="md3-replay-filter"
                        data-active={filter() === 0}
                        onClick={() => setFilter(0)}
                      >
                        {playerNames()[0]}
                      </button>
                      <button
                        type="button"
                        class="md3-replay-filter"
                        data-active={filter() === 1}
                        onClick={() => setFilter(1)}
                      >
                        {playerNames()[1]}
                      </button>
                    </div>
                  </div>
                  <div class="md3-replay-action-list">
                    <For each={roundSteps()}>
                      {(item) => (
                        <button
                          type="button"
                          class="md3-replay-action"
                          data-active={item.index === index()}
                          onClick={() => goTo(item.index)}
                        >
                          <span
                            class="md3-replay-actor"
                            data-player={item.actor ?? "system"}
                          >
                            {item.actor === null
                              ? t("replaySystem")
                              : playerNames()[item.actor]}
                          </span>
                          <span class="md3-replay-action-text">
                            <span>{item.title}</span>
                            <Show when={item.changes[0]?.lines[0]}>
                              <span class="md3-replay-action-hint">
                                {item.changes[0]!.lines[0]}
                              </span>
                            </Show>
                          </span>
                        </button>
                      )}
                    </For>
                    <Show when={roundSteps().length === 0}>
                      <div class="md3-replay-empty-small">
                        {t("replaySelectStep")}
                      </div>
                    </Show>
                  </div>
                </section>

                <section class="md3-replay-panel">
                  <h3 class="md3-title-medium">{t("replayStepDetails")}</h3>
                  <Show
                    when={step()}
                    fallback={
                      <div class="md3-replay-loading">{t("loading")}</div>
                    }
                  >
                    {(current) => (
                      <div class="md3-replay-details">
                        <div class="md3-replay-details-title">
                          {current().title}
                        </div>
                        <Show
                          when={current().changes.length > 0}
                          fallback={
                            <div class="md3-replay-empty-small">
                              {t("replayNoChanges")}
                            </div>
                          }
                        >
                          <For each={current().changes}>
                            {(change) => (
                              <div class="md3-replay-change">
                                <span
                                  class="md3-replay-actor"
                                  data-player={change.who}
                                >
                                  {playerNames()[change.who]}
                                </span>
                                <ul>
                                  <For each={change.lines}>
                                    {(line) => <li>{line}</li>}
                                  </For>
                                </ul>
                              </div>
                            )}
                          </For>
                        </Show>
                      </div>
                    )}
                  </Show>
                </section>
              </aside>
            </div>
          </div>
        </Show>
      </Show>

      <Show when={parsed()}>
        {(value) => (
          <ReplayVideoDialog
            open={videoOpen()}
            onClose={() => setVideoOpen(false)}
            record={props.record}
            parsed={value()}
            steps={steps()}
            assets={assets()}
            viewerWho={viewerWho()}
          />
        )}
      </Show>
    </div>
  );
}
