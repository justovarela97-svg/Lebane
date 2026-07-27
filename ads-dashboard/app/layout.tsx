import "./globals.css";

export const metadata = {
  title: "Reporte de Campañas",
  description: "Google Ads + Meta + HubSpot en un solo lugar",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
