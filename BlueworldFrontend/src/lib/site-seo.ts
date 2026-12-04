/**
 * Search-engine helpers: canonical addresses, short descriptions and structured data (JSON-LD).
 * Structured data is how Google learns that these people belong to this company.
 */
import type { SiteSettings, TeamMember } from "@/lib/types";
import { memberSlug } from "@/lib/team-slug";

export const SITE_URL = (
  (import.meta.env["VITE_SITE_URL"] as string | undefined) ?? "https://blueworldcosmetics.ng"
).replace(/\/+$/, "");

export const SITE_NAME = "Blueworld Cosmetics Limited";
export const FOUNDING_YEAR = "2014";
export const ORG_ID = `${SITE_URL}/#organization`;
export const COMPANY_DESCRIPTION =
  "Blueworld Cosmetics Limited is a Nigerian cosmetics manufacturing and marketing company in Lagos, creating beauty, skincare, haircare and personal care products.";

export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/** One address per page: no trailing slash, no query string. */
export function canonicalFor(pathname: string): string {
  const clean = pathname.split(/[?#]/)[0] ?? "/";
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
  return absoluteUrl(trimmed || "/");
}

/** A search-result sized description: whole words, ends cleanly. */
export function shortText(text: string, max = 158): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[.,;:\s]+$/, "")}…`;
}

/** Script content for <script type="application/ld+json">. The "<" escape stops text from closing the tag early. */
export function jsonLd(data: unknown): { type: string; children: string } {
  return { type: "application/ld+json", children: JSON.stringify(data).replace(/</g, "\\u003c") };
}

function toE164Nigeria(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  if (/^\+234\d{10}$/.test(digits)) return digits;
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  return null;
}

/** Social links only count when they point at a real profile (not just "https://instagram.com"). */
function profileLinks(settings: SiteSettings): string[] {
  const out: string[] = [];
  for (const s of settings.socials ?? []) {
    try {
      const u = new URL(s.href);
      if (u.protocol === "https:" && u.pathname.replace(/\//g, "") !== "") out.push(u.toString());
    } catch {
      /* not a full address: skip it */
    }
  }
  return out;
}

export function leaderUrl(m: Pick<TeamMember, "id" | "name" | "slug">): string {
  return absoluteUrl(`/about/leadership/${memberSlug(m)}`);
}

function founderOf(team: TeamMember[]): TeamMember | undefined {
  return team.find((m) => /founder/i.test(m.role)) ?? team.find((m) => m.isFeatured);
}

export function organizationJsonLd(settings: SiteSettings, team: TeamMember[]) {
  const phone = (settings.phones ?? []).map(toE164Nigeria).find(Boolean) ?? undefined;
  const email = (settings.emails ?? [])[0];
  const founder = founderOf(team);
  const staff = team.filter((m) => m.id !== founder?.id).slice(0, 15);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE_NAME,
    alternateName: "Blueworld Cosmetics",
    url: SITE_URL,
    logo: absoluteUrl("/blueworld.png"),
    description: COMPANY_DESCRIPTION,
    slogan: settings.tagline || "God Is Our Strength",
    foundingDate: (settings.foundedYear ?? "").trim() || FOUNDING_YEAR,
    address: {
      "@type": "PostalAddress",
      streetAddress: "9 Okija Street, Obadore",
      addressLocality: "Alimosho",
      addressRegion: "Lagos State",
      addressCountry: "NG",
    },
    ...(phone || email
      ? {
          contactPoint: [
            {
              "@type": "ContactPoint",
              contactType: "customer service",
              ...(phone ? { telephone: phone } : {}),
              ...(email ? { email } : {}),
              areaServed: "NG",
              availableLanguage: "English",
            },
          ],
        }
      : {}),
    ...(profileLinks(settings).length ? { sameAs: profileLinks(settings) } : {}),
    ...(founder
      ? {
          founder: {
            "@type": "Person",
            name: founder.name,
            jobTitle: founder.role,
            url: leaderUrl(founder),
            worksFor: { "@id": ORG_ID },
          },
        }
      : {}),
    ...(staff.length
      ? {
          employee: staff.map((m) => ({
            "@type": "Person",
            name: m.name,
            jobTitle: m.role,
            url: leaderUrl(m),
            worksFor: { "@id": ORG_ID },
          })),
        }
      : {}),
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    url: SITE_URL,
    name: SITE_NAME,
    publisher: { "@id": ORG_ID },
    inLanguage: "en-NG",
  };
}

export function personJsonLd(m: Pick<TeamMember, "id" | "name" | "slug" | "role" | "bio" | "photo">) {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: m.name,
    jobTitle: m.role,
    description: shortText(m.bio.split("\n\n")[0] ?? "", 300),
    url: leaderUrl(m),
    ...(/^https:\/\//.test(m.photo) ? { image: m.photo } : {}),
    worksFor: { "@type": "Organization", "@id": ORG_ID, name: SITE_NAME, url: SITE_URL },
    affiliation: { "@id": ORG_ID },
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function articleJsonLd(post: {
  slug: string;
  title: string;
  excerpt: string;
  author: string;
  publishedAt: string;
  coverImage: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: shortText(post.excerpt, 300),
    datePublished: post.publishedAt,
    author: { "@type": "Person", name: post.author },
    publisher: { "@id": ORG_ID },
    mainEntityOfPage: absoluteUrl(`/blog/${post.slug}`),
    ...(/^https:\/\//.test(post.coverImage) ? { image: post.coverImage } : {}),
  };
}
