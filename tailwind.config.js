/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Noto Sans SC",
          "Inter",
          "sans-serif",
        ],
        mono: ["SFMono-Regular", "Cascadia Code", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};
