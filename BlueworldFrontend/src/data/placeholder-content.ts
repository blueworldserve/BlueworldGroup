/**
 * Fallback content, used only when the FastAPI backend cannot be reached or a list is still empty.
 *
 * Everything here is real, verified company information. Anything that is not confirmed yet
 * (products, blog posts, job openings, hero slides, library images) is left EMPTY on purpose,
 * so the website never shows, and search engines never index, invented content.
 */
import type {
  BlogPost,
  BusinessUnit,
  HeroSlide,
  JobPosting,
  MediaAsset,
  Product,
  SiteSettings,
  TeamMember,
} from "@/lib/types";

export const HERO_SLIDES: HeroSlide[] = [];

export const BUSINESS_UNITS: BusinessUnit[] = [
  {
    id: "bu-vivon",
    slug: "vivon",
    name: "Vivon",
    tagline: "Beauty, Care and Confidence.",
    summary:
      "Vivon is a skincare and personal care brand dedicated to making everyday beauty and skin nourishment accessible to everyone.",
    story:
      "Vivon offers a thoughtfully developed range of products designed to cleanse, moisturise, nourish and care for different skin needs, from facial skincare essentials to nourishing body lotions and gentle children's care.\n\nVivon brings together three dedicated ranges: Vivon Face, Vivon Body and Vivon Children.\n\nVivon – Beauty, Care and Confidence.",
    heroImage: "unit.vivon",
    accent: "orange",
    order: 1,
    subLines: [
      {
        slug: "face",
        name: "Vivon Face",
        tagline: "Facial skincare essentials",
        description: "Vivon Face is the facial skincare range from Vivon, designed to cleanse, moisturise and care for the skin.",
        heroImage: "vivon.face",
      },
      {
        slug: "body",
        name: "Vivon Body",
        tagline: "Nourishing body care",
        description: "Vivon Body is the body care range from Vivon, with nourishing body lotions for everyday skin care.",
        heroImage: "vivon.body",
      },
      {
        slug: "children",
        name: "Vivon Children",
        tagline: "Gentle children's care",
        description: "Vivon Children is the gentle care range from Vivon, made for children's skin.",
        heroImage: "vivon.children",
      },
    ],
  },
  {
    id: "bu-bluefragrance",
    slug: "bluefragrance",
    name: "Blue Fragrance",
    tagline: "Every Scent Tells a Story.",
    summary:
      "Blue Fragrance is the fragrance division of Blueworld Cosmetics Limited, dedicated to bringing Elegance, Confidence, and Individuality to everyday living.",
    story:
      "Through our collection of distinctive perfumes and refreshing body mists, we offer captivating scents for every personality and occasion. We believe every fragrance tells a story, creates memories, and leaves a lasting impression.\n\nBlue Fragrance – Every Scent Tells a Story.",
    heroImage: "unit.bluefragrance",
    accent: "blue",
    order: 2,
  },
  {
    id: "bu-blueworld",
    slug: "blueworld-cosmetics",
    name: "Blueworld Cosmetics",
    tagline: "God Is Our Strength.",
    summary:
      "Blueworld Cosmetics Limited is a Nigerian cosmetics manufacturing and marketing company driven by a passion for quality, innovation, and customer satisfaction.",
    story:
      "Built on the foundation of faith, hard work, and excellence, we are committed to creating and delivering beauty, skincare, haircare, and personal care products that meet everyday needs and inspire confidence.\n\nThrough our diverse product ranges and dedicated business units, we continue to expand our reach, embrace innovation and build lasting relationships with customers, distributors and partners.\n\nAt Blueworld Cosmetics, our vision is to redefine standards in the beauty and personal care industry through quality products, continuous improvement, and a commitment to excellence.\n\nOur guiding belief remains: God Is Our Strength.",
    heroImage: "unit.blueworld-cosmetics",
    accent: "blue",
    order: 3,
  },
];

export const PRODUCTS: Product[] = [];

