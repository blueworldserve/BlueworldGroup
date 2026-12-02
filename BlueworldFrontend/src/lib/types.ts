/**
 * Shared data models for the Blueworld Cosmetics site.
 *
 * These interfaces are the contract between this frontend and the FastAPI
 * backend that will be built separately. Pydantic schemas should line up
 * field-for-field with everything below.
 */

export interface HeroSlide {
  id: string;
  /** Absolute URL, or a key in `LOCAL_IMAGES` for a bundled/manual asset. */
  image: string;
  /** Optional mp4/webm URL; when present the slide plays video over the image. */
  videoUrl?: string | null;
  eyebrow?: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  order: number;
  mobileImage?: string | null;
}

export type BusinessUnitSlug =
  | "vivon"
  | "bluecrystal"
  | "blow-right"
  | "bluefragrance"
  | "blueworld-cosmetics";

export interface BusinessUnit {
  id: string;
  slug: BusinessUnitSlug;
  name: string;
  tagline: string;
  /** One-paragraph teaser used on the homepage. */
  summary: string;
  /** Longer brand story, rendered as paragraphs (split on \n\n). */
  story: string;
  heroImage: string;
  /** Optional portrait photo shown at the top of the brand page on phones. */
  mobileHeroImage?: string | null;
  /** Optional link to the brand's own standalone website. Shows a "Read More" button when set. */
  readMoreUrl?: string | null;
  accent: "blue" | "orange";
  /** Only Vivon uses sub-lines today; the model stays open for other units. */
  subLines?: BusinessSubLine[];
  order: number;
}

export interface BusinessSubLine {
  slug: "face" | "body" | "children";
  name: string;
  tagline: string;
  description: string;
  heroImage: string;
}

export interface Product {
  id: string;
  name: string;
  /** Business unit slug this product belongs to. */
  unit: BusinessUnitSlug;
  /** Sub-line slug for Vivon products (face | body | children). */
  subLine?: BusinessSubLine["slug"];
  category: string;
  description: string;
  size: string;
  image: string;
  featured: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  slug: string;
  role: string;
  bio: string;
  photo: string;
  order: number;
  isFeatured: boolean;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  /** Markdown-ish rich text; paragraphs separated by blank lines. */
  body: string;
  category: string;
  author: string;
  publishedAt: string; // ISO date
  coverImage: string;
  readingMinutes: number;
}

export interface JobPosting {
  id: string;
  slug: string;
  title: string;
  department: string;
  location: string;
  employmentType: "Full-time" | "Contract" | "Internship";
  summary: string;
  responsibilities: string[];
  requirements: string[];
  postedAt: string; // ISO date
  closesAt?: string | null;
}

export interface CareerApplication {
  jobSlug: string;
  fullName: string;
  email: string;
  phone: string;
  coverMessage: string;
}

export interface ContactSubmission {
  fullName: string;
  email: string;
  phone?: string | undefined;
  enquiryType: string;
  subject: string;
  message: string;
  /** Honeypot, hidden field real visitors never fill in. Always send it as-is. */
  website?: string;
}

/** A contact message as the admin inbox sees it. */
export interface InboxMessage {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  enquiryType: string;
  subject: string | null;
  message: string;
  status: "new" | "read" | "replied";
  repliedAt: string | null;
  createdAt: string;
  /** "email" = someone emailed one of our mailboxes directly (not the contact form). */
  source?: "website" | "email";
  /** The address of ours it arrived at (email source only). */
  mailbox?: string | null;
}

export interface InboxReply {
  id: string;
  toEmail: string;
  subject: string;
  body: string;
  sentBy: string | null;
  fromEmail?: string | null;
  sentAt: string;
  /** "in" = the customer wrote back by email; "out" = our team replied from the CMS. */
  direction?: "in" | "out";
}

export interface MailboxStatus {
  address: string;
  ok: boolean;
  lastError: string | null;
  lastCheckedAt: string | null;
}

export interface InboxMessageDetail extends InboxMessage {
  replies: InboxReply[];
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  syncedAt: string | null;
  createdAt: string;
}

export interface NewsletterSignup {
  email: string;
}

export interface SiteSettings {
  companyName: string;
  tagline: string;
  addressLines: string[];
  phones: string[];
  emails: string[];
  officeHours: string[];
  mapEmbedUrl: string;
  socials: { label: string; href: string }[];
  footerColumns: { title: string; links: { label: string; href: string }[] }[];
  /** Home page stat, e.g. "2014". Never set = "2014"; set to blank = hidden. */
  foundedYear?: string | null;
  /** Home page stat, e.g. "500+". Never set = "500+"; set to blank = hidden. */
  staffCount?: string | null;
}

/* ---------------------------------- admin --------------------------------- */

export type AdminRole = "admin" | "sales" | "hr" | "editor" | "viewer";
export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  status: "active" | "pending" | "suspended";
  createdAt: string;
  isSuperuser: boolean;
  /** Sections this person may see / change. Sent by the server, so the menu can never drift from the API. */
  readable?: string[];
  writable?: string[];
}
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: "bearer";
  expiresIn: number;
}

export interface LoginResponse extends AuthTokens {
  user: AdminUser;
}

export interface MediaAsset {
  id: string;
  filename: string;
  url: string;
  /** Where a manual replacement file should be dropped. */
  localPath: string;
  width: number;
  height: number;
  usedOn: string;
}

export interface ApiListResponse<T> {
  items: T[];
  total: number;
}


export type BlockType =
  | "prose" | "prose_image" | "card_grid" | "numbered_grid"
  | "feature_pair" | "link_cards" | "team_grid" | "globe_reach";

export interface PageBlock {
  id: string;
  type: BlockType;
  tone: "default" | "muted";
  order: number;
  payload: Record<string, unknown>;
}

export interface CmsPage {
  id: string;
  slug: string;
  title: string;
  eyebrow?: string | null;
  description?: string | null;
  heroImage?: string | null;
  mobileHeroImage?: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  status: "draft" | "published";
  blocks: PageBlock[];
}





export interface CountryShowcase {
  id: string;
  /** Must match a REACH_MARKERS `name` (case-insensitive), that's how a
   *  globe marker click links to this write-up. */
  name: string;
  place: string;
  headline: string;
  blurb: string;
  detail: string;
  statValue: string;
  statLabel: string;
  points: string[];
  image: string;
  video?: string | null;
  tint: string;
  order: number;
}





