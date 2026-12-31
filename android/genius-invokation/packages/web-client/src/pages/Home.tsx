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
import {
  affects,
  refresh,
  resolve,
  Errored,
  Loading,
  isPending,
  Show,
  Switch,
  Match,
  For,
  createSignal,
  onSettled,
  createMemo,
} from "solid-js";
import { Layout } from "../layouts/Layout";
import { useNavigate } from "@solidjs/router";
import axios, { AxiosError } from "axios";
import { DeckBriefInfo } from "../components/DeckBriefInfo";
import { RoomDialog } from "../components/RoomDialog";
import { getErrorMessage, roomCodeToId } from "../utils";
import { RoomInfo } from "../components/RoomInfo";
import { useDecks } from "./Decks";
import { Login } from "../components/Login";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { Portal } from "@solidjs/web";
import { useGuestDecks } from "../guest";

export default function Home() {
  const { t } = useI18n();
  const { status, loading: userLoading, error: userError, logout } = useAuth();
  const navigate = useNavigate();
  const decks = useDecks();
  const [, { limited }] = useGuestDecks();

  const [roomCodeValid, setRoomCodeValid] = createSignal(false);
  let createRoomDialogEl!: HTMLDialogElement;
  let joinRoomDialogEl!: HTMLDialogElement;
  const [joiningRoomInfo, setJoiningRoomInfo] = createSignal<
    RoomInfo | undefined
  >();

  const currentRoom = createMemo(() =>
    axios
      .get<RoomInfo | null>("rooms/current")
      .then((r) => r.data)
      .catch(() => null),
  );
  const rooms = createMemo(() =>
    axios.get<RoomInfo[]>("rooms").then((r) => r.data),
  );
  const allRooms = createMemo(() =>
    rooms().filter((room) => room.id !== currentRoom()?.id),
  );
  const refreshAllRooms = () => {
    affects(rooms);
    void refresh(rooms);
  };
  const ROOM_REFRESH_INTERVAL_MS = 10000;
  onSettled(() => {
    const interval = window.setInterval(() => {
      if (status().type !== "notLogin") {
        void refresh(rooms);
      }
    }, ROOM_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  });

  const isLogin = () => {
    const { type } = status();
    return type !== "notLogin";
  };

  const requireDeck = async () => {
    try {
      if ((await resolve(decks)).count) {
        return true;
      }
      alert(t("createDeckFirst"));
      navigate(paths.decks("new"));
    } catch (error) {
      alert(t("deckInfoLoadFailed", { message: getErrorMessage(error) }));
    }
    return false;
  };
  const createRoom = async () => {
    if (await requireDeck()) {
      createRoomDialogEl.showModal();
    }
  };
  const joinRoomBySubmitCode = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const roomCode = form.get("roomCode") as string;
    if (!(await requireDeck())) {
      return;
    }
    const roomId = roomCodeToId(roomCode);
    try {
      const { data } = await axios.get(`rooms/${roomId}`);
      setJoiningRoomInfo(data);
      joinRoomDialogEl.showModal();
    } catch (e) {
      if (e instanceof AxiosError) {
        alert(getErrorMessage(e));
      }
      console.error(e);
      setJoiningRoomInfo();
    }
  };
  const joinRoomByInfo = async (roomInfo: RoomInfo) => {
    if (!(await requireDeck())) {
      return;
    }
    setJoiningRoomInfo(roomInfo);
    joinRoomDialogEl.showModal();
  };

  return (
    <Layout>
      <div class="md3-page">
        <Switch>
          <Match when={userLoading()}>
            <div class="md3-empty">{t("loadingNow")}</div>
          </Match>
          <Match when={isLogin()}>
            <div>
              <div class="md3-home-hero">
                <div>
                  <h2 class="md3-headline-medium">
                    {t("welcomeUser", {
                      guestPrefix:
                        status().type === "guest" ? t("guestPrefix") : " ",
                      name: status().name ?? "",
                    })}
                  </h2>
                </div>
                <div class="md3-quick-actions">
                  <a
                    class="btn btn-outline"
                    href={paths.ai()}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(paths.ai());
                    }}
                  >
                    <i class="i-mdi-robot-outline" />
                    {t("playLocalAi")}
                  </a>
                  <a
                    class="btn btn-outline"
                    href={paths.replay()}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(paths.replay());
                    }}
                  >
                    <i class="i-mdi-movie-open-outline" />
                    {t("navReplay")}
                  </a>
                </div>
              </div>

              <div class="md3-home-grid">
                <section class="md3-home-panel md3-home-decks">
                  <div class="md3-home-panel-title">
                    <a
                      href={paths.decks()}
                      class="md3-title-large md3-link"
                      style={{ "text-decoration": "none" }}
                    >
                      {t("myDecks")}
                    </a>
                    <div class="md3-toggle-row">
                      <Show when={!limited()}>
                        <a href={paths.decks("new")} class="btn btn-soft-green">
                          <i class="i-mdi-plus" />
                          {t("add")}
                        </a>
                      </Show>
                      <a href={paths.decks()} class="btn btn-outline">
                        {t("manage")}
                      </a>
                    </div>
                  </div>
                  <Errored
                    fallback={(err) => (
                      <div class="md3-empty">
                        {t("deckInfoLoadFailed", {
                          message: getErrorMessage(err()),
                        })}
                      </div>
                    )}
                  >
                    <Loading
                      on={status().type}
                      fallback={
                        <div class="md3-empty">{t("deckInfoLoading")}</div>
                      }
                    >
                      <div class="grid w-full grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
                        <For
                          each={decks().data}
                          fallback={
                            <div class="md3-empty w-full">
                              {t("noDecks")}
                              <a href={paths.decks("new")} class="md3-link">
                                {t("goAdd")}
                              </a>
                            </div>
                          }
                        >
                          {(deckData) => <DeckBriefInfo {...deckData} />}
                        </For>
                      </div>
                    </Loading>
                  </Errored>
                </section>

                <section class="md3-home-panel md3-home-game md3-card">
                  <h3 class="md3-title-large" style={{ margin: "0 0 12px" }}>
                    {t("startGame")}
                  </h3>
                  <Loading
                    fallback={
                      <div class="md3-empty">{t("roomInfoLoading")}</div>
                    }
                  >
                    <Show
                      when={currentRoom()}
                      fallback={
                        <div class="md3-start-row">
                          <button
                            class="btn btn-solid-green"
                            onClick={createRoom}
                          >
                            <i class="i-mdi-plus" />
                            {t("createRoom")}
                          </button>
                          <span class="md3-on-surface-variant">{t("or")}</span>
                          <form
                            class="flex min-w-0 flex-grow flex-row"
                            onSubmit={joinRoomBySubmitCode}
                          >
                            <input
                              type="text"
                              class="input rounded-r-0"
                              name="roomCode"
                              placeholder={t("enterRoomCode")}
                              inputmode="numeric"
                              pattern="\d{4}"
                              onInput={(e) =>
                                setRoomCodeValid(
                                  e.currentTarget.checkValidity(),
                                )
                              }
                              autofocus
                              required
                            />
                            <button
                              type="submit"
                              class="btn btn-solid rounded-l-0"
                              disabled={!roomCodeValid()}
                            >
                              {t("joinRoom")}
                            </button>
                          </form>
                        </div>
                      }
                    >
                      {(room) => <RoomInfo {...room()} />}
                    </Show>
                  </Loading>

                  <div class="mt-6">
                    <h4
                      class="md3-title-medium md3-section-title"
                      style={{ "margin-bottom": "10px" }}
                    >
                      {t("currentGames")}
                      <button
                        class="md3-icon-button primary"
                        type="button"
                        title={t("currentGames")}
                        onClick={refreshAllRooms}
                      >
                        <i class="i-mdi-refresh" />
                      </button>
                    </h4>
                    <Errored
                      fallback={(error) => (
                        <div class="md3-empty md3-error">
                          {t("roomInfoLoadFailed", {
                            message: getErrorMessage(error()),
                          })}
                        </div>
                      )}
                    >
                      <Loading
                        fallback={
                          <div class="md3-empty">{t("roomInfoLoading")}</div>
                        }
                      >
