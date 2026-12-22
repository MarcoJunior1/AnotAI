export interface SourceRef {
  n: number;
  type: "document" | "material";
  id: string;
  title: string;
  page: number | null;
  heading: string | null;
  excerpt: string;
  href: string;
  kind: string | null;
}

export interface ExternalSource { uri: string; title: string }

export const sourceHref = (type: "document" | "material", id: string, page: number | null) =>
  type === "document" ? `/documentos/${id}` : `/materiais/${id}${page ? `?page=${page}` : ""}`;
