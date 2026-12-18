// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext } from "react";

interface GoToContextValue {
  // `returnFocusTo` defaults to whatever holds focus when the palette opens.
  openGoTo: (returnFocusTo?: HTMLElement) => void;
}

// Outside a GoToProvider there is no palette to open; triggers then do nothing.
export const GoToContext = createContext<GoToContextValue>({ openGoTo: () => {} });

export function useGoTo(): GoToContextValue {
  return useContext(GoToContext);
}
