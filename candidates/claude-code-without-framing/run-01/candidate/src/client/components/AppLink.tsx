import type { MouseEvent, ReactNode } from "react";
import { navigate } from "../router";

/** Lien interne : navigation sans rechargement, sauf clic modifié (nouvel onglet, etc.). */
export function AppLink({ href, children }: { href: string; children: ReactNode }) {
  function onClick(event: MouseEvent<HTMLAnchorElement>): void {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }
  return (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  );
}
