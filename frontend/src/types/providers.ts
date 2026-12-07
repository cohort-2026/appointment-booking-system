export type ProviderService = {
  id: string;
  name: string;
  description: string;
  duration: number;
  price: number | null;
  assigned?: boolean;
  bookable?: boolean;
};

export type Provider = {
  id: string;
  kind: "SOLE_PROVIDER" | "BUSINESS";
  name: string;
  category: string;
  description: string;
  city: string | null;
  hours: string;
  initials: string;
  averageRating: number | null;
  reviewCount: number | null;
  status: "Open" | "Closed";
  services: ProviderService[];
};