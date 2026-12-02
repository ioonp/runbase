export type Room = { name: string; price_total: number; refundable: boolean; offerId: string };

export type Result = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  photo: string;
  price_per_night: number;
  match_pct: number;
  rooms: Room[];
};
