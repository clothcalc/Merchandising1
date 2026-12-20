/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F0ECE3',
        paper2: '#E7E1D3',
        surface: '#FBF9F4',
        surface2: '#F5F1E7',
        ink: '#181C19',
        ink2: '#2A302A',
        muted: '#656B61',
        faint: '#8A8D83',
        line: '#D8D0C0',
        lineStrong: '#BDB4A2',
        accent: '#DC4B2B',
        accentDark: '#AB331B',
        green: '#3B6A51',
        blue: '#39627F',
        amber: '#AB7E28',
        red: '#BC3A29',
        dark: '#171B18',
        dark2: '#222A22',
        greenSoft: '#DDE8DD',
        blueSoft: '#DCE7EE',
        amberSoft: '#F0E4C4',
        redSoft: '#F1D7D0',
        greySoft: '#E8E5DC'
      },
      fontFamily: {
        display: ['Bahnschrift', 'DIN Alternate', 'Segoe UI', 'sans-serif'],
        ui: ['Segoe UI Variable Text', 'Segoe UI', 'sans-serif'],
        mono: ['Cascadia Mono', 'Consolas', 'monospace']
      },
      boxShadow: {
        card: '0 1px 0 rgba(24,28,25,0.04), 0 18px 40px -28px rgba(24,28,25,0.35)',
        lift: '0 24px 60px -34px rgba(24,28,25,0.55)'
      },
      borderRadius: {
        xl2: '14px'
      }
    }
  },
  plugins: []
};
