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

import { Errored } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { BottomNav } from "../components/BottomNav";
import { getErrorMessage } from "../utils";

export interface LayoutProps {
  children?: JSX.Element;
}

export function Layout(props: LayoutProps) {
  return (
    <div class="md3-layout flex w-full flex-col">
      <Header />
      <main class="md3-main min-h-0 w-full flex-grow">
        {import.meta.env.DEV ? (
          props.children
        ) : (
          <Errored
            fallback={(err) => (
              <div class="text-red-500">{getErrorMessage(err())}</div>
            )}
          >
            {props.children}
          </Errored>
        )}
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}
