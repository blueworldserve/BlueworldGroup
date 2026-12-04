import { createFileRoute } from "@tanstack/react-router";
import { AppLink } from "@/components/site/app-link";
import { BrandGlobe } from "@/components/brand/brand-globe";
import { CmsImage, Section, SectionHeading } from "@/components/site/primitives";
import { CmsPageHero } from "@/components/site/cms-page-hero";
import { useReachMarkers } from "@/hooks/use-reach-markers";

export const Route = createFileRoute("/about/")({
  head: () => ({
    meta: [
      { title: "About Blueworld Cosmetics | Our Story" },
      {
        name: "description",
        content:
          "Founded in 2014, Blueworld Cosmetics Limited is a Nigerian cosmetics manufacturing and marketing company based in Lagos.",
      },
      { property: "og:title", content: "About Blueworld Cosmetics" },
      {
        property: "og:description",
        content: "A Nigerian cosmetics company built on faith, hard work and excellence. God Is Our Strength.",
      },
    ],
  }),
  component: AboutPage,
});

function AboutPage() {
  const markers = useReachMarkers();
  return (
    <>
      <CmsPageHero
        slug="about"
        eyebrow="About us"
        title="A Nigerian cosmetics company built on faith, hard work and excellence"
        description="Blueworld Cosmetics Limited was founded in 2014 and is based in Lagos, Nigeria. God Is Our Strength."
        image="about.story"
      />

      <Section>
        <div className="grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
          <div className="overflow-hidden rounded-3xl shadow-lift">
            <CmsImage
              src="about.story"
              alt="Blueworld Cosmetics Limited"
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
          <div>
            <SectionHeading
              eyebrow="Our story"
              title="Built on faith, hard work and excellence"
              description="Blueworld Cosmetics Limited is a Nigerian cosmetics manufacturing and marketing company driven by a passion for quality, innovation, and customer satisfaction."
            />
            <div className="mt-6 space-y-5 text-base leading-relaxed text-muted-foreground">
              <p>
                We are committed to creating and delivering beauty, skincare, haircare, and personal
                care products that meet everyday needs and inspire confidence. Through our diverse
                product ranges and dedicated business units, including Vivon and Blue Fragrance, we
                continue to expand our reach, embrace innovation and build lasting relationships with
                customers, distributors and partners.
              </p>
              <p>
                Our vision is to be among the globally accepted, most sought-after, user and
                eco-friendly, quality and affordable cosmetics products manufacturing company in
                Nigeria. Our guiding belief remains: God Is Our Strength.
              </p>
            </div>
          </div>
        </div>
      </Section>

      {markers.length > 0 && (
      <Section tone="muted">
        <div className="grid items-center gap-14 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <SectionHeading
              eyebrow="Where we reach"
              title={markers.length > 0 ? `${markers.length} ${markers.length === 1 ? "country" : "countries"} on the manifest` : "Where we reach"}
              description="Hover or tap a marker to see the role each market plays."
            />
            <ul className="mt-10 grid gap-4 sm:grid-cols-2">
              {markers.map((m) => (
                <li key={m.name} className="rounded-2xl border border-border bg-card p-5 shadow-card">
                  <p className="font-display text-lg font-bold text-primary-deep">{m.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{m.note}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-center">
            <BrandGlobe size={400} markers={markers} />
          </div>
        </div>
      </Section>
      )}

      <Section>
        <SectionHeading eyebrow="Go deeper" title="Explore the company" align="center" />
        <div className="mx-auto mt-12 grid max-w-4xl gap-6 sm:grid-cols-3">
          {[
            { label: "Who We Are", href: "/about/who-we-are", copy: "The organization, the people, the standards." },
            { label: "Vision & Mission", href: "/about/vision-mission", copy: "What we are building and why." },
            { label: "Leadership", href: "/about/leadership", copy: "The team accountable for it." },
          ].map((c) => (
            <AppLink
              key={c.label}
              href={c.href}
              className="rounded-2xl border border-border bg-card p-7 shadow-card transition-all hover:-translate-y-1 hover:shadow-lift"
            >
              <p className="font-display text-lg font-bold text-primary-deep">{c.label}</p>
              <p className="mt-2 text-sm text-muted-foreground">{c.copy}</p>
              <p className="mt-5 text-sm font-bold text-accent">Read more →</p>
            </AppLink>
          ))}
        </div>
      </Section>
    </>
  );
}