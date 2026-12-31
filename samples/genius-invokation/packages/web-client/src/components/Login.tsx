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

import { createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { paths } from "../router";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import Logo from "./Logo.svg";

export function Login() {
  const { loginGuest } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  const showGuestHint = () => {
    window.alert(t("guestModeHint"));
  };

  const [guestNameValid, setGuestNameValid] = createSignal(false);

  const guestLogin = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const name = form.get("guestName") as string;
    loginGuest(name);
  };

  return (
    <div class="md3-auth-wrap">
      <section class="md3-auth-card">
        <img class="md3-auth-logo" src={Logo} alt="" />
        <h2 class="md3-headline-small">{t("loginTitle")}</h2>
        <p class="md3-body-medium md3-on-surface-variant">
          {t("loginDescription")}
        </p>

        <div class="md3-auth-actions">
          <button
            class="btn btn-outline"
            type="button"
            onClick={() => navigate(paths.ai())}
          >
            <i class="i-mdi-robot-outline" />
            <span>{t("loginLocalAi")}</span>
          </button>
        </div>

        <div class="md3-divider">{t("or")}</div>

        <div class="flex flex-col gap-2 text-left">
          <p class="md3-body-small md3-on-surface-variant">
            {t("continueAsGuest")}{" "}
            <button
              type="button"
              class="md3-link-button"
              onClick={showGuestHint}
            >
              {t("guestIdentity")}
            </button>{" "}
            {t("continueSuffix")}
          </p>
          <form class="md3-guest-form" onSubmit={guestLogin}>
            <input
              type="text"
              class="input"
              name="guestName"
              maxlength={64}
              placeholder={t("guestNamePlaceholder")}
              aria-label={t("guestNamePlaceholder")}
              pattern=".*[^\s].*"
              onInput={(e) => setGuestNameValid(e.target.checkValidity())}
              autofocus
              required
            />
            <button
              type="submit"
              class="btn btn-solid"
              disabled={!guestNameValid()}
            >
              {t("confirm")}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
