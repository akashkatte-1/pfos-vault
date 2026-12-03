/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif']
      },
      colors: {
        obsidian: '#050B14',
        surface: '#091321',
        card: '#101C2B',
        emerald: {
          300: '#5EEAD4',
          400: '#2EE5B5',
          500: '#00D6A0',
          600: '#00B386',
          950: '#022C22'
        }
      }
    }
  },
  plugins: []
};
