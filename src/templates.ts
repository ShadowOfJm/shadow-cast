import type { TemplateName } from './types';

export interface TemplateTheme {
  name: TemplateName;
  label: string;
  backgroundColor: string;
  textColor: string;
  subColor: string;
  photoFrame?: boolean;
  accent?: string;
}

export const TEMPLATES: TemplateTheme[] = [
  {
    name: 'minimal',
    label: '极简白',
    backgroundColor: '#ffffff',
    textColor: '#1a1a1f',
    subColor: '#8a8a94',
    accent: '#ececec',
  },
  {
    name: 'dark',
    label: '暗色',
    backgroundColor: '#14141f',
    textColor: '#f5f5f7',
    subColor: '#9a9aa8',
    accent: '#2e2e3e',
  },
  {
    name: 'polaroid',
    label: '拍立得',
    backgroundColor: '#fdfcf8',
    textColor: '#2b2b33',
    subColor: '#8a8a94',
    photoFrame: true,
    accent: '#e9e2d4',
  },
];

export function getTemplate(name: TemplateName): TemplateTheme {
  return TEMPLATES.find((item) => item.name === name) ?? TEMPLATES[0];
}
