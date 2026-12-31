import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
} from "solid-js";
import type { AssetsManager } from "@gi-tcg/assets-manager";
import { useI18n } from "../i18n";
import { downloadBlob, getErrorMessage } from "../utils";
import {
  detectReplayVideoFormat,
  estimateReplayVideoMs,
  exportReplayVideo,
  getReplayVideoSteps,
  replayVideoFormatLabel,
  type ReplayVideoFormatInfo,
  type ReplayVideoProgress,
  type ReplayVideoResult,
} from "../replay/video";
import type { ReplayParsed, ReplayRecord, ReplayStep } from "../replay/types";
import { ToggleSwitch } from "./ToggleSwitch";

interface ReplayVideoDialogProps {
  open: boolean;
  onClose: () => void;
  record: ReplayRecord;
  parsed: ReplayParsed;
  steps: ReplayStep[];
  assets: AssetsManager;
  viewerWho: 0 | 1;
}

const DURATIONS = [400, 800, 1200] as const;

export function ReplayVideoDialog(props: ReplayVideoDialogProps) {
  const { t, locale } = useI18n();
  const [duration, setDuration] = createSignal<(typeof DURATIONS)[number]>(800);
  const [keyOnly, setKeyOnly] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [preparing, setPreparing] = createSignal(false);
  const [progress, setProgress] = createSignal<ReplayVideoProgress>({
    stage: "preparing",
    current: 0,
    total: 0,
  });
  const [error, setError] = createSignal<unknown>();
  const [result, setResult] = createSignal<ReplayVideoResult>();

  let dialogEl: HTMLDialogElement | undefined;
  let canvasEl: HTMLCanvasElement | undefined;
  let currentAbort: AbortController | null = null;

  const [formatInfo, setFormatInfo] = createSignal<
    ReplayVideoFormatInfo | null | undefined
  >(undefined);
  const formatLabel = createMemo(() =>
    replayVideoFormatLabel(formatInfo() ?? null, t),
  );

  onSettled(() => {
    let cancelled = false;
    void detectReplayVideoFormat()
      .then((value) => {
        if (!cancelled) {
          setFormatInfo(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFormatInfo(null);
        }
      });
    return () => {
      cancelled = true;
    };
  });
  const filteredSteps = createMemo(() =>
    getReplayVideoSteps(props.steps, keyOnly()),
  );
  const estimatedSeconds = createMemo(() =>
    Math.ceil(estimateReplayVideoMs(props.steps, keyOnly(), duration()) / 1000),
  );
  const percent = createMemo(() => {
    const value = progress();
    return value.total > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((value.current / value.total) * 100)),
        )
      : 0;
  });

  createEffect(
    () => props.open,
    (open) => {
      if (!dialogEl) {
        return;
      }
      if (open) {
        setError(undefined);
        if (!busy()) {
          setResult(undefined);
        }
        if (!dialogEl.open) {
          dialogEl.showModal();
        }
      } else if (dialogEl.open) {
        dialogEl.close();
      }
    },
  );

  const closeDialog = () => {
    if (busy()) {
      currentAbort?.abort();
    }
    props.onClose();
  };

  const cancelCurrent = () => {
    if (busy()) {
      currentAbort?.abort();
    }
  };

  const generate = async () => {
    if (busy() || !formatInfo() || !canvasEl) {
      return;
    }
    setError(undefined);
    setResult(undefined);
    setBusy(true);
    setPreparing(true);
    setProgress({ stage: "preparing", current: 0, total: 0 });
    const controller = new AbortController();
    currentAbort = controller;
    try {
      const outcome = await exportReplayVideo({
        record: props.record,
        parsed: props.parsed,
        steps: props.steps,
        assets: props.assets,
        t,
        locale: locale(),
        viewerWho: props.viewerWho,
        stepDurationMs: duration(),
        keyStepsOnly: keyOnly(),
        format: formatInfo(),
        canvas: canvasEl,
        signal: controller.signal,
        onProgress: (value) => {
          setPreparing(value.stage === "preparing");
          setProgress(value);
        },
      });
      setResult(outcome);
      await downloadBlob(outcome.blob, outcome.filename);
    } catch (caught) {
      if (
        !(caught instanceof DOMException && caught.name === "AbortError") &&
        !(caught instanceof Error && caught.message === "Video export aborted")
      ) {
        console.error(caught);
        setError(caught);
      }
    } finally {
      setPreparing(false);
      setBusy(false);
      currentAbort = null;
    }
  };

  onCleanup(() => {
    currentAbort?.abort();
  });

  return (
    <dialog
      ref={dialogEl}
      class="md3-dialog md3-video-dialog"
      aria-labelledby="replay-video-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        closeDialog();
      }}
      onClick={(event) => {
        if (event.target === dialogEl) {
          closeDialog();
        }
      }}
    >
      <div class="md3-video-dialog-body">
        <header class="md3-video-dialog-head">
          <div>
            <h3 id="replay-video-dialog-title" class="md3-headline-small">
              {t("replayVideoTitle")}
            </h3>
            <p class="md3-body-small md3-on-surface-variant">
              {t("replayVideoDescription")}
            </p>
          </div>
          <button
            type="button"
            class="md3-icon-button"
            aria-label={t("replayVideoClose")}
            title={t("replayVideoClose")}
            onClick={closeDialog}
          >
            <i class="i-mdi-close" />
          </button>
        </header>

        <div class="md3-video-preview">
          <canvas
            ref={canvasEl}
            class="md3-video-canvas"
            width="1280"
            height="720"
          />
          <Show when={!busy() && !result()}>
            <div class="md3-video-preview-hint">
              <i class="i-mdi-movie-open-play-outline" />
              <span>{t("replayVideoPreviewHint")}</span>
            </div>
          </Show>
        </div>

        <div class="md3-video-options">
          <div class="md3-video-option-row">
            <span class="md3-video-option-label">
              {t("replayVideoStepDuration")}
            </span>
            <div class="md3-video-segments" role="group">
              <For each={DURATIONS}>
                {(value) => (
                  <button
                    type="button"
                    class="md3-video-segment"
                    data-active={duration() === value}
                    disabled={busy()}
                    onClick={() => setDuration(value)}
                  >
                    {value === 400
                      ? t("replayVideoDurationShort")
                      : value === 800
                        ? t("replayVideoDurationNormal")
                        : t("replayVideoDurationLong")}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class="md3-video-option-row">
            <div>
              <span class="md3-video-option-label">
                {t("replayVideoKeyStepsOnly")}
              </span>
              <p class="md3-body-small md3-on-surface-variant">
                {t("replayVideoKeyStepsHint")}
              </p>
            </div>
            <ToggleSwitch
              checked={keyOnly()}
              aria-label={t("replayVideoKeyStepsOnly")}
              disabled={busy()}
              onChange={(event) => setKeyOnly(event.currentTarget.checked)}
            />
          </div>

          <div class="md3-video-meta">
            <span>
              {t("replayVideoFormat")}：{formatLabel()}
            </span>
            <span>
              {t("replayVideoEstimated", { seconds: estimatedSeconds() })}
            </span>
          </div>
          <p class="md3-video-note">{t("replayVideoKeepForeground")}</p>
        </div>

        <Show when={busy()}>
          <div class="md3-video-progress-area" aria-live="polite">
            <div class="md3-video-progress-label">
              <span>
                {preparing()
                  ? t("replayVideoPrepare")
                  : t("replayVideoGenerating", {
                      current: progress().current,
                      total: filteredSteps().length,
                    })}
              </span>
              <Show when={!preparing()}>
                <span>{percent()}%</span>
              </Show>
            </div>
            <div class="md3-video-progress">
              <div
                class="md3-video-progress-bar"
                style={{ width: `${preparing() ? 0 : percent()}%` }}
              />
            </div>
          </div>
        </Show>

        <Show when={error()}>
          {(message) => (
            <div class="md3-video-error">
              {t("replayVideoError", { message: getErrorMessage(message()) })}
            </div>
          )}
        </Show>

        <Show when={result()}>
          {(outcome) => (
            <div class="md3-video-result">
              <i class="i-mdi-check-circle" />
              <div>
                <strong>{t("replayVideoDone")}</strong>
                <p class="md3-body-small">
                  {outcome().filename} ·{" "}
                  {(outcome().blob.size / 1024 / 1024).toFixed(1)} MB
                </p>
              </div>
            </div>
          )}
        </Show>

        <footer class="md3-video-dialog-actions">
          <button
            type="button"
            class="btn btn-outline"
            onClick={() => (busy() ? cancelCurrent() : closeDialog())}
          >
            {busy() ? t("replayVideoCancel") : t("replayVideoClose")}
          </button>
          <button
            type="button"
            class="btn btn-solid-green"
            disabled={busy() || !formatInfo()}
            onClick={generate}
          >
            <i class="i-mdi-video-outline" />
            {t("replayVideoGenerate")}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
