import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/**
 * Thin wrapper over TanStack <Link> for CMS-driven hrefs (plain strings,
 * optionally with a query string). Keeps client-side routing everywhere while
 * letting the backend return simple paths.
 */
export function AppLink({
  href,
  className,
  children,
  onClick,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  // "vivon.ng" (no https://) is a website, not a page of this site, so it is opened as one.
  const target = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#:]|$)/i.test(href) ? `https://${href}` : href;
  if (/^(https?:)?\/\/|^(mailto|tel):/i.test(target)) {
    return (
      <a href={target} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick}>
        {children}
      </a>
    );
  }
  const [path, query] = href.split("?");
  const search = query
    ? Object.fromEntries(new URLSearchParams(query).entries())
    : undefined;

  return (
    <Link
      to={path as never}
      search={search as never}
      className={className}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}
