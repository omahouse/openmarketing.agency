import { source } from '@/lib/source';
import type { Metadata } from 'next';
import { DocPage, docPageMetadata } from '@/components/doc-page';

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  return <DocPage slug={params.slug} />;
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: PageProps<'/docs/[[...slug]]'>): Promise<Metadata> {
  const params = await props.params;
  return docPageMetadata(params.slug);
}
