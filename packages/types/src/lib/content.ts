// Site content edited by admins: FAQ and static pages (contacts, certificate, about...).

export interface Faq {
  id: string;
  question: string;
  /** Markdown. */
  answer: string;
  position: number;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

/** Page list item (no content): menus and sitemap. */
export interface PageSummary {
  id: string;
  /** URL name, e.g. "contacts". */
  slug: string;
  title: string;
  meta_title: string | null;
  meta_description: string | null;
  is_published: boolean;
  updated_at: string;
}

export interface Page extends PageSummary {
  /** Markdown. */
  content: string;
  created_at: string;
}
