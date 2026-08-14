import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Продакшен-образ собирается в standalone-выход, без node_modules в рантайме.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  /*
   * Продакшен-сборка пишет в отдельный каталог. Иначе она затирает состояние
   * работающего рядом dev-сервера, и Turbopack падает на испорченном
   * инкрементальном кэше — с виду как «приложение само остановилось».
   */
  distDir: process.env.NEXT_OUTPUT === "standalone" ? ".next-build" : ".next",
  serverExternalPackages: ["pg-boss", "postgres", "nodemailer", "web-push"],
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }]
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" }
        ]
      }
    ];
  }
};

export default withNextIntl(nextConfig);
