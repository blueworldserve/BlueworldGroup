import { createFileRoute } from "@tanstack/react-router";
import { loadCmsPage } from "@/lib/cms-ssr";
import { CmsPageView } from "@/components/site/cms-page";
import { usePage } from "@/hooks/use-cms";
import { LoadingBlock, ErrorBlock, Section } from "@/components/site/primitives";

export const Route = createFileRoute("/about/who-we-are")({
  loader: async ({ context }) => ({ page: await loadCmsPage("about/who-we-are", context.queryClient) }),
  head: ({ loaderData }) => ({
    meta: [
      { title: "Who We Are | Blueworld Cosmetics" },
      {
        name: "description",
        content:
          loaderData?.page?.metaDescription ||
          "Blueworld Cosmetics Limited is a Nigerian cosmetics manufacturing and marketing company in Lagos, built on faith, hard work and excellence.",
      },
      { property: "og:title", content: "Who We Are | Blueworld Cosmetics" },
      {
        property: "og:description",
        content: "The company, the people and the standards behind Blueworld Cosmetics Limited, a Nigerian cosmetics manufacturer in Lagos.",
      },
    ],
  }),
  component: WhoWeArePage,
});

function WhoWeArePage() {
  const { page: initialPage } = Route.useLoaderData();
  const { data: page, isLoading, isError } = usePage("about/who-we-are", initialPage);

  if (isLoading) {
    return (
      <Section>
        <LoadingBlock label="Loading page…" />
      </Section>
    );
  }
  if (isError || !page) {
    return (
      <Section>
        <ErrorBlock label="This page isn't published yet, check Pages in the CMS." />
      </Section>
    );
  }

  return <CmsPageView page={page} />;
}