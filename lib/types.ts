export type Room = { name: string; price_total: number; refundable: boolean; offerId: string };

export type Check = { label: string; ok: boolean | null };

export type Stay = {
  id: string;
  name: string;
  photo: string;
  reviewScore?: number;
  pricePerNight: number;
  checks: Check[];
  lat: number;
  lng: number;
  images: string[];
  rooms: Room[];
};

export type ChatTurn = { role: "user" | "assistant"; content: string };
