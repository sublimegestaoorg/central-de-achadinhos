import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: "var(--brand-primary, #18181b)",
          "primary-foreground": "var(--brand-primary-foreground, #ffffff)",
          secondary: "var(--brand-secondary, #f4f4f5)",
          "secondary-foreground": "var(--brand-secondary-foreground, #18181b)",
          accent: "var(--brand-accent, #3f3f46)",
        },
        surface: {
          DEFAULT: "#ffffff",
          muted: "#f8fafc",
          subtle: "#f1f5f9",
        },
      },
      fontFamily: {
        sans: ["var(--brand-font-family, var(--font-inter))", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
