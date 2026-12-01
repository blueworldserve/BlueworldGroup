import { createFileRoute } from "@tanstack/react-router";
import { AdminShell } from "@/components/admin/admin-shell";
import { WriteGate } from "@/components/admin/write-gate";
import { ResourceManager, type ColumnConfig, type FieldConfig } from "@/components/admin/resource-manager";
import { deleteItem, newId, upsertItem, useCollection } from "@/lib/cms-store";
import type { JobPosting } from "@/lib/types";
import { jobState, formatWindow } from "@/lib/job-window";
import { CatalogManager, type CatalogField, type CatalogGroup } from "@/components/admin/catalog-manager";

export const Route = createFileRoute("/admin/jobs")({
  head: () => ({
    meta: [
      { title: "Job Postings | Blueworld CMS" },
      { name: "description", content: "Publish and close roles listed on the careers page." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Job Postings | Blueworld CMS" },
      { property: "og:description", content: "Manage open roles." },
    ],
  }),
  component: JobsAdmin,
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
}

const fields: CatalogField<JobPosting>[] = [
  { name: "title", label: "Role title" },
  { name: "department", label: "Department", half: true },
  { name: "location", label: "Location", half: true },
  {
    name: "employmentType",
    label: "Employment type",
    type: "select",
    options: ["Full-time", "Contract", "Internship"],
  },
  { name: "summary", label: "Role summary", type: "textarea", rows: 3, help: "A short overview of the role, shown on the careers listing." },
  { name: "responsibilities", label: "What they'll do", type: "list", rows: 6, help: "One responsibility per line." },
  { name: "requirements", label: "What we're looking for", type: "list", rows: 6, help: "One requirement per line." },
  { name: "postedAt", label: "Opens on (Lagos time)", type: "datetime", defaultTime: "00:00", help: "The role appears on the careers page from this date and time.", half: true },
  { name: "closesAt", label: "Closes on (Lagos time)", type: "datetime", defaultTime: "23:59", help: "Optional. The role disappears from the careers page at this date and time, and applications stop.", half: true },
];

const groups: CatalogGroup<JobPosting>[] = [
  { key: "open", title: "Open now", hint: "Showing on the careers page", match: (j) => jobState(j) === "open" },
  { key: "scheduled", title: "Scheduled", hint: "Opening date and time not reached yet", match: (j) => jobState(j) === "scheduled" },
  { key: "closed", title: "Closed", hint: "Closing time has passed, hidden from the careers page", match: (j) => jobState(j) === "closed" },
];

const DEFAULT_SLUG_PLACEHOLDER = "new-role";
function JobsAdmin() {
  const jobs = [...useCollection("jobPostings")].sort((a, b) => b.postedAt.localeCompare(a.postedAt));

  return (
    <AdminShell title="Job Postings" description="Roles listed on the Career page. They appear and disappear automatically at the opening and closing time you set (Lagos time).">
      <WriteGate resource="jobs">
        <CatalogManager<JobPosting>
          items={jobs}
          singular="Job"
          allLabel="All roles"
          groups={groups}
          pills={{ allLabel: "All departments", get: (j) => j.department }}
          fields={fields}
          getTitle={(j) => j.title}
          getSubtitle={(j) => [j.department, j.location].filter(Boolean).join(" · ")}
          getBadges={(j) => [
            { label: j.employmentType },
            ...(jobState(j) === "scheduled" ? [{ label: `Opens ${formatWindow(j.postedAt)}`, tone: "accent" as const }] : []),
            ...(j.closesAt ? [{ label: jobState(j) === "closed" ? "Closed" : `Closes ${formatWindow(j.closesAt)}`, tone: jobState(j) === "closed" ? ("muted" as const) : ("accent" as const) }] : []),
          ]}
          searchText={(j) => [j.title, j.department, j.location, j.summary]}
          searchPlaceholder="Search role, department, location…"
          validate={(j) => (j.title.trim() ? null : "Give the role a title first.")}
          deleteNote="It will disappear from the Careers page."
          emptyItem={() => ({
            id: newId("j"),
            slug: DEFAULT_SLUG_PLACEHOLDER,
            title: "",
            department: "",
            location: "Ikeja, Lagos",
            employmentType: "Full-time",
            summary: "",
            responsibilities: [],
            requirements: [],
            postedAt: new Date().toISOString().slice(0, 10),
            closesAt: null,
          })}
          onSave={(item) => {
            const needsSlug = !item.slug || item.slug === DEFAULT_SLUG_PLACEHOLDER;
            const finalItem = needsSlug ? { ...item, slug: slugify(item.title) || newId("role") } : item;
            return upsertItem("jobPostings", finalItem);
          }}
          onDelete={(id) => deleteItem("jobPostings", id)}
        />
      </WriteGate>
    </AdminShell>
  );
}