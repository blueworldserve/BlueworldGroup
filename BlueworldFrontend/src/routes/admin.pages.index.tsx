import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin/admin-shell";
import { CatalogManager, type CatalogGroup } from "@/components/admin/catalog-manager";
import { createAdminPage, deleteAdminPage, listAdminPages } from "@/lib/pages-admin";
import { useIsAdmin } from "@/hooks/use-is-admin";
import type { CmsPage } from "@/lib/types";

export const Route = createFileRoute("/admin/pages/")({
  component: AdminPagesList,
});

// The top banner of these site pages is edited through a CMS page with the same path. Whatever is left blank keeps the built-in text.
const BANNER_PAGES = [
  { slug: "about", label: "About", eyebrow: "About us", title: "A cosmetics house built in Lagos, for the world", description: "10 years of formulating, filling and shipping personal care from Nigeria - with the same rule on day one and today: make it properly or do not ship it." },
  { slug: "business", label: "Brands", eyebrow: "Brands", title: "Our brands, one factory floor", description: "Each division owns its own chemistry, packaging and audience, all produced, tested and filled at our Obadore, Igando, Lagos manufacturing Company." },
  { slug: "products", label: "Products", eyebrow: "Products", title: "The full Blueworld range", description: "Skincare, hygiene, haircare and fragrance, formulated, filled and shipped from Lagos." },
  { slug: "blog", label: "Blog", eyebrow: "Blog", title: "Notes from the lab and the line", description: "Formulation science, quality standards and company news, written by the people doing the work." },
  { slug: "career", label: "Careers", eyebrow: "Career", title: "Work where the product is actually made", description: "We hire chemists, machine operators, QA analysts and commercial people who care about doing manufacturing properly." },
  { slug: "contact", label: "Contact", eyebrow: "Contact", title: "Talk to the people who make it", description: "Distribution, private label, contract manufacturing or export, send us the detail and the right desk will answer." },
] as const;

const needsAttention = (p: CmsPage) => !p.heroImage || !p.description;

const groups: CatalogGroup<CmsPage>[] = [
  { key: "published", title: "Published", hint: "Live on the website", match: (p) => p.status === "published" },
  { key: "draft", title: "Drafts", hint: "Not visible on the website yet", match: (p) => p.status === "draft" },
  { key: "attention", title: "Needs attention", hint: "Missing a cover photo or description", alert: true, match: needsAttention },
];

function AdminPagesList() {
  const navigate = useNavigate();
  const isAdmin = useIsAdmin();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "pages"],
    queryFn: listAdminPages,
  });

  useEffect(() => {
    if (isError) toast.error("Could not load pages, check your connection or permissions.");
  }, [isError]);

  const pages = [...(data ?? [])].sort((a, b) => a.slug.localeCompare(b.slug));
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState<string | null>(null);

  const openBanner = async (banner: (typeof BANNER_PAGES)[number]) => {
    const existing = pages.find((p) => p.slug === banner.slug);
    if (existing) {
      void navigate({ to: "/admin/pages/$pageId", params: { pageId: existing.id } });
      return;
    }
    setCreating(banner.slug);
    try {
      // Starts as a draft with the current wording, so nothing on the site changes until you add a photo and publish.
      const created = await createAdminPage({
        slug: banner.slug,
        title: banner.title,
        eyebrow: banner.eyebrow,
        description: banner.description,
        status: "draft",
        blocks: [],
      });
      await queryClient.invalidateQueries({ queryKey: ["admin", "pages"] });
      void navigate({ to: "/admin/pages/$pageId", params: { pageId: created.id } });
    } catch {
      toast.error("Could not set up that banner. Please try again.");
    } finally {
      setCreating(null);
    }
  };

  return (
    <AdminShell
      title="Pages"
      description="Create new pages and edit the content and banner photos of existing ones, About, Brands, Career, Blog, Contact and any page you add. Open a card to edit it."
    >
      {isLoading ? (
        <div className="rounded-2xl border border-border bg-card py-10 text-center text-sm text-muted-foreground">Loading pages…</div>
      ) : (
        <>
        <div className="mb-8 rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="font-display text-base font-bold text-primary-deep">Page banners</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Change the top photo and wording of a main page. Open one, set the photos, then switch it to Published.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {BANNER_PAGES.map((banner) => {
              const existing = pages.find((p) => p.slug === banner.slug);
              return (
                <button
                  key={banner.slug}
                  type="button"
                  disabled={creating !== null}
                  onClick={() => void openBanner(banner)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-left transition-colors hover:bg-primary-soft disabled:opacity-60"
                >
                  <span>
                    <span className="block text-sm font-semibold text-primary-deep">{banner.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {creating === banner.slug ? "Setting up…" : existing ? (existing.status === "published" ? "Live, edit banner" : "Draft, edit banner") : "Not set up, tap to start"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <CatalogManager<CmsPage>
          items={pages}
          singular="Page"
          allLabel="All pages"
          groups={groups}
          pills={{ allLabel: "All sections", get: (p) => (p.slug.includes("/") ? p.slug.split("/")[0] : "top level") }}
          imageAspect="landscape"
          getImage={(p) => p.heroImage ?? ""}
          getTitle={(p) => p.title}
          getSubtitle={(p) => `/${p.slug}`}
          getBadges={(p) => [
            { label: p.status === "published" ? "Published" : "Draft", tone: p.status === "published" ? ("primary" as const) : ("muted" as const) },
            { label: `${p.blocks.length} section${p.blocks.length === 1 ? "" : "s"}`, tone: "muted" as const },
            ...(needsAttention(p) ? [{ label: "Needs attention", tone: "warn" as const }] : []),
          ]}
          searchText={(p) => [p.title, p.slug, p.description ?? undefined]}
          searchPlaceholder="Search title or path…"
          canDelete={isAdmin}
          deleteNote="It will disappear from the website."
          onOpen={(p) => void navigate({ to: "/admin/pages/$pageId", params: { pageId: p.id } })}
          onAdd={() => void navigate({ to: "/admin/pages/new" })}
          onDelete={async (id) => {
            await deleteAdminPage(id);
            await refetch();
          }}
        />
        </>
      )}
    </AdminShell>
  );
}