// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.

import { For } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import { paths } from "../router";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  match: (pathname: string) => boolean;
}

export function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { status } = useAuth();
  const { t } = useI18n();

  const go = (e: globalThis.MouseEvent, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    navigate(href);
  };

  const items = (): NavItem[] => {
    const current = status();
    const home: NavItem = {
      href: paths(),
      label: t("navHome"),
      icon: "i-mdi-home-variant-outline",
      match: (pathname) => pathname === "/",
    };
    const ai: NavItem = {
      href: paths.ai(),
      label: t("navAI"),
      icon: "i-mdi-robot-outline",
      match: (pathname) => pathname === "/ai" || pathname.startsWith("/ai/"),
    };
    const replay: NavItem = {
      href: paths.replay(),
      label: t("navReplay"),
      icon: "i-mdi-movie-open-outline",
      match: (pathname) =>
        pathname === "/replay" || pathname.startsWith("/replay/"),
    };
    if (current.type === "notLogin") {
      return [
        home,
        ai,
        replay,
        {
          href: paths(),
          label: t("navLogin"),
          icon: "i-mdi-login",
          match: () => false,
        },
      ];
    }
    return [
      home,
      {
        href: paths.decks(),
        label: t("navDecks"),
        icon: "i-mdi-cards-outline",
        match: (pathname) =>
          pathname === "/decks" || pathname.startsWith("/decks/"),
      },
      ai,
      replay,
      {
        href: current.type === "guest" ? "/user/guest" : `/user/${current.id}`,
        label: t("navProfile"),
        icon: "i-mdi-account-circle-outline",
        match: (pathname) => pathname.startsWith("/user"),
      },
    ];
  };

  return (
    <nav class="md3-bottom-nav" aria-label={t("platformTitle")}>
      <For each={items()}>
        {(item) => (
          <a
            class={["md3-nav-item", { active: item.match(location.pathname) }]}
            href={item.href}
            onClick={(e) => go(e, item.href)}
          >
            <span class="md3-nav-icon">
              <i class={item.icon} />
            </span>
            <span class="md3-nav-label">{item.label}</span>
          </a>
        )}
      </For>
    </nav>
  );
}
