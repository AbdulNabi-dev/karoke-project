import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        stage: {
          bg: "#09090b",
          surface: "#111115",
          card: "#18181f",
          border: "#272732",
          accent: "#22d3ee",
          vocal: "#f472b6",
          inst: "#34d399",
        },
      },
    },
  },
  plugins: [],
};

export default config;
