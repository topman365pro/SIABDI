import type { Metadata, Viewport } from 'next';
import { DM_Sans, Instrument_Serif, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { PwaInstallModal } from '@/components/PwaInstallModal';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-jakarta',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: ['400'],
  style: ['italic'],
  variable: '--font-instrument-serif',
});

export const metadata: Metadata = {
  title: 'SiAbdi — Sistem Absensi Digital · SMA Negeri 1 Surakarta',
  description:
    'SiAbdi — Sistem Absensi Digital berbasis pengenalan wajah dan lokasi GPS untuk SMA Negeri 1 Surakarta.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SiAbdi',
  },
};

export const viewport: Viewport = {
  themeColor: '#154d42',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${dmSans.variable} ${plusJakarta.variable} ${instrumentSerif.variable}`}
    >
      <body className="min-h-screen bg-[#f6f8f7] text-[#253832]">
        <ServiceWorkerRegister />
        <PwaInstallModal />
        {children}
      </body>
    </html>
  );
}
