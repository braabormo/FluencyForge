import { createTheme, type MantineColorsTuple } from '@mantine/core';

const skyForge: MantineColorsTuple = [
  '#E6F7FE',
  '#CBEFFD',
  '#96DEFA',
  '#5ECCF7',
  '#32BCF4',
  '#0EA5E9',
  '#0284C7',
  '#0369A1',
  '#075985',
  '#0C4A6E',
];

const forgeGreen: MantineColorsTuple = [
  '#ECFDF3',
  '#D1FAE5',
  '#A7F3D0',
  '#6EE7B7',
  '#34D399',
  '#22C55E',
  '#16A34A',
  '#15803D',
  '#166534',
  '#14532D',
];

export const FONT_STACKS = {
  ibm: '"IBM Plex Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  rubik: '"Rubik", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  tajawal: '"Tajawal", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  readex: '"Readex Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, sans-serif',
} as const;

export const skyForgeTheme = createTheme({
  primaryColor: 'skyForge',
  primaryShade: { light: 5, dark: 5 },
  colors: {
    skyForge,
    forgeGreen,
  },
  fontFamily: 'var(--ff-font, "IBM Plex Sans Arabic", -apple-system, BlinkMacSystemFont, sans-serif)',
  headings: {
    fontFamily: 'var(--ff-font, "IBM Plex Sans Arabic", -apple-system, BlinkMacSystemFont, sans-serif)',
    fontWeight: '700',
  },
  defaultRadius: 'lg',
  components: {
    Card: {
      defaultProps: {
        radius: 'xl',
        withBorder: true,
      },
    },
    Button: {
      defaultProps: {
        radius: 'lg',
        fw: 800,
      },
    },
    Badge: {
      defaultProps: {
        radius: 'md',
        fw: 800,
      },
    },
  },
});
