import { For, Show, createEffect, createSignal, onSettled } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { Layout } from "../layouts/Layout";
import { useI18n } from "../i18n";
import { getErrorMessage } from "../utils";
import { ReplayViewer } from "../components/ReplayViewer";
import {
  replayModeLabel,
  replayPlayerName,
  replayResultLabel,
  replayTitle,
  saveReplayFromLog,
} from "../replay/format";
import { deleteReplay, listReplays, loadReplay } from "../replay/store";
import type { ReplayMeta, ReplayRecord } from "../replay/types";

export default function Replay() {
  const [searchParams] = useSearchParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, locale } = useI18n();

  const [records, setRecords] = createSignal<ReplayMeta[]>([]);
  const [listLoading, setListLoading] = createSignal(true);
  const [listError, setListError] = createSignal<unknown>();
  const [selected, setSelected] = createSignal<ReplayRecord | null>(null);
  const [recordLoading, setRecordLoading] = createSignal(false);
  const [recordError, setRecordError] = createSignal<unknown>();
  let fileInput: HTMLInputElement | undefined;
  let loadToken = 0;

  const loadList = async () => {
    setListLoading(true);
    setListError(undefined);
    try {
      setRecords(await listReplays());
    } catch (error) {
      setListError(error);
    } finally {
      setListLoading(false);
    }
  };

  onSettled(() => {
    void loadList();
  });

  createEffect(
    () => searchParams.id,
    (id) => {
      const token = ++loadToken;
      setSelected(null);
      setRecordError(undefined);
      if (!id) {
        setRecordLoading(false);
        return;
      }
      setRecordLoading(true);
      void loadReplay(id)
        .then((record) => {
          if (token !== loadToken) {
            return;
          }
          if (!record) {
            setRecordError(new Error(t("replayNotFound")));
          } else {
            setSelected(record);
          }
        })
        .catch((error) => {
          if (token === loadToken) {
            setRecordError(error);
          }
        })
        .finally(() => {
          if (token === loadToken) {
            setRecordLoading(false);
          }
        });
    },
  );

  const importFile = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) {
      return;
    }
    try {
      const id = await saveReplayFromLog(await file.text(), {
        mode: "import",
        viewerWho: 0,
      });
      await loadList();
      navigate(`/replay?id=${encodeURIComponent(id)}`);
    } catch (error) {
      alert(
        t("replayImportError", {
          message: getErrorMessage(error),
        }),
      );
    }
  };

  const removeRecord = async (record: ReplayMeta) => {
    if (!window.confirm(t("replayDeleteConfirm"))) {
      return;
    }
    try {
      await deleteReplay(record.id);
      await loadList();
      if (selected()?.id === record.id) {
        navigate("/replay");
      }
    } catch (error) {
      alert(
        t("replayDeleteError", {
          message: getErrorMessage(error),
        }),
      );
    }
  };

  const openRecord = (record: ReplayMeta) => {
    navigate(`/replay?id=${encodeURIComponent(record.id)}`);
  };

  const date = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return value;
    }
    return parsed.toLocaleString(locale() === "zh-CN" ? "zh-CN" : "en-US");
  };

  const playerNames = (record: ReplayMeta) =>
    `${replayPlayerName(record.players, 0, t)} vs ${replayPlayerName(record.players, 1, t)}`;

  return (
    <Layout>
      <div class="md3-page md3-replay-page">
        <input
          ref={fileInput}
          type="file"
          class="hidden"
          onChange={importFile}
        />

        <Show
          when={selected()}
          keyed
          fallback={
            <Show
              when={searchParams.id}
              fallback={
                <>
                  <div class="md3-replay-head">
                    <div>
                      <h2 class="md3-headline-medium">
                        {t("replayPageTitle")}
                      </h2>
                      <p class="md3-body-medium md3-on-surface-variant">
                        {t("replayPageDescription")}
                      </p>
                    </div>
                    <button
                      type="button"
                      class="btn btn-solid-green"
                      onClick={() => fileInput?.click()}
                    >
                      <i class="i-mdi-upload" />
                      {t("replayImport")}
                    </button>
                  </div>
                  <section class="md3-replay-panel md3-replay-list-panel">
                    <div class="md3-replay-list-head">
                      <h3 class="md3-title-large">{t("replayArchiveTitle")}</h3>
                      <span class="md3-body-small md3-on-surface-variant">
                        {t("replayImportHint")}
                      </span>
                    </div>

                    <Show
                      when={!listError()}
                      fallback={
                        <div class="md3-replay-error">
                          {t("replayLoadError", {
                            message: getErrorMessage(listError()),
                          })}
                        </div>
                      }
                    >
                      <Show
                        when={!listLoading()}
                        fallback={
                          <div class="md3-replay-loading">{t("loading")}</div>
                        }
                      >
                        <Show
                          when={records().length > 0}
                          fallback={
                            <div class="md3-replay-empty">
                              {t("replayEmpty")}
                            </div>
                          }
                        >
                          <div class="md3-replay-list">
                            <For each={records()}>
                              {(record) => (
                                <article class="md3-replay-record">
                                  <div class="md3-replay-record-main">
                                    <div class="md3-replay-title-row">
                                      <h4 class="md3-title-medium">
                                        {replayTitle(record, t)}
                                      </h4>
                                      <span class="md3-replay-chip">
                                        {replayModeLabel(record, t)}
                                      </span>
                                      <span class="md3-replay-chip">
                                        {replayResultLabel(record, t)}
                                      </span>
                                    </div>
                                    <p class="md3-body-medium">
                                      {playerNames(record)}
                                    </p>
                                    <div class="md3-replay-record-meta">
                                      <span>{date(record.createdAt)}</span>
                                      <span>
                                        {t("replayRounds", {
                                          count: record.rounds,
                                        })}
                                      </span>
                                      <span>
                                        {t("replaySteps", {
                                          count: record.steps,
                                        })}
                                      </span>
                                    </div>
                                  </div>
                                  <div class="md3-replay-record-actions">
                                    <button
                                      type="button"
                                      class="btn btn-solid-green"
                                      onClick={() => openRecord(record)}
                                    >
                                      {t("replayOpen")}
                                    </button>
                                    <button
                                      type="button"
                                      class="md3-icon-button error"
                                      title={t("replayDelete")}
                                      aria-label={t("replayDelete")}
                                      onClick={() => removeRecord(record)}
                                    >
                                      <i class="i-mdi-delete-outline" />
                                    </button>
                                  </div>
                                </article>
                              )}
                            </For>
                          </div>
                        </Show>
                      </Show>
                    </Show>
                  </section>
                </>
              }
            >
              <Show
                when={recordLoading()}
                fallback={
                  <Show
                    when={recordError()}
                    fallback={
                      <div class="md3-replay-loading">{t("loading")}</div>
                    }
                  >
                    <div class="md3-replay-error">
                      <p>
                        {t("replayLoadError", {
                          message: getErrorMessage(recordError()),
                        })}
                      </p>
                      <button
                        type="button"
                        class="btn btn-outline"
                        onClick={() => navigate("/replay")}
                      >
                        {t("replayBackToList")}
                      </button>
                    </div>
                  </Show>
                }
              >
                <div class="md3-replay-loading">{t("loading")}</div>
              </Show>
            </Show>
          }
        >
          {(record) => (
            <ReplayViewer record={record} onBack={() => navigate("/replay")} />
          )}
        </Show>
      </div>
    </Layout>
  );
}