export const TEAM_MEMBERS: TeamMember[] = [
  {
    id: "t-1",
    name: "Ikenna Raphael Ekeagu",
    slug: "ikenna-raphael-ekeagu",
    role: "Founder & Managing Director",
    bio: "Mr Ikenna Raphael Ekeagu provides executive leadership and strategic direction for Blueworld Cosmetics Limited. His leadership focuses on business development, organizational growth, operational excellence, and the company's long-term vision.\n\nWith experience in the cosmetics manufacturing industry, he plays an important role in guiding the company's business strategy, strengthening its market position, and driving its commitment to delivering quality and affordable products.",
    photo: "",
    order: 1,
    isFeatured: true,
  },
  {
    id: "t-2",
    name: "James Nwabuike",
    slug: "james-nwabuike",
    role: "General Manager",
    bio: "Mr James Nwabuike serves as the General Manager of Blueworld Cosmetics Limited, overseeing the coordination of business operations and the implementation of the company's management objectives.\n\nHe plays an important role in ensuring effective departmental collaboration, operational efficiency, staff coordination and the achievement of organizational goals. His position supports the smooth running of the company's daily activities and its continued business growth.",
    photo: "",
    order: 2,
    isFeatured: false,
  },
  {
    id: "t-3",
    name: "Ifeanyi Agwu",
    slug: "ifeanyi-agwu",
    role: "Administration Manager",
    bio: "Mr Ifeanyi Agwu serves as the Administration Manager at Blueworld Cosmetics Limited, supporting the effective administration and coordination of the company's internal operations.\n\nHis responsibilities include administrative planning, office coordination, resource management, and supporting organizational policies and procedures. He contributes to maintaining an efficient working environment and ensuring that administrative activities align with the company's operational objectives.",
    photo: "",
    order: 3,
    isFeatured: false,
  },
  {
    id: "t-4",
    name: "Godwin Johnson",
    slug: "godwin-johnson",
    role: "Human Resource Manager",
    bio: "Godwin Johnson is the Human Resource Manager at Blueworld Cosmetics Limited, responsible for overseeing the company's human capital management, employee relations, recruitment, workforce development, and organizational administration.\n\nHe plays a vital role in fostering a productive, professional, and people-centered workplace by ensuring that HR policies, procedures, and practices align with the company's operational objectives and organizational values. His responsibilities include talent acquisition, employee engagement, performance management, staff welfare, workforce planning, and ensuring compliance with applicable employment regulations.\n\nThrough his leadership, he supports the development of a motivated and capable workforce, promotes effective communication across departments, and contributes to building a strong organizational culture that encourages accountability, teamwork, professionalism, and continuous growth.\n\nHis commitment to people management and organizational development helps strengthen Blueworld Cosmetics Limited's workforce and supports the company's pursuit of operational excellence and sustainable growth.",
    photo: "",
    order: 4,
    isFeatured: false,
  },
  {
    id: "t-5",
    name: "Nkili Augustine Eluwemuwo",
    slug: "nkili-augustine-eluwemuwo",
    role: "Group Accountant",
    bio: "Mr Nkili Augustine Eluwemuwo serves as the Group Accountant at Blueworld Cosmetics Limited, contributing to the company's financial management, accounting operations and financial reporting.\n\nHis responsibilities include overseeing accounting records, financial documentation, transaction monitoring, financial reconciliation and supporting financial control processes. His role contributes to financial accountability, transparency and informed business decision-making.",
    photo: "",
    order: 5,
    isFeatured: false,
  },
  {
    id: "t-6",
    name: "Donald Felix Itam",
    slug: "donald-felix-itam",
    role: "Head of Information Technology",
    bio: "Mr Donald Felix leads the Information Technology function at Blueworld Cosmetics Limited, overseeing the company's IT infrastructure, systems and technology operations.\n\nHis responsibilities include supporting business applications, managing network infrastructure, maintaining IT equipment, strengthening information systems and providing technical support across departments. His role helps ensure that technology continues to support the company's productivity, security and operational efficiency.",
    photo: "",
    order: 6,
    isFeatured: false,
  },
  {
    id: "t-7",
    name: "Odusanya Shakiru",
    slug: "odusanya-shakiru",
    role: "Production Manager",
    bio: "Mr. Odusanya Shakiru is responsible for overseeing and coordinating the production operations of Blueworld Cosmetics Limited, ensuring that manufacturing activities are carried out efficiently, safely, and in accordance with established quality standards.\n\nHe plays a key role in production planning, resource allocation, workflow coordination, and workforce supervision, ensuring that production targets are achieved while maintaining operational efficiency and consistency across manufacturing processes.\n\nWith a strong focus on productivity, quality assurance, and continuous improvement, he works to optimise production processes, minimise operational challenges, manage resources effectively, and ensure the timely delivery of quality products.\n\nHis commitment to operational excellence contributes to Blueworld Cosmetics Limited's manufacturing capacity, product standards, and overall business objectives.",
    photo: "",
    order: 7,
    isFeatured: false,
  },
];

export const BLOG_POSTS: BlogPost[] = [];

export const BLOG_CATEGORIES = ["All", "Company News", "Manufacturing", "Research & Development"];

export const JOB_POSTINGS: JobPosting[] = [];

export const SITE_SETTINGS: SiteSettings = {
  companyName: "Blueworld Cosmetics Limited",
  tagline: "God Is Our Strength",
  foundedYear: "2014",
  // Staff count is not confirmed yet, so it is left blank (the home page hides a blank stat).
  staffCount: "",
  addressLines: ["9 Okija Street, Obadore, Alimosho, Lagos State, Nigeria"],
  phones: ["07012365575"],
  emails: ["sales@blueworldcosmetics.ng"],
  officeHours: ["Monday – Friday: 8:00 AM – 6:00 PM", "Saturday: Closed", "Sunday: Closed"],
  mapEmbedUrl: "",
  // Real social profile links are set in the CMS settings. None are invented here.
  socials: [],
  footerColumns: [
    {
      title: "Company",
      links: [
        { label: "Who We Are", href: "/about/who-we-are" },
        { label: "Vision & Mission", href: "/about/vision-mission" },
        { label: "Leadership", href: "/about/leadership" },
        { label: "Career", href: "/career" },
      ],
    },
    {
      title: "Our Brands",
      links: [
        { label: "Vivon", href: "/business/vivon" },
        { label: "Blue Fragrance", href: "/business/bluefragrance" },
        { label: "Blueworld Cosmetics", href: "/business/blueworld-cosmetics" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Blog", href: "/blog" },
        { label: "Contact", href: "/contact" },
      ],
    },
  ],
};

export const MEDIA_LIBRARY: MediaAsset[] = [];
