export type TemplateName = 'minimal' | 'dark' | 'polaroid';

export interface Card {
  id: string;
  date: string;
  weather: string;
  mood: string;
  location: string;
  caption: string;
  template: TemplateName;
  photoPaths: string[];
  createdAt: number;
}
