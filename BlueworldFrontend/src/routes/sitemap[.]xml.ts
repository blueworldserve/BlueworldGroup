import { createFileRoute } from "@tanstack/react-router";
import { loadCmsState } from "@/lib/cms-ssr";
import { FALLBACK_STATE } from "@/lib/cms-store";
import { memberSlug } from "@/lib/team-slug";
import { absoluteUrl } from "@/lib/site-seo";

const STATIC_PATHS = [
  "/",
  "/about",
  "/about/who-we-are",
  "/about/vision-mission",
  "/about/leadership",
  "/business",
  "/products",
  "/blog",
  "/career",
  "/contact",
];

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const cms = (await loadCmsState()) ?? FALLBACK_STATE;
        const entries: { path: string; lastmod?: string }[] = STATIC_PATHS.map((path) => ({ path }));
        for (const unit of cms.businessUnits) {
          entries.push({ path: `/business/${unit.slug}` });
          for (const line of unit.subLines ?? []) entries.push({ path: `/business/${unit.slug}/${line.slug}` });
        }
        for (const m of cms.teamMembers) entries.push({ path: `/about/leadership/${memberSlug(m)}` });
        for (const post of cms.blogPosts) {
          const date = /^\d{4}-\d{2}-\d{2}/.test(post.publishedAt) ? post.publishedAt.slice(0, 10) : undefined;
          entries.push(date ? { path: `/blog/${post.slug}`, lastmod: date } : { path: `/blog/${post.slug}` });
        }
        const body = entries
          .map((e) => `  <url><loc>${esc(absoluteUrl(e.path))}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ""}</url>`)
          .join("\n");
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
        return new Response(xml, {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
          },
        });
      },
    },
  },
});
