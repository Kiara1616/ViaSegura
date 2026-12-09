/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        civic: {
          canvas: '#F8FAFC',
          surface: '#FFFFFF',
          ink: '#0F172A',
          steel: '#0F4C81',
          steelLight: '#1E6BB0',
          crimson: '#C81E1E',
          amber: '#D97706',
          teal: '#0D9488',
        },
      },
      boxShadow: {
        editorial: '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.03)',
      },
    },
  },
  plugins: [],
};
