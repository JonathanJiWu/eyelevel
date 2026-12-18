/**
 * Text that changes while it's on screen: a count, a status. When a browser
 * translates the page (Google Translate in Chrome), it swaps the text for its
 * own elements, and React would go on updating text that's no longer in the
 * page, so the old value would stay on screen. LiveText puts each new value
 * in a new element instead, which the translation picks up again. It takes
 * one string, not pieces, so a phrase is translated whole.
 */
import React from "react";
import { AppText, type AppTextProps } from "./AppText";

export function LiveText({ children, ...props }: Omit<AppTextProps, "children"> & { children: string }) {
  return (
    <AppText key={children} {...props}>
      {children}
    </AppText>
  );
}
