/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './js/**/*.js'
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#4f46e5'
        },
        navy: {
          800: '#1e293b',
          900: '#0f172a',
          950: '#090e1a'
        }
      }
    }
  },
  plugins: []
};
