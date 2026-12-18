export type User = {
  id: number;
  name: string;
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
  lat: number;
  lng: number;
};

export type ChatMessage = { role: 'user' | 'assistant'; content: string };
