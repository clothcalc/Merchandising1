import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F0ECE3',
        surface: '#FBF9F4',
        ink: '#181C19',
        'ink-2': '#2A302A',
        muted: '#656B61',
        line: '#D8D0C0',
        'line-strong': '#BDB4A2',
        accent: '#DC4B2B',
        green: '#3B6A51',
        'green-soft': '#DDE8DD',
        blue: '#39627F',
        'blue-soft': '#DCE7EE',
        amber: '#AB7E28',
        'amber-soft': '#F0E4C4',
        red: '#BC3A29',
        'red-soft': '#F1D7D0',
        dark: '#171B18',
        'dark-2': '#222A22'
      },
      fontFamily: {
        display: ['Bahnschrift', '"Segoe UI Variable Display"', '"Segoe UI"', 'sans-serif'],
        body: ['"Segoe UI Variable Text"', '"Segoe UI"', 'sans-serif'],
        mono: ['"Cascadia Mono"', '"Cascadia Code"', 'Consolas', 'monospace']
      },
      boxShadow: {
        lift: '0 18px 40px -24px rgba(24, 28, 25, 0.35)',
        card: '0 1px 0 rgba(24, 28, 25, 0.04), 0 12px 30px -24px rgba(24, 28, 25, 0.32)'
      }
    }
  },
  plugins: []
};

export default config;
