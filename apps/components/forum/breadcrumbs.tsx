import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Fragment } from "react";

export type Crumb = { label: string; href: string };

/**
 * The trail above a page title. Home is always the first crumb, and a subcategory carries the
 * section it sits in — without that crumb there is no way up from a child category except by
 * going back to the home page.
 *
 * `current` names the page the reader is already on and is therefore not a link. A topic
 * leaves it out: its title is the heading directly underneath, and repeating it here would
 * only say the same thing twice.
 */
export async function Breadcrumbs({ trail, current }: { trail: Crumb[]; current?: string }) {
  const [common, nav] = await Promise.all([getTranslations("common"), getTranslations("nav")]);
  const links: Crumb[] = [{ label: nav("home"), href: "/" }, ...trail];

  return (
    <nav aria-label={common("breadcrumb")} className="text-xs text-muted-foreground">
      <ol className="flex flex-wrap items-center gap-x-1.5">
        {links.map((crumb, index) => (
          <Fragment key={crumb.href}>
            {index > 0 ? <li aria-hidden>/</li> : null}
            <li className="min-w-0 truncate">
              <Link
                href={crumb.href}
                className="underline-offset-4 hover:text-foreground hover:underline"
              >
                {crumb.label}
              </Link>
            </li>
          </Fragment>
        ))}

        {current ? (
          <>
            <li aria-hidden>/</li>
            <li aria-current="page" className="min-w-0 truncate">
              {current}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}
