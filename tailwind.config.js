/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Iconos y adornos: con letra blanca no se lee bien, para eso está teal-dark
        'teal-primary': '#1FA3A8',
        'teal-dark': '#178387',
        // Letra sobre teal-soft y botones al pasar el cursor
        'teal-deep': '#116669',
        'teal-soft': '#E6F6F7',
        // Iconos, gráficas y adornos: para letra y botones verdes está emerald-dark
        'emerald-success': '#2E9E68',
        'emerald-dark': '#23794F',
        'emerald-soft': '#EAF7F0',
        'slate-ink': '#111827',
        'slate-muted': '#656C79',
        'soft-canvas': '#F3F5F7',
        'card-surface': '#FFFFFF',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      borderRadius: {
        card: '16px',
      },
      boxShadow: {
        card: '0 2px 12px -2px rgba(17, 24, 39, 0.06), 0 1px 3px rgba(17, 24, 39, 0.04)',
        'card-hover': '0 6px 20px -4px rgba(17, 24, 39, 0.09), 0 2px 6px rgba(17, 24, 39, 0.05)',
        nav: '0 -4px 20px rgba(17, 24, 39, 0.06)',
      },
    },
  },
  plugins: [],
};
