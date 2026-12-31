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
import { useLocation, useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import { IS_BETA } from "@gi-tcg/config";
import Logo from "./Logo.svg";
import Title from "./Title.svg";
import LanguageIcon from "./Language.svg";
import { useAuth } from "../auth";
import { Locale, useI18n } from "../i18n";

export function Header() {
  const navigate = useNavigate();
  const location = useLocation();
  const { status, logout, avatarUrl } = useAuth();
  const { t, locale, setLocale } = useI18n();

  const go = (e: globalThis.MouseEvent, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    navigate(href);
  };

  const isActive = (href: string) => {
    if (href === "/") {
      return location.pathname === "/";
    }
    return (
      location.pathname === href || location.pathname.startsWith(`${href}/`)
    );
  };

  const profileHref = (): string => {
    const current = status();
    if (current.type === "guest") {
      return "/user/guest";
    }
    if (current.type === "user") {
      return `/user/${current.id}`;
    }
    return "/";
  };

  return (
    <header class="md3-top-app-bar">
      <a
        class="md3-brand"
        href={paths()}
        onClick={(e) => go(e, paths())}
        aria-label={t("platformLogoAlt")}
      >
        <img class="md3-brand-logo" src={Logo} alt="" />
        <img class="md3-brand-title" src={Title} alt={t("platformLogoAlt")} />
      </a>
      <Show when={IS_BETA}>
        <span class="md3-badge md3-badge-error">
          {t("includeUnreleasedData")}
        </span>
      </Show>

      <nav class="md3-top-nav" aria-label={t("platformTitle")}>
        <a
          class={["md3-top-nav-item", { active: isActive("/") }]}
          href={paths()}
          onClick={(e) => go(e, paths())}
        >
          {t("navHome")}
        </a>
        <Show when={status().type !== "notLogin"}>
          <a
            class={["md3-top-nav-item", { active: isActive(paths.decks()) }]}
            href={paths.decks()}
            onClick={(e) => go(e, paths.decks())}
          >
            {t("navDecks")}
          </a>
        </Show>
        <a
          class={["md3-top-nav-item", { active: isActive(paths.ai()) }]}
          href={paths.ai()}
          onClick={(e) => go(e, paths.ai())}
        >
          {t("navAI")}
        </a>
        <a
          class={["md3-top-nav-item", { active: isActive(paths.replay()) }]}
          href={paths.replay()}
          onClick={(e) => go(e, paths.replay())}
        >
          {t("navReplay")}
        </a>
      </nav>

      <div class="md3-top-actions">
        <button
          type="button"
          class="md3-icon-button"
          title={t("refreshPage")}
          aria-label={t("refreshPage")}
          onClick={() => window.location.reload()}
        >
          <i class="i-mdi-refresh" />
        </button>
        <div class="md3-language">
          <img class="md3-language-icon" src={LanguageIcon} alt="" />
          <select
            class="md3-language-select"
            value={locale()}
            onChange={(e) => setLocale(e.currentTarget.value as Locale)}
            aria-label={t("languageLabel")}
          >
            <option value="zh-CN">{t("languageChinese")}</option>
            <option value="en">{t("languageEnglish")}</option>
          </select>
        </div>

        <Show when={status().type !== "notLogin"}>
          <a
            class="md3-avatar-button"
            href={profileHref()}
            onClick={(e) => go(e, profileHref())}
            aria-label={t("profile")}
          >
            <img src={avatarUrl()} alt="" />
          </a>
          <button
            class="md3-icon-button"
            type="button"
            title={t("logout")}
            aria-label={t("logout")}
            onClick={async () => {
              await logout();
              navigate(paths());
            }}
          >
            <i class="i-mdi-logout" />
          </button>
        </Show>

        <Show when={status().type === "notLogin" && location.pathname !== "/"}>
          <a
            class="btn btn-outline"
            href={paths()}
            onClick={(e) => go(e, paths())}
          >
            {t("navLogin")}
          </a>
        </Show>
      </div>
    </header>
  );
}
