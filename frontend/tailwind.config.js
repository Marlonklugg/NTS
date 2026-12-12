/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    borderRadius: {
      none: "0px",
      DEFAULT: "0px",
      sm: "0px",
      md: "0px",
      lg: "0px",
      xl: "0px",
      "2xl": "0px",
      full: "0px",
    },
    extend: {
      colors: {
        bb: {
          black: "#000000",
          surface: "#0A0A0A",
          modal: "#121212",
          border: "#262626",
          amber: "#FF9900",
          white: "#FFFFFF",
          gray: "#7A7A7A",
          green: "#00FF66",
          greenDark: "#003B18",
          red: "#FF3333",
          redDark: "#3B0A0A",
          slate: "#0D2B45",
          slateLight: "#164670",
          cyan: "#00C8FF",
          violet: "#B366FF",
        },
      },
      fontFamily: {
        sans: ['"Bergoom"', '"Source Sans 3"', "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ['"IBM Plex Mono"', '"Source Code Pro"', "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};
