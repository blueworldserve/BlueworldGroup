import { createFileRoute } from "@tanstack/react-router";
import { loadCmsPage } from "@/lib/cms-ssr";
import { CmsPageView } from "@/components/site/cms-page";
import { usePage } from "@/hooks/use-cms";
import { LoadingBlock, ErrorBlock, Section } from "@/components/site/primitives";

export const Route = createFileRoute("/about/vision-mission")({
  loader: async ({ context }) => ({ page: await loadCmsPage("about/vision-mission", context.queryClient) }),
  head: ({ loaderData }) => ({
    meta: [
      { title: "Vision & Mission | Blueworld Cosmetics" },
      {
        name: "description",
        content:
          loaderData?.page?.metaDescription ||
          "The vision, mission and six core values of Blueworld Cosmetics Limited: quality, safety, innovation, teamwork, participation and honesty.",
      },
      { property: "og:title", content: "Vision & Mission | Blueworld Cosmetics" },
      {
        property: "og:description",
        content: "What we are building, and the standards we hold ourselves to while building it.",
      },
    ],
  }),
  component: VisionMissionPage,
});

function VisionMissionPage() {
  const { page: initialPage } = Route.useLoaderData();
  const { data: page, isLoading, isError } = usePage("about/vision-mission", initialPage);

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