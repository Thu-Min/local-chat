import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Local Personal Chat',
  description: 'Local-only chat UI backed by Ollama llama3.2'
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
