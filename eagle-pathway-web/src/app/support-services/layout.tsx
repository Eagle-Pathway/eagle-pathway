import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Visa & Application Support Services | Eagle Pathway Global',
  description:
    'Browse official Eagle Pathway Global service guides, visa checklists, timelines, and transparent fee schedules for Romania, Albania, Germany, and Schengen applications.',
};

export default function SupportServicesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
