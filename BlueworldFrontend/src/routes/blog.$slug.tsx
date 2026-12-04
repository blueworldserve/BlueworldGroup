import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { CmsImage, EmptyBlock, Section } from "@/components/site/primitives";
import { RichParagraphs, splitParagraphs } from "@/components/site/rich-text";
import { useBlogPosts } from "@/hooks/use-cms";
import { loadCmsState } from "@/lib/cms-ssr";
import { SITE_NAME, absoluteUrl, articleJsonLd, jsonLd, shortText } from "@/lib/site-seo";

export const Route = createFileRoute("/blog/$slug")({
  loader: async ({ params }) => {
    const cms = await loadCmsState();
    if (!cms) return null;
    const post = cms.blogPosts.find((p) => p.slug === params.slug);
    if (!post) throw notFound();
    const { slug, title, excerpt, author, publishedAt, coverImage } = post;
    return { slug, title, excerpt, author, publishedAt, coverImage };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return { meta: [{ title: `Blog | ${SITE_NAME}` }, { name: "robots", content: "noindex" }] };
    }
    const title = `${loaderData.title} | Blueworld Cosmetics`;
    const description = shortText(loaderData.excerpt, 155);
    const image = /^https:\/\//.test(loaderData.coverImage) ? loaderData.coverImage : null;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: absoluteUrl(`/blog/${loaderData.slug}`) },
        { property: "article:published_time", content: loaderData.publishedAt },
        ...(image ? [{ property: "og:image", content: image }, { name: "twitter:image", content: image }] : []),
      ],
      scripts: [jsonLd(articleJsonLd(loaderData))],
    };
  },
  component: BlogPostPage,
});

function BlogPostPage() {
  const { slug } = Route.useParams();
  const { data } = useBlogPosts();
  const posts = data ?? [];
  const post = posts.find((p) => p.slug === slug);
  const related = posts.filter((p) => p.slug !== slug).slice(0, 2);

  if (!post) {
    return (
      <Section>
        <EmptyBlock label="This post is not published yet." />
      </Section>
    );
  }

  return (
    <article>
      <div className="relative overflow-hidden surface-deep">
        <div className="absolute inset-0">
          <CmsImage src={post.coverImage} alt="" className="h-full w-full object-cover opacity-25" eager />
          <div className="absolute inset-0 bg-gradient-to-r from-primary-deep via-primary-deep/85 to-transparent" />
        </div>
        <div className="relative mx-auto max-w-4xl px-5 py-24 lg:px-8 lg:py-28">
          <p className="eyebrow">{post.category}</p>
          <h1 className="mt-4 text-3xl font-extrabold leading-[1.1] text-primary-foreground lg:text-5xl">
            {post.title}
          </h1>
          <p className="mt-6 text-sm font-semibold text-primary-foreground/70">
            {post.author} ·{" "}
            {new Date(post.publishedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}{" "}
            · {post.readingMinutes} min read
          </p>
        </div>
      </div>

      <Section>
        <div className="mx-auto max-w-3xl">
          <div className="overflow-hidden rounded-2xl border border-border shadow-card">
            <CmsImage src={post.coverImage} alt={post.title} className="aspect-[16/9] w-full object-cover" />
          </div>
          <RichParagraphs className="mt-10" paragraphs={splitParagraphs(post.body)} />

          <div className="mt-14 border-t border-border pt-10">
            <h2 className="font-display text-lg font-bold text-primary-deep">Keep reading</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {related.map((r) => (
                <Link
                  key={r.id}
                  to="/blog/$slug"
                  params={{ slug: r.slug }}
                  className="rounded-2xl border border-border bg-card p-5 shadow-card transition-all hover:-translate-y-1 hover:shadow-lift"
                >
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-accent">
                    {r.category}
                  </p>
                  <p className="mt-2 font-semibold text-primary-deep">{r.title}</p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </Section>
    </article>
  );
}
