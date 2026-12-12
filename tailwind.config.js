/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./client/index.html", "./client/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef1fa", 100: "#d9dff3", 200: "#b4c0e7", 300: "#8899d6", 400: "#5f74c2",
          500: "#3d52a0", 600: "#33458a", 700: "#2a3870", 800: "#212c57", 900: "#182040",
        },
      },
      fontFamily: { sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"] },
    },
  },
  plugins: [],
};