<ul class="md3-game-rooms">
                          <For
                            each={allRooms()}
                            keyed={(room) => room.id}
                            fallback={
                              <li class="md3-empty">
                                {isPending(rooms)
                                  ? t("roomInfoLoading")
                                  : t("noGames")}
                              </li>
                            }
                          >
                            {(roomInfo) => (
                              <li>
                                <RoomInfo
                                  {...roomInfo()}
                                  onJoin={joinRoomByInfo}
                                />
                              </li>
                            )}
                          </For>
                        </ul>
                      </Loading>
                    </Errored>
                  </div>
                </section>
              </div>
            </div>
          </Match>
          <Match when={true}>
            <div class="w-full flex flex-col items-center gap-4">
              <Show when={userError()}>
                <div class="md3-card md3-error w-full">
                  <p>
                    {t("userInfoLoadFailed", {
                      message: getErrorMessage(userError()),
                    })}
                  </p>
                  <p>
                    {t("pleaseTry")}{" "}
                    <button class="btn btn-outline-red" onClick={logout}>
                      {t("logout")}
                    </button>
                  </p>
                </div>
              </Show>
              <Login />
            </div>
          </Match>
        </Switch>
      </div>
      <Portal>
        <RoomDialog ref={createRoomDialogEl!} />
        <RoomDialog
          ref={joinRoomDialogEl!}
          joiningRoomInfo={joiningRoomInfo()}
        />
      </Portal>
    </Layout>
  );
}
