import "./style.css";
export const metadata = {
  title: "Rocket Schedule",
  description: "A shared registry of scheduled work.",
  robots: { index: false, follow: false },
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
