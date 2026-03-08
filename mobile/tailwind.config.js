/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        news: {
          bg: { light: '#F7F7F5', dark: '#1A1A1E' },
          trustHigh: '#22C55E',
          trustMid: '#F59E0B',
          trustLow: '#EF4444',
          aiAccent: '#2563EB',
          unseenDot: '#7C3AED',
        },
      },
    },
  },
  plugins: [],
};
